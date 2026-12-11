import express from "express";
import crypto from "crypto";
import { ServerStateStore } from "../services/ServerStateStore";
import { isUserAdmin } from "../utils/rbac";
import { encryptConnectorSecret } from "../utils/secretVault";

export const ssoPublicRouter = express.Router();
export const ssoAdminRouter = express.Router();

function getAppBaseUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
}

function isBlockedPrivateOrMetadataHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host.startsWith("169.254.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80:")
  ) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
    return true;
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

function normalizeDomain(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@/, "");
}

function isValidDomain(domain: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain);
}

function buildSignedOidcState(domain: string): string {
  const secret = (process.env.SESSION_SECRET || process.env.AUDIT_SIGNING_SECRET || "vivexa-sso-state").trim();
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `${domain}:${Date.now()}:${nonce}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex").slice(0, 24);
  return Buffer.from(`${payload}:${sig}`).toString("base64url");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// 1. Public: GET /api/v1/sso/discover?email=user@acme.com — Domain discovery for Login screen (never returns secrets)
ssoPublicRouter.get("/discover", (req, res) => {
  const email = String(req.query.email || "").trim().toLowerCase();
  const domainParam = String(req.query.domain || "").trim().toLowerCase();
  const domain = domainParam || (email.includes("@") ? email.split("@")[1] : "");

  if (!domain || !isValidDomain(domain)) {
    return res.json({ success: true, data: { enabled: false } });
  }

  const cfg = ServerStateStore.getSsoConfigByDomain(domain);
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
ssoPublicRouter.get("/oidc/start", (req, res) => {
  const domain = normalizeDomain(String(req.query.domain || ""));
  const cfg = domain ? ServerStateStore.getSsoConfigByDomain(domain) : null;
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

// 4. Public: GET /api/v1/sso/saml/start?domain=acme.com — Returns/redirects to configured IdP SAML SSO URL
ssoPublicRouter.get("/saml/start", (req, res) => {
  const domain = normalizeDomain(String(req.query.domain || ""));
  const cfg = domain ? ServerStateStore.getSsoConfigByDomain(domain) : null;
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

// 5. Protected Admin: GET /api/v1/sso/config — List configured corporate SSO domains (sanitized)
ssoAdminRouter.get("/config", (req, res) => {
  const user = (req as any).user;
  if (!isUserAdmin(user)) {
    return res.status(403).json({
      success: false,
      error: "Admin or Super Admin privilege required to view Enterprise SSO configurations.",
    });
  }

  const baseUrl = getAppBaseUrl();
  return res.json({
    success: true,
    data: {
      configs: ServerStateStore.listSsoConfigs(),
      spMetadataUrl: `${baseUrl}/api/v1/sso/saml/metadata`,
      acsUrl: `${baseUrl}/api/v1/sso/saml/acs`,
      oidcRedirectUri: `${baseUrl}/auth/callback`,
    },
  });
});

// 6. Protected Admin: PUT /api/v1/sso/config — Create or update OIDC / SAML 2.0 domain SSO configuration
ssoAdminRouter.put("/config", (req, res) => {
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
