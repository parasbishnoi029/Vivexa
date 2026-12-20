import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { logger } from "../utils/logger";

export interface RouteMetricEntry {
  routeKey: string;
  count: number;
  errorCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
  avgDurationMs: number;
  lastStatus: number;
  lastSeenAt: string;
}

const MAX_TRACKED_ROUTES = 200;
const routeMetrics = new Map<string, Omit<RouteMetricEntry, "avgDurationMs">>();
let totalRequests = 0;
let totalErrors = 0;
let serverStartedAt = new Date().toISOString();

function normalizeRouteKey(method: string, path: string): string {
  const clean = path
    .split("?")[0]
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:uuid")
    .replace(/\/(cert|proj|ds|rep|nb|fc|ws|inv|mem|job|conn)_[a-zA-Z0-9_-]+/g, "/:$1_id")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
  return `${method.toUpperCase()} ${clean.slice(0, 120)}`;
}

export function requestObservabilityMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const incomingId = req.headers["x-request-id"];
  const requestId =
    typeof incomingId === "string" && /^[a-zA-Z0-9._-]{4,64}$/.test(incomingId.trim())
      ? incomingId.trim()
      : `req_${crypto.randomBytes(8).toString("hex")}`;

  (req as Request & { requestId?: string }).requestId = requestId;
  res.setHeader("X-Request-Id", requestId);

  const startedAt = performance.now();

  res.on("finish", () => {
    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    const statusCode = res.statusCode;
    const isApi = req.originalUrl.startsWith("/api/");

    if (!isApi) return;

    totalRequests += 1;
    if (statusCode >= 500) totalErrors += 1;

    const key = normalizeRouteKey(req.method, req.originalUrl);
    const existing = routeMetrics.get(key);
    if (existing) {
      existing.count += 1;
      if (statusCode >= 500) existing.errorCount += 1;
      existing.totalDurationMs += durationMs;
      if (durationMs > existing.maxDurationMs) existing.maxDurationMs = durationMs;
      existing.lastStatus = statusCode;
      existing.lastSeenAt = new Date().toISOString();
    } else if (routeMetrics.size < MAX_TRACKED_ROUTES) {
      routeMetrics.set(key, {
        routeKey: key,
        count: 1,
        errorCount: statusCode >= 500 ? 1 : 0,
        totalDurationMs: durationMs,
        maxDurationMs: durationMs,
        lastStatus: statusCode,
        lastSeenAt: new Date().toISOString(),
      });
    }

    const logPayload = {
      requestId,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      statusCode,
      durationMs,
      workspaceId:
        typeof req.headers["x-workspace-id"] === "string"
          ? req.headers["x-workspace-id"].slice(0, 80)
          : undefined,
    };

    if (statusCode >= 500) {
      logger.error(logPayload, "http_request_error");
    } else if (statusCode >= 400) {
      logger.warn(logPayload, "http_request_rejected");
    } else if (durationMs >= 1000) {
      logger.warn(logPayload, "http_request_slow");
    } else if (process.env.LOG_HTTP_SUCCESS === "true") {
      logger.info(logPayload, "http_request_ok");
    }
  });

  next();
}

export function getObservabilitySnapshot() {
  const routes: RouteMetricEntry[] = Array.from(routeMetrics.values())
    .map((r) => ({
      ...r,
      totalDurationMs: Number(r.totalDurationMs.toFixed(2)),
      maxDurationMs: Number(r.maxDurationMs.toFixed(2)),
      avgDurationMs: Number((r.totalDurationMs / Math.max(1, r.count)).toFixed(2)),
    }))
    .sort((a, b) => b.count - a.count);

  const mem = process.memoryUsage();
  return {
    startedAt: serverStartedAt,
    uptimeSeconds: Math.round(process.uptime()),
    totalApiRequests: totalRequests,
    totalServerErrors: totalErrors,
    errorRatePct: totalRequests > 0 ? Number(((totalErrors / totalRequests) * 100).toFixed(2)) : 0,
    memory: {
      rssMb: Math.round(mem.rss / 1024 / 1024),
      heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
    },
    routes: routes.slice(0, 40),
  };
}
