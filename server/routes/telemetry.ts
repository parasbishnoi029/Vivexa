import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { checkSupabaseReachable } from "./localAuth";
import { llmRouter } from "../services/llmRouter";
import { backgroundWorkerQueue } from "../services/backgroundWorker";
import { arrowFlightEngine } from "../services/arrowFlightEngine";
import { getRateLimiterStatus } from "../limits";
import { getConnectorSchedulerStatus } from "../services/connectorScheduler";
import { ServerStateStore } from "../services/ServerStateStore";
import { isUserAdmin } from "../utils/rbac";

export const telemetryRouter = express.Router();

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

let cachedAppVersion = "1.0.0";
try {
  const pkgRaw = fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8");
  const pkg = JSON.parse(pkgRaw);
  if (pkg?.version) cachedAppVersion = String(pkg.version);
} catch {
  // fallback
}

let cachedPythonInfo: { checkedAt: number; available: boolean; version: string | null } | null = null;
function checkPythonRuntime() {
  if (cachedPythonInfo && Date.now() - cachedPythonInfo.checkedAt < 60_000) {
    return cachedPythonInfo;
  }
  let available = false;
  let version: string | null = null;
  try {
    const py = spawnSync("python3", ["--version"], { encoding: "utf8", timeout: 1500 });
    if (py.status === 0) {
      available = true;
      version = (py.stdout || py.stderr || "").trim();
    }
  } catch {
    available = false;
  }
  cachedPythonInfo = { checkedAt: Date.now(), available, version };
  return cachedPythonInfo;
}

telemetryRouter.use((req, res, next) => {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized: Sign in required" }));
  }
  if (!isUserAdmin(user)) {
    return res.status(403).json(successResponse(null, { error: "Forbidden: Admin privileges required" }));
  }
  next();
});

