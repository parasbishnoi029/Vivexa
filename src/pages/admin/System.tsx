import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Server, Database, Zap, HardDrive, CheckCircle2, AlertTriangle, AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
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

export default function AdminSystem() {
  const { session } = useAuthStore();
  const token = session?.access_token;

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<any>(null);

  const loadMetrics = async () => {
    if (!token) return;
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/telemetry/metrics", {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setErrorMsg(json?.meta?.error || "Failed to load system metrics.");
        return;
      }
      setTelemetry(json.data);
    } catch (err: any) {
      setErrorMsg(err?.message || "Unable to reach server telemetry endpoint.");
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadMetrics();
  }, [token]);

  const renderStatusCard = (label: string, value: string, icon: any, status: "good" | "warn" | "error" = "good") => {
    const statusColor = status === "good" ? "text-emerald-500" : status === "warn" ? "text-amber-500" : "text-rose-500";
    const StatusIcon = status === "good" ? CheckCircle2 : status === "warn" ? AlertTriangle : AlertCircle;

    return (
      <Card className="bg-[#111114] border-zinc-800/80">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-zinc-300">{label}</CardTitle>
          <div className="p-2 bg-zinc-800/50 rounded-lg">{icon}</div>
        </CardHeader>
        <CardContent>
          <div className="text-xl font-bold text-zinc-50">{value}</div>
          <p className={`text-xs font-medium flex items-center gap-1 mt-1 ${statusColor}`}>
            <StatusIcon className="h-3 w-3" />
            {status === "good" ? "Healthy" : status === "warn" ? "Attention" : "Unavailable"}
          </p>
        </CardContent>
      </Card>
    );
  };

  const cpuPct = telemetry?.cpu?.usagePercent ?? 0;
  const memPct = telemetry?.memory?.usagePercent ?? 0;
  const diskPct = telemetry?.disk?.usagePercent ?? 0;
  const dbStatus = telemetry?.database?.status || (telemetry ? "Unknown" : "Loading...");
  const aiStatus = telemetry?.services?.aiEngine?.status || (telemetry ? "Unknown" : "Loading...");
  const pyStatus = telemetry?.services?.pythonRuntime?.status || (telemetry ? "Unknown" : "Loading...");

  return (
    <div className="space-y-6 pb-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50 flex items-center gap-2">
            <Server className="h-6 w-6 text-zinc-200" />
            System Health & Status
          </h1>
          <p className="text-sm text-zinc-400 mt-1">Live OS, Node.js runtime, Python runtime, and database probes.</p>
        </div>
        <Button
          onClick={loadMetrics}
          disabled={isRefreshing}
          variant="outline"
          className="bg-[#111114] border-zinc-700 hover:bg-zinc-800 text-zinc-300 w-fit"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh Status
        </Button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/50 text-rose-300 text-xs">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {renderStatusCard(
          "API Runtime",
          telemetry?.services?.apiServer?.status || "Loading...",
          <Server className="h-5 w-5 text-zinc-200" />,
          telemetry ? "good" : "warn"
        )}
        {renderStatusCard(
          "Supabase Database",
          dbStatus,
          <Database className="h-5 w-5 text-cyan-400" />,
          telemetry?.database?.reachable ? "good" : telemetry?.database?.configured ? "error" : "warn"
        )}
        {renderStatusCard(
          "Free Open-Source LLM",
          aiStatus,
          <Zap className="h-5 w-5 text-amber-400" />,
          telemetry?.services?.aiEngine?.configured ? "good" : "warn"
        )}
        {renderStatusCard(
          "Python Compute",
          pyStatus,
          <HardDrive className="h-5 w-5 text-emerald-400" />,
          pyStatus === "Operational" ? "good" : "warn"
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="bg-[#111114] border-zinc-800/80">
          <CardHeader>
            <CardTitle className="text-lg text-zinc-50">Host Resource Utilization</CardTitle>
            <CardDescription>Live measurements from the server OS and filesystem</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-zinc-300 font-medium">CPU Load ({telemetry?.cpu?.cores ?? "—"} cores)</span>
                <span className="text-zinc-400 font-mono">
                  {telemetry ? `${cpuPct}% (1m load: ${telemetry.cpu.load1m})` : "—"}
                </span>
              </div>
              <Progress value={cpuPct} className="h-2 bg-zinc-800" indicatorClassName={cpuPct > 80 ? "bg-rose-500" : "bg-zinc-200"} />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-zinc-300 font-medium">Host Memory</span>
                <span className="text-zinc-400 font-mono">
                  {telemetry
                    ? `${memPct}% (${formatBytes(telemetry.memory.usedBytes)} / ${formatBytes(telemetry.memory.totalBytes)})`
                    : "—"}
                </span>
              </div>
              <Progress value={memPct} className="h-2 bg-zinc-800" indicatorClassName={memPct > 85 ? "bg-rose-500" : "bg-emerald-500"} />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-zinc-300 font-medium">Disk Capacity (/)</span>
                <span className="text-zinc-400 font-mono">
                  {telemetry && telemetry.disk?.totalBytes > 0
                    ? `${diskPct}% (${formatBytes(telemetry.disk.usedBytes)} / ${formatBytes(telemetry.disk.totalBytes)})`
                    : "Unavailable"}
                </span>
              </div>
              <Progress value={diskPct} className="h-2 bg-zinc-800" indicatorClassName="bg-cyan-500" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80">
          <CardHeader>
            <CardTitle className="text-lg text-zinc-50">Process & Database Diagnostics</CardTitle>
            <CardDescription>Verified server runtime parameters</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-[#09090b]/60 rounded-xl border border-zinc-800/70">
                <p className="text-xs text-zinc-400 font-medium mb-1 uppercase tracking-wider">Database Latency</p>
                <p className="text-2xl font-bold text-zinc-50 font-mono">
                  {telemetry?.database?.latencyMs != null ? `${telemetry.database.latencyMs}ms` : "N/A"}
                </p>
              </div>
              <div className="p-4 bg-[#09090b]/60 rounded-xl border border-zinc-800/70">
                <p className="text-xs text-zinc-400 font-medium mb-1 uppercase tracking-wider">Node Heap Used</p>
                <p className="text-2xl font-bold text-zinc-50 font-mono">
                  {telemetry ? formatBytes(telemetry.memory.processHeapUsedBytes) : "—"}
                </p>
              </div>
              <div className="p-4 bg-[#09090b]/60 rounded-xl border border-zinc-800/70">
                <p className="text-xs text-zinc-400 font-medium mb-1 uppercase tracking-wider">Process Uptime</p>
                <p className="text-2xl font-bold text-zinc-50 font-mono">
                  {telemetry ? formatUptime(telemetry.uptimeSeconds) : "—"}
                </p>
              </div>
              <div className="p-4 bg-[#09090b]/60 rounded-xl border border-zinc-800/70">
                <p className="text-xs text-zinc-400 font-medium mb-1 uppercase tracking-wider">App Version</p>
                <p className="text-2xl font-bold text-zinc-50 font-mono">
                  {telemetry ? `v${telemetry.version}` : "—"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
