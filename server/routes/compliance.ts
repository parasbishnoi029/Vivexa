import express from "express";
import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { PurePostgresStore, AuditLogEntry } from "../services/purePostgresStore";
import { ServerStateStore } from "../services/ServerStateStore";
import { isUserAdmin } from "../utils/rbac";
import { requireAuth } from "../middleware/authMiddleware";
import { encryptConnectorSecret, decryptConnectorSecret } from "../utils/secretVault";
import { isBlockedIpLiteral, validateExternalHttpsUrl } from "./sso";

export const complianceRouter = express.Router();
export const scimRouter = express.Router();
scimRouter.use(express.json({ limit: "1mb", type: ["application/json", "application/scim+json", "application/*+json"] }));

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function scimAuthMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authHeader = String(req.headers.authorization || "").trim();
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";

  if (bearerToken.startsWith("vx_scim_")) {
    const settings = await PurePostgresStore.getComplianceSettings("default_org");
    if (!settings.scim_enabled) {
      return res.status(403).json({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
        detail: "SCIM 2.0 provisioning is currently disabled for this organization.",
        status: "403",
      });
    }
    if (!settings.encrypted_scim_token) {
      return res.status(401).json({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
        detail: "No SCIM 2.0 bearer token is provisioned.",
        status: "401",
      });
    }
    const dec = decryptConnectorSecret<{ token?: string }>(settings.encrypted_scim_token);
    if (!dec?.token || !timingSafeStringEqual(bearerToken, dec.token)) {
      return res.status(401).json({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
        detail: "Invalid SCIM 2.0 bearer token.",
        status: "401",
      });
    }
    (req as any).user = {
      id: "scim_idp_provisioner",
      email: "scim@idp.enterprise",
      role: "Admin",
      isScimProvisioner: true,
    };
    return next();
  }

  // Fallback for authenticated Workspace Admins managing SCIM from UI/API
  return requireAuth(req, res, () => {
    const user = (req as any).user;
    if (!isUserAdmin(user)) {
      return res.status(403).json({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
        detail: "Admin privilege or valid SCIM 2.0 bearer token required.",
        status: "403",
      });
    }
    return next();
  });
}

