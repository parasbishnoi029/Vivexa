import express from "express";
import crypto from "crypto";
import { promisify } from "util";
import { ServerStateStore } from "../services/ServerStateStore";
import { isConfiguredAdminEmail } from "../utils/rbac";
import { resolveRuntimeSecret } from "../utils/runtimeSecrets";
import { isSupabaseEnvConfigured } from "../utils/supabaseClientFactory";
import { logger } from "../utils/logger";

const scryptAsync = promisify(crypto.scrypt);

export interface LocalUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  firstName: string;
  lastName: string;
  company: string;
  role: string;
  createdAt: string;
}

export interface VerifiedLocalUser {
  id: string;
  email: string;
  aud: string;
  created_at: string;
  app_metadata: { provider: string; providers: string[] };
  user_metadata: {
    first_name: string;
    last_name: string;
    full_name: string;
    company: string;
    role: string;
  };
}

function getSessionSigningKey(): string {
  return resolveRuntimeSecret(["SESSION_SECRET", "LOCAL_AUTH_SECRET"], "local session signing");
}
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours

// Account registry backed by persistent ServerStateStore (hashed passwords only — never plaintext)
const localUsersByEmail = new Map<string, LocalUserRecord>(
  Object.entries(ServerStateStore.getLocalUsers() || {})
);
const revokedTokenIds = new Set<string>();

function syncLocalUsersFromStore(): void {
  const persisted = ServerStateStore.getLocalUsers() || {};
  for (const [emailKey, rec] of Object.entries(persisted)) {
    const normalized = emailKey.trim().toLowerCase();
    if (normalized && rec && !localUsersByEmail.has(normalized)) {
      localUsersByEmail.set(normalized, rec as LocalUserRecord);
    }
  }
}

async function findLocalUserByEmail(email: string): Promise<LocalUserRecord | undefined> {
  await ServerStateStore.ensureHydrated();
  syncLocalUsersFromStore();
  return localUsersByEmail.get(email.trim().toLowerCase());
}

function persistLocalUser(record: LocalUserRecord): void {
  localUsersByEmail.set(record.email.toLowerCase(), record);
  ServerStateStore.upsertLocalUser(record.email.toLowerCase(), record);
}

// Cached Supabase reachability probe (avoids slow timeouts on every request)
let cachedSupabaseProbe: { checkedAt: number; configured: boolean; reachable: boolean; host: string | null } | null = null;
const PROBE_CACHE_MS = 60_000;

export async function checkSupabaseReachable(): Promise<{
  configured: boolean;
  reachable: boolean;
  host: string | null;
}> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

  if (!isSupabaseEnvConfigured()) {
    return { configured: false, reachable: false, host: null };
  }

  let host: string | null = null;
  try {
    host = new URL(url).hostname;
  } catch {
    return { configured: false, reachable: false, host: null };
  }

  if (cachedSupabaseProbe && Date.now() - cachedSupabaseProbe.checkedAt < PROBE_CACHE_MS) {
    return {
      configured: cachedSupabaseProbe.configured,
      reachable: cachedSupabaseProbe.reachable,
      host: cachedSupabaseProbe.host,
    };
  }

  let reachable = false;
  try {
    const resp = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/health`, {
      method: "GET",
      headers: { apikey: key },
      signal: AbortSignal.timeout(2500),
    });
    reachable = resp.status < 500;
  } catch {
    reachable = false;
  }

  cachedSupabaseProbe = { checkedAt: Date.now(), configured: true, reachable, host };
  return { configured: true, reachable, host };
}

async function hashPassword(password: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltHex || crypto.randomBytes(16).toString("hex");
  const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
  return { hash: derivedKey.toString("hex"), salt };
}

async function verifyPassword(password: string, storedHash: string, salt: string): Promise<boolean> {
  const { hash } = await hashPassword(password, salt);
  const hashBuf = Buffer.from(hash, "hex");
  const storedBuf = Buffer.from(storedHash, "hex");
  if (hashBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(hashBuf, storedBuf);
}

function toPublicUser(record: LocalUserRecord): VerifiedLocalUser {
  const fullName = `${record.firstName} ${record.lastName}`.trim() || record.email.split("@")[0];
  return {
    id: record.id,
    email: record.email,
    aud: "authenticated",
    created_at: record.createdAt,
    app_metadata: {
      provider: "local",
      providers: ["local"],
    },
    user_metadata: {
      first_name: record.firstName,
      last_name: record.lastName,
      full_name: fullName,
      company: record.company,
      role: record.role,
    },
  };
}

function signSessionToken(record: LocalUserRecord): { token: string; expiresAt: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = nowSec + SESSION_TTL_SECONDS;
  const payload = {
    jti: crypto.randomUUID(),
    sub: record.id,
    email: record.email,
    firstName: record.firstName,
    lastName: record.lastName,
    company: record.company,
    role: record.role,
    createdAt: record.createdAt,
    iat: nowSec,
    exp: expiresAt,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSessionSigningKey())
    .update(encodedPayload)
    .digest("base64url");
  return {
    token: `vx_sess_${encodedPayload}.${signature}`,
    expiresAt,
  };
}

export async function issueEnterpriseSsoSession(params: {
  email: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  provider?: "oidc" | "saml";
  mappedRole?: string;
}) {
  const emailRaw = String(params.email || "").trim().toLowerCase();
  if (!emailRaw || !emailRaw.includes("@")) {
    throw new Error("SSO assertion did not include a valid email address.");
  }

  let record = await findLocalUserByEmail(emailRaw);
  const existingOverride = ServerStateStore.getEffectiveUserOverride(record?.id, emailRaw);
  const defaultName = emailRaw.split("@")[0];
  const resolvedRole =
    (isConfiguredAdminEmail(emailRaw) ? "Super Admin" : undefined) ||
    params.mappedRole ||
    existingOverride?.role ||
    "Member";

  if (!record) {
    record = {
      id: `sso-${crypto.randomUUID()}`,
      email: emailRaw,
      passwordHash: "",
      passwordSalt: "",
      firstName: (params.firstName || defaultName).slice(0, 80),
      lastName: (params.lastName || "").slice(0, 80),
      company: (params.company || `${defaultName}'s Enterprise Workspace`).slice(0, 120),
      role: resolvedRole,
      createdAt: new Date().toISOString(),
    };
    persistLocalUser(record);
  } else if (resolvedRole && resolvedRole !== record.role && (params.mappedRole || existingOverride?.role)) {
    record = { ...record, role: resolvedRole };
    persistLocalUser(record);
  }

  const { token, expiresAt } = signSessionToken(record);
  const publicUser = toPublicUser(record);
  if (params.provider) {
    publicUser.app_metadata = {
      provider: `sso_${params.provider}`,
      providers: [`sso_${params.provider}`],
    };
  }

  return {
    user: publicUser,
    session: {
      access_token: token,
      token_type: "bearer",
      expires_in: SESSION_TTL_SECONDS,
      expires_at: expiresAt,
      user: publicUser,
    },
  };
}

