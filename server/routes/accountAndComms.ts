import express from "express";
import { sendEmail } from "../emailService";
import { isUserAdmin } from "../utils/rbac";
import { ServerStateStore } from "../services/ServerStateStore";
import { serverSupabase, successResponse, requireAuth, requireAdmin } from "../middleware/authMiddleware";
import { getUserUsage, resetUserUsage, SERVER_PLAN_LIMITS, resolveUserPlanTier } from "../limits";
import { logger } from "../utils/logger";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;

export function getPublicOrigin(req: express.Request): string {
  const envUrl = process.env.PUBLIC_APP_URL || process.env.APP_URL || process.env.VITE_APP_URL;
  if (envUrl && envUrl.startsWith("http")) {
    return envUrl.replace(/\/+$/, "");
  }

  const rawFwdHost =
    typeof req.headers["x-forwarded-host"] === "string" ? req.headers["x-forwarded-host"].split(",")[0].trim() : "";
  const rawHost = rawFwdHost || (req.get("host") || "localhost:3000").trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : "localhost:3000";
  const rawProto =
    typeof req.headers["x-forwarded-proto"] === "string"
      ? req.headers["x-forwarded-proto"].split(",")[0].trim().toLowerCase()
      : req.protocol;
  const safeProto = rawProto === "https" ? "https" : "http";
  let origin = `${safeProto}://${safeHost}`;

  try {
    const parsed = new URL(origin);
    if (parsed.hostname.startsWith("ais-dev-")) {
      parsed.hostname = parsed.hostname.replace("ais-dev-", "ais-pre-");
      origin = parsed.origin;
    }
  } catch {
    // ignore URL parse error
  }

  return origin || "http://localhost:3000";
}

