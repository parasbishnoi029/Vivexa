import express from "express";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { verifyLocalSessionToken } from "../routes/localAuth";
import { ServerStateStore } from "../services/ServerStateStore";
import { isUserAdmin } from "../utils/rbac";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseAnonKey =
  process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || supabaseAnonKey;
const safeSupabaseUrl = supabaseUrl || "https://placeholder.supabase.co";

export const serverSupabase = createClient(safeSupabaseUrl, supabaseKey || "placeholder", {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const serverSupabaseAuth =
  supabaseAnonKey && supabaseAnonKey !== supabaseKey
    ? createClient(safeSupabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : serverSupabase;

export const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

const PUBLIC_AUTH_PATHS = new Set([
  "/auth/status",
  "/auth/register",
  "/auth/login",
  "/auth/logout",
  "/auth/forgot-password",
  "/auth/welcome",
  "/auth/send-verification",
  "/auth/verify-recovery",
]);

export const requireAuth = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const reqPath = req.path;
  if (
    reqPath.startsWith("/organization/invitations/validate") ||
    reqPath.startsWith("/organization/invitations/public-info") ||
    reqPath.includes("/invitations/validate") ||
    reqPath.includes("/invitations/public-info") ||
    PUBLIC_AUTH_PATHS.has(reqPath) ||
    reqPath === "/health" ||
    reqPath === "/book-demo"
  ) {
    return next();
  }

  const authHeader = req.headers.authorization;
  const apiKeyHeader = req.headers["x-api-key"] as string;

  let token: string | null = null;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1];
  } else if (apiKeyHeader) {
    token = apiKeyHeader;
  }

  if (!token) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized: Missing Authorization or X-API-Key header" }));
  }

  // 1. API Key Authentication (vx_live_... or vx_test_...)
  if (token.startsWith("vx_live_") || token.startsWith("vx_test_")) {
    const keyHash = crypto.createHash("sha256").update(token).digest("hex");
    const { data: keyData, error: keyErr } = await serverSupabase
      .from("api_keys")
      .select("*, users(*)")
      .eq("key_hash", keyHash)
      .eq("status", "active")
      .maybeSingle();

    if (keyErr || !keyData) {
      const localKey = await ServerStateStore.findActiveApiKeyByHashAsync(keyHash);
      if (!localKey) {
        return res.status(401).json(successResponse(null, { error: "Unauthorized: Invalid or revoked API key" }));
      }
      (req as any).user = { id: localKey.user_id, email: "api.user@vivexa.ai" };
      (req as any).apiKey = localKey;
      return next();
    }

    if (keyData.expires_at && new Date(keyData.expires_at) < new Date()) {
      return res.status(401).json(successResponse(null, { error: "Unauthorized: API key expired" }));
    }

    serverSupabase.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", keyData.id).then();

    (req as any).user = { id: keyData.user_id, email: keyData.users?.email || "api.user@vivexa.ai" };
    (req as any).apiKey = keyData;
    return next();
  }

  // 2. Local Server Signed Session Token (vx_sess_...)
  if (token.startsWith("vx_sess_")) {
    const verifiedLocalUser = verifyLocalSessionToken(token);
    if (!verifiedLocalUser) {
      return res.status(401).json(successResponse(null, { error: "Unauthorized: Invalid or expired session token" }));
    }
    (req as any).user = verifiedLocalUser;
    return next();
  }

  // 3. Explicit Local Dev Demo Token (Strictly gated behind ALLOW_DEV_DEMO_AUTH=true and never allowed in production)
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_DEV_DEMO_AUTH === "true" &&
    token === "demo-token-12345"
  ) {
    (req as any).user = {
      id: "demo-user-id-12345",
      email: "enterprise.demo@vivexa.ai",
      user_metadata: { first_name: "Enterprise", last_name: "Admin", company: "Vivexa Workspace", role: "Owner" },
    };
    return next();
  }

  // 4. Supabase JWT Authentication
  try {
    let authResult = await serverSupabase.auth.getUser(token);
    if ((authResult.error || !authResult.data?.user) && serverSupabaseAuth !== serverSupabase) {
      authResult = await serverSupabaseAuth.auth.getUser(token);
    }
    const {
      data: { user },
      error,
    } = authResult;
    if (error || !user) {
      return res.status(401).json(successResponse(null, { error: "Unauthorized: Invalid authentication session" }));
    }
    (req as any).user = user;
    next();
  } catch {
    return res.status(401).json(successResponse(null, { error: "Unauthorized: Authentication service unavailable" }));
  }
};

export const requireAdmin = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized: Sign in required" }));
  }

  await ServerStateStore.getEffectiveUserOverrideAsync(user.id, user.email).catch(() => null);
  if (isUserAdmin(user)) {
    return next();
  }

  if (supabaseUrl && supabaseKey) {
    try {
      const [{ data: profileByUserId }, { data: profileById }] = await Promise.all([
        serverSupabase.from("profiles").select("role").eq("user_id", user.id).maybeSingle(),
        serverSupabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
      ]);
      const profileRole = profileByUserId?.role || profileById?.role;
      if (profileRole && isUserAdmin({ ...user, role: profileRole })) {
        return next();
      }
    } catch {
      // fallback to denial
    }
  }

  return res.status(403).json(successResponse(null, { error: "Forbidden: Admin role required" }));
};
