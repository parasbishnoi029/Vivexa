import express from "express";
import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { ServerStateStore } from "../services/ServerStateStore";
import { isUserAdmin } from "../utils/rbac";
import { encryptConnectorSecret, decryptConnectorSecret } from "../utils/secretVault";
import { issueEnterpriseSsoSession } from "./localAuth";
import { resolveRuntimeSecret } from "../utils/runtimeSecrets";

export const ssoPublicRouter = express.Router();
export const ssoAdminRouter = express.Router();

function getSsoStateSecret(): string {
  return resolveRuntimeSecret(
    ["SESSION_SECRET", "LOCAL_AUTH_SECRET", "AUDIT_SIGNING_SECRET"],
    "OIDC state signing"
  );
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
}

export function isBlockedIpLiteral(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!clean) return true;
  if (clean.startsWith("::ffff:")) {
    return isBlockedIpLiteral(clean.slice(7));
  }
  if (clean === "::1" || clean === "::" || clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
    return true;
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map(Number);
    const [a, b] = parts;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Alibaba metadata
  }
  return false;
}

function isBlockedPrivateOrMetadataHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedIpLiteral(host);
  }
  return false;
}

export function validateExternalHttpsUrl(rawUrl: string): { valid: boolean; normalized?: string; reason?: string } {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "https:") {
      return { valid: false, reason: "Identity Provider URL must use HTTPS." };
    }
    if (isBlockedPrivateOrMetadataHost(parsed.hostname)) {
      return { valid: false, reason: "Private, loopback, or cloud metadata hosts are blocked for SSO URLs." };
    }
    return { valid: true, normalized: parsed.toString().replace(/\/+$/, "") };
  } catch {
    return { valid: false, reason: "Invalid Identity Provider URL format." };
  }
}

async function assertResolvedHttpsUrlPublic(rawUrl: string): Promise<string> {
  const check = validateExternalHttpsUrl(rawUrl);
  if (!check.valid || !check.normalized) {
    throw new Error(check.reason || "Invalid external HTTPS URL.");
  }
  const parsed = new URL(check.normalized);
  if (net.isIP(parsed.hostname)) {
    if (isBlockedIpLiteral(parsed.hostname)) {
      throw new Error("Blocked private or metadata IP address.");
    }
    return check.normalized;
  }
  const resolved = await dns.lookup(parsed.hostname, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error(`Unable to resolve Identity Provider hostname: ${parsed.hostname}`);
  }
  for (const addr of resolved) {
    if (isBlockedIpLiteral(addr.address)) {
      throw new Error("Identity Provider hostname resolved to a blocked private or metadata IP.");
    }
  }
  return check.normalized;
}

function normalizeDomain(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@/, "");
}

function isValidDomain(domain: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain);
}