export function verifyLocalSessionToken(token: string): VerifiedLocalUser | null {
  if (!token || !token.startsWith("vx_sess_")) return null;
  const raw = token.slice("vx_sess_".length);
  const parts = raw.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, receivedSig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSigningKey())
    .update(encodedPayload)
    .digest("base64url");

  const sigBuf = Buffer.from(receivedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec) return null;
    if (payload.jti && revokedTokenIds.has(payload.jti)) return null;

    syncLocalUsersFromStore();
    const existing = localUsersByEmail.get(String(payload.email || "").toLowerCase());
    if (existing) {
      return toPublicUser(existing);
    }

    return toPublicUser({
      id: String(payload.sub),
      email: String(payload.email),
      passwordHash: "",
      passwordSalt: "",
      firstName: String(payload.firstName || ""),
      lastName: String(payload.lastName || ""),
      company: String(payload.company || "Vivexa Workspace"),
      role: String(payload.role || "Member"),
      createdAt: String(payload.createdAt || new Date().toISOString()),
    });
  } catch {
    return null;
  }
}

function revokeSessionToken(token: string): void {
  if (!token || !token.startsWith("vx_sess_")) return;
  const raw = token.slice("vx_sess_".length);
  const [encodedPayload] = raw.split(".");
  if (!encodedPayload) return;
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (payload.jti) revokedTokenIds.add(String(payload.jti));
  } catch {
    // ignore malformed tokens
  }
}

export const localAuthRouter = express.Router();

const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

// GET /api/v1/auth/status — Check whether external Supabase Auth is reachable
localAuthRouter.get("/status", async (_req, res) => {
  const probe = await checkSupabaseReachable();
  res.json({
    success: true,
    data: {
      supabaseConfigured: probe.configured,
      supabaseReachable: probe.reachable,
      localAuthEnabled: true,
    },
    error: null,
  });
});

