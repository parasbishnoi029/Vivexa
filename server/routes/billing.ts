import express from "express";
import crypto from "crypto";
import { ServerStateStore } from "../services/ServerStateStore";
import { resolveUserPlanTierAsync, SERVER_PLAN_LIMITS } from "../limits";

export const billingRouter = express.Router();

const PLAN_TO_STRIPE_PRICE_ENV: Record<string, { envKey: string; displayName: string; defaultMonthlyUsd: number }> = {
  pro: { envKey: "STRIPE_PRICE_PRO", displayName: "Pro", defaultMonthlyUsd: 49 },
  team: { envKey: "STRIPE_PRICE_TEAM", displayName: "Pro", defaultMonthlyUsd: 149 },
  enterprise: { envKey: "STRIPE_PRICE_ENTERPRISE", displayName: "Enterprise", defaultMonthlyUsd: 499 },
};

function getStripeSecretKey(): string {
  return (process.env.STRIPE_SECRET_KEY || "").trim();
}

function getStripeWebhookSecret(): string {
  return (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
}

/**
 * Cryptographically verifies Stripe's `Stripe-Signature` header (`t=...,v1=...`)
 * over the exact raw request body using HMAC-SHA256 and constant-time comparison,
 * enforcing a 5-minute replay tolerance window.
 */
export function verifyStripeWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds: number = 300
): { valid: boolean; reason?: string } {
  if (!webhookSecret) {
    return { valid: false, reason: "STRIPE_WEBHOOK_SECRET is not configured." };
  }
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { valid: false, reason: "Missing Stripe-Signature header." };
  }

  const parts = signatureHeader.split(",").map((p) => p.trim());
  const timestampPart = parts.find((p) => p.startsWith("t="));
  const v1Sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));

  if (!timestampPart || v1Sigs.length === 0) {
    return { valid: false, reason: "Malformed Stripe-Signature header." };
  }

  const timestamp = Number(timestampPart.slice(2));
  if (!Number.isFinite(timestamp)) {
    return { valid: false, reason: "Invalid Stripe signature timestamp." };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { valid: false, reason: "Stripe webhook timestamp outside replay tolerance window." };
  }

  const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody);
  const signedPayload = `${timestamp}.${payloadString}`;
  const expectedSig = crypto
    .createHmac("sha256", webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(expectedSig, "utf8");
  const matched = v1Sigs.some((sig) => {
    const candidateBuf = Buffer.from(sig, "utf8");
    return candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf);
  });

  if (!matched) {
    return { valid: false, reason: "Stripe webhook signature mismatch." };
  }

  return { valid: true };
}

function normalizePlanLabel(rawPlan?: string): string {
  const low = String(rawPlan || "").trim().toLowerCase();
  if (low.includes("enterprise")) return "Enterprise";
  if (low.includes("pro") || low.includes("team")) return "Pro";
  if (low.includes("student") || low.includes("academic")) return "Student";
  return "Free";
}

async function applyPlanChangeToUserAsync(params: {
  userId?: string;
  userEmail?: string;
  plan: string;
  seats?: number;
  status: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: string | null;
}): Promise<void> {
  const normalizedPlan = normalizePlanLabel(params.plan);
  let targetUserId = params.userId || "";
  if (!targetUserId && params.stripeCustomerId) {
    const existingSub = await ServerStateStore.findBillingSubscriptionByCustomerAsync(params.stripeCustomerId);
    if (existingSub) targetUserId = existingSub.user_id;
  }
  if (!targetUserId) return;

  ServerStateStore.upsertBillingSubscription({
    user_id: targetUserId,
    user_email: params.userEmail || null,
    stripe_customer_id: params.stripeCustomerId || null,
    stripe_subscription_id: params.stripeSubscriptionId || null,
    plan: normalizedPlan,
    seats: Math.max(1, Number(params.seats || 1)),
    status: params.status || "active",
    current_period_end: params.currentPeriodEnd || null,
    updated_at: new Date().toISOString(),
  });

  const effectivePlan = params.status === "canceled" ? "Free" : normalizedPlan;
  ServerStateStore.upsertUserSettings(targetUserId, { plan: effectivePlan });
  ServerStateStore.upsertUserOverride(targetUserId, {
    plan: effectivePlan,
    ...(params.userEmail ? { email: params.userEmail.toLowerCase() } : {}),
  });
  if (params.userEmail) {
    ServerStateStore.upsertUserOverrideByEmail(params.userEmail, { plan: effectivePlan });
  }
}