export function escapeCsvCellSafe(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Neutralize Excel/Sheets CSV formula injection (=, +, -, @, tab, carriage return)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function serializeAuditLogsToCsv(entries: AuditLogEntry[]): string {
  const headers = [
    "id",
    "created_at",
    "user_id",
    "user_email",
    "action",
    "resource_type",
    "resource_id",
    "status",
    "ip_address",
    "metadata",
  ];
  const lines = [headers.join(",")];
  for (const row of entries) {
    lines.push(
      [
        escapeCsvCellSafe(row.id),
        escapeCsvCellSafe(row.created_at),
        escapeCsvCellSafe(row.user_id),
        escapeCsvCellSafe(row.user_email || ""),
        escapeCsvCellSafe(row.action),
        escapeCsvCellSafe(row.resource_type),
        escapeCsvCellSafe(row.resource_id || ""),
        escapeCsvCellSafe(row.status),
        escapeCsvCellSafe(row.ip_address || ""),
        escapeCsvCellSafe(row.metadata || {}),
      ].join(",")
    );
  }
  return lines.join("\n");
}

export async function assertSafeWebhookDestination(rawUrl: string): Promise<string> {
  const check = validateExternalHttpsUrl(rawUrl);
  if (!check.valid || !check.normalized) {
    throw new Error(check.reason || "Webhook URL must be a valid public HTTPS endpoint.");
  }
  const parsed = new URL(check.normalized);
  if (net.isIP(parsed.hostname)) {
    if (isBlockedIpLiteral(parsed.hostname)) {
      throw new Error("Blocked private, loopback, or cloud metadata IP address for webhook destination.");
    }
    return check.normalized;
  }
  const resolved = await dns.lookup(parsed.hostname, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error(`Unable to resolve webhook hostname: ${parsed.hostname}`);
  }
  for (const addr of resolved) {
    if (isBlockedIpLiteral(addr.address)) {
      throw new Error("Webhook hostname resolved to a blocked private, loopback, or metadata IP.");
    }
  }
  return check.normalized;
}

export async function forwardEventToSiemIfEnabled(
  event: AuditLogEntry,
  orgId: string = "default_org"
): Promise<{ forwarded: boolean; status?: number; reason?: string }> {
  const settings = await PurePostgresStore.getComplianceSettings(orgId);
  if (!settings.siem_enabled || !settings.siem_webhook_url) {
    return { forwarded: false, reason: "SIEM forwarding disabled" };
  }
  try {
    const safeUrl = await assertSafeWebhookDestination(settings.siem_webhook_url);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Vivexa-Event-Id": event.id,
      "X-Vivexa-Provider": settings.siem_provider || "generic_https",
    };
    if (settings.encrypted_siem_token) {
      const dec = decryptConnectorSecret<{ token?: string }>(settings.encrypted_siem_token);
      if (dec?.token) {
        if (settings.siem_provider === "datadog") {
          headers["DD-API-KEY"] = dec.token;
        } else if (settings.siem_provider === "splunk") {
          headers["Authorization"] = `Splunk ${dec.token}`;
        } else {
          headers["Authorization"] = `Bearer ${dec.token}`;
        }
      }
    }
    const resp = await fetch(safeUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        source: "vivexa-enterprise",
        event_id: event.id,
        timestamp: event.created_at,
        actor_id: event.user_id,
        actor_email: event.user_email,
        action: event.action,
        resource_type: event.resource_type,
        resource_id: event.resource_id,
        status: event.status,
        metadata: event.metadata,
      }),
      signal: AbortSignal.timeout(5000),
    });
    return { forwarded: resp.ok, status: resp.status };
  } catch (err: any) {
    return { forwarded: false, reason: err?.message || "SIEM webhook dispatch failed" };
  }
}

function requireAdminMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = (req as any).user;
  if (!isUserAdmin(user)) {
    return res.status(403).json({
      success: false,
      error: "Admin or Super Admin privilege required for Enterprise Compliance controls.",
    });
  }
  return next();
}

// 1. GET /api/v1/compliance/audit-logs — Query immutable audit logs (Admin only)
complianceRouter.get("/audit-logs", requireAdminMiddleware, async (req, res) => {
  const limit = Math.min(1000, Math.max(1, parseInt(String(req.query.limit || "100"), 10) || 100));
  const action = typeof req.query.action === "string" && req.query.action.trim() ? req.query.action.trim() : undefined;
  const userId = typeof req.query.userId === "string" && req.query.userId.trim() ? req.query.userId.trim() : undefined;
  const entries = await PurePostgresStore.listAuditLogs({ limit, action, userId });
  return res.json({ success: true, data: { entries, count: entries.length } });
});

// 2. GET /api/v1/compliance/audit-logs/export?format=csv|json — Download immutable audit log export
complianceRouter.get("/audit-logs/export", requireAdminMiddleware, async (req, res) => {
  const user = (req as any).user;
  const format = String(req.query.format || "csv").toLowerCase() === "json" ? "json" : "csv";
  const limit = Math.min(5000, Math.max(1, parseInt(String(req.query.limit || "1000"), 10) || 1000));
  const entries = await PurePostgresStore.listAuditLogs({ limit });

  await PurePostgresStore.appendAuditLog({
    user_id: user.id,
    user_email: user.email,
    action: "COMPLIANCE_AUDIT_EXPORT",
    resource_type: "audit_logs",
    metadata: { format, exported_rows: entries.length },
  });

  if (format === "json") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="vivexa-audit-logs-${Date.now()}.json"`);
    return res.status(200).send(JSON.stringify({ exportedAt: new Date().toISOString(), count: entries.length, entries }, null, 2));
  }

  const csv = serializeAuditLogsToCsv(entries);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="vivexa-audit-logs-${Date.now()}.csv"`);
  return res.status(200).send(csv);
});

