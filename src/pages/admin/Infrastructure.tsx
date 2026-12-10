import { useState, useEffect } from "react";
import { Server, Cpu, HardDrive, Database, Activity, RefreshCw, Zap, Network, Shield, Cloud } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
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
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${seconds % 60}s`;
}

export default function AdminInfrastructure() {
  const { session } = useAuthStore();
  const token = session?.access_token;

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [metrics, setMetrics] = useState<{
    cpuLoadPct: number;
    cpuCores: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    rssBytes: number;
    uptimeSeconds: number;
    datasetStorageBytes: number;
    datasetCount: number;
    dbStatus: string;
    dbHost: string | null;
    dbLatencyMs: number | null;
    nodeVersion: string;
    services: any[];
  }>({
    cpuLoadPct: 0,
    cpuCores: 0,
    heapUsedBytes: 0,
    heapTotalBytes: 0,
    rssBytes: 0,
    uptimeSeconds: 0,
    datasetStorageBytes: 0,
    datasetCount: 0,
    dbStatus: "Checking",
    dbHost: null,
    dbLatencyMs: null,
    nodeVersion: "—",
    services: []
  });

  const fetchLiveTelemetry = async (showToast = false) => {
    if (!token) return;
    setIsRefreshing(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [resMetrics, resPods, { data: datasets }] = await Promise.all([
        fetch("/api/v1/telemetry/metrics", { headers }),
        fetch("/api/v1/telemetry/microvm/pods", { headers }),
        supabase.from("datasets").select("size_bytes")
      ]);

      const jsonMetrics = resMetrics.ok ? await resMetrics.json() : null;
      const jsonPods = resPods.ok ? await resPods.json() : null;

      const totalStorageBytes = (datasets || []).reduce((acc, curr) => acc + (Number(curr.size_bytes) || 0), 0);
      const d = jsonMetrics?.data;
      const serviceList = jsonPods?.data?.services || jsonPods?.data?.pods || [];

      if (d) {
        setMetrics({
          cpuLoadPct: d.cpu?.usagePercent ?? 0,
          cpuCores: d.cpu?.cores ?? 0,
          heapUsedBytes: d.memory?.processHeapUsedBytes ?? 0,
          heapTotalBytes: d.memory?.processHeapTotalBytes ?? 0,
          rssBytes: d.memory?.processRssBytes ?? 0,
          uptimeSeconds: d.uptimeSeconds ?? 0,
          datasetStorageBytes: totalStorageBytes,
          datasetCount: (datasets || []).length,
          dbStatus: d.database?.status || "Unknown",
          dbHost: d.database?.host || null,
          dbLatencyMs: d.database?.latencyMs ?? null,
          nodeVersion: d.nodeVersion || "—",
          services: serviceList
        });
        if (showToast) toast.success("Runtime telemetry refreshed.");
      }
    } catch (err) {
      console.warn("Telemetry fetch error:", err);
      if (showToast) toast.error("Failed to fetch runtime telemetry.");
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchLiveTelemetry(false);
  }, [token]);

  const heapPct = metrics.heapTotalBytes > 0
    ? Math.min(100, Math.round((metrics.heapUsedBytes / metrics.heapTotalBytes) * 100))
    : 0;

  return (
    <div className="space-y-6 pb-12 max-w-7xl mx-auto font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-zinc-50 flex items-center gap-2">
            <Server className="h-6 w-6 text-zinc-200" />
            Runtime & Infrastructure Monitor
          </h1>
          <p className="text-sm text-zinc-400 mt-1">Live server CPU, process memory, dataset volume, and active runtime services.</p>
        </div>
        <Button
          onClick={() => fetchLiveTelemetry(true)}
          disabled={isRefreshing}
          variant="outline"
          className="bg-[#111114] border-zinc-700 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh Status
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-[#111114] border-zinc-800/80">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Host CPU Load</span>
              <Cpu className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-extrabold text-zinc-50 font-mono">{metrics.cpuLoadPct.toFixed(1)}%</p>
            <span className="text-xs text-zinc-400 font-medium">
              {metrics.cpuCores} vCPU · Uptime {formatUptime(metrics.uptimeSeconds)}
            </span>
            <Progress value={metrics.cpuLoadPct} className="h-1 mt-3 bg-zinc-800" indicatorClassName="bg-emerald-500" />
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Process Heap</span>
              <Activity className="h-4 w-4 text-cyan-400" />
            </div>
            <p className="text-2xl font-extrabold text-zinc-50 font-mono">{formatBytes(metrics.heapUsedBytes)}</p>
            <span className="text-xs text-zinc-400 font-medium">
              Allocated: {formatBytes(metrics.heapTotalBytes)} ({heapPct}%) · RSS {formatBytes(metrics.rssBytes)}
            </span>
            <Progress value={heapPct} className="h-1 mt-3 bg-zinc-800" indicatorClassName="bg-cyan-500" />
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Database Connection</span>
              <Database className="h-4 w-4 text-zinc-200" />
            </div>
            <p className="text-2xl font-extrabold text-zinc-50">{metrics.dbStatus}</p>
            <span className="text-xs text-zinc-400 font-medium truncate block">
              {metrics.dbLatencyMs != null ? `Latency: ${metrics.dbLatencyMs}ms` : metrics.dbHost || "No DB probe"}
            </span>
            <Progress value={metrics.dbStatus === "Operational" ? 100 : 0} className="h-1 mt-3 bg-zinc-800" indicatorClassName="bg-zinc-200" />
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Dataset Volume</span>
              <HardDrive className="h-4 w-4 text-zinc-200" />
            </div>
            <p className="text-2xl font-extrabold text-zinc-50 font-mono">{formatBytes(metrics.datasetStorageBytes)}</p>
            <span className="text-xs text-zinc-400 font-medium">
              {metrics.datasetCount} persisted dataset{metrics.datasetCount === 1 ? "" : "s"}
            </span>
            <Progress
              value={metrics.datasetStorageBytes > 0 ? Math.min(100, Math.max(2, (metrics.datasetStorageBytes / (1024 * 1024 * 1024)) * 10)) : 0}
              className="h-1 mt-3 bg-zinc-800"
              indicatorClassName="bg-zinc-400"
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <Card className="bg-[#111114] border-zinc-800/80">
          <CardHeader>
            <CardTitle className="text-lg text-zinc-50 flex items-center gap-2">
              <Network className="h-5 w-5 text-zinc-200" /> Active Runtime Services
            </CardTitle>
            <CardDescription>Live processes and engines running on this server</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {metrics.services.length === 0 ? (
                <div className="p-4 text-xs text-zinc-500">No runtime services reported yet.</div>
              ) : (
                metrics.services.map((svc) => (
                  <div key={svc.id} className="flex items-center justify-between p-3.5 bg-[#09090b]/60 border border-zinc-800 rounded-xl text-xs gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Zap className="h-4 w-4 text-zinc-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-zinc-50 truncate">{svc.name}</p>
                        <p className="text-[11px] text-zinc-400 font-mono truncate">
                          {svc.detail}{svc.memoryMb > 0 ? ` · ${svc.memoryMb} MB RAM` : ""}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 bg-zinc-800 text-zinc-200 text-[10px] font-semibold rounded border border-zinc-700 uppercase tracking-wider shrink-0">
                      {svc.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80">
          <CardHeader>
            <CardTitle className="text-lg text-zinc-50 flex items-center gap-2">
              <Shield className="h-5 w-5 text-emerald-400" /> Server Environment & Security
            </CardTitle>
            <CardDescription>Verified runtime configuration</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3.5 bg-[#09090b]/60 border border-zinc-800 rounded-xl text-xs">
                <div className="flex items-center gap-3">
                  <Cloud className="h-4 w-4 text-zinc-400 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-zinc-50">HTTP Server Runtime</p>
                    <p className="text-[11px] text-zinc-500 font-mono">Node {metrics.nodeVersion} · Port 3000</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 text-[10px] font-bold rounded border border-emerald-500/20 uppercase tracking-wider">Active</span>
              </div>
              <div className="flex items-center justify-between p-3.5 bg-[#09090b]/60 border border-zinc-800 rounded-xl text-xs">
                <div className="flex items-center gap-3">
                  <Shield className="h-4 w-4 text-zinc-200 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-zinc-50">Admin RBAC & Rate Limiting</p>
                    <p className="text-[11px] text-zinc-500">Server-side auth + admin role guard active on /api/v1/admin/*</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 text-[10px] font-bold rounded border border-emerald-500/20 uppercase tracking-wider">Enforced</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
