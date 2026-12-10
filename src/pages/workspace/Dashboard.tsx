import { useState, useEffect, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceRealtime } from "@/hooks/useWorkspaceRealtime";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

// Dashboard Modular Components
import { DashboardHeader } from "@/components/workspace/dashboard/DashboardHeader";
import { DashboardKpiRow } from "@/components/workspace/dashboard/DashboardKpiRow";
import { DashboardExecutiveView } from "@/components/workspace/dashboard/DashboardExecutiveView";
import { DashboardTelemetryView } from "@/components/workspace/dashboard/DashboardTelemetryView";
import { DashboardOperationsView } from "@/components/workspace/dashboard/DashboardOperationsView";
import { DashboardDisplaySettingsModal } from "@/components/workspace/dashboard/DashboardDisplaySettingsModal";
import { 
  DashboardViewMode, 
  DashboardDisplayPreferences, 
  DEFAULT_DISPLAY_PREFERENCES 
} from "@/components/workspace/dashboard/types";

// Modals & Context Menus
import { DashboardContextMenu, ContextMenuTarget } from "@/components/workspace/DashboardContextMenu";
import { ProjectWizard } from "@/components/ui/project-wizard";
import { ShareDialog } from "@/components/ShareDialog";
import { Skeleton } from "@/components/ui/skeleton";

export interface TelemetryPoint {
  time: string;
  throughput: number;
  queries: number;
  inferenceMs: number;
  accuracy: number;
}

// Build strictly real time-bucketed telemetry from recorded activity, datasets, and measured latency samples
function buildRealTelemetrySeries(
  timeRange: "24H" | "7D" | "30D",
  recentActivity: any[],
  recentDatasets: any[],
  latencySamples: number[],
  latestLatency: number
): TelemetryPoint[] {
  const numSteps = 7;
  const nowMs = Date.now();
  const totalWindowMs =
    timeRange === "24H"
      ? 24 * 60 * 60 * 1000
      : timeRange === "7D"
      ? 7 * 24 * 60 * 60 * 1000
      : 30 * 24 * 60 * 60 * 1000;
  const bucketMs = totalWindowMs / numSteps;

  const points: TelemetryPoint[] = [];

  for (let idx = 0; idx < numSteps; idx++) {
    const bucketStart = nowMs - (numSteps - idx) * bucketMs;
    const bucketEnd = bucketStart + bucketMs;
    const labelDate = new Date(bucketEnd);

    const timeLabel =
      timeRange === "24H"
        ? labelDate.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit" })
        : labelDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });

    // Exact recorded activity events in this time bucket
    const bucketQueries = (recentActivity || []).filter((act) => {
      const ts = new Date(act.created_at || act.timestamp || 0).getTime();
      return ts >= bucketStart && ts <= bucketEnd;
    }).length;

    // Exact dataset volume (MB) ingested in this time bucket
    const bucketBytes = (recentDatasets || []).reduce((sum, ds) => {
      const ts = new Date(ds.created_at || 0).getTime();
      if (ts >= bucketStart && ts <= bucketEnd) {
        return sum + (Number(ds.size_bytes) || 0);
      }
      return sum;
    }, 0);
    const bucketThroughputMB = Number((bucketBytes / (1024 * 1024)).toFixed(2));

    // Exact average quality of datasets existing up to bucketEnd (0 if none)
    const existingDatasets = (recentDatasets || []).filter((ds) => {
      const ts = new Date(ds.created_at || 0).getTime();
      return ts > 0 && ts <= bucketEnd;
    });
    const qualityScores = existingDatasets
      .map((ds) => Number(ds.quality ?? ds.data_quality_score))
      .filter((v) => Number.isFinite(v) && v >= 0);
    const avgBucketQuality =
      qualityScores.length > 0
        ? Number((qualityScores.reduce((a, b) => a + b, 0) / qualityScores.length).toFixed(1))
        : 0;

    // Real measured roundtrip latency sample (aligned to right-most buckets)
    const sampleOffset = latencySamples.length - (numSteps - idx);
    const measuredMs =
      sampleOffset >= 0 && sampleOffset < latencySamples.length
        ? latencySamples[sampleOffset]
        : idx === numSteps - 1
        ? latestLatency
        : 0;

    points.push({
      time: timeLabel,
      throughput: bucketThroughputMB,
      queries: bucketQueries,
      inferenceMs: measuredMs,
      accuracy: avgBucketQuality
    });
  }

  return points;
}

const PREF_STORAGE_KEY = "vivexa_dashboard_display_preferences_v2";