// 3. GET /api/v1/compliance/settings — Fetch workspace retention, SIEM, and SCIM status
complianceRouter.get("/settings", requireAdminMiddleware, async (req, res) => {
  const user = (req as any).user;
  const orgId = String(user?.organization_id || "default_org");
  const settings = await PurePostgresStore.getComplianceSettings(orgId);
  return res.json({
    success: true,
    data: {
      organizationId: settings.organization_id,
      retentionDays: settings.retention_days,
      siemWebhookUrl: settings.siem_webhook_url || "",
      siemProvider: settings.siem_provider || "generic_https",
      siemEnabled: settings.siem_enabled,
      hasSiemToken: Boolean(settings.encrypted_siem_token),
      scimEnabled: settings.scim_enabled,
      hasScimToken: Boolean(settings.encrypted_scim_token),
      scimEndpoint: "/api/v1/compliance/scim/v2/Users",
      updatedAt: settings.updated_at,
    },
  });
});

// 4. PUT /api/v1/compliance/settings — Update retention policy, SIEM webhook, and SCIM config
complianceRouter.put("/settings", requireAdminMiddleware, async (req, res) => {
  try {
    const user = (req as any).user;
    const orgId = String(user?.organization_id || "default_org");
    const body = req.body || {};

    let validatedWebhookUrl: string | null | undefined = undefined;
    if (body.siemWebhookUrl !== undefined) {
      const raw = String(body.siemWebhookUrl || "").trim();
      if (raw) {
        const check = validateExternalHttpsUrl(raw);
        if (!check.valid || !check.normalized) {
          return res.status(400).json({
            success: false,
            error: check.reason || "SIEM webhook URL must be a valid public HTTPS endpoint.",
          });
        }
        validatedWebhookUrl = check.normalized;
      } else {
        validatedWebhookUrl = null;
      }
    }

    const allowedProviders = new Set(["datadog", "splunk", "generic_https"]);
    const siemProvider =
      typeof body.siemProvider === "string" && allowedProviders.has(body.siemProvider)
        ? body.siemProvider
        : undefined;

    let encryptedSiemToken: string | undefined = undefined;
    if (typeof body.siemToken === "string" && body.siemToken.trim().length > 0) {
      encryptedSiemToken = encryptConnectorSecret({ token: body.siemToken.trim() });
    }

    let generatedScimToken: string | undefined = undefined;
    let encryptedScimToken: string | undefined = undefined;
    if (body.rotateScimToken === true) {
      generatedScimToken = `vx_scim_${crypto.randomBytes(24).toString("base64url")}`;
      encryptedScimToken = encryptConnectorSecret({ token: generatedScimToken });
    }

    const saved = await PurePostgresStore.upsertComplianceSettings(orgId, {
      ...(body.retentionDays !== undefined ? { retention_days: Number(body.retentionDays) } : {}),
      ...(validatedWebhookUrl !== undefined ? { siem_webhook_url: validatedWebhookUrl } : {}),
      ...(siemProvider ? { siem_provider: siemProvider } : {}),
      ...(body.siemEnabled !== undefined ? { siem_enabled: Boolean(body.siemEnabled) } : {}),
      ...(encryptedSiemToken ? { encrypted_siem_token: encryptedSiemToken } : {}),
      ...(body.scimEnabled !== undefined ? { scim_enabled: Boolean(body.scimEnabled) } : {}),
      ...(encryptedScimToken ? { encrypted_scim_token: encryptedScimToken } : {}),
    });

    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "COMPLIANCE_SETTINGS_UPDATED",
      resource_type: "compliance_settings",
      resource_id: orgId,
      metadata: {
        retentionDays: saved.retention_days,
        siemEnabled: saved.siem_enabled,
        scimEnabled: saved.scim_enabled,
      },
    });

    return res.json({
      success: true,
      data: {
        organizationId: saved.organization_id,
        retentionDays: saved.retention_days,
        siemWebhookUrl: saved.siem_webhook_url || "",
        siemProvider: saved.siem_provider || "generic_https",
        siemEnabled: saved.siem_enabled,
        hasSiemToken: Boolean(saved.encrypted_siem_token),
        scimEnabled: saved.scim_enabled,
        hasScimToken: Boolean(saved.encrypted_scim_token),
        ...(generatedScimToken ? { scimTokenOnce: generatedScimToken } : {}),
        updatedAt: saved.updated_at,
      },
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || "Failed to update compliance settings." });
  }
});

