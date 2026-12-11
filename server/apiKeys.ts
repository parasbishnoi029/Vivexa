import express from "express";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { ServerStateStore } from "./services/ServerStateStore";
import { SERVER_PLAN_LIMITS, resolveUserPlanTierAsync, getUserUsage } from "./limits";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder");

export const apiKeysRouter = express.Router();

const successResponse = (data: any, meta?: any) => {
  return { success: true, data, meta: meta || null, error: null };
};

// Helper: Generate Cryptographically Secure API Key & Hash
export function generateSecureKey(environment: "production" | "development" | "test" = "production") {
  const envPrefix = environment === "test" ? "vx_test_" : "vx_live_";
  const randomBytes = crypto.randomBytes(24).toString("hex");
  const plaintextKey = `${envPrefix}${randomBytes}`;
  const keyPrefix = `${envPrefix}${randomBytes.substring(0, 8)}...`;
  const keyHash = crypto.createHash("sha256").update(plaintextKey).digest("hex");

  return { plaintextKey, keyPrefix, keyHash };
}

function normalizeEnv(env: unknown): "production" | "development" | "test" {
  if (env === "development" || env === "test" || env === "production") return env;
  return "production";
}

// 1. GET /api/v1/keys - List all keys for authenticated user
apiKeysRouter.get("/", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));

    const localKeys = await ServerStateStore.getApiKeysAsync(user.id);
    const { data, error } = await supabase
      .from("api_keys")
      .select("id, name, prefix, environment, status, is_active, created_at, last_used_at, expires_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      return res.json(successResponse(localKeys));
    }

    const byId = new Map<string, any>();
    for (const k of data || []) byId.set(k.id, k);
    for (const k of localKeys) {
      if (!byId.has(k.id)) byId.set(k.id, k);
    }

    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
    return res.json(successResponse(merged));
  } catch (err: any) {
    const user = (req as any).user;
    return res.json(successResponse(user ? await ServerStateStore.getApiKeysAsync(user.id) : []));
  }
});

