import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";
import { isMainThread } from "worker_threads";

// --- MODULAR EXPRESS ROUTERS & MIDDLEWARE ---
import { aiRouter } from "./server/routes/ai";
import { sharingRouter } from "./server/routes/sharing";
import { enterpriseComputeRouter } from "./server/routes/enterpriseCompute";
import { llmApiRouter } from "./server/routes/llm";
import { localAuthRouter } from "./server/routes/localAuth";
import { twoStepPipelineRouter } from "./server/routes/twoStepPipeline";
import {
  authRateLimiter,
  publicApiRateLimiter,
  strictAiRateLimiter,
  globalApiRateLimiter,
} from "./server/middleware/rateLimiter";
import { requireAuth } from "./server/middleware/authMiddleware";
import { isStrictPostgresOnly } from "./server/db/strictMode";
import { startDecisionCheckpointScheduler } from "./server/services/decisionCheckpointScheduler";
import { publicCommsRouter, protectedCommsRouter } from "./server/routes/accountAndComms";
import { getAuditEd25519KeyMaterial } from "./server/services/auditCertificateService";
import { apiKeysRouter } from "./server/apiKeys";
import { aiAnalystRouter } from "./server/aiAnalyst";
import { organizationRouter } from "./server/organization";
import { datasetsRouter } from "./server/datasets";
import { adminUsersRouter } from "./server/adminUsers";
import { forecastRouter } from "./server/forecast";
import { notebookRouter } from "./server/notebook";
import { projectsRouter } from "./server/projects";
import { vulnerabilityRouter } from "./server/routes/vulnerability";
import { connectorsRouter } from "./server/routes/connectors";
import { billingRouter, stripeWebhookHandler } from "./server/routes/billing";
import { ssoPublicRouter, ssoAdminRouter } from "./server/routes/sso";
import { complianceRouter, scimRouter } from "./server/routes/compliance";
import { briefingsRouter } from "./server/routes/briefings";
import { reportsRouter } from "./server/routes/reports";
import { auditCertificatesRouter, publicAuditVerifyRouter } from "./server/routes/auditCertificates";
import { telemetryRouter } from "./server/routes/telemetry";
import { userAccountRouter } from "./server/routes/userAccount";
import { startConnectorScheduler } from "./server/services/connectorScheduler";
import { rateLimiterMiddleware } from "./server/limits";
import { shouldFailFastOnMissingSecrets } from "./server/utils/runtimeSecrets";
import { logger } from "./server/utils/logger";
import {
  requestObservabilityMiddleware,
  getObservabilitySnapshot,
} from "./server/middleware/requestObservability";
import { workspaceCollabRouter } from "./server/routes/workspaceCollab";
import { verifiedMetricsRouter } from "./server/routes/verifiedMetrics";
import { decisionLedgerRouter } from "./server/routes/decisionLedger";
import { isUserAdmin } from "./server/utils/rbac";

export function assertProductionSecurityConfig(): void {
  if (process.env.NODE_ENV !== "production") return;

  if (process.env.ALLOW_DEV_DEMO_AUTH === "true") {
    throw new Error(
      "FATAL SECURITY CONFIGURATION: ALLOW_DEV_DEMO_AUTH=true is prohibited when NODE_ENV=production. Refusing to boot."
    );
  }

  const hasExplicitEd25519Pem = Boolean((process.env.AUDIT_ED25519_PRIVATE_KEY_PEM || "").trim().includes("BEGIN PRIVATE KEY"));
  const requiredSecrets = ["SESSION_SECRET", "LOCAL_AUTH_SECRET"] as const;
  const missingOrWeak = requiredSecrets.filter((name) => {
    const val = (process.env[name] || "").trim();
    return val.length < 16;
  });
  if (!hasExplicitEd25519Pem && (process.env.AUDIT_SIGNING_SECRET || "").trim().length < 16) {
    missingOrWeak.unshift("AUDIT_SIGNING_SECRET (or AUDIT_ED25519_PRIVATE_KEY_PEM)" as any);
  }

  if (missingOrWeak.length > 0) {
    if (shouldFailFastOnMissingSecrets()) {
      throw new Error(
        `FATAL SECURITY CONFIGURATION: Missing or weak (<16 chars) required production secrets: ${missingOrWeak.join(
          ", "
        )}. Refusing to boot.`
      );
    }
    console.warn(
      `[Vivexa Security Warning] Managed Cloud Run boot with unset secrets (${missingOrWeak.join(
        ", "
      )}). Generating 256-bit cryptographically random per-revision keys. Configure permanent Secret Manager keys immediately so signed receipts survive restarts.`
    );
  }

  // Trigger audit signing key initialization so any config defect fails synchronously on startup
  getAuditEd25519KeyMaterial();
}