// 1. GET /api/v1/billing/status - Current plan, seats, limits, and self-serve Stripe readiness
billingRouter.get("/status", async (req, res) => {
  const user = (req as any).user;
  const [tier, subscription] = await Promise.all([
    resolveUserPlanTierAsync(user),
    user?.id ? ServerStateStore.getBillingSubscriptionAsync(user.id) : Promise.resolve(null),
  ]);
  const stripeConfigured = Boolean(getStripeSecretKey());

  return res.json({
    success: true,
    data: {
      stripeConfigured,
      portalAvailable: Boolean(stripeConfigured && subscription?.stripe_customer_id),
      currentTier: tier,
      limits: SERVER_PLAN_LIMITS[tier],
      subscription: subscription || {
        plan: normalizePlanLabel(tier),
        seats: 1,
        status: "active",
        current_period_end: null,
      },
      plans: [
        {
          id: "pro",
          name: "Pro Analyst",
          monthlyUsd: 49,
          priceConfigured: Boolean((process.env.STRIPE_PRICE_PRO || "").trim()),
          features: ["12,500 AI calls / mo", "100,000-row Parquet connectors", "Signed Audit Certificates"],
        },
        {
          id: "team",
          name: "Team",
          monthlyUsd: 149,
          priceConfigured: Boolean((process.env.STRIPE_PRICE_TEAM || "").trim()),
          features: ["Multi-seat workspace", "Scheduled Daily/Weekly Syncs", "Priority Compute"],
        },
        {
          id: "enterprise",
          name: "Enterprise",
          monthlyUsd: 499,
          priceConfigured: Boolean((process.env.STRIPE_PRICE_ENTERPRISE || "").trim()),
          features: ["125,000 AI calls / mo", "SAML 2.0 & OIDC SSO", "Dedicated S3/R2 Lake & Audit Ledger"],
        },
      ],
    },
  });
});

// 2. POST /api/v1/billing/checkout - Self-serve Stripe Checkout Session creation
billingRouter.post("/checkout", async (req, res) => {
  const user = (req as any).user;
  const requestedPlan = String(req.body?.plan || "pro").trim().toLowerCase();
  const seats = Math.max(1, Math.min(500, Math.floor(Number(req.body?.seats || 1))));

  const planSpec = PLAN_TO_STRIPE_PRICE_ENV[requestedPlan];
  if (!planSpec) {
    return res.status(400).json({
      success: false,
      error: "Invalid plan requested. Choose 'pro', 'team', or 'enterprise'.",
    });
  }

  const secretKey = getStripeSecretKey();
  const priceId = (process.env[planSpec.envKey] || "").trim();
  if (!secretKey || !priceId) {
    return res.status(503).json({
      success: false,
      code: "STRIPE_NOT_CONFIGURED",
      error: `Self-serve Stripe checkout requires STRIPE_SECRET_KEY and ${planSpec.envKey} to be configured in server environment variables.`,
    });
  }

  const appUrl = getAppBaseUrl();
  const form = new URLSearchParams();
  form.append("mode", "subscription");
  form.append("client_reference_id", String(user?.id || ""));
  if (user?.email) form.append("customer_email", String(user.email));
  form.append("line_items[0][price]", priceId);
  form.append("line_items[0][quantity]", String(seats));
  form.append("success_url", `${appUrl}/workspace/settings?billing=success&plan=${requestedPlan}`);
  form.append("cancel_url", `${appUrl}/workspace/settings?billing=canceled`);
  form.append("metadata[userId]", String(user?.id || ""));
  form.append("metadata[userEmail]", String(user?.email || ""));
  form.append("metadata[plan]", planSpec.displayName);
  form.append("metadata[seats]", String(seats));
  form.append("subscription_data[metadata][userId]", String(user?.id || ""));
  form.append("subscription_data[metadata][plan]", planSpec.displayName);

  try {
    const resp = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(12_000),
    });
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.url) {
      return res.status(400).json({
        success: false,
        error: json?.error?.message || `Stripe Checkout API returned HTTP ${resp.status}`,
      });
    }
    return res.json({
      success: true,
      data: {
        sessionId: json.id,
        checkoutUrl: json.url,
      },
    });
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      error: `Unable to reach Stripe Checkout API: ${err?.message || "Network error"}`,
    });
  }
});