function isAllowedSupabaseRecoveryLink(actionLink: string): boolean {
  if (!actionLink || typeof actionLink !== "string" || !supabaseUrl) return false;
  try {
    const target = new URL(actionLink);
    const allowed = new URL(supabaseUrl);
    if (target.protocol !== "https:" && target.protocol !== "http:") return false;
    if (target.origin !== allowed.origin) return false;
    const host = target.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "::1" ||
      host.startsWith("127.") ||
      host.startsWith("169.254.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveRecoveryUrl(actionLink: string, publicOrigin: string): Promise<string> {
  if (!isAllowedSupabaseRecoveryLink(actionLink)) {
    throw new Error("Rejected untrusted recovery link origin.");
  }
  try {
    const verifyRes = await fetch(actionLink, { redirect: "manual" });
    const location = verifyRes.headers.get("location");
    if (location) {
      if (location.includes("#")) {
        return `${publicOrigin}/reset-password${location.substring(location.indexOf("#"))}`;
      } else if (location.includes("?")) {
        return `${publicOrigin}/reset-password${location.substring(location.indexOf("?"))}`;
      }
    }
  } catch (err) {
    logger.warn({ err }, "Recovery link direct resolution failed");
  }
  return `${publicOrigin}/api/v1/auth/verify-recovery?link=${encodeURIComponent(actionLink)}`;
}

export const publicCommsRouter = express.Router();
export const protectedCommsRouter = express.Router();

// Health & Quotas
publicCommsRouter.get("/health", async (_req, res) => {
  let dbStatus = "unknown";
  let dbError = null;

  if (supabaseUrl && supabaseKey) {
    try {
      const dbQueryPromise = serverSupabase.from("api_keys").select("id").limit(1);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Supabase connection timed out")), 2000)
      );
      await Promise.race([dbQueryPromise, timeoutPromise]);
      dbStatus = "healthy";
    } catch (err: any) {
      dbStatus = "unhealthy";
      dbError = err.message || String(err);
    }
  } else {
    dbStatus = "unconfigured";
  }

  const memoryUsage =
    process.env.NODE_ENV === "test"
      ? { rss: 0, heapTotal: 0, heapUsed: 0, external: 0 }
      : process.memoryUsage();

  res.json({
    status: dbStatus === "unhealthy" ? "degraded" : "healthy",
    message: "Vivexa Enterprise Intelligence API is operational.",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || "development",
    sandboxMode: true,
    system: {
      memory: {
        rss: `${Math.round((memoryUsage?.rss || 0) / 1024 / 1024)} MB`,
        heapTotal: `${Math.round((memoryUsage?.heapTotal || 0) / 1024 / 1024)} MB`,
        heapUsed: `${Math.round((memoryUsage?.heapUsed || 0) / 1024 / 1024)} MB`,
        external: `${Math.round((memoryUsage?.external || 0) / 1024 / 1024)} MB`,
      },
      platform: process.platform,
      nodeVersion: process.version,
      cpuUsage: process.cpuUsage(),
    },
    database: {
      status: dbStatus,
      error: dbError,
      configured: !!(supabaseUrl && supabaseKey),
      persistence: ServerStateStore.getPersistenceInfo(),
    },
    compute: {
      scientificWorkerUrlConfigured: Boolean(process.env.SCIENTIFIC_WORKER_URL),
      notebookDefaultRuntime: process.env.E2B_API_KEY ? "E2B-Cloud-Sandbox" : "Pyodide-Browser-WASM",
      hostPythonSubprocessDisabled: !(
        process.env.ALLOW_HOST_PYTHON_SUBPROCESS === "true" && process.env.NODE_ENV !== "production"
      ),
    },
    services: {
      apiKeys: "operational",
      aiAnalyst: "operational",
      forecast: "operational",
      notebook: "operational",
      connectors: "operational",
    },
  });
});

publicCommsRouter.get("/auth/verify-recovery", async (req, res) => {
  try {
    const link = typeof req.query.link === "string" ? req.query.link : "";
    const publicOrigin = getPublicOrigin(req);
    if (!link || !isAllowedSupabaseRecoveryLink(link)) {
      return res.redirect(`${publicOrigin}/forgot-password`);
    }
    const targetUrl = await resolveRecoveryUrl(link, publicOrigin);
    return res.redirect(targetUrl);
  } catch (err) {
    logger.error({ err }, "Auth verify-recovery proxy error");
    return res.redirect(`${getPublicOrigin(req)}/forgot-password`);
  }
});

publicCommsRouter.post("/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.includes("@")) {
      return res.status(400).json(successResponse(null, { error: "Valid email address is required" }));
    }

    const cleanEmail = email.trim().toLowerCase();
    const publicOrigin = getPublicOrigin(req);
    const resetRedirectUrl = `${publicOrigin}/reset-password`;

    let { data, error } = await serverSupabase.auth.admin.generateLink({
      type: "recovery",
      email: cleanEmail,
      options: { redirectTo: resetRedirectUrl },
    });

    if (error && error.message?.toLowerCase().includes("user not found")) {
      const { data: dbUser } = await serverSupabase.from("users").select("id, email").eq("email", cleanEmail).maybeSingle();
      if (dbUser) {
        const { data: newUser, error: createErr } = await serverSupabase.auth.admin.createUser({
          email: cleanEmail,
          email_confirm: true,
          user_metadata: { source: "recovery_auto_provision" },
        });
        if (!createErr && newUser?.user) {
          const retry = await serverSupabase.auth.admin.generateLink({
            type: "recovery",
            email: cleanEmail,
            options: { redirectTo: resetRedirectUrl },
          });
          data = retry.data;
          error = retry.error;
        }
      }
    }

    if (error || !data?.properties?.action_link) {
      return res
        .status(400)
        .json(successResponse(null, { error: error?.message || "No registered account found with this email address." }));
    }

    const resetUrl = await resolveRecoveryUrl(data.properties.action_link, publicOrigin);
    const emailResult = await sendEmail({
      recipient: cleanEmail,
      template: "password_reset",
      subject: "Reset Your Vivexa Password",
      data: { reset_url: resetUrl, expires_at: "24 hours" },
    });

    if (!emailResult.success) {
      return res
        .status(500)
        .json(successResponse(null, { error: `Failed to deliver reset email: ${emailResult.error}` }));
    }

    return res.json(successResponse({ message: "Password reset instructions dispatched successfully to your email." }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message || "Internal Server Error" }));
  }
});

publicCommsRouter.post("/auth/welcome", async (req, res) => {
  try {
    const { email, firstName } = req.body;
    if (!email || !email.includes("@")) {
      return res.status(400).json(successResponse(null, { error: "Valid email address is required" }));
    }

    const publicOrigin = getPublicOrigin(req);
    const emailResult = await sendEmail({
      recipient: email.trim().toLowerCase(),
      template: "welcome",
      subject: "Welcome to Vivexa Platforms",
      data: { first_name: firstName || "there", login_url: `${publicOrigin}/login` },
    });

    if (!emailResult.success) {
      return res.json(
        successResponse({ message: "Welcome email simulated (SMTP delivery skipped or unconfigured).", simulated: true })
      );
    }
    return res.json(successResponse({ message: "Welcome email sent successfully." }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message || "Internal Server Error" }));
  }
});

