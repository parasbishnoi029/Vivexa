import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Users,
  HardDrive,
  Database,
  Zap,
  RefreshCw,
  ShieldCheck,
  Download,
  Cpu,
  ArrowRight,
  AlertCircle,
  CreditCard,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthStore } from "@/stores/authStore";
import { supabase } from "@/lib/supabase";
import { clientLogger } from "@/lib/clientLogger";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart as RePieChart,
  Pie,
  Cell,
} from "recharts";
import { toast } from "sonner";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val < 10 && idx > 0 ? val.toFixed(2) : val.toFixed(1)} ${units[idx]}`;
}

export default function AdminDashboard() {
  const { session } = useAuthStore();
  const token = session?.access_token;

  const [stats, setStats] = useState({
    totalUsers: 0,
    activeUsers: 0,
    pendingInvitations: 0,
    pendingUpgrades: 0,
    organizations: 0,
    workspaces: 0,
    adminAccounts: 0,
    storageBytes: 0,
    aiUsage: 0,
    apiUsage: 0,
    reports: 0,
    projects: 0,
    datasets: 0,
    mrrProjection: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chartData, setChartData] = useState<any[]>([]);
  const [resourcePieData, setResourcePieData] = useState<{ name: string; value: number; color: string }[]>([]);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const loadDashboardData = useCallback(async () => {
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const { data: logs } = await supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      setRecentLogs(logs ? logs.slice(0, 10) : []);

      let serverStats: any = null;
      let serverUsers: any[] = [];
      let pendingUpgrades = 0;

      if (token) {
        try {
          const [statsRes, usersRes, reqRes] = await Promise.all([
            fetch("/api/v1/admin/stats", { headers: { Authorization: `Bearer ${token}` } }),
            fetch("/api/v1/admin/users", { headers: { Authorization: `Bearer ${token}` } }),
            fetch("/api/v1/admin/upgrade-requests", { headers: { Authorization: `Bearer ${token}` } }),
          ]);
          if (statsRes.ok) {
            const json = await statsRes.json();
            if (json.success && json.data) serverStats = json.data;
          }
          if (usersRes.ok) {
            const uJson = await usersRes.json();
            if (uJson.success && Array.isArray(uJson.data)) serverUsers = uJson.data;
          }
          if (reqRes.ok) {
            const rJson = await reqRes.json();
            if (rJson.success && Array.isArray(rJson.data)) {
              pendingUpgrades = rJson.data.filter((r: any) => r.status === "pending").length;
            }
          }
        } catch (e) {
          clientLogger.warn("admin_dashboard_api_warning", { error: e instanceof Error ? e.message : String(e) });
        }
      }

      const [
        { count: projectCount },
        { count: datasetCount },
        { data: datasetSizes },
        { data: userProfiles },
        { count: workspaceCount },
        { count: aiCount },
        { count: reportCount },
        { count: orgCount },
      ] = await Promise.all([
        supabase.from("projects").select("*", { count: "exact", head: true }),
        supabase.from("datasets").select("*", { count: "exact", head: true }),
        supabase.from("datasets").select("size_bytes"),
        supabase.from("profiles").select("id, email, role, plan, status"),
        supabase.from("workspaces").select("*", { count: "exact", head: true }),
        supabase.from("ai_conversations").select("*", { count: "exact", head: true }),
        supabase.from("reports").select("*", { count: "exact", head: true }),
        supabase.from("organizations").select("*", { count: "exact", head: true }),
      ]);

      const totalStorageBytes = (datasetSizes || []).reduce((acc, curr) => acc + (Number(curr.size_bytes) || 0), 0);
      const activeUsersList = serverUsers.length > 0 ? serverUsers : userProfiles || [];
      const totalUserCount = activeUsersList.length > 0 ? activeUsersList.length : serverStats?.totalUsers || 0;
      const activeUserCount = activeUsersList.filter(
        (u: any) => u.status !== "suspended" && u.status !== "inactive"
      ).length;

      let totalMrr = 0;
      activeUsersList.forEach((u: any) => {
        const planName = (u.plan || "").toLowerCase();
        if (planName.includes("enterprise")) totalMrr += 499;
        else if (planName.includes("team")) totalMrr += 149;
        else if (planName.includes("pro")) totalMrr += 49;
      });

      const realAiLogs = (logs || []).filter(
        (l) => l.resource_type === "ai" || l.action?.toLowerCase().includes("ai")
      ).length;
      const realAiUsage = Math.max(serverStats?.aiUsage || 0, aiCount || 0, realAiLogs);

      setStats({
        totalUsers: totalUserCount,
        activeUsers: activeUserCount,
        pendingInvitations: typeof serverStats?.pendingInvitations === "number" ? serverStats.pendingInvitations : 0,
        pendingUpgrades,
        organizations: Math.max(serverStats?.organizations || 0, orgCount || 0),
        workspaces: Math.max(serverStats?.workspaces || 0, workspaceCount || 0),
        adminAccounts: activeUsersList.filter((u: any) => (u.role || "").toLowerCase().includes("admin")).length,
        storageBytes: totalStorageBytes,
        aiUsage: realAiUsage,
        apiUsage: Math.max(serverStats?.apiUsage || 0, (logs || []).length),
        reports: Math.max(serverStats?.reports || 0, reportCount || 0),
        projects: Math.max(serverStats?.projects || 0, projectCount || 0),
        datasets: Math.max(serverStats?.datasets || 0, datasetCount || 0),
        mrrProjection: totalMrr,
      });

      const jsDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const dayDataMap: Record<string, { requests: number; users: Set<string>; compute: number }> = {};
      const last7Days: { name: string; dateStr: string }[] = [];

      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split("T")[0];
        last7Days.push({ name: jsDays[d.getDay()], dateStr });
        dayDataMap[dateStr] = { requests: 0, users: new Set(), compute: 0 };
      }

      if (logs && logs.length > 0) {
        logs.forEach((log) => {
          const logDate = (log.created_at || "").split("T")[0];
          if (dayDataMap[logDate]) {
            dayDataMap[logDate].requests += 1;
            if (log.user_email || log.user_id) {
              dayDataMap[logDate].users.add(log.user_email || log.user_id);
            }
            if (["compute", "dataset", "lakehouse", "notebook"].includes(log.resource_type)) {
              dayDataMap[logDate].compute += 1;
            }
          }
        });
      }

      setChartData(
        last7Days.map((d) => {
          const entry = dayDataMap[d.dateStr];
          return {
            name: d.name,
            dateStr: d.dateStr,
            requests: entry.requests,
            users: entry.users.size,
            compute: entry.compute,
          };
        })
      );

      setResourcePieData(
        [
          { name: "Datasets", value: datasetCount || 0, color: "#6366f1" },
          { name: "Projects", value: projectCount || 0, color: "#10b981" },
          { name: "Reports", value: reportCount || 0, color: "#06b6d4" },
          { name: "Audit Events", value: (logs || []).length, color: "#f59e0b" },
        ].filter((x) => x.value > 0)
      );
      setLastSyncedAt(new Date());
    } catch (err: any) {
      clientLogger.warn("admin_dashboard_metrics_failed", { error: err instanceof Error ? err.message : String(err) });
      setErrorMsg(err?.message || "Failed to load platform metrics.");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const handleAdminAction = async (actionKey: string, label: string) => {
    if (!token) {
      toast.error("Active admin session required.");
      return;
    }
    setRunningAction(actionKey);
    const toastId = toast.loading(`Running ${label}...`);
    try {
      const res = await fetch("/api/v1/admin/actions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: actionKey }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.meta?.error || json?.error || `${label} failed`, { id: toastId });
        return;
      }
      toast.success(json.data?.summary || `${label} completed.`, { id: toastId });
      await loadDashboardData();
    } catch (err: any) {
      toast.error(err?.message || `${label} failed`, { id: toastId });
    } finally {
      setRunningAction(null);
    }
  };

  const handleExportSnapshot = () => {
    const snapshot = {
      timestamp: new Date().toISOString(),
      platform: "Vivexa Admin Control Plane",
      stats,
      recentAuditCount: recentLogs.length,
      resourceDistribution: resourcePieData,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Admin_Snapshot_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Snapshot exported to JSON.");
  };

  const totalResourceUnits = resourcePieData.reduce((s, r) => s + r.value, 0);

  if (isLoading) {
    return (
      <div className="space-y-6 pb-10">
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-5">
          <div className="space-y-2">
            <Skeleton className="h-7 w-52 bg-zinc-800/60" />
            <Skeleton className="h-4 w-80 bg-zinc-800/40" />
          </div>
          <Skeleton className="h-9 w-48 bg-zinc-800/60" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl bg-zinc-800/50" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Skeleton className="h-80 rounded-xl bg-zinc-800/50 lg:col-span-2" />
          <Skeleton className="h-80 rounded-xl bg-zinc-800/50" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Platform Overview</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Live database counts, audit activity, and maintenance operations
            {lastSyncedAt && (
              <span className="text-zinc-500 font-mono tabular-nums">
                {" "}
                · Synced {lastSyncedAt.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={loadDashboardData}
            disabled={isRefreshing}
            variant="outline"
            size="sm"
            className="bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            onClick={handleExportSnapshot}
            size="sm"
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-medium text-xs whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export JSON
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-800/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={loadDashboardData}
            className="h-7 text-xs text-rose-200 hover:bg-rose-900/40"
          >
            Retry
          </Button>
        </div>
      )}

      {/* Pending attention banner when upgrade requests or invites await action */}
      {stats.pendingUpgrades > 0 && (
        <Link
          to="/admin/requests"
          className="flex items-center justify-between gap-4 rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs hover:bg-amber-500/10 transition-colors"
        >
          <span className="flex items-center gap-2.5 text-amber-200">
            <CreditCard className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              <strong className="font-semibold tabular-nums">{stats.pendingUpgrades}</strong> upgrade{" "}
              {stats.pendingUpgrades === 1 ? "request awaits" : "requests await"} review.
            </span>
          </span>
          <span className="flex items-center gap-1 font-medium text-amber-300 whitespace-nowrap shrink-0">
            Review queue <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </Link>
      )}

      {/* KPI Strip — flat single elevation */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px rounded-xl border border-zinc-800/80 bg-zinc-800/80 overflow-hidden">
        <Link to="/admin/users" className="bg-[#111114] p-4 hover:bg-zinc-900/80 transition-colors">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Users</span>
            <Users className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-50">
            {stats.totalUsers.toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-400">
            <span className="text-emerald-400">{stats.activeUsers} active</span> · {stats.adminAccounts} admin
            {stats.pendingInvitations > 0 ? ` · ${stats.pendingInvitations} invited` : ""}
          </p>
        </Link>

        <Link to="/admin/datasets" className="bg-[#111114] p-4 hover:bg-zinc-900/80 transition-colors">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Dataset Storage</span>
            <Database className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-50">
            {formatBytes(stats.storageBytes)}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-400">
            {stats.datasets} dataset{stats.datasets === 1 ? "" : "s"} · {stats.projects} project
            {stats.projects === 1 ? "" : "s"}
          </p>
        </Link>

        <Link to="/admin/audit-logs" className="bg-[#111114] p-4 hover:bg-zinc-900/80 transition-colors">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>AI Conversations</span>
            <Zap className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-50">
            {stats.aiUsage.toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-400">
            {stats.apiUsage.toLocaleString()} audit event{stats.apiUsage === 1 ? "" : "s"} recorded
          </p>
        </Link>

        <Link to="/admin/requests" className="bg-[#111114] p-4 hover:bg-zinc-900/80 transition-colors">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Estimated Plan MRR</span>
            <CreditCard className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-50">
            ${stats.mrrProjection.toLocaleString("en-US")}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-400">
            {stats.organizations} org{stats.organizations === 1 ? "" : "s"} · {stats.workspaces} workspace
            {stats.workspaces === 1 ? "" : "s"}
          </p>
        </Link>
      </div>

      {/* Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex items-start justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Audit &amp; Active User Activity (7 Days)</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Daily recorded events and distinct actors from the audit trail.
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-zinc-400 shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-indigo-500" /> Events
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Actors
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="adminColorRequests" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="adminColorUsers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                <XAxis dataKey="name" stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#09090b",
                    borderColor: "#27272a",
                    borderRadius: "0.5rem",
                    fontSize: "12px",
                    color: "#f4f4f5",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="requests"
                  name="Audit Events"
                  stroke="#6366f1"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#adminColorRequests)"
                />
                <Area
                  type="monotone"
                  dataKey="users"
                  name="Active Actors"
                  stroke="#10b981"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#adminColorUsers)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 flex flex-col">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Persisted Entities</h2>
            <p className="text-xs text-zinc-400 mt-0.5">Distribution of stored platform records.</p>
          </div>

          {resourcePieData.length === 0 ? (
            <div className="flex-1 min-h-[180px] my-4 flex items-center justify-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-lg">
              No records persisted yet.
            </div>
          ) : (
            <div className="h-44 my-3 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RePieChart>
                  <Pie
                    data={resourcePieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={68}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {resourcePieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} stroke="#111114" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#09090b",
                      borderColor: "#27272a",
                      borderRadius: "0.5rem",
                      fontSize: "11px",
                      color: "#fff",
                    }}
                  />
                </RePieChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="space-y-2 border-t border-zinc-800/80 pt-3 mt-auto">
            {resourcePieData.map((entry) => (
              <div key={entry.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-zinc-300">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
                  {entry.name}
                </span>
                <span className="font-mono tabular-nums text-zinc-400">
                  {entry.value.toLocaleString()} (
                  {totalResourceUnits > 0 ? Math.round((entry.value / totalResourceUnits) * 100) : 0}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Maintenance Actions */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-200">Maintenance Actions</h2>
          <p className="text-[11px] text-zinc-500">Verified server-side cleanup and diagnostics.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => handleAdminAction("clean_temp_storage", "Clean Temp Uploads")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 whitespace-nowrap"
          >
            <HardDrive className="h-3.5 w-3.5 mr-1.5 text-zinc-400" />
            Clean Temp Storage
          </Button>
          <Button
            onClick={() => handleAdminAction("verify_services", "Verify Runtime Services")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5 mr-1.5 text-zinc-400" />
            Verify Services
          </Button>
          <Button
            onClick={() => handleAdminAction("audit_rbac", "Audit RBAC Policies")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5 mr-1.5 text-zinc-400" />
            Audit RBAC
          </Button>
          <Button
            onClick={() => handleAdminAction("gc_memory", "Check Runtime Memory")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Cpu className="h-3.5 w-3.5 mr-1.5 text-zinc-400" />
            Check Memory
          </Button>
        </div>
      </div>

      {/* Recent Audit Stream */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800/80">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Recent Audit Events</h2>
            <p className="text-[11px] text-zinc-500">Latest 10 entries from audit_logs.</p>
          </div>
          <Link
            to="/admin/audit-logs"
            className="flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentLogs.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">No audit log events have been recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#09090b]/60 border-b border-zinc-800/80 text-[11px] text-zinc-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Action</th>
                  <th className="px-5 py-2.5 font-medium">Actor</th>
                  <th className="px-5 py-2.5 font-medium">Resource</th>
                  <th className="px-5 py-2.5 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {recentLogs.map((log, idx) => (
                  <tr key={log.id || idx} className="hover:bg-zinc-900/50 transition-colors h-10">
                    <td className="px-5 py-2 font-medium text-zinc-200 max-w-xs truncate">{log.action}</td>
                    <td className="px-5 py-2 text-zinc-400 truncate max-w-[200px]">
                      {log.user_email || log.user_id || "System"}
                    </td>
                    <td className="px-5 py-2 font-mono text-[11px] text-zinc-400">
                      {log.resource_type || "system"}
                    </td>
                    <td className="px-5 py-2 text-right font-mono tabular-nums text-[11px] text-zinc-500 whitespace-nowrap">
                      {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