telemetryRouter.get("/metrics", async (_req, res) => {
  try {
    const cpuCores = os.cpus().length || 1;
    const loadAvg = os.loadavg();
    const cpuUsagePercent = Math.min(100, Math.round((loadAvg[0] / cpuCores) * 100 * 10) / 10);

    const totalMemBytes = os.totalmem();
    const freeMemBytes = os.freemem();
    const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes);
    const memUsagePercent = totalMemBytes > 0 ? Math.round((usedMemBytes / totalMemBytes) * 100 * 10) / 10 : 0;

    const procMem = process.memoryUsage();
    const uptimeSec = Math.floor(process.uptime());

    let diskTotalBytes = 0;
    let diskUsedBytes = 0;
    let diskFreeBytes = 0;
    let diskUsagePercent = 0;
    try {
      const st = (fs as any).statfsSync ? (fs as any).statfsSync("/") : null;
      if (st && st.bsize && st.blocks) {
        diskTotalBytes = Number(st.bsize) * Number(st.blocks);
        diskFreeBytes = Number(st.bsize) * Number(st.bavail ?? st.bfree ?? 0);
        diskUsedBytes = Math.max(0, diskTotalBytes - diskFreeBytes);
        diskUsagePercent = diskTotalBytes > 0 ? Math.round((diskUsedBytes / diskTotalBytes) * 100 * 10) / 10 : 0;
      }
    } catch {
      // statfsSync unavailable
    }

    const dbStart = Date.now();
    const dbProbe = await checkSupabaseReachable();
    const dbLatencyMs = dbProbe.reachable ? Math.max(1, Date.now() - dbStart) : null;

    const pythonInfo = checkPythonRuntime();
    const llmCatalog = llmRouter.getProviderCatalog();
    const freeLlmConfigured = llmCatalog.isAnyConfigured;
    const allJobs = backgroundWorkerQueue.getAllJobs();
    const arrowCatalog = arrowFlightEngine.getCatalog();

    return res.json(
      successResponse({
        timestamp: new Date().toISOString(),
        version: cachedAppVersion,
        environment: process.env.NODE_ENV || "development",
        nodeVersion: process.version,
        platform: process.platform,
        uptimeSeconds: uptimeSec,
        cpu: {
          cores: cpuCores,
          load1m: Number(loadAvg[0].toFixed(2)),
          load5m: Number(loadAvg[1].toFixed(2)),
          load15m: Number(loadAvg[2].toFixed(2)),
          usagePercent: cpuUsagePercent,
        },
        memory: {
          totalBytes: totalMemBytes,
          usedBytes: usedMemBytes,
          freeBytes: freeMemBytes,
          usagePercent: memUsagePercent,
          processRssBytes: procMem.rss,
          processHeapUsedBytes: procMem.heapUsed,
          processHeapTotalBytes: procMem.heapTotal,
        },
        disk: {
          totalBytes: diskTotalBytes,
          usedBytes: diskUsedBytes,
          freeBytes: diskFreeBytes,
          usagePercent: diskUsagePercent,
        },
        database: {
          configured: dbProbe.configured,
          reachable: dbProbe.reachable,
          host: dbProbe.host,
          latencyMs: dbLatencyMs,
          persistence: ServerStateStore.getPersistenceInfo(),
          status: dbProbe.reachable ? "Operational" : dbProbe.configured ? "Unreachable" : "Not Configured",
        },
        services: {
          apiServer: { status: "Operational", uptimeSeconds: uptimeSec },
          rateLimiter: getRateLimiterStatus(),
          lakeStorage: arrowFlightEngine.getLakeStorageStatus(),
          connectorScheduler: getConnectorSchedulerStatus(),
          aiEngine: {
            status: freeLlmConfigured ? "Operational" : "Free Open-Source Key Needed",
            configured: freeLlmConfigured,
            activeProvider: llmCatalog.activeProvider,
            activeModel: llmCatalog.activeModel,
            policy: "FREE_OPEN_SOURCE_ONLY",
          },
          pythonRuntime: {
            status: pythonInfo.available ? "Operational" : "Unavailable",
            version: pythonInfo.version,
          },
          workerQueue: {
            status: "Operational",
            totalJobs: allJobs.length,
            runningJobs: allJobs.filter((j: any) => j.status === "RUNNING").length,
            queuedJobs: allJobs.filter((j: any) => j.status === "PENDING").length,
          },
          arrowEngine: {
            status: "Operational",
            registeredTables: arrowCatalog.length,
          },
        },
      })
    );
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

telemetryRouter.get("/microvm/pods", async (_req, res) => {
  try {
    const procMem = process.memoryUsage();
    const uptimeSec = Math.floor(process.uptime());
    const loadAvg = os.loadavg();
    const cpuCores = os.cpus().length || 1;
    const cpuPct = Math.min(100, Math.round((loadAvg[0] / cpuCores) * 100 * 10) / 10);
    const allJobs = backgroundWorkerQueue.getAllJobs();
    const runningJobs = allJobs.filter((j: any) => j.status === "RUNNING").length;
    const completedJobs = allJobs.filter((j: any) => j.status === "COMPLETED").length;
    const arrowCatalog = arrowFlightEngine.getCatalog();
    const pythonInfo = checkPythonRuntime();
    const llmCatalog = llmRouter.getProviderCatalog();
    const freeLlmConfigured = llmCatalog.isAnyConfigured;

    const services = [
      {
        id: "node-api-server",
        name: "Express API Runtime",
        type: "Node.js Process",
        status: "Running",
        cpuPercent: cpuPct,
        memoryMb: Math.round(procMem.rss / (1024 * 1024)),
        heapMb: Math.round(procMem.heapUsed / (1024 * 1024)),
        uptimeSeconds: uptimeSec,
        detail: `${process.version} on ${process.platform} (${cpuCores} vCPU)`,
      },
      {
        id: "background-worker-queue",
        name: "Background Worker Queue",
        type: "PostgreSQL FOR UPDATE SKIP LOCKED + Threads",
        status: runningJobs > 0 ? "Processing" : "Idle",
        cpuPercent: runningJobs > 0 ? cpuPct : 0,
        memoryMb: Math.round(procMem.external / (1024 * 1024)),
        uptimeSeconds: uptimeSec,
        detail: `${runningJobs} running · ${completedJobs} completed · ${allJobs.length} total jobs`,
      },
      {
        id: "arrow-flight-engine",
        name: "DuckDB / Parquet Columnar Engine",
        type: "Query Runtime",
        status: "Running",
        cpuPercent: 0,
        memoryMb: Math.round(procMem.arrayBuffers / (1024 * 1024)),
        uptimeSeconds: uptimeSec,
        detail: `${arrowCatalog.length} registered table${arrowCatalog.length === 1 ? "" : "s"}`,
      },
      {
        id: "python-compute-runtime",
        name: "Python Scientific Runtime",
        type: "Deterministic SciPy/Statsmodels Worker",
        status: pythonInfo.available ? "Ready" : "Unavailable",
        cpuPercent: 0,
        memoryMb: 0,
        uptimeSeconds: uptimeSec,
        detail: pythonInfo.version || "python3 binary not detected",
      },
      {
        id: "open-source-llm-gateway",
        name: "Free Open-Source LLM Service",
        type: "Open-Weight Model Router ($0 Cost)",
        status: freeLlmConfigured ? "Configured" : "Not Configured",
        cpuPercent: 0,
        memoryMb: 0,
        uptimeSeconds: uptimeSec,
        detail: freeLlmConfigured
          ? `${llmCatalog.activeProvider} (${llmCatalog.activeModel})`
          : "Set GROQ_API_KEY, OPENROUTER_API_KEY, HF_API_KEY, or OLLAMA_HOST",
      },
    ];

    return res.json(successResponse({ services, pods: services }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});