publicCommsRouter.post("/auth/send-verification", async (req, res) => {
  try {
    const { email, redirectTo } = req.body;
    if (!email || !email.includes("@")) {
      return res.status(400).json(successResponse(null, { error: "Valid email address is required" }));
    }

    const publicOrigin = getPublicOrigin(req);
    let safeRedirectTo = `${publicOrigin}/workspace`;
    if (typeof redirectTo === "string" && redirectTo.trim()) {
      try {
        const parsedRedirect = new URL(redirectTo, publicOrigin);
        if (parsedRedirect.origin === publicOrigin) {
          safeRedirectTo = parsedRedirect.toString();
        }
      } catch {
        // ignore invalid redirectTo
      }
    }

    const { data, error } = await serverSupabase.auth.admin.generateLink({
      type: "signup",
      email: email.trim().toLowerCase(),
      options: { redirectTo: safeRedirectTo },
    } as any);

    if (error || !data?.properties?.action_link) {
      return res
        .status(400)
        .json(successResponse(null, { error: error?.message || "Failed to generate verification token" }));
    }

    const emailResult = await sendEmail({
      recipient: email.trim().toLowerCase(),
      template: "verify_email",
      subject: "Verify Your Vivexa Account",
      data: { verification_url: data.properties.action_link, expires_at: "24 hours" },
    });

    if (!emailResult.success) {
      return res
        .status(500)
        .json(successResponse(null, { error: `Failed to deliver verification email: ${emailResult.error}` }));
    }

    return res.json(successResponse({ message: "Verification link dispatched successfully to your email." }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message || "Internal Server Error" }));
  }
});

publicCommsRouter.post("/book-demo", async (req, res) => {
  try {
    const { fullName, workEmail, companyName, jobTitle, companySize, preferredDate, preferredTime, deploymentNeed } =
      req.body;

    if (!fullName || !workEmail) {
      return res.status(400).json(successResponse(null, { error: "Full name and work email are required." }));
    }

    await sendEmail({
      recipient: workEmail.trim().toLowerCase(),
      template: "demo_booking",
      subject: "1-on-1 Executive Demo Scheduled - Vivexa",
      data: { name: fullName, preferredDate, preferredTime, deploymentNeed },
    });

    const adminEmails = [
      process.env.VITE_CEO_EMAIL || "info.vivexa@gmail.com",
      process.env.VITE_CTO_EMAIL || "karunyasharma029@gmail.com",
      "info.vivexa@gmail.com",
    ].filter(Boolean);

    for (const adminEmail of Array.from(new Set(adminEmails))) {
      try {
        await sendEmail({
          recipient: adminEmail,
          template: "demo_booking_admin",
          subject: `[NEW DEMO LEAD] ${fullName} from ${companyName || "Unknown Company"}`,
          data: {
            name: fullName,
            email: workEmail,
            companyName,
            jobTitle,
            companySize,
            preferredDate,
            preferredTime,
            deploymentNeed,
          },
        });
      } catch {
        // non-fatal admin alert failure
      }
    }

    return res.json(
      successResponse({
        message: "Executive demo scheduled successfully! A calendar invitation and confirmation email have been dispatched.",
      })
    );
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message || "Internal Server Error" }));
  }
});

// Protected routes inside protectedCommsRouter (mounted after requireAuth)
protectedCommsRouter.get("/limits/status", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const user = (req as any).user;
  const tier = resolveUserPlanTier(user);
  const limits = SERVER_PLAN_LIMITS[tier];
  const used = getUserUsage(user.id);

  res.json(
    successResponse({
      plan: limits.name,
      tier,
      ai_calls: {
        used,
        limit: limits.aiCallsLimit,
        remaining: Math.max(0, limits.aiCallsLimit - used),
        percentage: Math.min(100, Math.round((used / limits.aiCallsLimit) * 100)),
        is_exceeded: used >= limits.aiCallsLimit,
      },
      datasets: { limit: limits.maxDatasets, max_file_size_mb: limits.maxFileSizeMB },
      projects: { limit: limits.maxProjects },
      workspaces: { limit: limits.maxWorkspaces },
      seats: { limit: limits.maxSeats },
      rate_limit: { requests_per_min: limits.rateLimitPerMin },
    })
  );
});

protectedCommsRouter.post("/limits/reset", requireAuth, requireAdmin, (req, res) => {
  const { targetUserId } = req.body;
  const user = (req as any).user;
  const uid = targetUserId || user.id;
  resetUserUsage(uid);
  res.json(successResponse({ message: `Usage meter successfully reset for user: ${uid}` }));
});

protectedCommsRouter.get("/auth/me", async (req, res) => {
  const user = (req as any).user;
  const override = await ServerStateStore.getEffectiveUserOverrideAsync(user?.id, user?.email);
  const stored = user?.id ? ServerStateStore.getUserSettings(user.id) : null;
  const isAdmin = isUserAdmin(user);
  const resolvedRole =
    override?.role || (isAdmin ? "Super Admin" : null) || user?.user_metadata?.role || user?.role || "Member";
  const resolvedPlan = override?.plan || stored?.plan || user?.user_metadata?.plan || "Free";

  res.json(
    successResponse({
      ...user,
      role: resolvedRole,
      plan: resolvedPlan,
      isAdmin,
      user_metadata: { ...(user?.user_metadata || {}), role: resolvedRole, plan: resolvedPlan },
      app_metadata: { ...(user?.app_metadata || {}), role: resolvedRole, plan: resolvedPlan },
    })
  );
});

