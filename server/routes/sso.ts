import express from "express";
import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { DOMParser, type Document as XmlDocument, type Element as XmlElement } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { ServerStateStore } from "../services/ServerStateStore";
import { distributedRateLimiter } from "../services/distributedRateLimiter";
import { isPostgresConfigured, pgQuery } from "../db/postgresPool";
import { isUserAdmin } from "../utils/rbac";
import { encryptConnectorSecret, decryptConnectorSecret } from "../utils/secretVault";
import { issueEnterpriseSsoSession } from "./localAuth";
import { resolveRuntimeSecret } from "../utils/runtimeSecrets";
import { logger } from "../utils/logger";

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

// Single-use short-lived handoff codes for SAML ACS redirects (keeps vx_sess_ out of URLs).
// Shared across replicas via Redis (60s TTL) -> PostgreSQL (`vivexa_sso_codes`) -> local memory fallback.
const localSsoCodesFallback = new Map<string, { payload: any; expiresAt: number }>();
const SSO_CODE_TTL_SECONDS = 60;

export async function issueOneTimeSsoCode(sessionPayload: any): Promise<string> {
  const code = `vx_sso_${crypto.randomBytes(24).toString("base64url")}`;

  // 1. Prefer Redis atomic temporary key (fastest multi-replica path)
  const storedInRedis = await distributedRateLimiter.setTempJson(
    "sso_code",
    code,
    sessionPayload,
    SSO_CODE_TTL_SECONDS
  );
  if (storedInRedis) {
    return code;
  }

  // 2. Fallback to PostgreSQL shared table if DATABASE_URL is configured
  if (isPostgresConfigured()) {
    try {
      const expiresAt = new Date(Date.now() + SSO_CODE_TTL_SECONDS * 1000).toISOString();
      await pgQuery(
        `INSERT INTO vivexa_sso_codes (code, payload, expires_at) VALUES ($1, $2::jsonb, $3::timestamptz)`,
        [code, JSON.stringify(sessionPayload), expiresAt]
      );
      // Opportunistic expired row cleanup
      pgQuery(`DELETE FROM vivexa_sso_codes WHERE expires_at < NOW()`).catch((err) => {
        logger.warn({ err: err?.message || err }, "sso_expired_codes_cleanup_failed");
      });
      return code;
    } catch {
      // Fall through to local memory cache on transient DB failure
    }
  }

  // 3. Single-node local dev fallback
  const now = Date.now();
  for (const [k, v] of localSsoCodesFallback.entries()) {
    if (v.expiresAt < now) localSsoCodesFallback.delete(k);
  }
  localSsoCodesFallback.set(code, { payload: sessionPayload, expiresAt: now + SSO_CODE_TTL_SECONDS * 1000 });
  return code;
}

export async function consumeOneTimeSsoCode(ssoCode: string): Promise<any | null> {
  const clean = String(ssoCode || "").trim();
  if (!clean) return null;

  // 1. Atomic Redis GET+DEL
  const fromRedis = await distributedRateLimiter.consumeTempJson<any>("sso_code", clean);
  if (fromRedis) {
    return fromRedis;
  }

  // 2. Atomic PostgreSQL DELETE ... RETURNING
  if (isPostgresConfigured()) {
    try {
      const res = await pgQuery<{ payload: any }>(
        `DELETE FROM vivexa_sso_codes WHERE code = $1 AND expires_at > NOW() RETURNING payload`,
        [clean]
      );
      if (res?.rows?.[0]?.payload) {
        return res.rows[0].payload;
      }
    } catch {
      // Fall through to local map
    }
  }

  // 3. Local dev fallback
  const entry = localSsoCodesFallback.get(clean);
  localSsoCodesFallback.delete(clean);
  if (!entry || entry.expiresAt < Date.now()) {
    return null;
  }
  return entry.payload;
}

const ALLOWED_MAPPED_ROLES = new Set([
  "Admin",
  "Manager",
  "Data Scientist",
  "Analyst",
  "Member",
  "Viewer",
  "Guest",
]);

export function sanitizeGroupRoleMap(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, string> = {};
  for (const [rawGroup, rawRole] of Object.entries(input as Record<string, unknown>)) {
    const group = String(rawGroup || "").trim().slice(0, 120);
    const role = String(rawRole || "").trim();
    if (group && ALLOWED_MAPPED_ROLES.has(role)) {
      out[group] = role;
    }
  }
  return out;
}