// 5. POST /api/v1/compliance/siem/test — Validate SSRF safety & send test event to SIEM webhook
complianceRouter.post("/siem/test", requireAdminMiddleware, async (req, res) => {
  const user = (req as any).user;
  const orgId = String(user?.organization_id || "default_org");
  const candidateUrl = typeof req.body?.siemWebhookUrl === "string" ? req.body.siemWebhookUrl.trim() : "";

  try {
    if (candidateUrl) {
      await assertSafeWebhookDestination(candidateUrl);
    } else {
      const settings = await PurePostgresStore.getComplianceSettings(orgId);
      if (!settings.siem_webhook_url) {
        return res.status(400).json({ success: false, error: "Configure a SIEM HTTPS webhook URL first." });
      }
      await assertSafeWebhookDestination(settings.siem_webhook_url);
    }
  } catch (err: any) {
    return res.status(403).json({ success: false, error: err?.message || "Blocked SIEM destination." });
  }

  const testEvent = await PurePostgresStore.appendAuditLog({
    user_id: user.id,
    user_email: user.email,
    action: "SIEM_WEBHOOK_TEST",
    resource_type: "compliance_siem",
    resource_id: orgId,
  });

  const result = await forwardEventToSiemIfEnabled(testEvent, orgId);
  return res.json({ success: true, data: result });
});

// 6. POST /api/v1/compliance/retention/enforce — Purge records older than configured retentionDays
complianceRouter.post("/retention/enforce", requireAdminMiddleware, async (req, res) => {
  const user = (req as any).user;
  const orgId = String(user?.organization_id || "default_org");
  const settings = await PurePostgresStore.getComplianceSettings(orgId);
  const purgedAuditLogs = await PurePostgresStore.purgeAuditLogsOlderThan(settings.retention_days);

  await PurePostgresStore.appendAuditLog({
    user_id: user.id,
    user_email: user.email,
    action: "RETENTION_POLICY_ENFORCED",
    resource_type: "compliance_retention",
    resource_id: orgId,
    metadata: { retentionDays: settings.retention_days, purgedAuditLogs },
  });

  return res.json({
    success: true,
    data: {
      retentionDays: settings.retention_days,
      purgedAuditLogs,
      enforcedAt: new Date().toISOString(),
    },
  });
});

// ── SCIM 2.0 User Provisioning (/api/v1/compliance/scim/v2/Users) ────────────
// Mounted on scimRouter BEFORE global requireAuth so Okta / Microsoft Entra can authenticate
// directly via `Authorization: Bearer vx_scim_...` (timing-safe verified) when scim_enabled=true.
scimRouter.use(scimAuthMiddleware);

const ALLOWED_SCIM_ROLES = new Set(["Admin", "Manager", "Data Scientist", "Analyst", "Member", "Viewer", "Guest"]);

function formatScimUser(u: any) {
  const ov = ServerStateStore.getEffectiveUserOverride(u.id, u.email);
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: u.id,
    userName: u.email,
    name: { givenName: u.firstName || "", familyName: u.lastName || "" },
    active: ov?.status !== "suspended",
    emails: [{ value: u.email, primary: true }],
    roles: [{ value: ov?.role || u.role || "Member" }],
  };
}