// 2. POST /api/v1/keys - Generate a new API key
apiKeysRouter.post("/", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));

    const rawName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const name = rawName.slice(0, 80) || "Production Key";
    const environment = normalizeEnv(req.body?.environment);
    const expiresInDays = req.body?.expires_in_days;

    const { plaintextKey, keyPrefix, keyHash } = generateSecureKey(environment);

    let expiresAt: string | null = null;
    if (typeof expiresInDays === "number" && Number.isFinite(expiresInDays) && expiresInDays > 0 && expiresInDays <= 3650) {
      const expDate = new Date();
      expDate.setDate(expDate.getDate() + Math.floor(expiresInDays));
      expiresAt = expDate.toISOString();
    }

    const { data, error } = await supabase
      .from("api_keys")
      .insert({
        user_id: user.id,
        name,
        prefix: keyPrefix,
        key_hash: keyHash,
        environment,
        status: "active",
        is_active: true,
        expires_at: expiresAt,
      })
      .select("id, name, prefix, environment, status, is_active, created_at, last_used_at, expires_at")
      .single();

    if (!error && data) {
      return res.status(201).json(
        successResponse({
          ...data,
          plaintext_key: plaintextKey,
        })
      );
    }

    // Fallback to server-side hashed key store when Supabase table isn't writable
    const stored = ServerStateStore.addApiKey({
      id: `key-${crypto.randomUUID()}`,
      user_id: user.id,
      name,
      prefix: keyPrefix,
      key_hash: keyHash,
      environment,
      status: "active",
      is_active: true,
      created_at: new Date().toISOString(),
      last_used_at: null,
      expires_at: expiresAt,
    });

    return res.status(201).json(
      successResponse({
        ...stored,
        plaintext_key: plaintextKey,
      })
    );
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 3. PATCH /api/v1/keys/:id - Rename or update status of key
apiKeysRouter.patch("/:id", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;
    const rawName = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : undefined;
    const rawStatus = req.body?.status === "active" || req.body?.status === "revoked" ? req.body.status : undefined;

    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));
    if (!rawName && !rawStatus) {
      return res.status(400).json(successResponse(null, { error: "Provide a valid name or status to update." }));
    }

    const updates: any = {};
    if (rawName) updates.name = rawName;
    if (rawStatus) {
      updates.status = rawStatus;
      updates.is_active = rawStatus === "active";
    }

    const { data, error } = await supabase
      .from("api_keys")
      .update(updates)
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id, name, prefix, environment, status, is_active, created_at, last_used_at, expires_at")
      .single();

    if (!error && data) {
      return res.json(successResponse(data));
    }

    const localUpdated = ServerStateStore.updateApiKey(user.id, id, { name: rawName, status: rawStatus });
    if (localUpdated) {
      return res.json(successResponse(localUpdated));
    }

    return res.status(404).json(successResponse(null, { error: error?.message || "API Key not found" }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 4. POST /api/v1/keys/:id/revoke - Revoke key
apiKeysRouter.post("/:id/revoke", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;

    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));

    const { data, error } = await supabase
      .from("api_keys")
      .update({ status: "revoked", is_active: false })
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id, name, prefix, status")
      .single();

    const localRevoked = ServerStateStore.revokeApiKey(user.id, id);

    if (!error && data) {
      return res.json(successResponse(data));
    }
    if (localRevoked) {
      const updated = await ServerStateStore.getApiKeyByIdAsync(user.id, id);
      return res.json(successResponse(updated || { id, status: "revoked" }));
    }

    return res.status(404).json(successResponse(null, { error: error?.message || "API Key not found" }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 5. POST /api/v1/keys/:id/regenerate - Revoke old key and generate new key with same config
apiKeysRouter.post("/:id/regenerate", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;

    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));

    let oldKey: any = null;
    const { data: dbKey } = await supabase
      .from("api_keys")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (dbKey) {
      oldKey = dbKey;
      await supabase.from("api_keys").update({ status: "revoked", is_active: false }).eq("id", id).eq("user_id", user.id);
    } else {
      oldKey = await ServerStateStore.getApiKeyByIdAsync(user.id, id);
      if (oldKey) {
        ServerStateStore.revokeApiKey(user.id, id);
      }
    }

    if (!oldKey) {
      return res.status(404).json(successResponse(null, { error: "API Key not found" }));
    }

    const env = normalizeEnv(oldKey.environment);
    const { plaintextKey, keyPrefix, keyHash } = generateSecureKey(env);

    const { data: newKey, error: createErr } = await supabase
      .from("api_keys")
      .insert({
        user_id: user.id,
        name: oldKey.name,
        prefix: keyPrefix,
        key_hash: keyHash,
        environment: env,
        status: "active",
        is_active: true,
        expires_at: oldKey.expires_at || null,
      })
      .select("id, name, prefix, environment, status, is_active, created_at, expires_at")
      .single();

    if (!createErr && newKey) {
      return res.status(201).json(
        successResponse({
          ...newKey,
          plaintext_key: plaintextKey,
        })
      );
    }

    const stored = ServerStateStore.addApiKey({
      id: `key-${crypto.randomUUID()}`,
      user_id: user.id,
      name: oldKey.name,
      prefix: keyPrefix,
      key_hash: keyHash,
      environment: env,
      status: "active",
      is_active: true,
      created_at: new Date().toISOString(),
      last_used_at: null,
      expires_at: oldKey.expires_at || null,
    });

    return res.status(201).json(
      successResponse({
        ...stored,
        plaintext_key: plaintextKey,
      })
    );
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 6. DELETE /api/v1/keys/:id - Delete key permanently
apiKeysRouter.delete("/:id", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;

    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));

    const { error } = await supabase
      .from("api_keys")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    const localDeleted = ServerStateStore.deleteApiKey(user.id, id);

    if (error && !localDeleted) {
      return res.status(400).json(successResponse(null, { error: error.message }));
    }

    return res.json(successResponse({ id, deleted: true }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 7. GET /api/v1/keys/developer/stats - Real developer platform usage statistics
apiKeysRouter.get("/developer/stats", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(successResponse(null, { error: "Unauthorized" }));

    const tier = await resolveUserPlanTierAsync(user);
    const limits = SERVER_PLAN_LIMITS[tier];
    const usedAiCalls = getUserUsage(user.id);

    const localKeys = (await ServerStateStore.getApiKeysAsync(user.id)).filter((k) => k.status === "active");
    let dbKeys: any[] = [];
    try {
      const { data } = await supabase
        .from("api_keys")
        .select("id, last_used_at")
        .eq("user_id", user.id)
        .eq("status", "active");
      dbKeys = data || [];
    } catch {
      dbKeys = [];
    }

    const combinedKeys = [...dbKeys, ...localKeys];
    const dates = combinedKeys.map((k) => k.last_used_at).filter(Boolean) as string[];
    const lastUsed = dates.length > 0 ? dates.sort().reverse()[0] : null;

    // Count real audit_log events for this user today & this month
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    let requestsToday = usedAiCalls;
    let requestsThisMonth = usedAiCalls;
    try {
      const [dayRes, monthRes] = await Promise.all([
        supabase
          .from("audit_logs")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .gte("created_at", startOfDay),
        supabase
          .from("audit_logs")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .gte("created_at", startOfMonth),
      ]);
      if (typeof dayRes.count === "number") requestsToday = Math.max(dayRes.count, usedAiCalls);
      if (typeof monthRes.count === "number") requestsThisMonth = Math.max(monthRes.count, usedAiCalls);
    } catch {
      // Keep accurate in-memory usage counter
    }

    const quotaLimit = limits.aiCallsLimit;
    const stats = {
      requests_today: requestsToday,
      requests_this_month: requestsThisMonth,
      active_keys: combinedKeys.length,
      rate_limit_per_min: limits.rateLimitPerMin,
      quota_remaining: Math.max(0, quotaLimit - requestsThisMonth),
      quota_limit: quotaLimit,
      last_used_at: lastUsed,
      api_version: "v1.0.0",
      environment: process.env.NODE_ENV || "development",
    };

    return res.json(successResponse(stats));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});
