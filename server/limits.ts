import express from "express";
import { isUserAdmin } from "./utils/rbac";
import { ServerStateStore } from "./services/ServerStateStore";
import { distributedRateLimiter } from "./services/distributedRateLimiter";
import { createConfiguredSupabaseClient } from "./utils/supabaseClientFactory";
import { logger } from "./utils/logger";
import { PurePostgresStore, shouldUsePurePostgresMode } from "./services/purePostgresStore";

const supabase = createConfiguredSupabaseClient({ preferServiceRole: true });

export type PlanTier = "free" | "student" | "pro" | "enterprise";

export interface ServerPlanLimits {
  name: string;
  aiCallsLimit: number;
  maxDatasets: number;
  maxFileSizeMB: number;
  maxProjects: number;
  maxWorkspaces: number;
  maxSeats: number;
  rateLimitPerMin: number;
}

export const SERVER_PLAN_LIMITS: Record<PlanTier, ServerPlanLimits> = {
  free: {
    name: "Starter / Free",
    aiCallsLimit: 250,
    maxDatasets: 5,
    maxFileSizeMB: 50,
    maxProjects: 3,
    maxWorkspaces: 1,
    maxSeats: 3,
    rateLimitPerMin: 30,
  },
  student: {
    name: "Academic / Student",
    aiCallsLimit: 1250,
    maxDatasets: 15,
    maxFileSizeMB: 100,
    maxProjects: 10,
    maxWorkspaces: 2,
    maxSeats: 5,
    rateLimitPerMin: 60,
  },
  pro: {
    name: "Professional",
    aiCallsLimit: 12500,
    maxDatasets: 50,
    maxFileSizeMB: 500,
    maxProjects: 25,
    maxWorkspaces: 5,
    maxSeats: 15,
    rateLimitPerMin: 180,
  },
  enterprise: {
    name: "Enterprise Global",
    aiCallsLimit: 125000,
    maxDatasets: 500,
    maxFileSizeMB: 2048,
    maxProjects: 250,
    maxWorkspaces: 50,
    maxSeats: 100,
    rateLimitPerMin: 600,
  },
};

const ONE_MINUTE_MS = 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// In-memory sync mirror for callers that read synchronous usage metrics
const userAiUsageMirror = new Map<string, { count: number; lastReset: number }>();

export interface WorkspaceTokenConfig {
  workspaceId: string;
  usedTokensToday: number;
  dailyTokenCap: number;
  queryTimeoutMs: number;
  lastReset: number;
}

const workspaceTokenMirror = new Map<string, WorkspaceTokenConfig>();

function getTierTokenCaps(tier: PlanTier): { dailyTokens: number; timeoutMs: number } {
  const caps: Record<PlanTier, { dailyTokens: number; timeoutMs: number }> = {
    free: { dailyTokens: 100000, timeoutMs: 30000 },
    student: { dailyTokens: 500000, timeoutMs: 45000 },
    pro: { dailyTokens: 2000000, timeoutMs: 60000 },
    enterprise: { dailyTokens: 20000000, timeoutMs: 180000 },
  };
  return caps[tier] || caps.free;
}

export function getWorkspaceTokenConfig(
  workspaceId: string = "default-workspace",
  tier: PlanTier = "free"
): WorkspaceTokenConfig {
  const config = getTierTokenCaps(tier);
  const now = Date.now();
  let record = workspaceTokenMirror.get(workspaceId);
  if (!record || now - record.lastReset > ONE_DAY_MS) {
    record = {
      workspaceId,
      usedTokensToday: 0,
      dailyTokenCap: config.dailyTokens,
      queryTimeoutMs: config.timeoutMs,
      lastReset: now,
    };
    workspaceTokenMirror.set(workspaceId, record);
  }
  return record;
}

export function consumeWorkspaceTokens(
  workspaceId: string,
  tokens: number = 250,
  tier: PlanTier = "free"
): { allowed: boolean; remaining: number; config: WorkspaceTokenConfig } {
  const record = getWorkspaceTokenConfig(workspaceId, tier);
  if (record.usedTokensToday + tokens > record.dailyTokenCap) {
    const remaining = Math.max(0, record.dailyTokenCap - record.usedTokensToday);
    return { allowed: false, remaining, config: record };
  }
  record.usedTokensToday += tokens;
  const remaining = Math.max(0, record.dailyTokenCap - record.usedTokensToday);
  return { allowed: true, remaining, config: record };
}