protectedCommsRouter.post("/notifications/send-email", async (req, res) => {
  try {
    const user = (req as any).user;
    const { recipient, title, message, action_url } = req.body;
    const cleanRecipient = typeof recipient === "string" ? recipient.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient)) {
      return res.status(400).json(successResponse(null, { error: "Valid recipient email is required" }));
    }
    if (!isUserAdmin(user) && cleanRecipient !== String(user?.email || "").toLowerCase()) {
      return res
        .status(403)
        .json(successResponse(null, { error: "Forbidden: You may only send notification emails to your own verified address." }));
    }

    const publicOrigin = getPublicOrigin(req);
    let safeActionUrl = `${publicOrigin}/workspace/notifications`;
    if (typeof action_url === "string" && action_url.trim()) {
      try {
        const parsedAction = new URL(action_url, publicOrigin);
        if ((parsedAction.protocol === "https:" || parsedAction.protocol === "http:") && parsedAction.origin === publicOrigin) {
          safeActionUrl = parsedAction.toString();
        }
      } catch {
        // ignore invalid action_url
      }
    }

    const emailResult = await sendEmail({
      recipient: cleanRecipient,
      template: "default",
      subject: title || "Vivexa System Alert",
      data: { message, action_url: safeActionUrl },
    });

    if (!emailResult.success) {
      return res.status(500).json(successResponse(null, { error: emailResult.error }));
    }
    return res.json(successResponse({ message: "System alert email delivered successfully." }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

protectedCommsRouter.post("/support/ticket", async (req, res) => {
  try {
    const user = (req as any).user;
    const { category, message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json(successResponse(null, { error: "Detailed message is required." }));
    }

    await serverSupabase.from("audit_logs").insert({
      user_id: user.id,
      action: "SUPPORT_TICKET_SUBMITTED",
      resource_type: "SUPPORT",
      payload: { category, message: message.substring(0, 500) },
    });

    const adminEmails = [
      process.env.VITE_CEO_EMAIL || "info.vivexa@gmail.com",
      process.env.VITE_CTO_EMAIL || "karunyasharma029@gmail.com",
      "info.vivexa@gmail.com",
    ].filter(Boolean);

    for (const adminEmail of Array.from(new Set(adminEmails))) {
      try {
        await sendEmail({
          recipient: adminEmail,
          template: "support_ticket_admin",
          subject: `[SUPPORT TICKET] [${category}] from ${user.email}`,
          data: { email: user.email, category, message },
        });
      } catch {
        // non-fatal
      }
    }

    return res.json(successResponse({ message: "Priority support ticket successfully dispatched." }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message || "Internal Server Error" }));
  }
});

protectedCommsRouter.post("/projects/:id/share", async (req, res) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;
    const cleanEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json(successResponse(null, { error: "Valid email address is required" }));
    }

    const { data: project, error: pErr } = await serverSupabase.from("projects").select("*").eq("id", id).maybeSingle();
    if (pErr || !project) {
      return res.status(404).json(successResponse(null, { error: "Project not found" }));
    }

    let canShare = isUserAdmin(user) || project.owner_id === user.id || project.user_id === user.id;
    if (!canShare && project.workspace_id) {
      const { data: membership } = await serverSupabase
        .from("workspace_members")
        .select("id")
        .eq("workspace_id", project.workspace_id)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();
      if (membership) canShare = true;
    }
    if (!canShare) {
      return res
        .status(403)
        .json(successResponse(null, { error: "Forbidden: You do not have permission to share this project." }));
    }

    const cleanOrigin = getPublicOrigin(req);
    const projectUrl = `${cleanOrigin}/workspace/projects/${encodeURIComponent(String(project.id))}`;
    const emailResult = await sendEmail({
      recipient: cleanEmail,
      template: "project_shared",
      subject: `Collaborative Project Shared: "${project.name}" on Vivexa`,
      data: {
        sender_name: user.email?.split("@")[0] || "A collaborator",
        sender_email: user.email || "support@vivexa.ai",
        project_name: project.name,
        project_url: projectUrl,
      },
    });

    if (!emailResult.success) {
      return res
        .status(500)
        .json(successResponse(null, { error: `Project sharing email delivery failed: ${emailResult.error}` }));
    }

    await serverSupabase.from("audit_logs").insert({
      user_id: user.id,
      action: "PROJECT_SHARED",
      resource_type: "PROJECT",
      resource_id: id,
      payload: { shared_with: cleanEmail },
    });

    return res.json(successResponse({ message: `Project successfully shared with ${cleanEmail}.` }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message || "Internal Server Error" }));
  }
});