async function startServer() {
  if (!isMainThread) return;

  assertProductionSecurityConfig();

  const app = express();
  app.set("trust proxy", 1);

  app.use(
    compression({
      level: 6,
      threshold: 512,
      filter: (req, res) => {
        if (req.headers["x-no-compression"]) return false;
        return compression.filter(req, res);
      },
    })
  );

  const PORT = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);

  app.use(requestObservabilityMiddleware);

  const isProd = process.env.NODE_ENV === "production";
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: isProd
            ? ["'self'", "'wasm-unsafe-eval'", "https://cdn.jsdelivr.net", "https://js.hcaptcha.com", "https://*.hcaptcha.com"]
            : ["'self'", "'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", "https://cdn.jsdelivr.net", "https://js.hcaptcha.com", "https://*.hcaptcha.com"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:", "blob:", "https:"],
          connectSrc: ["'self'", "https:", "wss:", "ws:", "http://localhost:*", "http://127.0.0.1:*"],
          workerSrc: ["'self'", "blob:", "https://cdn.jsdelivr.net"],
          childSrc: ["'self'", "blob:", "https://*.hcaptcha.com"],
          frameSrc: ["'self'", "https://*.hcaptcha.com", "https://newassets.hcaptcha.com"],
          frameAncestors: ["'self'", "https://*.google.com", "https://aistudio.google.com", "https://*.googleusercontent.com", "https://*.run.app"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  const globalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    message: {
      success: false,
      error: "TOO_MANY_REQUESTS",
      message: "Too many requests from this IP address, please try again in 15 minutes.",
    },
  });

  app.use("/api/", globalApiLimiter);

  // Raw-body Stripe Webhook MUST be mounted BEFORE express.json() so HMAC-SHA256 verifies exact wire bytes
  app.post("/api/v1/billing/webhook", express.raw({ type: "application/json", limit: "2mb" }), stripeWebhookHandler);

  app.use(express.json({ limit: "5mb", type: ["application/json", "application/scim+json", "application/*+json"] }));
  app.use(express.urlencoded({ extended: true, limit: "5mb" }));

  // Public Enterprise SSO (OIDC/SAML discovery, metadata, ACS, OIDC callback), Public Audit Verification & SCIM 2.0 Bearer Auth
  app.use("/api/v1/sso", ssoPublicRouter);
  app.use("/api/v1/audit/certificates", publicAuditVerifyRouter);
  app.use("/api/v1/compliance/scim/v2", scimRouter);

  // Core AI Router (Protected)
  app.use("/api/v1/ai", requireAuth, aiRouter);

  const apiRouter = express.Router();
  apiRouter.use(express.json());
  apiRouter.use(globalApiRateLimiter);

  // Rate limits for auth credentials, public endpoints, and compute
  apiRouter.use("/auth/login", authRateLimiter);
  apiRouter.use("/auth/register", authRateLimiter);
  apiRouter.use("/auth/forgot-password", authRateLimiter);
  apiRouter.use("/auth/send-verification", authRateLimiter);
  apiRouter.use("/auth", localAuthRouter);

  apiRouter.use("/support", publicApiRateLimiter);
  apiRouter.use("/organization/invitations/validate", publicApiRateLimiter);

  apiRouter.use("/gemini", strictAiRateLimiter);
  apiRouter.use("/ai", strictAiRateLimiter);
  apiRouter.use("/pipeline", strictAiRateLimiter);

  // Public health, recovery links, demo booking & organization invitations
  apiRouter.use(publicCommsRouter);
  apiRouter.use("/organization", organizationRouter);

  // Protected API Boundary
  apiRouter.use(requireAuth);
  // Plan-tier per-user sliding window limiter MUST run after requireAuth so req.user & plan tier are resolved
  apiRouter.use(rateLimiterMiddleware);
  apiRouter.use(protectedCommsRouter);

  apiRouter.use("/sharing", sharingRouter);
  apiRouter.use("/enterprise-compute", enterpriseComputeRouter);
  apiRouter.use("/llm", llmApiRouter);
  apiRouter.use("/telemetry", telemetryRouter);
  apiRouter.use("/user", userAccountRouter);
  apiRouter.use("/billing", billingRouter);
  apiRouter.use("/sso", ssoAdminRouter);
  apiRouter.use("/compliance", complianceRouter);
  apiRouter.use("/briefings", briefingsRouter);
  apiRouter.use("/reports", reportsRouter);
  apiRouter.use("/audit/certificates", auditCertificatesRouter);
  apiRouter.use("/keys", apiKeysRouter);
  apiRouter.use("/gemini", aiAnalystRouter);
  apiRouter.use("/datasets", datasetsRouter);
  apiRouter.use("/admin", adminUsersRouter);
  apiRouter.use("/forecast", forecastRouter);
  apiRouter.use("/notebook", notebookRouter);
  apiRouter.use("/projects", projectsRouter);
  apiRouter.use("/vulnerability", vulnerabilityRouter);
  apiRouter.use("/connectors", connectorsRouter);
  apiRouter.use("/pipeline", twoStepPipelineRouter);
  apiRouter.use("/workspace-collab", workspaceCollabRouter);
  apiRouter.use("/metrics", verifiedMetricsRouter);
  apiRouter.use("/decisions", decisionLedgerRouter);
  apiRouter.get("/admin/observability/metrics", (req, res) => {
    const user = (req as { user?: Record<string, unknown> }).user;
    if (!isUserAdmin(user as any)) {
      return res.status(403).json({ success: false, error: "Forbidden: Admin privileges required." });
    }
    return res.json({ success: true, data: getObservabilitySnapshot() });
  });

  app.use("/api/v1", apiRouter);

  // Return structured JSON for Multer, body-parser, and unexpected API errors instead of Express HTML pages
  app.use("/api", (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    if (res.headersSent) return next(err);

    if (err.name === "MulterError") {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? "File exceeds the maximum server upload size of 100 MB."
          : err.message || "Invalid file upload request.";
      return res.status(status).json({ success: false, error: message, message, code: err.code, data: null });
    }

    if (err.type === "entity.too.large" || err.status === 413) {
      return res.status(413).json({
        success: false,
        error: "Request payload is too large.",
        message: "Request payload is too large.",
        code: "PAYLOAD_TOO_LARGE",
        data: null,
      });
    }

    if (err instanceof SyntaxError && (err as any).status === 400 && "body" in err) {
      return res.status(400).json({
        success: false,
        error: "Invalid JSON payload.",
        message: "Invalid JSON payload.",
        code: "INVALID_JSON",
        data: null,
      });
    }

    const status = typeof err.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
    const message = status >= 500 ? err.message || "Internal server error" : err.message || "Request failed";
    logger.error({ err: err?.message || err, status }, "Unhandled API error");
    return res.status(status).json({ success: false, error: message, message, data: null });
  });

  startConnectorScheduler();

  if (process.env.NODE_ENV !== "production") {
    const vitePkg = "vite";
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), {
        maxAge: "1y",
        immutable: true,
        etag: true,
        lastModified: true,
      })
    );
    app.use(
      express.static(distPath, {
        maxAge: "1h",
        etag: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          }
        },
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.on("error", (err: any) => {
    if (err.code === "EADDRINUSE") {
      logger.warn({ port: PORT }, "vivexa_port_busy_retrying");
      setTimeout(() => {
        try {
          httpServer.close();
        } catch {
          // ignore
        }
        httpServer.listen(PORT, "0.0.0.0");
      }, 1500);
    } else {
      logger.error({ err: err?.message || err }, "vivexa_http_server_error");
    }
  });

  // Cloud Run / GCP Load Balancer idle timeout is 60s; keeping Node's keepAliveTimeout above 60s prevents 502 socket resets.
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;

  httpServer.listen(PORT, "0.0.0.0", () => {
    startDecisionCheckpointScheduler();
    logger.info({ port: PORT, host: "0.0.0.0", strictPostgresOnly: isStrictPostgresOnly() }, "vivexa_server_started");
  });
}

if (process.env.VIVEXA_SKIP_AUTO_START !== "true") {
  startServer().catch((err) => {
    logger.fatal({ err: err?.message || err }, "vivexa_fatal_boot_error");
    process.exit(1);
  });
}