// Workspace Rate Limiter & Token Budgeting Middleware (Redis-backed across replicas)
export async function enforceWorkspaceTokenBudgetMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const workspaceId = (req.headers["x-workspace-id"] as string) || req.body?.workspaceId || "default-workspace";
  const user = (req as any).user;
  const tier = await resolveUserPlanTierAsync(user);
  const caps = getTierTokenCaps(tier);

  const check = await distributedRateLimiter.consumeWindow(
    "ws_tokens",
    workspaceId,
    150,
    ONE_DAY_MS,
    caps.dailyTokens
  );

  // Sync mirror
  workspaceTokenMirror.set(workspaceId, {
    workspaceId,
    usedTokensToday: check.count,
    dailyTokenCap: caps.dailyTokens,
    queryTimeoutMs: caps.timeoutMs,
    lastReset: Date.now(),
  });

  res.setHeader("X-Workspace-Token-Remaining", String(check.remaining));
  res.setHeader("X-Workspace-Query-Timeout-Ms", String(caps.timeoutMs));
  res.setHeader("X-RateLimit-Backend", check.backend);
  (req as any).workspaceTimeoutMs = caps.timeoutMs;

  if (!check.allowed) {
    logger.warn(
      { workspaceId, dailyTokenCap: caps.dailyTokens },
      "Workspace daily AI token cap exceeded"
    );
    return res.status(429).json({
      success: false,
      error: "WORKSPACE_TOKEN_CAP_EXCEEDED",
      code: "TOKEN_BUDGET_EXHAUSTED",
      workspaceId,
      dailyTokenCap: caps.dailyTokens,
      message: `Workspace '${workspaceId}' has exhausted its daily token budget of ${caps.dailyTokens.toLocaleString()} AI tokens. Upgrade workspace plan tier or wait for reset.`,
    });
  }

  next();
}

export function resolveUserPlanTier(user: any): PlanTier {
  if (!user) return "free";
  const billingSub = user.id ? ServerStateStore.getBillingSubscription(user.id) : null;
  const override = ServerStateStore.getEffectiveUserOverride(user.id, user.email);
  const stored = user.id ? ServerStateStore.getUserSettings(user.id) : null;
  const activeSubPlan = billingSub && billingSub.status === "active" ? billingSub.plan : null;
  const plan = String(
    override?.plan ||
      activeSubPlan ||
      stored?.plan ||
      user.app_metadata?.plan ||
      user.user_metadata?.plan ||
      user.plan ||
      "free"
  ).toLowerCase();
  if (plan.includes("enterprise")) return "enterprise";
  if (plan.includes("pro") || plan.includes("team")) return "pro";
  if (plan.includes("student") || plan.includes("academic")) return "student";
  return "free";
}

export async function resolveUserPlanTierAsync(user: any): Promise<PlanTier> {
  if (!user) return "free";
  const [billingSub, override, stored] = await Promise.all([
    user.id ? ServerStateStore.getBillingSubscriptionAsync(user.id) : Promise.resolve(null),
    ServerStateStore.getEffectiveUserOverrideAsync(user.id, user.email),
    user.id ? ServerStateStore.getUserSettingsAsync(user.id) : Promise.resolve(null),
  ]);
  const activeSubPlan = billingSub && billingSub.status === "active" ? billingSub.plan : null;
  const plan = String(
    override?.plan ||
      activeSubPlan ||
      stored?.plan ||
      user.app_metadata?.plan ||
      user.user_metadata?.plan ||
      user.plan ||
      "free"
  ).toLowerCase();
  if (plan.includes("enterprise")) return "enterprise";
  if (plan.includes("pro") || plan.includes("team")) return "pro";
  if (plan.includes("student") || plan.includes("academic")) return "student";
  return "free";
}

export function getUserUsage(userId: string): number {
  const current = userAiUsageMirror.get(userId);
  if (!current) return 0;
  const now = Date.now();
  if (now - current.lastReset > THIRTY_DAYS_MS) {
    userAiUsageMirror.set(userId, { count: 0, lastReset: now });
    return 0;
  }
  return current.count;
}

export function incrementUserUsage(userId: string, count: number = 1): number {
  const current = getUserUsage(userId);
  const newCount = current + count;
  const existing = userAiUsageMirror.get(userId);
  userAiUsageMirror.set(userId, {
    count: newCount,
    lastReset: existing?.lastReset || Date.now(),
  });
  return newCount;
}

export function resetUserUsage(userId: string): void {
  userAiUsageMirror.set(userId, { count: 0, lastReset: Date.now() });
  distributedRateLimiter.resetCounter("ai_quota", userId).catch((err) => {
    logger.warn({ err: err?.message || err, userId }, "limits_ai_quota_reset_failed");
  });
}