export function resolveMappedRoleFromGroups(
  groups: string[] | undefined,
  groupRoleMap: Record<string, string> | undefined
): string | undefined {
  if (!groups || groups.length === 0 || !groupRoleMap) return undefined;
  const rolePriority: Record<string, number> = {
    Admin: 6,
    Manager: 5,
    "Data Scientist": 4,
    Analyst: 3,
    Member: 2,
    Viewer: 1,
    Guest: 0,
  };
  const normalizedMap = new Map<string, string>();
  for (const [g, r] of Object.entries(groupRoleMap)) {
    if (ALLOWED_MAPPED_ROLES.has(r)) {
      normalizedMap.set(g.trim().toLowerCase(), r);
    }
  }
  let bestRole: string | undefined;
  let bestScore = -1;
  for (const group of groups) {
    const matched = normalizedMap.get(String(group || "").trim().toLowerCase());
    if (matched && (rolePriority[matched] ?? -1) > bestScore) {
      bestScore = rolePriority[matched] ?? -1;
      bestRole = matched;
    }
  }
  return bestRole;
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

function findElementsByLocalName(root: XmlDocument | XmlElement, localName: string): XmlElement[] {
  const result: XmlElement[] = [];
  const all = root.getElementsByTagName("*");
  const target = localName.toLowerCase();
  for (let i = 0; i < all.length; i++) {
    const el = all.item(i);
    if (!el) continue;
    const ln = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
    if (ln === target) {
      result.push(el);
    }
  }
  return result;
}

function parseXmlSafely(xml: string): XmlDocument | null {
  let parseError = false;
  const parser = new DOMParser({
    onError: (level: string) => {
      if (level === "error" || level === "fatalError") {
        parseError = true;
      }
    },
  });
  try {
    const doc = parser.parseFromString(xml, "text/xml");
    if (parseError || !doc || !doc.documentElement) return null;
    return doc;
  } catch {
    return null;
  }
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
  groups?: string[];
} {
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) {
    return { valid: false, reason: "XML DOCTYPE/ENTITY declarations are rejected for XXE protection." };
  }

  const doc = parseXmlSafely(xml);
  if (!doc) {
    return { valid: false, reason: "Malformed SAML XML payload." };
  }

  const signatureNodes = findElementsByLocalName(doc, "Signature").filter((node) => {
    const ns = node.namespaceURI || "";
    return !ns || ns === "http://www.w3.org/2000/09/xmldsig#";
  });
  if (signatureNodes.length === 0) {
    return { valid: false, reason: "SAML Response is missing required XML Digital Signature (<ds:Signature>)." };
  }

  const pem = normalizePemCertificate(certificatePem);
  let verifiedSignedRefs: string[] = [];
  let signatureVerified = false;
  let lastErrorMessage = "SAML XML signature verification failed against configured IdP certificate.";

  for (const sigNode of signatureNodes) {
    try {
      const verifier = new SignedXml({
        publicCert: pem,
        // Strictly ignore attacker-controlled <KeyInfo><X509Certificate> inside the incoming SAML XML
        getCertFromKeyInfo: () => null,
        canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
        implicitTransforms: ["http://www.w3.org/2001/10/xml-exc-c14n#"],
      });
      verifier.loadSignature(sigNode as unknown as Node);
      if (verifier.checkSignature(xml)) {
        const refs = verifier.getSignedReferences();
        if (refs && refs.length > 0) {
          verifiedSignedRefs = refs;
          signatureVerified = true;
          break;
        }
      }
    } catch (err: any) {
      if (err?.message) {
        lastErrorMessage = `SAML XML-DSig verification error: ${err.message}`;
      }
    }
  }

  if (!signatureVerified || verifiedSignedRefs.length === 0) {
    return { valid: false, reason: lastErrorMessage };
  }

  // Extract claims ONLY from cryptographically signed reference XML subtrees (prevents XSW / XML Signature Wrapping attacks)
  let email = "";
  let firstName: string | undefined;
  let lastName: string | undefined;
  let issuer: string | undefined;
  const groupsSet = new Set<string>();

  for (const signedRefXml of verifiedSignedRefs) {
    const signedDoc = parseXmlSafely(signedRefXml);
    if (!signedDoc) continue;

    // Validate Conditions time window on the signed subtree
    const conditionNodes = findElementsByLocalName(signedDoc, "Conditions");
    for (const cond of conditionNodes) {
      const notBefore = cond.getAttribute("NotBefore");
      const notOnOrAfter = cond.getAttribute("NotOnOrAfter");
      const now = Date.now();
      const skewMs = 5 * 60 * 1000;
      if (notBefore && Number.isFinite(Date.parse(notBefore)) && now + skewMs < Date.parse(notBefore)) {
        return { valid: false, reason: "SAML assertion is not yet valid (NotBefore condition)." };
      }
      if (notOnOrAfter && Number.isFinite(Date.parse(notOnOrAfter)) && now - skewMs >= Date.parse(notOnOrAfter)) {
        return { valid: false, reason: "SAML assertion has expired (NotOnOrAfter condition)." };
      }
    }

    if (!issuer) {
      const issuerNode = findElementsByLocalName(signedDoc, "Issuer")[0];
      if (issuerNode?.textContent?.trim()) {
        issuer = issuerNode.textContent.trim();
      }
    }

    const nameIdNode = findElementsByLocalName(signedDoc, "NameID")[0];
    const nameIdVal = nameIdNode?.textContent?.trim().toLowerCase() || "";

    const attrNodes = findElementsByLocalName(signedDoc, "Attribute");
    let emailFromAttr = "";
    for (const attr of attrNodes) {
      const attrName = (attr.getAttribute("Name") || attr.getAttribute("FriendlyName") || "").trim().toLowerCase();
      const valNodes = findElementsByLocalName(attr, "AttributeValue");
      const values = valNodes
        .map((v) => (v.textContent || "").trim())
        .filter(Boolean);
      if (values.length === 0) continue;

      if (
        attrName === "email" ||
        attrName === "mail" ||
        attrName === "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress"
      ) {
        emailFromAttr = values[0].toLowerCase();
      } else if (
        attrName === "firstname" ||
        attrName === "givenname" ||
        attrName === "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname"
      ) {
        firstName = values[0];
      } else if (
        attrName === "lastname" ||
        attrName === "sn" ||
        attrName === "surname" ||
        attrName === "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname"
      ) {
        lastName = values[0];
      } else if (
        attrName === "groups" ||
        attrName === "group" ||
        attrName === "memberof" ||
        attrName === "role" ||
        attrName === "roles" ||
        attrName === "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups" ||
        attrName === "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"
      ) {
        for (const v of values) groupsSet.add(v);
      }
    }

    if (!email) {
      email = emailFromAttr || nameIdVal;
    }
  }

  if (!email || !email.includes("@")) {
    return { valid: false, reason: "Verified signed SAML assertion did not contain an email NameID or email attribute." };
  }

  return {
    valid: true,
    email,
    firstName,
    lastName,
    issuer,
    groups: Array.from(groupsSet),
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

    const oidcGroups = Array.isArray(uiJson.groups)
      ? uiJson.groups.map((g: unknown) => String(g))
      : Array.isArray(uiJson.roles)
      ? uiJson.roles.map((g: unknown) => String(g))
      : [];
    const mappedRole = resolveMappedRoleFromGroups(oidcGroups, cfg.group_role_map);

    const sessionData = await issueEnterpriseSsoSession({
      email,
      firstName: typeof uiJson.given_name === "string" ? uiJson.given_name : undefined,
      lastName: typeof uiJson.family_name === "string" ? uiJson.family_name : undefined,
      company: cfg.display_name,
      provider: "oidc",
      mappedRole,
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

    const mappedRole = resolveMappedRoleFromGroups(verified.groups, cfg.group_role_map);
    const sessionData = await issueEnterpriseSsoSession({
      email: verified.email,
      firstName: verified.firstName,
      lastName: verified.lastName,
      company: cfg.display_name,
      provider: "saml",
      mappedRole,
    });

    if (req.query.mode === "json" || req.headers.accept?.includes("application/json")) {
      return res.json({ success: true, data: sessionData });
    }

    const ssoCode = await issueOneTimeSsoCode(sessionData);
    return res.redirect(302, `${getAppBaseUrl()}/auth/callback?sso_code=${encodeURIComponent(ssoCode)}`);
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "SAML ACS assertion handling failed.",
    });
  }
});

// 7. Public: POST /api/v1/sso/exchange — Exchanges single-use 60s SAML handoff code for vx_sess_ session
ssoPublicRouter.post("/exchange", async (req, res) => {
  const ssoCode = typeof req.body?.ssoCode === "string" ? req.body.ssoCode.trim() : "";
  if (!ssoCode) {
    return res.status(400).json({ success: false, error: "ssoCode is required." });
  }
  const payload = await consumeOneTimeSsoCode(ssoCode);
  if (!payload) {
    return res.status(401).json({ success: false, error: "Invalid or expired SSO exchange code." });
  }
  return res.json({ success: true, data: payload });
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

  const groupRoleMap = sanitizeGroupRoleMap(body.groupRoleMap);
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
    group_role_map: groupRoleMap,
    enabled,
    updated_at: new Date().toISOString(),
  });

  return res.json({ success: true, data: { config: saved } });
});
