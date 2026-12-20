import { useState, useEffect, useCallback } from "react";
import { RefreshCw, AlertCircle, CheckCircle2, AlertTriangle, Server, Database, Cpu, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthStore } from "@/stores/authStore";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val < 10 && idx > 0 ? val.toFixed(2) : val.toFixed(1)} ${units[idx]}`;
}

function formatUptime(seconds: number): string {
  if (!seconds || seconds < 0) return "0m";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${seconds % 60}s`;
}

function statusMeta(status: string | undefined, okOverride?: boolean) {
  if (okOverride === true || status === "Operational" || status === "Ready" || status === "Running" || status === "Configured") {
    return { color: "text-emerald-400", Icon: CheckCircle2, label: status || "Operational" };
  }
  if (
    status === "Unreachable" ||
    status === "Degraded" ||
    status === "Unavailable" ||
    okOverride === false
  ) {
    return { color: "text-rose-400", Icon: AlertCircle, label: status || "Unavailable" };
  }
  return { color: "text-amber-400", Icon: AlertTriangle, label: status || "Checking" };
}

export default function AdminSystem() {
  const { session } = useAuthStore();
  const token = session?.access_token;

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<any>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const loadMetrics = useCallback(async () => {
    if (!token) return;
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/telemetry/metrics", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setErrorMsg(json?.meta?.error || "Failed to load system metrics.");
        return;
      }
      setTelemetry(json.data);
      setLastChecked(new Date());
    } catch (err: any) {
      setErrorMsg(err?.message || "Unable to reach server telemetry endpoint.");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(loadMetrics, 15000);
    return () => clearInterval(id);
  }, [autoRefresh, loadMetrics]);

  const cpuPct = telemetry?.cpu?.usagePercent ?? 0;
  const memPct = telemetry?.memory?.usagePercent ?? 0;
  const diskPct = telemetry?.disk?.usagePercent ?? 0;

  const persistence = telemetry?.database?.persistence;
  const workerQueue = telemetry?.services?.workerQueue;
  const arrowEngine = telemetry?.services?.arrowEngine;
  const aiEngine = telemetry?.services?.aiEngine;
  const pyRuntime = telemetry?.services?.pythonRuntime;
  const rateLimiter = telemetry?.services?.rateLimiter;
  const scheduler = telemetry?.services?.connectorScheduler;

  const serviceRows = [
    {
      name: "Express API Server",
      status: telemetry?.services?.apiServer?.status,
      detail: telemetry ? `${telemetry.nodeVersion} · ${telemetry.platform} · ${telemetry.environment}` : "—",
    },
    {
      name: "Primary Database",
      status: telemetry?.database?.status,
      ok: telemetry?.database?.reachable ? true : telemetry?.database?.configured ? false : undefined,
      detail: telemetry?.database?.host
        ? `${telemetry.database.host}${telemetry.database.latencyMs != null ? ` · ${telemetry.database.latencyMs}ms` : ""}`
        : persistence?.mode || "Not configured",
    },
    {
      name: "Persistence Layer",
      status: persistence?.strictPostgresOnly ? "Strict Postgres" : persistence?.postgresConfigured ? "Postgres Active" : "Fallback Mode",
      ok: persistence?.postgresConfigured ? true : undefined,
      detail: persistence
        ? `Strict mode: ${persistence.strictPostgresOnly ? "Enabled" : "Disabled"}${persistence.backend ? ` · ${persistence.backend}` : ""}`
        : "—",
    },
    {
      name: "Open-Source LLM Router",
      status: aiEngine?.status,
      ok: aiEngine?.configured ? true : undefined,
      detail: aiEngine?.configured
        ? `${aiEngine.activeProvider || "Configured"} · ${aiEngine.activeModel || "default"}`
        : "No provider API key configured",
    },
    {
      name: "Python Scientific Runtime",
      status: pyRuntime?.status,
      ok: pyRuntime?.status === "Operational" ? true : false,
      detail: pyRuntime?.version || "python3 binary not found",
    },
    {
      name: "Background Worker Queue",
      status: workerQueue?.status,
      ok: workerQueue ? true : undefined,
      detail: workerQueue
        ? `${workerQueue.runningJobs ?? 0} running · ${workerQueue.queuedJobs ?? 0} queued · ${workerQueue.totalJobs ?? 0} total`
        : "—",
    },
    {
      name: "Arrow / DuckDB Engine",
      status: arrowEngine?.status,
      ok: arrowEngine ? true : undefined,
      detail: arrowEngine ? `${arrowEngine.registeredTables ?? 0} registered tables` : "—",
    },
    {
      name: "Rate Limiter",
      status: rateLimiter?.enabled === false ? "Disabled" : rateLimiter ? "Operational" : undefined,
      ok: rateLimiter ? rateLimiter.enabled !== false : undefined,
      detail: rateLimiter?.store || rateLimiter?.mode || "In-process / distributed guard",
    },
    {
      name: "Connector Scheduler",
      status: scheduler?.running ? "Running" : scheduler ? "Idle" : undefined,
      ok: scheduler ? true : undefined,
      detail: scheduler
        ? `${scheduler.scheduledCount ?? scheduler.jobs ?? 0} scheduled syncs`
        : "—",
    },
  ];

  if (isLoading && !telemetry) {
    return (
      <div className="space-y-6 pb-10">
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-5">
          <Skeleton className="h-7 w-48 bg-zinc-800/60" />
          <Skeleton className="h-9 w-40 bg-zinc-800/60" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl bg-zinc-800/50" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-xl bg-zinc-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">System Health</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Live OS, Node.js process, database, worker queue, and compute probes
            {lastChecked && (
              <span className="text-zinc-500 font-mono tabular-nums">
                {" "}
                · Checked {lastChecked.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              autoRefresh
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Auto-refresh: {autoRefresh ? "On (15s)" : "Off"}
          </button>
          <Button
            onClick={loadMetrics}
            disabled={isRefreshing}
            variant="outline"
            size="sm"
            className="h-8 bg-[#111114] border-zinc-800 hover:bg-zinc-800 text-zinc-200 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-800/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <Button variant="ghost" size="sm" onClick={loadMetrics} className="h-7 text-xs text-rose-200">
            Retry
          </Button>
        </div>
      )}

      {/* Key Runtime Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-xl border border-zinc-800/80 bg-zinc-800/80 overflow-hidden">
        <div className="bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Database Latency</span>
            <Database className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-50">
            {telemetry?.database?.latencyMs != null ? `${telemetry.database.latencyMs}ms` : "—"}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">{telemetry?.database?.status || "Unknown"}</p>
        </div>

        <div className="bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Node Heap Used</span>
            <Cpu className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-50">
            {telemetry ? formatBytes(telemetry.memory.processHeapUsedBytes) : "—"}
          </div>
          <p className="mt-1 text-[11px] font-mono tabular-nums text-zinc-500">
            RSS {telemetry ? formatBytes(telemetry.memory.processRssBytes) : "—"} / Heap{" "}
            {telemetry ? formatBytes(telemetry.memory.processHeapTotalBytes) : "—"}
          </p>
        </div>

        <div className="bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Process Uptime</span>
            <Server className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-50">
            {telemetry ? formatUptime(telemetry.uptimeSeconds) : "—"}
          </div>
          <p className="mt-1 text-[11px] font-mono text-zinc-500">
            {telemetry ? `${telemetry.nodeVersion} · ${telemetry.environment}` : "—"}
          </p>
        </div>

        <div className="bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>App Version</span>
            <Layers className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-50">
            {telemetry ? `v${telemetry.version}` : "—"}
          </div>
          <p className="mt-1 text-[11px] font-mono tabular-nums text-zinc-500">
            Load avg {telemetry ? `${telemetry.cpu.load1m} / ${telemetry.cpu.load5m} / ${telemetry.cpu.load15m}` : "—"}
          </p>
        </div>
      </div>

      {/* Host Resource Utilization */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Host Resource Utilization</h2>
          <p className="text-xs text-zinc-400 mt-0.5">Live OS measurements from the application host.</p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-300 font-medium">CPU ({telemetry?.cpu?.cores ?? "—"} cores)</span>
              <span className="text-zinc-400 font-mono tabular-nums">{telemetry ? `${cpuPct}%` : "—"}</span>
            </div>
            <Progress
              value={cpuPct}
              className="h-2 bg-zinc-800"
              indicatorClassName={cpuPct > 80 ? "bg-rose-500" : cpuPct > 60 ? "bg-amber-500" : "bg-zinc-200"}
            />
            <p className="text-[11px] font-mono tabular-nums text-zinc-500">
              1m load: {telemetry?.cpu?.load1m ?? "—"}
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-300 font-medium">Host Memory</span>
              <span className="text-zinc-400 font-mono tabular-nums">{telemetry ? `${memPct}%` : "—"}</span>
            </div>
            <Progress
              value={memPct}
              className="h-2 bg-zinc-800"
              indicatorClassName={memPct > 85 ? "bg-rose-500" : memPct > 70 ? "bg-amber-500" : "bg-emerald-500"}
            />
            <p className="text-[11px] font-mono tabular-nums text-zinc-500">
              {telemetry ? `${formatBytes(telemetry.memory.usedBytes)} / ${formatBytes(telemetry.memory.totalBytes)}` : "—"}
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-300 font-medium">Disk Capacity (/)</span>
              <span className="text-zinc-400 font-mono tabular-nums">
                {telemetry && telemetry.disk?.totalBytes > 0 ? `${diskPct}%` : "N/A"}
              </span>
            </div>
            <Progress
              value={diskPct}
              className="h-2 bg-zinc-800"
              indicatorClassName={diskPct > 85 ? "bg-rose-500" : "bg-cyan-500"}
            />
            <p className="text-[11px] font-mono tabular-nums text-zinc-500">
              {telemetry && telemetry.disk?.totalBytes > 0
                ? `${formatBytes(telemetry.disk.usedBytes)} / ${formatBytes(telemetry.disk.totalBytes)}`
                : "Unavailable on host"}
            </p>
          </div>
        </div>
      </div>

      {/* Live Services Matrix */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800/80">
          <h2 className="text-sm font-semibold text-zinc-100">Runtime Subsystems</h2>
          <p className="text-[11px] text-zinc-500">Verified live status reported by the backend telemetry route.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-[#09090b]/60 border-b border-zinc-800/80 text-[11px] text-zinc-500">
              <tr>
                <th className="px-5 py-2.5 font-medium">Subsystem</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {serviceRows.map((row) => {
                const { color, Icon, label } = statusMeta(row.status, row.ok);
                return (
                  <tr key={row.name} className="h-10 hover:bg-zinc-900/50 transition-colors">
                    <td className="px-5 py-2 font-medium text-zinc-200 whitespace-nowrap">{row.name}</td>
                    <td className="px-5 py-2 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 font-medium ${color}`}>
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        {label}
                      </span>
                    </td>
                    <td className="px-5 py-2 font-mono text-[11px] text-zinc-400">{row.detail}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