// 1. Sliding Window Rate Limiter Middleware (Redis-backed across replicas)
export async function rateLimiterMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "127.0.0.1";
  const user = (req as any).user;
  const key = user?.id || clientIp;
  const tier = await resolveUserPlanTierAsync(user);
  const limits = SERVER_PLAN_LIMITS[tier];

  const check = await distributedRateLimiter.consumeWindow(
    "api_rpm",
    key,
    1,
    ONE_MINUTE_MS,
    limits.rateLimitPerMin
  );

  res.setHeader("X-RateLimit-Limit", String(limits.rateLimitPerMin));
  res.setHeader("X-RateLimit-Remaining", String(check.remaining));
  res.setHeader("X-RateLimit-Backend", check.backend);

  if (!check.allowed) {
    logger.warn(
      { key, count: check.count, limit: limits.rateLimitPerMin },
      "Plan tier rate limit exceeded"
    );
    return res.status(429).json({
      success: false,
      error: "RATE_LIMIT_EXCEEDED",
      message: `Rate limit of ${limits.rateLimitPerMin} requests/min exceeded for your plan tier (${limits.name}). Please slow down or upgrade.`,
      limit: limits.rateLimitPerMin,
      retryAfterSeconds: check.retryAfterSeconds,
    });
  }

  next();
}

// 2. AI Quota Enforcer Middleware (Redis-backed across replicas)
export async function enforceAiQuotaMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const user = (req as any).user;
  if (!user?.id) {
    return next();
  }

  if (isUserAdmin(user)) {
    return next();
  }

  const tier = await resolveUserPlanTierAsync(user);
  const limits = SERVER_PLAN_LIMITS[tier];

  const check = await distributedRateLimiter.consumeWindow(
    "ai_quota",
    user.id,
    1,
    THIRTY_DAYS_MS,
    limits.aiCallsLimit
  );

  userAiUsageMirror.set(user.id, {
    count: check.count,
    lastReset: userAiUsageMirror.get(user.id)?.lastReset || Date.now(),
  });

  if (!check.allowed) {
    logger.warn(
      { userId: user.id, count: check.count, limit: limits.aiCallsLimit },
      "Monthly AI quota exceeded"
    );
    return res.status(429).json({
      success: false,
      error: "AI_QUOTA_EXCEEDED",
      code: "LIMIT_CONTROL_BLOCKED",
      resource: "ai_calls",
      used: check.count,
      limit: limits.aiCallsLimit,
      plan: limits.name,
      message: `Monthly AI API quota reached (${check.count}/${limits.aiCallsLimit} calls). Further AI generations and predictions are locked for your plan tier. Please upgrade in Plans & Billing.`,
    });
  }

  next();
}

// 3. Dataset Count & File Size Guard Helper
export async function checkDatasetUploadLimit(
  user: any,
  fileSizeBytes: number
): Promise<{ allowed: boolean; error?: string; code?: string }> {
  if (!user?.id) return { allowed: true };

  const tier = await resolveUserPlanTierAsync(user);
  const limits = SERVER_PLAN_LIMITS[tier];
  const fileSizeMB = fileSizeBytes / (1024 * 1024);

  if (fileSizeMB > limits.maxFileSizeMB) {
    return {
      allowed: false,
      code: "FILE_SIZE_LIMIT_EXCEEDED",
      error: `File size (${fileSizeMB.toFixed(1)} MB) exceeds the maximum allowed file size of ${limits.maxFileSizeMB} MB for the ${limits.name} plan.`,
    };
  }

  try {
    if (shouldUsePurePostgresMode(user.id)) {
      const existingDatasets = await PurePostgresStore.listDatasets(user.id);
      const count = existingDatasets.length;
      if (count >= limits.maxDatasets) {
        return {
          allowed: false,
          code: "DATASET_LIMIT_EXCEEDED",
          error: `Dataset allocation reached: You already have ${count}/${limits.maxDatasets} datasets on your ${limits.name} plan. Delete existing datasets or upgrade for more capacity.`,
        };
      }
      return { allowed: true };
    }

    const { count, error } = await supabase
      .from("datasets")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);

    if (!error && typeof count === "number" && count >= limits.maxDatasets) {
      return {
        allowed: false,
        code: "DATASET_LIMIT_EXCEEDED",
        error: `Dataset allocation reached: You already have ${count}/${limits.maxDatasets} datasets on your ${limits.name} plan. Delete existing datasets or upgrade for more capacity.`,
      };
    }
  } catch (err) {
    logger.warn({ err }, "Error querying dataset count for quota check");
  }

  return { allowed: true };
}

export function getRateLimiterStatus() {
  return distributedRateLimiter.getBackendInfo();
}