scimRouter.get("/Users", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  let users = Object.values(ServerStateStore.getLocalUsers() || {}).map(formatScimUser);

  // Support standard Okta/Entra SCIM filter: filter=userName eq "alice@acme.com"
  const rawFilter = typeof req.query.filter === "string" ? req.query.filter.trim() : "";
  const eqMatch = rawFilter.match(/^userName\s+eq\s+"([^"]+)"$/i);
  if (eqMatch) {
    const targetEmail = eqMatch[1].trim().toLowerCase();
    users = users.filter((u) => u.userName.toLowerCase() === targetEmail);
  }

  return res.json({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: users.length,
    startIndex: 1,
    itemsPerPage: users.length,
    Resources: users,
  });
});

scimRouter.get("/Users/:id", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const targetId = String(req.params.id || "").trim();
  const match = Object.values(ServerStateStore.getLocalUsers() || {}).find((u: any) => u?.id === targetId);
  if (!match) {
    return res.status(404).json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      detail: "SCIM user not found.",
      status: "404",
    });
  }
  return res.json(formatScimUser(match));
});

scimRouter.post("/Users", async (req, res) => {
  const actor = (req as any).user;
  const body = req.body || {};
  const email = String(body.userName || body.emails?.[0]?.value || "")
    .trim()
    .toLowerCase();
  if (!email || !email.includes("@")) {
    return res.status(400).json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      detail: "SCIM userName or primary email is required.",
      status: "400",
    });
  }

  const firstName = String(body.name?.givenName || email.split("@")[0]).slice(0, 80);
  const lastName = String(body.name?.familyName || "").slice(0, 80);
  const requestedRole = String(body.roles?.[0]?.value || "Member");
  const role = ALLOWED_SCIM_ROLES.has(requestedRole) ? requestedRole : "Member";
  const active = body.active !== false;

  const existing = ServerStateStore.getLocalUsers()?.[email];
  const userId = existing?.id || `scim-${crypto.randomUUID()}`;
  const record = {
    id: userId,
    email,
    passwordHash: existing?.passwordHash || "",
    passwordSalt: existing?.passwordSalt || "",
    firstName,
    lastName,
    company: existing?.company || "Enterprise Workspace",
    role,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
  ServerStateStore.upsertLocalUser(email, record);
  ServerStateStore.upsertUserOverride(userId, {
    email,
    full_name: `${firstName} ${lastName}`.trim(),
    role,
    status: active ? "active" : "suspended",
  });

  await PurePostgresStore.appendAuditLog({
    user_id: actor.id,
    user_email: actor.email,
    action: "SCIM_USER_PROVISIONED",
    resource_type: "user",
    resource_id: userId,
    metadata: { email, role, active },
  });

  return res.status(201).json(formatScimUser(record));
});

// PUT /Users/:id — Full SCIM 2.0 user replacement (Okta / Entra profile sync)
scimRouter.put("/Users/:id", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const actor = (req as any).user;
  const targetId = String(req.params.id || "").trim();
  const match = Object.values(ServerStateStore.getLocalUsers() || {}).find((u: any) => u?.id === targetId) as any;
  if (!match) {
    return res.status(404).json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      detail: "SCIM user not found.",
      status: "404",
    });
  }

  const body = req.body || {};
  const firstName = String(body.name?.givenName ?? match.firstName ?? "").slice(0, 80);
  const lastName = String(body.name?.familyName ?? match.lastName ?? "").slice(0, 80);
  const requestedRole = String(body.roles?.[0]?.value || match.role || "Member");
  const role = ALLOWED_SCIM_ROLES.has(requestedRole) ? requestedRole : "Member";
  const active = body.active !== false;

  const updated = { ...match, firstName, lastName, role };
  ServerStateStore.upsertLocalUser(match.email, updated);
  ServerStateStore.upsertUserOverride(targetId, {
    email: match.email,
    full_name: `${firstName} ${lastName}`.trim(),
    role,
    status: active ? "active" : "suspended",
  });

  await PurePostgresStore.appendAuditLog({
    user_id: actor.id,
    user_email: actor.email,
    action: "SCIM_USER_REPLACED",
    resource_type: "user",
    resource_id: targetId,
    metadata: { email: match.email, role, active },
  });

  return res.json(formatScimUser(updated));
});