// 3. POST /api/v1/billing/portal - Stripe Customer Billing Portal session
billingRouter.post("/portal", async (req, res) => {
  const user = (req as any).user;
  const secretKey = getStripeSecretKey();
  const sub = user?.id ? await ServerStateStore.getBillingSubscriptionAsync(user.id) : null;

  if (!secretKey) {
    return res.status(503).json({
      success: false,
      error: "Stripe billing is not configured on this server.",
    });
  }
  if (!sub?.stripe_customer_id) {
    return res.status(400).json({
      success: false,
      error: "No active Stripe customer profile found for this account yet.",
    });
  }

  const form = new URLSearchParams();
  form.append("customer", sub.stripe_customer_id);
  form.append("return_url", `${getAppBaseUrl()}/workspace/settings`);

  try {
    const resp = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(12_000),
    });
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.url) {
      return res.status(400).json({
        success: false,
        error: json?.error?.message || `Stripe Billing Portal returned HTTP ${resp.status}`,
      });
    }
    return res.json({ success: true, data: { portalUrl: json.url } });
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      error: `Unable to reach Stripe Billing Portal API: ${err?.message || "Network error"}`,
    });
  }
});

/**
 * Raw-body Stripe Webhook Handler.
 * MUST be mounted on POST /api/v1/billing/webhook with `express.raw({ type: "application/json" })`
 * BEFORE global `express.json()` middleware so HMAC verification runs over exact wire bytes.
 */
export async function stripeWebhookHandler(req: express.Request, res: express.Response) {
  const webhookSecret = getStripeWebhookSecret();
  const sigHeader = req.headers["stripe-signature"] as string | undefined;
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}), "utf8");

  const verification = verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret);
  if (!verification.valid) {
    return res.status(400).json({
      success: false,
      error: verification.reason || "Invalid Stripe webhook signature.",
    });
  }

  let event: any;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ success: false, error: "Invalid JSON payload." });
  }

  const eventType = String(event?.type || "");
  const obj = event?.data?.object || {};

  if (eventType === "checkout.session.completed") {
    await applyPlanChangeToUserAsync({
      userId: obj.client_reference_id || obj.metadata?.userId,
      userEmail: obj.customer_email || obj.customer_details?.email || obj.metadata?.userEmail,
      plan: obj.metadata?.plan || "Pro",
      seats: Number(obj.metadata?.seats || 1),
      status: "active",
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : null,
      stripeSubscriptionId: typeof obj.subscription === "string" ? obj.subscription : null,
    });
  } else if (eventType === "customer.subscription.updated") {
    const seats = Number(obj.items?.data?.[0]?.quantity || obj.metadata?.seats || 1);
    const periodEnd = obj.current_period_end
      ? new Date(Number(obj.current_period_end) * 1000).toISOString()
      : null;
    await applyPlanChangeToUserAsync({
      userId: obj.metadata?.userId,
      userEmail: obj.metadata?.userEmail,
      plan: obj.metadata?.plan || "Pro",
      seats,
      status: String(obj.status || "active"),
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : null,
      stripeSubscriptionId: typeof obj.id === "string" ? obj.id : null,
      currentPeriodEnd: periodEnd,
    });
  } else if (eventType === "customer.subscription.deleted") {
    await applyPlanChangeToUserAsync({
      userId: obj.metadata?.userId,
      userEmail: obj.metadata?.userEmail,
      plan: "Free",
      seats: 1,
      status: "canceled",
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : null,
      stripeSubscriptionId: typeof obj.id === "string" ? obj.id : null,
    });
  }

  return res.json({ received: true, eventType });
}