export default function WorkspaceDashboard() {
  const { user, session } = useAuthStore();
  const token = session?.access_token;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Active View Mode ('executive' | 'analytics' | 'operations' | 'all')
  const [activeViewMode, setActiveViewMode] = useState<DashboardViewMode>(() => {
    return (localStorage.getItem("vivexa_dashboard_view_mode") as DashboardViewMode) || "executive";
  });

  const handleSetViewMode = (mode: DashboardViewMode) => {
    setActiveViewMode(mode);
    localStorage.setItem("vivexa_dashboard_view_mode", mode);
  };

  // User Custom Display Preferences
  const [preferences, setPreferences] = useState<DashboardDisplayPreferences>(() => {
    try {
      const saved = localStorage.getItem(PREF_STORAGE_KEY);
      return saved ? JSON.parse(saved) : DEFAULT_DISPLAY_PREFERENCES;
    } catch {
      return DEFAULT_DISPLAY_PREFERENCES;
    }
  });

  const handleSavePreferences = (newPrefs: DashboardDisplayPreferences) => {
    setPreferences(newPrefs);
    try {
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(newPrefs));
      toast.success("Dashboard display settings updated.");
    } catch {
      // ignore
    }
  };

  // Real-time synchronization hook for live database & workspace state
  const {
    stats,
    recentProjects,
    recentDatasets,
    recentActivity,
    loading,
    isLive,
    lastSyncedAt,
    refetch,
    silentRefetch
  } = useWorkspaceRealtime({ enableToasts: false });

  // Context Menu State for Dashboard Cards
  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean;
    position: { x: number; y: number };
    target: ContextMenuTarget | null;
  }>({
    isOpen: false,
    position: { x: 0, y: 0 },
    target: null
  });

  const handleOpenContextMenu = useCallback((e: React.MouseEvent, target: ContextMenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      isOpen: true,
      position: { x: e.clientX, y: e.clientY },
      target
    });
  }, []);

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(prev => ({ ...prev, isOpen: false }));
  }, []);

  // Modals
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Natural Language Search / Copilot Input
  const [chatQuery, setChatQuery] = useState("");

  // Chart Telemetry State
  const [chartMetric, setChartMetric] = useState<"throughput" | "queries" | "inferenceMs" | "accuracy">("queries");
  const [timeRange, setTimeRange] = useState<"24H" | "7D" | "30D">("24H");
  const [isStreaming, setIsStreaming] = useState(true);
  const [latencyCheck, setLatencyCheck] = useState<number>(0);
  const [latencySamples, setLatencySamples] = useState<number[]>([]);

  // Real time-bucketed telemetry series from actual database state and measured pings
  const analyticsData = useMemo(() => {
    return buildRealTelemetrySeries(
      timeRange,
      recentActivity,
      recentDatasets,
      latencySamples,
      latencyCheck
    );
  }, [timeRange, recentActivity, recentDatasets, latencySamples, latencyCheck]);

  // Diagnostics Console State (starts empty until diagnostics run)
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [diagnosticsLogs, setDiagnosticsLogs] = useState<Array<{ time: string; msg: string; type: "info" | "success" | "warn" | "error" }>>([]);

  // Periodic real roundtrip health verification with abort/cleanup handling
  useEffect(() => {
    if (!isStreaming) return;
    let isMounted = true;
    let intervalId: NodeJS.Timeout | null = null;

    const pingCheck = async () => {
      if (!isMounted) return;
      try {
        const start = performance.now();
        await fetch("/api/v1/health");
        const end = performance.now();
        if (isMounted) {
          const roundtrip = Math.max(1, Math.round(end - start));
          setLatencyCheck(roundtrip);
          setLatencySamples((prev) => [...prev.slice(-6), roundtrip]);
        }
      } catch {
        // Ignore transient network errors during background poll
      }
    };

    pingCheck();
    intervalId = setInterval(pingCheck, 15000);

    const handleRouteCleanup = () => {
      isMounted = false;
      if (intervalId) clearInterval(intervalId);
    };

    window.addEventListener("workspace_route_cleanup", handleRouteCleanup);

    return () => {
      isMounted = false;
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener("workspace_route_cleanup", handleRouteCleanup);
    };
  }, [isStreaming]);

  // Listen for global quick action to open new project wizard
  useEffect(() => {
    const handleOpenWizard = () => setIsWizardOpen(true);
    window.addEventListener("vivexa_open_project_wizard", handleOpenWizard);
    return () => window.removeEventListener("vivexa_open_project_wizard", handleOpenWizard);
  }, []);

  // Export Real Telemetry / Report Metrics to CSV
  const handleExportMetricsCsv = () => {
    try {
      const headers = ["Time Interval", "Pipeline Throughput (MB/s)", "Logged Queries", "Inference Latency (ms)", "Quality Index (%)"];
      const rows = analyticsData.map(d => [
        d.time,
        d.throughput,
        d.queries,
        d.inferenceMs,
        d.accuracy
      ]);
      
      const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(e => e.join(","))].join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", `vivexa_performance_telemetry_${timeRange.toLowerCase()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Exported ${analyticsData.length} telemetry points.`);
    } catch (err) {
      toast.error("Failed to export telemetry metrics.");
    }
  };

  // Export Connected Dataset Summaries to CSV
  const handleExportDatasetsCsv = () => {
    if (recentDatasets.length === 0) {
      toast.error("No dataset records available to export.");
      return;
    }
    try {
      const headers = ["Dataset Name", "File Format", "Row Count", "Column Count", "Size (Bytes)", "Quality Score (%)", "Created At"];
      const rows = recentDatasets.map(ds => [
        `"${(ds.name || 'Unnamed').replace(/"/g, '""')}"`,
        `"${(ds.file_type || 'Table').replace(/"/g, '""')}"`,
        ds.row_count || ds.rows || 0,
        ds.column_count || ds.cols || 0,
        ds.size_bytes || 0,
        ds.quality || ds.data_quality_score || 100,
        ds.created_at || new Date().toISOString()
      ]);
      
      const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(e => e.join(","))].join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", "vivexa_connected_datasets_inventory.csv");
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("Dataset inventory summary exported successfully.");
    } catch (err) {
      toast.error("Failed to export dataset summaries.");
    }
  };

  // Handle AI Query Submission
  const handleGenerateInsight = (customPrompt?: string) => {
    const targetQuery = customPrompt || chatQuery;
    if (!targetQuery.trim()) {
      toast.error('Please enter a question or select a prompt.');
      return;
    }
    toast.success('Analyzing request via Vivexa AI Copilot...');
    setTimeout(() => {
      navigate(`/workspace/ai/chat?q=${encodeURIComponent(targetQuery)}`);
    }, 400);
  };

  // Run System Diagnostics with genuine server & database probes
  const runWorkspaceDiagnostics = async () => {
    setIsDiagnosing(true);
    const ts = () => new Date().toLocaleTimeString();

    setDiagnosticsLogs((prev) => [
      { time: ts(), msg: "Running live API, Python compute, and database health checks...", type: "info" as const },
      ...prev
    ]);

    try {
      const apiStart = performance.now();
      const metricsRes = token
        ? await fetch("/api/v1/telemetry/metrics", { headers: { Authorization: `Bearer ${token}` } })
        : await fetch("/api/v1/health");
      const apiLatency = Math.max(1, Math.round(performance.now() - apiStart));
      setLatencyCheck(apiLatency);
      setLatencySamples((prev) => [...prev.slice(-6), apiLatency]);

      const metricsJson = metricsRes.ok ? await metricsRes.json() : null;
      const d = metricsJson?.data;

      const entries: Array<{ time: string; msg: string; type: "info" | "success" | "warn" | "error" }> = [
        { time: ts(), msg: `API server responded in ${apiLatency}ms.`, type: "success" }
      ];

      if (d) {
        entries.push({
          time: ts(),
          msg: `Database status: ${d.database?.status || "Unknown"}${d.database?.latencyMs != null ? ` (${d.database.latencyMs}ms)` : ""}.`,
          type: d.database?.reachable ? "success" : "warn"
        });
        entries.push({
          time: ts(),
          msg: `Python runtime: ${d.services?.pythonRuntime?.status || "Unknown"}${d.services?.pythonRuntime?.version ? ` (${d.services.pythonRuntime.version})` : ""}.`,
          type: d.services?.pythonRuntime?.status === "Operational" ? "success" : "warn"
        });
        entries.push({
          time: ts(),
          msg: `AI service: ${d.services?.aiEngine?.status || "Unknown"}.`,
          type: d.services?.aiEngine?.configured ? "success" : "warn"
        });
      }

      entries.push({
        time: ts(),
        msg: `Workspace inventory: ${stats.datasets} dataset${stats.datasets === 1 ? "" : "s"}, ${stats.totalRows.toLocaleString()} indexed rows.`,
        type: "info"
      });

      setDiagnosticsLogs((prev) => [...entries, ...prev].slice(0, 15));
      toast.success("Workspace diagnostics completed.");
    } catch (err: any) {
      setDiagnosticsLogs((prev) => [
        { time: ts(), msg: `Diagnostic error: ${err.message || "Network check failed"}`, type: "error" as const },
        ...prev
      ]);
      toast.error("System diagnostics encountered an error.");
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleCreateProject = async (data: any) => {
    try {
      const { error } = await supabase.from('projects').insert({
        name: data.name,
        description: data.description,
        industry: data.industry,
        owner_id: user?.id,
        settings: {
          goal: data.goal,
          currency: data.currency,
          theme: data.theme,
          privacy: data.privacy
        }
      });

      if (error) throw error;

      toast.success("Project created successfully");
      setIsWizardOpen(false);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      window.dispatchEvent(new Event('vivexa_data_updated'));
      refetch();
    } catch (err: any) {
      toast.error(err.message || "Failed to create project");
    }
  };

  // Welcome Greeting based on time
  const welcomeGreeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good Morning";
    if (hour < 18) return "Good Afternoon";
    return "Good Evening";
  }, []);

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || "Executive";

  // Compute strictly factual dataset observations from actual connected datasets
  const realAnomalies = useMemo(() => {
    if (!recentDatasets || recentDatasets.length === 0) {
      return [];
    }

    const items: Array<{
      title: string;
      desc: string;
      confidence: string;
      type: "opportunity" | "warning" | "info";
      time: string;
    }> = [];

    recentDatasets.forEach((ds: any) => {
      const rowCount = Number(ds.row_count || ds.rows || 0);
      const colCount = Number(ds.column_count || ds.cols || 0);
      const name = ds.name || "Dataset";
      const quality = Number(ds.quality ?? ds.data_quality_score);
      const hasQuality = Number.isFinite(quality) && quality > 0;

      if (hasQuality && quality < 90) {
        items.push({
          title: `Low Quality Score: ${name}`,
          desc: `Recorded Data Quality Index is ${quality}%. Review missing values or duplicates in the Data Lab.`,
          confidence: `${quality}% DQI`,
          type: "warning",
          time: "Profiled"
        });
      } else if (rowCount >= 1000) {
        items.push({
          title: `Large Sample Ready: ${name}`,
          desc: `${rowCount.toLocaleString()} rows across ${colCount} column${colCount === 1 ? "" : "s"} indexed and ready for Python statistical analysis.`,
          confidence: `${rowCount.toLocaleString()} rows`,
          type: "opportunity",
          time: "Indexed"
        });
      }

      if (colCount >= 8) {
        items.push({
          title: `Multi-Feature Schema: ${name}`,
          desc: `Contains ${colCount} columns. Run correlation or regression analysis to inspect feature relationships.`,
          confidence: `${colCount} columns`,
          type: "info",
          time: "Schema"
        });
      }
    });

    if (items.length === 0 && recentDatasets.length > 0) {
      const top = recentDatasets[0];
      const rows = Number(top.row_count || top.rows || 0);
      const cols = Number(top.column_count || top.cols || 0);
      items.push({
        title: `Dataset Ready: ${top.name}`,
        desc: `${rows.toLocaleString()} rows and ${cols} columns recorded.`,
        confidence: "Verified",
        type: "info",
        time: top.created_at ? new Date(top.created_at).toLocaleDateString() : "Recorded"
      });
    }

    return items.slice(0, 4);
  }, [recentDatasets]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-200 p-4 sm:p-6 space-y-6">
        <div className="flex flex-col lg:flex-row justify-between gap-4 pb-5 border-b border-zinc-800">
          <div className="space-y-2.5">
            <Skeleton className="h-7 w-64 bg-zinc-900" />
            <Skeleton className="h-4 w-80 bg-zinc-900" />
          </div>
          <Skeleton className="h-9 w-80 rounded-lg bg-zinc-900" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-28 w-full rounded-xl bg-zinc-900" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-xl bg-zinc-900" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* STREAMLINED HEADER WITH VIEW MODE SELECTOR */}
        <DashboardHeader
          welcomeGreeting={welcomeGreeting}
          userName={userName}
          isLive={isLive}
          lastSyncedAt={lastSyncedAt}
          activeViewMode={activeViewMode}
          onViewModeChange={handleSetViewMode}
          onOpenWizard={() => setIsWizardOpen(true)}
          onNavigate={(p) => navigate(p)}
          onRefresh={() => {
            silentRefetch();
            toast.success("Dashboard metrics refreshed.");
          }}
          onExportCsv={handleExportMetricsCsv}
          onOpenShare={() => setIsShareDialogOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />

        {/* HIGH-SIGNAL CORE METRIC KPI CARDS */}
        <DashboardKpiRow
          stats={stats}
          showSparklines={preferences.showSparklines}
          density={preferences.density}
          onNavigate={(p) => navigate(p)}
          onContextMenu={handleOpenContextMenu}
        />

        {/* TABBED / MODULAR CONTENT SECTIONS ACCORDING TO VIEW MODE */}
        <AnimatePresence mode="wait">
          {activeViewMode === 'executive' && (
            <motion.div
              key="executive-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <DashboardExecutiveView
                stats={stats}
                recentProjects={recentProjects}
                recentDatasets={recentDatasets}
                realAnomalies={realAnomalies}
                userName={userName}
                chatQuery={chatQuery}
                latencyCheck={latencyCheck}
                preferences={preferences}
                onChatQueryChange={setChatQuery}
                onGenerateInsight={handleGenerateInsight}
                onNavigate={(p) => navigate(p)}
                onOpenWizard={() => setIsWizardOpen(true)}
                onContextMenu={handleOpenContextMenu}
                onExportDatasetsCsv={handleExportDatasetsCsv}
              />
            </motion.div>
          )}

          {activeViewMode === 'analytics' && (
            <motion.div
              key="analytics-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <DashboardTelemetryView
                analyticsData={analyticsData}
                chartMetric={chartMetric}
                timeRange={timeRange}
                isStreaming={isStreaming}
                latencyCheck={latencyCheck}
                stats={stats}
                realAnomalies={realAnomalies}
                onMetricChange={setChartMetric}
                onTimeRangeChange={setTimeRange}
                onToggleStreaming={() => setIsStreaming(!isStreaming)}
                onExportCsv={handleExportMetricsCsv}
                onNavigate={(p) => navigate(p)}
              />
            </motion.div>
          )}

          {activeViewMode === 'operations' && (
            <motion.div
              key="operations-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <DashboardOperationsView
                stats={stats}
                diagnosticsLogs={diagnosticsLogs}
                isDiagnosing={isDiagnosing}
                onRunDiagnostics={runWorkspaceDiagnostics}
                onNavigate={(p) => navigate(p)}
              />
            </motion.div>
          )}

          {activeViewMode === 'all' && (
            <motion.div
              key="all-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="space-y-8"
            >
              <DashboardExecutiveView
                stats={stats}
                recentProjects={recentProjects}
                recentDatasets={recentDatasets}
                realAnomalies={realAnomalies}
                userName={userName}
                chatQuery={chatQuery}
                latencyCheck={latencyCheck}
                preferences={preferences}
                onChatQueryChange={setChatQuery}
                onGenerateInsight={handleGenerateInsight}
                onNavigate={(p) => navigate(p)}
                onOpenWizard={() => setIsWizardOpen(true)}
                onContextMenu={handleOpenContextMenu}
                onExportDatasetsCsv={handleExportDatasetsCsv}
              />

              <div className="pt-4 border-t border-zinc-800/60">
                <DashboardTelemetryView
                  analyticsData={analyticsData}
                  chartMetric={chartMetric}
                  timeRange={timeRange}
                  isStreaming={isStreaming}
                  latencyCheck={latencyCheck}
                  stats={stats}
                  realAnomalies={realAnomalies}
                  onMetricChange={setChartMetric}
                  onTimeRangeChange={setTimeRange}
                  onToggleStreaming={() => setIsStreaming(!isStreaming)}
                  onExportCsv={handleExportMetricsCsv}
                  onNavigate={(p) => navigate(p)}
                />
              </div>

              <div className="pt-4 border-t border-zinc-800/60">
                <DashboardOperationsView
                  stats={stats}
                  diagnosticsLogs={diagnosticsLogs}
                  isDiagnosing={isDiagnosing}
                  onRunDiagnostics={runWorkspaceDiagnostics}
                  onNavigate={(p) => navigate(p)}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* MODALS & CONTEXT MENUS */}
        <DashboardContextMenu
          isOpen={contextMenu.isOpen}
          position={contextMenu.position}
          target={contextMenu.target}
          onClose={handleCloseContextMenu}
          onGenerateInsights={(t) => handleGenerateInsight(`Perform deep AI anomaly analysis on ${t.title}`)}
        />
        <ProjectWizard 
          isOpen={isWizardOpen}
          onClose={() => setIsWizardOpen(false)}
          onComplete={handleCreateProject}
        />
        <ShareDialog 
          isOpen={isShareDialogOpen} 
          onClose={() => setIsShareDialogOpen(false)} 
          title="Executive AI Workspace Dashboard" 
        />
        <DashboardDisplaySettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          preferences={preferences}
          onSavePreferences={handleSavePreferences}
        />
      </div>
    </div>
  );
}