// PATCH /Users/:id — RFC 7644 SCIM PatchOp (required by Okta & Microsoft Entra for deactivation)
scimRouter.patch("/Users/:id", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const actor = (req as any).user;
  const targetId = String(req.params.id || "").trim();
  const match = Object.values(ServerStateStore.getLocalUsers() || {}).find((u: any) => u?.id === targetId) as any;
  if (!match) {
    return res.status(404).json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      detail: "SCIM user not found.",
      status: "404",
    });
  }

  const existingOverride = ServerStateStore.getEffectiveUserOverride(targetId, match.email);
  let active = existingOverride?.status !== "suspended";
  let firstName = String(match.firstName || "");
  let lastName = String(match.lastName || "");
  let role = String(existingOverride?.role || match.role || "Member");

  const ops = Array.isArray(req.body?.Operations) ? req.body.Operations : [];
  for (const op of ops) {
    const path = String(op?.path || "").toLowerCase();
    const val = op?.value;

    if (!path && val && typeof val === "object") {
      if (typeof val.active === "boolean") active = val.active;
      if (typeof val.active === "string") active = val.active.toLowerCase() !== "false";
      if (val.name?.givenName) firstName = String(val.name.givenName).slice(0, 80);
      if (val.name?.familyName) lastName = String(val.name.familyName).slice(0, 80);
      if (Array.isArray(val.roles) && val.roles[0]?.value && ALLOWED_SCIM_ROLES.has(String(val.roles[0].value))) {
        role = String(val.roles[0].value);
      }
    } else if (path === "active") {
      active = typeof val === "boolean" ? val : String(val).toLowerCase() !== "false";
    } else if (path === "name.givenname") {
      firstName = String(val || "").slice(0, 80);
    } else if (path === "name.familyname") {
      lastName = String(val || "").slice(0, 80);
    } else if (path === "roles") {
      const candidate = Array.isArray(val) ? String(val[0]?.value || val[0] || "") : String(val || "");
      if (ALLOWED_SCIM_ROLES.has(candidate)) role = candidate;
    }
  }

  const updated = { ...match, firstName, lastName, role };
  ServerStateStore.upsertLocalUser(match.email, updated);
  ServerStateStore.upsertUserOverride(targetId, {
    email: match.email,
    full_name: `${firstName} ${lastName}`.trim(),
    role,
    status: active ? "active" : "suspended",
  });

  await PurePostgresStore.appendAuditLog({
    user_id: actor.id,
    user_email: actor.email,
    action: active ? "SCIM_USER_PATCHED" : "SCIM_USER_DEACTIVATED",
    resource_type: "user",
    resource_id: targetId,
    metadata: { email: match.email, role, active },
  });

  return res.json(formatScimUser(updated));
});

scimRouter.delete("/Users/:id", async (req, res) => {
  const actor = (req as any).user;
  const targetId = String(req.params.id || "").trim();
  const users = ServerStateStore.getLocalUsers() || {};
  const match = Object.values(users).find((u: any) => u?.id === targetId) as any;
  if (!match) {
    return res.status(404).json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      detail: "SCIM user not found.",
      status: "404",
    });
  }

  ServerStateStore.upsertUserOverride(targetId, {
    email: match.email,
    status: "suspended",
  });

  await PurePostgresStore.appendAuditLog({
    user_id: actor.id,
    user_email: actor.email,
    action: "SCIM_USER_DEPROVISIONED",
    resource_type: "user",
    resource_id: targetId,
    metadata: { email: match.email },
  });

  return res.status(204).send();
});
