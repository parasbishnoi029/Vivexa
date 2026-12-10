import { useState, useEffect } from "react";
import { motion } from "motion/react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Users, HardDrive, Activity, Database, Zap,
  PieChart, TrendingUp, RefreshCw, CheckCircle2,
  Terminal, ShieldCheck, Download, Server, Cpu
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { supabase } from "@/lib/supabase";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart as RePieChart, Pie, Cell
} from "recharts";
import { toast } from "sonner";

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06 }
  }
};

const item = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 280, damping: 24 } }
};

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
    organizations: 0,
    workspaces: 0,
    adminAccounts: 0,
    storageBytes: 0,
    aiUsage: 0,
    apiUsage: 0,
    reports: 0,
    projects: 0,
    datasets: 0,
    mrrProjection: "$0"
  });

  const [isLoading, setIsLoading] = useState(true);
  const [chartData, setChartData] = useState<any[]>([]);
  const [resourcePieData, setResourcePieData] = useState<{ name: string; value: number; color: string }[]>([]);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);

  const loadDashboardData = async () => {
    setIsRefreshing(true);
    try {
      // 1. Fetch real audit logs
      const { data: logs } = await supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      setRecentLogs(logs ? logs.slice(0, 12) : []);

      // 2. Fetch real server-side admin stats & users
      let serverStats: any = null;
      let serverUsers: any[] = [];
      if (token) {
        try {
          const [statsRes, usersRes] = await Promise.all([
            fetch("/api/v1/admin/stats", { headers: { Authorization: `Bearer ${token}` } }),
            fetch("/api/v1/admin/users", { headers: { Authorization: `Bearer ${token}` } })
          ]);
          if (statsRes.ok) {
            const json = await statsRes.json();
            if (json.success && json.data) serverStats = json.data;
          }
          if (usersRes.ok) {
            const uJson = await usersRes.json();
            if (uJson.success && Array.isArray(uJson.data)) serverUsers = uJson.data;
          }
        } catch (e) {
          console.warn("Admin stats query note:", e);
        }
      }

      // 3. Fetch real database counts
      const [
        { count: projectCount },
        { count: datasetCount },
        { data: datasetSizes },
        { data: userProfiles },
        { count: workspaceCount },
        { count: aiCount },
        { count: reportCount },
        { count: orgCount }
      ] = await Promise.all([
        supabase.from("projects").select("*", { count: "exact", head: true }),
        supabase.from("datasets").select("*", { count: "exact", head: true }),
        supabase.from("datasets").select("size_bytes"),
        supabase.from("profiles").select("id, email, role, plan, status"),
        supabase.from("workspaces").select("*", { count: "exact", head: true }),
        supabase.from("ai_conversations").select("*", { count: "exact", head: true }),
        supabase.from("reports").select("*", { count: "exact", head: true }),
        supabase.from("organizations").select("*", { count: "exact", head: true })
      ]);

      const totalStorageBytes = (datasetSizes || []).reduce((acc, curr) => acc + (Number(curr.size_bytes) || 0), 0);

      const activeUsersList = serverUsers.length > 0 ? serverUsers : (userProfiles || []);
      const totalUserCount = activeUsersList.length > 0 ? activeUsersList.length : (serverStats?.totalUsers || 0);
      const activeUserCount = activeUsersList.filter((u: any) => u.status !== "suspended" && u.status !== "inactive").length;

      // Exact MRR from actual paid plans only (Free & Starter = $0)
      let totalMrr = 0;
      activeUsersList.forEach((u: any) => {
        const planName = (u.plan || "").toLowerCase();
        if (planName.includes("enterprise")) totalMrr += 499;
        else if (planName.includes("team")) totalMrr += 149;
        else if (planName.includes("pro")) totalMrr += 49;
      });

      const realAiLogs = (logs || []).filter((l) => l.resource_type === "ai" || l.action?.toLowerCase().includes("ai")).length;
      const realAiUsage = Math.max(serverStats?.aiUsage || 0, aiCount || 0, realAiLogs);

      setStats({
        totalUsers: totalUserCount,
        activeUsers: activeUserCount,
        pendingInvitations: typeof serverStats?.pendingInvitations === "number" ? serverStats.pendingInvitations : 0,
        organizations: Math.max(serverStats?.organizations || 0, orgCount || 0),
        workspaces: Math.max(serverStats?.workspaces || 0, workspaceCount || 0),
        adminAccounts: activeUsersList.filter((u: any) => (u.role || "").toLowerCase().includes("admin")).length,
        storageBytes: totalStorageBytes,
        aiUsage: realAiUsage,
        apiUsage: Math.max(serverStats?.apiUsage || 0, (logs || []).length),
        reports: Math.max(serverStats?.reports || 0, reportCount || 0),
        projects: Math.max(serverStats?.projects || 0, projectCount || 0),
        datasets: Math.max(serverStats?.datasets || 0, datasetCount || 0),
        mrrProjection: `$${totalMrr.toLocaleString("en-US")}`
      });

      // 4. Build 7-day Activity Chart strictly from real audit_logs (0 on quiet days)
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
            compute: entry.compute
          };
        })
      );

      // 5. Build real resource breakdown from exact counts
      const items = [
        { name: "Datasets", value: datasetCount || 0, color: "#6366f1" },
        { name: "Projects", value: projectCount || 0, color: "#10b981" },
        { name: "Reports", value: reportCount || 0, color: "#06b6d4" },
        { name: "Audit Events", value: (logs || []).length, color: "#f59e0b" }
      ].filter((x) => x.value > 0);
      setResourcePieData(items);
    } catch (err: any) {
      console.warn("Error loading dashboard data:", err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, [token]);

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
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: actionKey })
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
      resourceDistribution: resourcePieData
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Admin_Snapshot_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("System snapshot exported to JSON.");
  };

  if (isLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center text-zinc-400">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-200" />
          <p className="text-xs font-medium tracking-wide">Loading platform metrics...</p>
        </div>
      </div>
    );
  }

  const totalResourceUnits = resourcePieData.reduce((s, r) => s + r.value, 0);

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6 pb-12 font-sans">
      {/* Header Bar */}
      <motion.div variants={item} className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50 flex items-center gap-2.5">
            <Activity className="h-6 w-6 text-zinc-200" />
            Platform Overview
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Live database counts, audit event activity, and verified maintenance actions.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            onClick={loadDashboardData}
            disabled={isRefreshing}
            variant="outline"
            className="bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 text-xs font-semibold"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRefreshing ? "animate-spin text-zinc-200" : ""}`} />
            Sync Data
          </Button>

          <Button
            onClick={handleExportSnapshot}
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export Snapshot
          </Button>
        </div>
      </motion.div>

      {/* Real Admin Maintenance Commands */}
      <motion.div variants={item} className="p-4 rounded-2xl bg-[#111114] border border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-zinc-300" />
          <span className="text-xs font-semibold text-zinc-200">Maintenance Commands:</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => handleAdminAction("clean_temp_storage", "Clean Temp Uploads")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-[11px] bg-[#111114] border-zinc-700/60 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800"
          >
            <HardDrive className="h-3 w-3 mr-1 text-emerald-400" /> Clean Temp Storage
          </Button>
          <Button
            onClick={() => handleAdminAction("verify_services", "Verify Runtime Services")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-[11px] bg-[#111114] border-zinc-700/60 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800"
          >
            <Zap className="h-3 w-3 mr-1 text-amber-400" /> Verify Services
          </Button>
          <Button
            onClick={() => handleAdminAction("audit_rbac", "Audit RBAC Policies")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-[11px] bg-[#111114] border-zinc-700/60 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800"
          >
            <ShieldCheck className="h-3 w-3 mr-1 text-zinc-200" /> Audit RBAC
          </Button>
          <Button
            onClick={() => handleAdminAction("gc_memory", "Check Runtime Memory")}
            disabled={runningAction !== null}
            variant="outline"
            size="sm"
            className="h-8 text-[11px] bg-[#111114] border-zinc-700/60 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800"
          >
            <Cpu className="h-3 w-3 mr-1 text-cyan-400" /> Check Runtime Memory
          </Button>
        </div>
      </motion.div>

      {/* Key Metric Cards */}
      <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-[#111114] border-zinc-800/80 hover:border-zinc-700/80 transition-all relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-bold tracking-wider uppercase text-zinc-400">Total Users</CardTitle>
            <Users className="h-4 w-4 text-zinc-300" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-zinc-50 tracking-tight">{stats.totalUsers}</div>
            <div className="flex items-center gap-1 mt-1 text-[11px] text-emerald-400 font-medium">
              <CheckCircle2 className="h-3 w-3" />
              <span>{stats.activeUsers} active · {stats.adminAccounts} admin</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80 hover:border-zinc-700/80 transition-all relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-bold tracking-wider uppercase text-zinc-400">Dataset Storage</CardTitle>
            <Database className="h-4 w-4 text-cyan-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-zinc-50 tracking-tight">{formatBytes(stats.storageBytes)}</div>
            <div className="flex items-center gap-1 mt-1 text-[11px] text-zinc-400 font-medium">
              <span>{stats.datasets} dataset{stats.datasets === 1 ? "" : "s"} · {stats.projects} project{stats.projects === 1 ? "" : "s"}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80 hover:border-zinc-700/80 transition-all relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-bold tracking-wider uppercase text-zinc-400">AI Conversations</CardTitle>
            <Zap className="h-4 w-4 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-zinc-50 tracking-tight">{stats.aiUsage}</div>
            <div className="flex items-center gap-1 mt-1 text-[11px] text-zinc-400 font-medium">
              <span>{stats.apiUsage} recorded audit event{stats.apiUsage === 1 ? "" : "s"}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80 hover:border-zinc-700/80 transition-all relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-bold tracking-wider uppercase text-zinc-400">Plan MRR Estimate</CardTitle>
            <TrendingUp className="h-4 w-4 text-amber-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-zinc-50 tracking-tight">{stats.mrrProjection}</div>
            <div className="flex items-center gap-1 mt-1 text-[11px] text-zinc-400 font-medium">
              <span>Calculated from active paid plans</span>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Visualizations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <motion.div variants={item} className="lg:col-span-2">
          <Card className="bg-[#111114] border-zinc-800/80 p-5 h-full flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                <CardTitle className="text-sm font-bold text-zinc-50 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-zinc-200" />
                  Recorded Audit & Session Activity (7 Days)
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400 mt-0.5">
                  Daily count of logged events and distinct active users from the audit trail.
                </CardDescription>
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorRequests" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.6} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.6} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="name" stroke="#71717a" fontSize={11} tickLine={false} />
                  <YAxis allowDecimals={false} stroke="#71717a" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "0.75rem", fontSize: "12px", color: "#f4f4f5" }}
                  />
                  <Area type="monotone" dataKey="requests" name="Audit Events" stroke="#6366f1" fillOpacity={1} fill="url(#colorRequests)" />
                  <Area type="monotone" dataKey="users" name="Active Users" stroke="#10b981" fillOpacity={1} fill="url(#colorUsers)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </motion.div>

        <motion.div variants={item} className="lg:col-span-1">
          <Card className="bg-[#111114] border-zinc-800/80 p-5 h-full flex flex-col justify-between">
            <div>
              <CardTitle className="text-sm font-bold text-zinc-50 flex items-center gap-2">
                <PieChart className="h-4 w-4 text-cyan-400" />
                Database Records Breakdown
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400 mt-0.5">
                Distribution of persisted platform entities.
              </CardDescription>
            </div>

            {resourcePieData.length === 0 ? (
              <div className="h-48 my-2 flex items-center justify-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
                No records persisted yet.
              </div>
            ) : (
              <div className="h-48 my-2 w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <RePieChart>
                    <Pie
                      data={resourcePieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={4}
                      dataKey="value"
                    >
                      {resourcePieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "0.5rem", fontSize: "11px", color: "#fff" }} />
                  </RePieChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="space-y-1.5 border-t border-zinc-800/80 pt-3">
              {resourcePieData.length === 0 ? (
                <div className="text-xs text-zinc-500 text-center">Counts appear as datasets, projects, or logs are created.</div>
              ) : (
                resourcePieData.map((entry, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
                      <span className="text-zinc-300 truncate max-w-[150px]">{entry.name}</span>
                    </div>
                    <span className="font-mono text-zinc-400">
                      {entry.value} ({totalResourceUnits > 0 ? Math.round((entry.value / totalResourceUnits) * 100) : 0}%)
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </motion.div>
      </div>

      {/* Live System Activity Ticker */}
      <motion.div variants={item}>
        <Card className="bg-[#111114] border-zinc-800/80 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-zinc-800/80">
            <div>
              <CardTitle className="text-sm font-bold text-zinc-50 flex items-center gap-2">
                <Terminal className="h-4 w-4 text-zinc-200" />
                Recent Audit Events
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400 mt-0.5">Latest entries recorded in audit_logs.</CardDescription>
            </div>
            <Button onClick={loadDashboardData} variant="ghost" size="sm" className="h-8 text-xs text-zinc-400 hover:text-zinc-50">
              <RefreshCw className="h-3.5 w-3.5 mr-1" /> Reload
            </Button>
          </CardHeader>

          <CardContent className="p-0">
            {recentLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No audit log events have been recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/60 max-h-64 overflow-y-auto">
                {recentLogs.map((log, idx) => (
                  <div key={log.id || idx} className="p-3.5 px-5 flex items-center justify-between hover:bg-zinc-800/40 transition-colors text-xs">
                    <div className="flex items-center gap-3">
                      <span className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200">
                        <ShieldCheck className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <span className="font-semibold text-zinc-200">{log.action}</span>
                        <span className="text-zinc-500 ml-2">({log.user_email || log.user_id || "System"})</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 font-mono text-[11px]">
                      <span className="text-zinc-500">{log.created_at ? new Date(log.created_at).toLocaleTimeString() : "—"}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] bg-zinc-800 text-zinc-300 border border-zinc-700">
                        {log.resource_type || "system"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