export function buildSignedOidcState(domain: string): string {
  const secret = getSsoStateSecret();
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `${domain}:${Date.now()}:${nonce}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex").slice(0, 24);
  return Buffer.from(`${payload}:${sig}`).toString("base64url");
}

export function verifySignedOidcState(
  stateToken: string,
  maxAgeMs: number = 10 * 60 * 1000
): { valid: boolean; domain?: string; reason?: string } {
  try {
    const decoded = Buffer.from(String(stateToken || "").trim(), "base64url").toString("utf8");
    const parts = decoded.split(":");
    if (parts.length !== 4) {
      return { valid: false, reason: "Malformed OIDC state parameter." };
    }
    const [domain, issuedMsStr, nonce, sig] = parts;
    const issuedMs = Number(issuedMsStr);
    if (!domain || !Number.isFinite(issuedMs) || !nonce || !sig) {
      return { valid: false, reason: "Invalid OIDC state payload." };
    }
    if (Date.now() - issuedMs > maxAgeMs || issuedMs > Date.now() + 60_000) {
      return { valid: false, reason: "Expired OIDC state token. Please restart SSO login." };
    }
    const payload = `${domain}:${issuedMsStr}:${nonce}`;
    const expectedSig = crypto
      .createHmac("sha256", getSsoStateSecret())
      .update(payload)
      .digest("hex")
      .slice(0, 24);
    const sigBuf = Buffer.from(sig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return { valid: false, reason: "OIDC state HMAC verification failed." };
    }
    return { valid: true, domain };
  } catch {
    return { valid: false, reason: "Invalid OIDC state encoding." };
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Single-use short-lived handoff codes for SAML ACS redirects (keeps vx_sess_ out of URLs)
const oneTimeSsoCodes = new Map<string, { payload: any; expiresAt: number }>();

function issueOneTimeSsoCode(sessionPayload: any): string {
  const now = Date.now();
  for (const [k, v] of oneTimeSsoCodes.entries()) {
    if (v.expiresAt < now) oneTimeSsoCodes.delete(k);
  }
  const code = `vx_sso_${crypto.randomBytes(24).toString("base64url")}`;
  oneTimeSsoCodes.set(code, { payload: sessionPayload, expiresAt: now + 60_000 });
  return code;
}

function stripXmlWhitespaceAroundTags(xml: string): string {
  return xml.replace(/>\s+</g, "><").trim();
}

function normalizePemCertificate(rawPem: string): string {
  const cleaned = rawPem.trim();
  if (
    cleaned.includes("-----BEGIN CERTIFICATE-----") ||
    cleaned.includes("-----BEGIN PUBLIC KEY-----") ||
    cleaned.includes("-----BEGIN RSA PUBLIC KEY-----")
  ) {
    return cleaned;
  }
  const b64 = cleaned.replace(/\s+/g, "");
  const wrapped = b64.match(/.{1,64}/g)?.join("\n") || b64;
  return `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----`;
}

export function verifySamlXmlSignatureAndExtractClaims(
  xml: string,
  certificatePem: string
): {
  valid: boolean;
  reason?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  issuer?: string;
} {
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) {
    return { valid: false, reason: "XML DOCTYPE/ENTITY declarations are rejected for XXE protection." };
  }

  const sigMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?Signature\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?Signature>/);
  const signedInfoMatch = xml.match(
    /<(?:[a-zA-Z0-9_-]+:)?SignedInfo\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?SignedInfo>/
  );
  const sigValueMatch = xml.match(
    /<(?:[a-zA-Z0-9_-]+:)?SignatureValue\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?SignatureValue>/
  );

  if (!sigMatch || !signedInfoMatch || !sigValueMatch) {
    return { valid: false, reason: "SAML Response is missing required XML Digital Signature (<ds:Signature>)." };
  }

  const sigMethodMatch = signedInfoMatch[0].match(/SignatureMethod[^>]*Algorithm=["']([^"']+)["']/i);
  const sigAlgUri = sigMethodMatch?.[1] || "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
  const nodeVerifyAlg = sigAlgUri.toLowerCase().includes("sha1")
    ? "RSA-SHA1"
    : sigAlgUri.toLowerCase().includes("sha512")
    ? "RSA-SHA512"
    : sigAlgUri.toLowerCase().includes("sha384")
    ? "RSA-SHA384"
    : "RSA-SHA256";

  const digestMethodMatch = signedInfoMatch[0].match(/DigestMethod[^>]*Algorithm=["']([^"']+)["']/i);
  const digestAlgUri = digestMethodMatch?.[1] || "http://www.w3.org/2001/04/xmlenc#sha256";
  const nodeDigestAlg = digestAlgUri.toLowerCase().includes("sha1")
    ? "sha1"
    : digestAlgUri.toLowerCase().includes("sha512")
    ? "sha512"
    : digestAlgUri.toLowerCase().includes("sha384")
    ? "sha384"
    : "sha256";

  const digestValueMatch = signedInfoMatch[0].match(
    /<(?:[a-zA-Z0-9_-]+:)?DigestValue\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?DigestValue>/
  );
  const refUriMatch = signedInfoMatch[0].match(/Reference[^>]*URI=["']#?([^"']*)["']/i);

  const pem = normalizePemCertificate(certificatePem);
  const signatureBytes = Buffer.from(sigValueMatch[1].replace(/\s+/g, ""), "base64");

  // Candidate canonicalizations for SignedInfo (exact as sent, with inherited ds/saml ns, or whitespace-normalized)
  const signedInfoRaw = signedInfoMatch[0];
  const signedInfoWithNs = signedInfoRaw.includes("xmlns:ds=")
    ? signedInfoRaw
    : signedInfoRaw.replace(
        /^<([a-zA-Z0-9_-]+:)?SignedInfo/,
        (m) => `${m} xmlns:ds="http://www.w3.org/2000/09/xmldsig#"`
      );
  const signedInfoCandidates = Array.from(
    new Set([
      signedInfoRaw,
      signedInfoWithNs,
      stripXmlWhitespaceAroundTags(signedInfoRaw),
      stripXmlWhitespaceAroundTags(signedInfoWithNs),
    ])
  );

  let signatureVerified = false;
  for (const candidate of signedInfoCandidates) {
    try {
      const verifier = crypto.createVerify(nodeVerifyAlg);
      verifier.update(candidate, "utf8");
      if (verifier.verify(pem, signatureBytes)) {
        signatureVerified = true;
        break;
      }
    } catch {
      // try next canonical candidate
    }
  }

  if (!signatureVerified) {
    return { valid: false, reason: "SAML XML signature verification failed against configured IdP certificate." };
  }

  // Verify DigestValue if present against referenced element (or Response/Assertion without Signature node)
  if (digestValueMatch) {
    const expectedDigestB64 = digestValueMatch[1].replace(/\s+/g, "");
    const refId = (refUriMatch?.[1] || "").trim();
    const xmlWithoutSig = xml.replace(sigMatch[0], "");

    const digestTargets: string[] = [];
    if (refId) {
      const escapedId = refId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const targetMatch = xmlWithoutSig.match(
        new RegExp(
          `<((?:[a-zA-Z0-9_-]+:)?(?:Assertion|Response))\\b[^>]*\\bID=["']${escapedId}["'][^>]*>[\\s\\S]*<\\/\\1>`
        )
      );
      if (targetMatch) {
        digestTargets.push(targetMatch[0], stripXmlWhitespaceAroundTags(targetMatch[0]));
      }
    } else {
      digestTargets.push(xmlWithoutSig, stripXmlWhitespaceAroundTags(xmlWithoutSig));
    }

    const assertionMatch = xmlWithoutSig.match(
      /<((?:[a-zA-Z0-9_-]+:)?Assertion)\b[^>]*>[\s\S]*<\/\1>/
    );
    if (assertionMatch) {
      digestTargets.push(assertionMatch[0], stripXmlWhitespaceAroundTags(assertionMatch[0]));
    }

    const digestMatched = digestTargets.some((target) => {
      const computed = crypto.createHash(nodeDigestAlg).update(target, "utf8").digest("base64");
      return computed === expectedDigestB64;
    });

    if (!digestMatched) {
      return { valid: false, reason: "SAML XML DigestValue mismatch (tampered assertion detected)." };
    }
  }

  // Validate assertion time window Conditions if present
  const condMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?Conditions\b([^>]*)>/i);
  if (condMatch) {
    const notBefore = condMatch[1].match(/NotBefore=["']([^"']+)["']/i)?.[1];
    const notOnOrAfter = condMatch[1].match(/NotOnOrAfter=["']([^"']+)["']/i)?.[1];
    const now = Date.now();
    const skewMs = 5 * 60 * 1000;
    if (notBefore && Number.isFinite(Date.parse(notBefore)) && now + skewMs < Date.parse(notBefore)) {
      return { valid: false, reason: "SAML assertion is not yet valid (NotBefore condition)." };
    }
    if (notOnOrAfter && Number.isFinite(Date.parse(notOnOrAfter)) && now - skewMs >= Date.parse(notOnOrAfter)) {
      return { valid: false, reason: "SAML assertion has expired (NotOnOrAfter condition)." };
    }
  }

  const issuerMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?Issuer\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?Issuer>/i);
  const nameIdMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?NameID\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?NameID>/i);
  const emailAttrMatch = xml.match(
    /<(?:[a-zA-Z0-9_-]+:)?Attribute\b[^>]*Name=["'](?:email|mail|http:\/\/schemas\.xmlsoap\.org\/ws\/2005\/05\/identity\/claims\/emailaddress)["'][^>]*>[\s\S]*?<(?:[a-zA-Z0-9_-]+:)?AttributeValue\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?AttributeValue>/i
  );
  const firstNameMatch = xml.match(
    /<(?:[a-zA-Z0-9_-]+:)?Attribute\b[^>]*Name=["'](?:firstName|givenName|http:\/\/schemas\.xmlsoap\.org\/ws\/2005\/05\/identity\/claims\/givenname)["'][^>]*>[\s\S]*?<(?:[a-zA-Z0-9_-]+:)?AttributeValue\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?AttributeValue>/i
  );
  const lastNameMatch = xml.match(
    /<(?:[a-zA-Z0-9_-]+:)?Attribute\b[^>]*Name=["'](?:lastName|sn|surname|http:\/\/schemas\.xmlsoap\.org\/ws\/2005\/05\/identity\/claims\/surname)["'][^>]*>[\s\S]*?<(?:[a-zA-Z0-9_-]+:)?AttributeValue\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?AttributeValue>/i
  );

  const email = (emailAttrMatch?.[1] || nameIdMatch?.[1] || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return { valid: false, reason: "Verified SAML assertion did not contain an email NameID or email attribute." };
  }

  return {
    valid: true,
    email,
    firstName: firstNameMatch?.[1]?.trim(),
    lastName: lastNameMatch?.[1]?.trim(),
    issuer: issuerMatch?.[1]?.trim(),
  };
}

// 1. Public: GET /api/v1/sso/discover?email=user@acme.com — Domain discovery for Login screen
ssoPublicRouter.get("/discover", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const email = String(req.query.email || "").trim().toLowerCase();
  const domainParam = String(req.query.domain || "").trim().toLowerCase();
  const domain = domainParam || (email.includes("@") ? email.split("@")[1] : "");

  if (!domain || !isValidDomain(domain)) {
    return res.json({ success: true, data: { enabled: false } });
  }

  const cfg = await ServerStateStore.getSsoConfigByDomainAsync(domain);
  if (!cfg || !cfg.enabled) {
    return res.json({ success: true, data: { enabled: false, domain } });
  }

  const loginUrl =
    cfg.provider_type === "oidc"
      ? `/api/v1/sso/oidc/start?domain=${encodeURIComponent(cfg.domain)}`
      : `/api/v1/sso/saml/start?domain=${encodeURIComponent(cfg.domain)}`;

  return res.json({
    success: true,
    data: {
      enabled: true,
      domain: cfg.domain,
      providerType: cfg.provider_type,
      displayName: cfg.display_name,
      loginUrl,
    },
  });
});

// 2. Public: GET /api/v1/sso/saml/metadata — Valid SAML 2.0 Service Provider Metadata XML
ssoPublicRouter.get("/saml/metadata", (_req, res) => {
  const baseUrl = getAppBaseUrl();
  const entityId = `${baseUrl}/api/v1/sso/saml/metadata`;
  const acsUrl = `${baseUrl}/api/v1/sso/saml/acs`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${escapeXml(entityId)}">
  <md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
    <md:AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${escapeXml(acsUrl)}" index="1" isDefault="true"/>
  </md:SPSSODescriptor>
</md:EntityDescriptor>`;
  res.setHeader("Content-Type", "application/samlmetadata+xml; charset=utf-8");
  return res.status(200).send(xml);
});

// 3. Public: GET /api/v1/sso/oidc/start?domain=acme.com — Builds OIDC Authorization Request with signed CSRF state
ssoPublicRouter.get("/oidc/start", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const domain = normalizeDomain(String(req.query.domain || ""));
  const cfg = domain ? await ServerStateStore.getSsoConfigByDomainAsync(domain) : null;
  if (!cfg || !cfg.enabled || cfg.provider_type !== "oidc" || !cfg.issuer_url || !cfg.client_id) {
    return res.status(404).json({
      success: false,
      error: "OIDC SSO is not enabled for this domain.",
    });
  }

  const urlCheck = validateExternalHttpsUrl(cfg.issuer_url);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return res.status(400).json({ success: false, error: urlCheck.reason });
  }

  const state = buildSignedOidcState(cfg.domain);
  const redirectUri = `${getAppBaseUrl()}/auth/callback`;
  const authorizeUrl = new URL(`${urlCheck.normalized}/authorize`);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", cfg.client_id);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", "openid profile email");
  authorizeUrl.searchParams.set("state", state);

  if (req.query.mode === "json") {
    return res.json({ success: true, data: { authorizeUrl: authorizeUrl.toString(), state } });
  }
  return res.redirect(302, authorizeUrl.toString());
});

// 4. Public: POST /api/v1/sso/oidc/callback — Verifies HMAC state, exchanges code with IdP, issues vx_sess_ token
ssoPublicRouter.post("/oidc/callback", async (req, res) => {
  try {
    await ServerStateStore.ensureHydrated();
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const state = typeof req.body?.state === "string" ? req.body.state.trim() : "";
    if (!code || !state) {
      return res.status(400).json({ success: false, error: "Authorization code and signed state are required." });
    }

    const stateCheck = verifySignedOidcState(state);
    if (!stateCheck.valid || !stateCheck.domain) {
      return res.status(401).json({ success: false, error: stateCheck.reason || "Invalid OIDC state." });
    }

    const cfg = await ServerStateStore.getSsoConfigByDomainAsync(stateCheck.domain);
    if (!cfg || !cfg.enabled || cfg.provider_type !== "oidc" || !cfg.issuer_url || !cfg.client_id) {
      return res.status(404).json({ success: false, error: "OIDC SSO configuration not found or disabled." });
    }

    const issuerBase = await assertResolvedHttpsUrlPublic(cfg.issuer_url);
    let tokenEndpoint = `${issuerBase}/oauth/token`;
    let userinfoEndpoint = `${issuerBase}/userinfo`;

    try {
      const discoveryUrl = await assertResolvedHttpsUrlPublic(`${issuerBase}/.well-known/openid-configuration`);
      const discResp = await fetch(discoveryUrl, { signal: AbortSignal.timeout(8000) });
      if (discResp.ok) {
        const discJson: any = await discResp.json().catch(() => ({}));
        if (typeof discJson.token_endpoint === "string") {
          tokenEndpoint = await assertResolvedHttpsUrlPublic(discJson.token_endpoint);
        }
        if (typeof discJson.userinfo_endpoint === "string") {
          userinfoEndpoint = await assertResolvedHttpsUrlPublic(discJson.userinfo_endpoint);
        }
      }
    } catch {
      // Fallback to conventional OIDC token/userinfo endpoints derived from validated issuerBase
    }

    let clientSecret = "";
    if (cfg.encrypted_client_secret) {
      const dec = decryptConnectorSecret<{ clientSecret?: string }>(cfg.encrypted_client_secret);
      clientSecret = dec?.clientSecret || "";
    }

    const form = new URLSearchParams();
    form.set("grant_type", "authorization_code");
    form.set("code", code);
    form.set("redirect_uri", `${getAppBaseUrl()}/auth/callback`);
    form.set("client_id", cfg.client_id);
    if (clientSecret) form.set("client_secret", clientSecret);

    const tokenResp = await fetch(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const tokenJson: any = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenJson?.access_token) {
      return res.status(401).json({
        success: false,
        error: tokenJson?.error_description || tokenJson?.error || "OIDC authorization code exchange failed.",
      });
    }

    const uiResp = await fetch(userinfoEndpoint, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    const uiJson: any = await uiResp.json().catch(() => ({}));
    if (!uiResp.ok || !uiJson?.email) {
      return res.status(401).json({
        success: false,
        error: "OIDC UserInfo endpoint did not return a verified email address.",
      });
    }

    const email = String(uiJson.email).trim().toLowerCase();
    const emailDomain = email.split("@")[1] || "";
    if (emailDomain !== cfg.domain) {
      return res.status(403).json({
        success: false,
        error: `Email domain '${emailDomain}' does not match configured SSO domain '${cfg.domain}'.`,
      });
    }

    const sessionData = await issueEnterpriseSsoSession({
      email,
      firstName: typeof uiJson.given_name === "string" ? uiJson.given_name : undefined,
      lastName: typeof uiJson.family_name === "string" ? uiJson.family_name : undefined,
      company: cfg.display_name,
      provider: "oidc",
    });

    return res.json({ success: true, data: sessionData });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "OIDC SSO callback failed.",
    });
  }
});

// 5. Public: GET /api/v1/sso/saml/start?domain=acme.com — Returns/redirects to configured IdP SAML SSO URL
ssoPublicRouter.get("/saml/start", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const domain = normalizeDomain(String(req.query.domain || ""));
  const cfg = domain ? await ServerStateStore.getSsoConfigByDomainAsync(domain) : null;
  if (!cfg || !cfg.enabled || cfg.provider_type !== "saml" || !cfg.sso_url) {
    return res.status(404).json({
      success: false,
      error: "SAML 2.0 SSO is not enabled for this domain.",
    });
  }

  const urlCheck = validateExternalHttpsUrl(cfg.sso_url);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return res.status(400).json({ success: false, error: urlCheck.reason });
  }

  if (req.query.mode === "json") {
    return res.json({ success: true, data: { ssoUrl: urlCheck.normalized } });
  }
  return res.redirect(302, urlCheck.normalized);
});

// 6. Public: POST /api/v1/sso/saml/acs — Verifies signed SAML 2.0 XML Assertion against stored certificate_pem
ssoPublicRouter.post("/saml/acs", async (req, res) => {
  try {
    await ServerStateStore.ensureHydrated();
    const rawSamlResponse = typeof req.body?.SAMLResponse === "string" ? req.body.SAMLResponse.trim() : "";
    const relayState = typeof req.body?.RelayState === "string" ? req.body.RelayState.trim() : "";
    if (!rawSamlResponse) {
      return res.status(400).json({ success: false, error: "SAMLResponse payload is required." });
    }

    const xml = Buffer.from(rawSamlResponse, "base64").toString("utf8");
    const nameIdMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?NameID\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?NameID>/i);
    const issuerMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?Issuer\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?Issuer>/i);

    const candidateDomainFromRelay = isValidDomain(normalizeDomain(relayState)) ? normalizeDomain(relayState) : "";
    const candidateEmailDomain =
      nameIdMatch?.[1] && nameIdMatch[1].includes("@")
        ? normalizeDomain(nameIdMatch[1].split("@")[1] || "")
        : "";
    const issuerStr = issuerMatch?.[1]?.trim() || "";

    const allConfigs = await ServerStateStore.listRawSsoConfigsAsync();
    const cfg =
      (candidateEmailDomain ? await ServerStateStore.getSsoConfigByDomainAsync(candidateEmailDomain) : null) ||
      (candidateDomainFromRelay ? await ServerStateStore.getSsoConfigByDomainAsync(candidateDomainFromRelay) : null) ||
      allConfigs.find((c) => c.enabled && c.provider_type === "saml" && c.entity_id && c.entity_id === issuerStr) ||
      null;

    if (!cfg || !cfg.enabled || cfg.provider_type !== "saml") {
      return res.status(404).json({ success: false, error: "Enabled SAML 2.0 configuration not found for assertion." });
    }
    if (!cfg.certificate_pem || cfg.certificate_pem.trim().length < 32) {
      return res.status(400).json({
        success: false,
        error: "SAML IdP X.509 certificate_pem must be configured before accepting SAML assertions.",
      });
    }

    const verified = verifySamlXmlSignatureAndExtractClaims(xml, cfg.certificate_pem);
    if (!verified.valid || !verified.email) {
      return res.status(401).json({
        success: false,
        error: verified.reason || "SAML assertion verification failed.",
      });
    }

    const emailDomain = verified.email.split("@")[1] || "";
    if (emailDomain !== cfg.domain) {
      return res.status(403).json({
        success: false,
        error: `SAML NameID domain '${emailDomain}' does not match configured tenant domain '${cfg.domain}'.`,
      });
    }

    const sessionData = await issueEnterpriseSsoSession({
      email: verified.email,
      firstName: verified.firstName,
      lastName: verified.lastName,
      company: cfg.display_name,
      provider: "saml",
    });

    if (req.query.mode === "json" || req.headers.accept?.includes("application/json")) {
      return res.json({ success: true, data: sessionData });
    }

    const ssoCode = issueOneTimeSsoCode(sessionData);
    return res.redirect(302, `${getAppBaseUrl()}/auth/callback?sso_code=${encodeURIComponent(ssoCode)}`);
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "SAML ACS assertion handling failed.",
    });
  }
});

// 7. Public: POST /api/v1/sso/exchange — Exchanges single-use 60s SAML handoff code for vx_sess_ session
ssoPublicRouter.post("/exchange", (req, res) => {
  const ssoCode = typeof req.body?.ssoCode === "string" ? req.body.ssoCode.trim() : "";
  if (!ssoCode) {
    return res.status(400).json({ success: false, error: "ssoCode is required." });
  }
  const entry = oneTimeSsoCodes.get(ssoCode);
  oneTimeSsoCodes.delete(ssoCode);
  if (!entry || entry.expiresAt < Date.now()) {
    return res.status(401).json({ success: false, error: "Invalid or expired SSO exchange code." });
  }
  return res.json({ success: true, data: entry.payload });
});

// 8. Protected Admin: GET /api/v1/sso/config — List configured corporate SSO domains (sanitized)
ssoAdminRouter.get("/config", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const user = (req as any).user;
  if (!isUserAdmin(user)) {
    return res.status(403).json({
      success: false,
      error: "Admin or Super Admin privilege required to view Enterprise SSO configurations.",
    });
  }

  const configs = await ServerStateStore.listSsoConfigsAsync();
  const baseUrl = getAppBaseUrl();
  return res.json({
    success: true,
    data: {
      configs,
      spMetadataUrl: `${baseUrl}/api/v1/sso/saml/metadata`,
      acsUrl: `${baseUrl}/api/v1/sso/saml/acs`,
      oidcRedirectUri: `${baseUrl}/auth/callback`,
    },
  });
});

// 9. Protected Admin: PUT /api/v1/sso/config — Create or update OIDC / SAML 2.0 domain SSO configuration
ssoAdminRouter.put("/config", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const user = (req as any).user;
  if (!isUserAdmin(user)) {
    return res.status(403).json({
      success: false,
      error: "Admin or Super Admin privilege required to configure Enterprise SSO.",
    });
  }

  const body = req.body || {};
  const domain = normalizeDomain(body.domain);
  if (!isValidDomain(domain)) {
    return res.status(400).json({
      success: false,
      error: "Provide a valid corporate domain (e.g., acme.com).",
    });
  }

  const providerType = body.providerType === "saml" ? "saml" : "oidc";
  const displayName = String(body.displayName || `${domain} ${providerType.toUpperCase()} SSO`).slice(0, 80);
  const enabled = Boolean(body.enabled);

  let issuerUrl: string | null = null;
  let ssoUrl: string | null = null;

  if (providerType === "oidc") {
    const check = validateExternalHttpsUrl(body.issuerUrl);
    if (!check.valid || !check.normalized) {
      return res.status(400).json({ success: false, error: check.reason || "Valid HTTPS OIDC issuerUrl is required." });
    }
    if (!body.clientId || typeof body.clientId !== "string" || body.clientId.trim().length < 3) {
      return res.status(400).json({ success: false, error: "OIDC clientId is required." });
    }
    issuerUrl = check.normalized;
  } else {
    const check = validateExternalHttpsUrl(body.ssoUrl);
    if (!check.valid || !check.normalized) {
      return res.status(400).json({ success: false, error: check.reason || "Valid HTTPS SAML ssoUrl is required." });
    }
    ssoUrl = check.normalized;
  }

  let encryptedClientSecret: string | null | undefined = undefined;
  if (typeof body.clientSecret === "string" && body.clientSecret.trim().length > 0) {
    encryptedClientSecret = encryptConnectorSecret({ clientSecret: body.clientSecret.trim() });
  }

  const saved = ServerStateStore.upsertSsoConfig({
    domain,
    organization_id: String(user?.organization_id || "default_org"),
    provider_type: providerType,
    display_name: displayName,
    issuer_url: issuerUrl,
    client_id: providerType === "oidc" ? String(body.clientId).trim().slice(0, 200) : null,
    encrypted_client_secret: encryptedClientSecret,
    sso_url: ssoUrl,
    entity_id: providerType === "saml" && body.entityId ? String(body.entityId).trim().slice(0, 300) : null,
    certificate_pem:
      providerType === "saml" && body.certificatePem ? String(body.certificatePem).trim().slice(0, 8000) : null,
    enabled,
    updated_at: new Date().toISOString(),
  });

  return res.json({ success: true, data: { config: saved } });
});