// POST /api/v1/auth/register — Create local server-verified account with scrypt password hash
localAuthRouter.post("/register", async (req, res) => {
  try {
    const emailRaw = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const firstName = typeof req.body?.firstName === "string" ? req.body.firstName.trim() : "";
    const lastName = typeof req.body?.lastName === "string" ? req.body.lastName.trim() : "";
    const company = typeof req.body?.company === "string" ? req.body.company.trim() : "";

    if (!isValidEmail(emailRaw)) {
      return res.status(400).json({ success: false, data: null, error: "Please enter a valid email address." });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, data: null, error: "Password must be at least 6 characters long." });
    }

    const existingUser = await findLocalUserByEmail(emailRaw);
    if (existingUser) {
      return res.status(409).json({
        success: false,
        data: null,
        code: "ACCOUNT_EXISTS",
        error: "An account with this email already exists. Please sign in instead.",
      });
    }

    const { hash, salt } = await hashPassword(password);
    const defaultName = emailRaw.split("@")[0];
    const existingOverride = ServerStateStore.getUserOverrideByEmail(emailRaw);
    const assignedRole =
      existingOverride?.role ||
      (isConfiguredAdminEmail(emailRaw) ? "Super Admin" : "Member");
    const record: LocalUserRecord = {
      id: `local-${crypto.randomUUID()}`,
      email: emailRaw,
      passwordHash: hash,
      passwordSalt: salt,
      firstName: firstName || defaultName,
      lastName,
      company: company || `${firstName || defaultName}'s Workspace`,
      role: assignedRole,
      createdAt: new Date().toISOString(),
    };

    persistLocalUser(record);
    const { token, expiresAt } = signSessionToken(record);
    const publicUser = toPublicUser(record);

    return res.status(201).json({
      success: true,
      data: {
        user: publicUser,
        session: {
          access_token: token,
          token_type: "bearer",
          expires_in: SESSION_TTL_SECONDS,
          expires_at: expiresAt,
          user: publicUser,
        },
      },
      error: null,
    });
  } catch (err: any) {
    logger.error({ err }, "Local auth register error");
    return res.status(500).json({ success: false, data: null, error: "Registration failed. Please try again." });
  }
});

// POST /api/v1/auth/login — Verify password with scrypt and issue signed bearer token
localAuthRouter.post("/login", async (req, res) => {
  try {
    const emailRaw = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!isValidEmail(emailRaw) || !password) {
      return res.status(400).json({ success: false, data: null, error: "Email and password are required." });
    }

    const record = await findLocalUserByEmail(emailRaw);
    if (!record) {
      return res.status(404).json({
        success: false,
        data: null,
        code: "ACCOUNT_NOT_FOUND",
        error: "No local account found for this email. Register your workspace account or continue below.",
      });
    }

    if (!record.passwordHash || !record.passwordSalt) {
      return res.status(401).json({
        success: false,
        data: null,
        code: "SSO_ACCOUNT_ONLY",
        error: "This account uses Enterprise SSO. Please sign in with your corporate SSO provider.",
      });
    }

    const valid = await verifyPassword(password, record.passwordHash, record.passwordSalt);
    if (!valid) {
      return res.status(401).json({
        success: false,
        data: null,
        code: "INVALID_CREDENTIALS",
        error: "Invalid email or password.",
      });
    }

    const { token, expiresAt } = signSessionToken(record);
    const publicUser = toPublicUser(record);

    return res.json({
      success: true,
      data: {
        user: publicUser,
        session: {
          access_token: token,
          token_type: "bearer",
          expires_in: SESSION_TTL_SECONDS,
          expires_at: expiresAt,
          user: publicUser,
        },
      },
      error: null,
    });
  } catch (err: any) {
    logger.error({ err }, "Local auth login error");
    return res.status(500).json({ success: false, data: null, error: "Sign in failed. Please try again." });
  }
});

// POST /api/v1/auth/logout — Revoke active bearer session token
localAuthRouter.post("/logout", (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    revokeSessionToken(authHeader.slice(7));
  }
  return res.json({ success: true, data: { loggedOut: true }, error: null });
});

// GET /api/v1/auth/me — Validate bearer session token
localAuthRouter.get("/me", (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const user = verifyLocalSessionToken(token);
  if (!user) {
    return res.status(401).json({ success: false, data: null, error: "Unauthorized" });
  }
  return res.json({ success: true, data: { user }, error: null });
});

// POST /api/v1/auth/change-password — Update password for active local account
localAuthRouter.post("/change-password", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const verifiedUser = verifyLocalSessionToken(token);
    if (!verifiedUser) {
      return res.status(401).json({ success: false, data: null, error: "Unauthorized" });
    }

    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, data: null, error: "New password must be at least 8 characters." });
    }

    const record = await findLocalUserByEmail(verifiedUser.email);
    if (!record) {
      return res.status(404).json({ success: false, data: null, error: "Local account not found." });
    }

    if (record.passwordHash) {
      if (!currentPassword) {
        return res.status(400).json({ success: false, data: null, error: "Current password is required." });
      }
      const valid = await verifyPassword(currentPassword, record.passwordHash, record.passwordSalt);
      if (!valid) {
        return res.status(401).json({ success: false, data: null, error: "Current password is incorrect." });
      }
    }

    const { hash, salt } = await hashPassword(newPassword);
    record.passwordHash = hash;
    record.passwordSalt = salt;
    persistLocalUser(record);

    return res.json({ success: true, data: { updated: true }, error: null });
  } catch (err: any) {
    logger.error({ err }, "Local auth change password error");
    return res.status(500).json({ success: false, data: null, error: "Failed to update password." });
  }
});
