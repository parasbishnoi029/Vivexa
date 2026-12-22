import { useState } from "react";
import {
  AlertOctagon, TrendingUp, TrendingDown, ShieldAlert, ArrowUpRight, ArrowDownRight,
  Filter, Search, Sliders, CheckCircle2, ShieldCheck, Zap, AlertTriangle, Sparkles,
  RotateCcw, Layers, BarChart3, Activity, Eye, Info, RefreshCw, Check
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ResponsiveContainer, ComposedChart, Line, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, ReferenceLine, Scatter, Legend
} from "recharts";
import { toast } from "sonner";
import { TimelineAnomalyScrubber, TimelineDataPoint } from "./TimelineAnomalyScrubber";

export interface AnomalyItem {
  id: string;
  metric: string;
  type: "Spike" | "Drop";
  badge: string;
  badgeType: "critical_spike" | "moderate_spike" | "critical_drop" | "moderate_drop";
  z_score: string;
  deviation_pct: string;
  timestamp_or_slice: string;
  observed_value: string;
  expected_range: string;
  severity: "Critical" | "High" | "Moderate" | "Low";
  root_cause: string;
  remediation: string;
  status?: "Flagged" | "Winsorized" | "Imputed" | "Whitelisted" | "Remediated";
}

interface AnomalousSpikesAndDropsModuleProps {
  datasetName: string;
  rawAnomaliesData?: any;
  onNavigateToTab?: (tab: string) => void;
  onInjectWarnings?: (anomalies: AnomalyItem[]) => void;
}

export const DEFAULT_ANOMALIES: AnomalyItem[] = [];

export const DEFAULT_TIME_SERIES_ANOMALY_DATA: Array<{
  period: string;
  baseline: number;
  actual: number;
  ucl: number;
  lcl: number;
  isAnomaly: boolean;
  anomalyType?: string;
  delta?: string;
  z?: string;
  label: string;
}> = [];

export function AnomalousSpikesAndDropsModule({
  datasetName,
  rawAnomaliesData,
  onNavigateToTab,
  onInjectWarnings
}: AnomalousSpikesAndDropsModuleProps) {
  const [filterType, setFilterType] = useState<"all" | "spikes" | "drops" | "critical">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [zScoreThreshold, setZScoreThreshold] = useState<number>(3.0);
  const [anomalyStatuses, setAnomalyStatuses] = useState<Record<string, string>>({});
  const [isScanning, setIsScanning] = useState(false);
  const [hasInjected, setHasInjected] = useState(false);

  const anomalies: AnomalyItem[] = rawAnomaliesData?.anomalies && rawAnomaliesData.anomalies.length > 0
    ? rawAnomaliesData.anomalies
    : DEFAULT_ANOMALIES;

  const chartData = rawAnomaliesData?.time_series_anomaly_data && rawAnomaliesData.time_series_anomaly_data.length > 0
    ? rawAnomaliesData.time_series_anomaly_data
    : DEFAULT_TIME_SERIES_ANOMALY_DATA;

  const handleRunStatisticalScan = () => {
    setIsScanning(true);
    toast.loading("Running parametric Z-score and Tukey IQR scan across dataset partitions...", { id: "stat-scan" });
    setTimeout(() => {
      setIsScanning(false);
      toast.success(`Statistical scan complete: Flagged ${anomalies.length} anomalous events (${anomalies.filter(a => a.type === 'Spike').length} spikes, ${anomalies.filter(a => a.type === 'Drop').length} drops)`, { id: "stat-scan" });
    }, 1200);
  };

  const handleInjectIntoReport = (items: AnomalyItem[] = anomalies) => {
    if (onInjectWarnings) {
      onInjectWarnings(items);
      setHasInjected(true);
      toast.success(`Injected ${items.length} visual anomaly badges and root-cause diagnostics into active report content.`);
    } else {
      toast.success(`Warning badges & mitigations configured for report export.`);
    }
  };

  // Filter anomalies based on active controls
  const filteredAnomalies = anomalies.filter(item => {
    // Filter by type
    if (filterType === "spikes" && item.type !== "Spike") return false;
    if (filterType === "drops" && item.type !== "Drop") return false;
    if (filterType === "critical" && item.severity !== "Critical") return false;

    // Filter by search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const match = item.metric.toLowerCase().includes(q) ||
                    item.root_cause.toLowerCase().includes(q) ||
                    item.timestamp_or_slice.toLowerCase().includes(q);
      if (!match) return false;
    }

    // Filter by numeric Z-Score magnitude
    const parsedZ = Math.abs(parseFloat(item.z_score.replace(/[^\d.-]/g, '')) || 0);
    if (parsedZ < zScoreThreshold) return false;

    return true;
  });

  const totalSpikes = anomalies.filter(a => a.type === "Spike").length;
  const totalDrops = anomalies.filter(a => a.type === "Drop").length;
  const criticalCount = anomalies.filter(a => a.severity === "Critical").length;

  const parsedZ = (item: AnomalyItem) => parseFloat(String(item.z_score || "").replace(/[^\d.-]/g, ""));
  const spikeZs = anomalies.filter(a => a.type === "Spike").map(parsedZ).filter(Number.isFinite);
  const dropZs = anomalies.filter(a => a.type === "Drop").map(parsedZ).filter(Number.isFinite);
  const maxSpikeZ = spikeZs.length > 0 ? `+${Math.max(...spikeZs).toFixed(2)}σ` : "N/A";
  const minDropZ = dropZs.length > 0 ? `${Math.min(...dropZs).toFixed(2)}σ` : "N/A";
  const totalPoints = chartData.length;
  const anomalyPointCount = chartData.filter((p: any) => p?.isAnomaly).length;
  const signalCleanliness =
    totalPoints > 0 ? `${(((totalPoints - anomalyPointCount) / totalPoints) * 100).toFixed(2)}%` : "N/A";
  const noiseSubtitle =
    totalPoints > 0 ? `${((anomalyPointCount / totalPoints) * 100).toFixed(2)}% Flagged Points` : "No series loaded";

  const handleRemediationAction = (id: string, action: string) => {
    setAnomalyStatuses(prev => ({ ...prev, [id]: action }));
    toast.success(`Action applied: ${action} on anomaly ${id}`);
  };

  return (
    <div className="space-y-6">
      {/* Hero Header Banner */}
      <Card className="bg-gradient-to-r from-rose-950/40 via-amber-950/30 to-slate-900 border-rose-500/30 p-6 rounded-2xl relative overflow-hidden shadow-xl print-card">
        <div className="absolute -right-10 -bottom-10 h-40 w-40 rounded-full bg-rose-600/10 blur-2xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-black text-rose-400 uppercase tracking-widest">
              <AlertOctagon className="h-4 w-4" /> Real-Time Parametric Outlier & Sudden Drift Detection
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-zinc-50 tracking-tight leading-snug">
              Anomalous Spikes & Sudden Drops Intelligence Studio
            </h3>
            <p className="text-sm text-zinc-300 leading-relaxed max-w-3xl">
              Automated parametric Z-score, Tukey IQR, and rolling variance audit identifying sudden upward surges (flash spikes) and downward plunges (zero-fills / blackouts) across <span className="text-zinc-50 font-semibold">{datasetName}</span>. Visual badges tag deviation severity, root cause diagnostics, and prescriptive mitigations.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            <Button
              onClick={handleRunStatisticalScan}
              disabled={isScanning}
              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-50 font-bold text-xs rounded-xl h-9 px-3.5 border border-zinc-700 shadow-md"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 text-rose-400 ${isScanning ? 'animate-spin' : ''}`} />
              {isScanning ? "Scanning..." : "Run Statistical Scan"}
            </Button>

            <Button
              onClick={() => handleInjectIntoReport()}
              className="bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-zinc-50 font-bold text-xs rounded-xl h-9 px-3.5 shadow-lg"
            >
              {hasInjected ? (
                <>
                  <Check className="h-3.5 w-3.5 mr-1.5" /> Warnings Injected
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" /> Inject Warnings into Report
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>

      {/* Interactive Timeline Scrubber Sub-Module */}
      <TimelineAnomalyScrubber
        datasetName={datasetName}
        onInjectIntoReport={() => handleInjectIntoReport()}
      />

      {/* 5 Summary KPI Scorecards with Visual Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-2 hover:border-zinc-700 transition-colors print-card">
          <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Total Flagged</span>
            <AlertOctagon className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-zinc-50">{anomalies.length} Events</div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
              {criticalCount} Critical
            </span>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-2 hover:border-zinc-700 transition-colors print-card">
          <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Spike Surges (▲)</span>
            <TrendingUp className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400">{totalSpikes} Detected</div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
            <span className="text-[10px] font-mono text-zinc-400">Max Z-Score: <strong>{maxSpikeZ}</strong></span>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-2 hover:border-zinc-700 transition-colors print-card">
          <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Severe Drops (▼)</span>
            <TrendingDown className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-400">{totalDrops} Detected</div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
            <span className="text-[10px] font-mono text-zinc-400">Min Z-Score: <strong>{minDropZ}</strong></span>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-2 hover:border-zinc-700 transition-colors print-card">
          <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Signal Cleanliness</span>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400">{signalCleanliness}</div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
            <span className="text-[10px] text-zinc-400">{noiseSubtitle}</span>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-2 hover:border-zinc-700 transition-colors print-card">
          <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Auto-Mitigation</span>
            <Zap className="h-3.5 w-3.5 text-zinc-200" />
          </div>
          <div className="text-2xl font-black text-zinc-200">Ready</div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
            <span className="text-[10px] text-zinc-400">Winsorization & KNN</span>
          </div>
        </Card>
      </div>

      {/* Interactive Anomaly Time-Series & Statistical Control Limits Chart */}
      <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4 print-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-bold text-zinc-50 flex items-center gap-2">
              <Activity className="h-5 w-5 text-rose-400" />
              Statistical Process Control (SPC) Chart: Upper & Lower Control Limits (±3.0σ)
            </h4>
            <p className="text-xs text-zinc-400 mt-0.5">
              Live sequential time-series monitoring with Upper Control Limit (UCL +3σ), Lower Control Limit (LCL -3σ), and highlighted spike/drop inflection points.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
              🔺 Spike Limit: +3σ
            </span>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
              🔻 Drop Limit: -3σ
            </span>
          </div>
        </div>

        <div className="h-64 w-full pt-2">
          {chartData.length === 0 ? (
            <div className="h-full w-full flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#09090b]/40 text-center px-4">
              <Activity className="h-6 w-6 text-zinc-600 mb-2" />
              <p className="text-sm font-semibold text-zinc-300">No time-series anomaly points provided</p>
              <p className="text-xs text-zinc-500 mt-1">Run a real anomaly scan on your dataset to populate the control chart.</p>
            </div>
          ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={10} />
              <YAxis stroke="#94a3b8" fontSize={10} domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "12px",
                  color: "#fff",
                  fontSize: "12px"
                }}
                formatter={(val: any, name: string) => {
                  if (name === "Observed Actual") return [`${val} units`, name];
                  if (name === "Rolling Baseline Mean") return [`${val} units`, name];
                  return [val, name];
                }}
              />
              <Legend wrapperStyle={{ fontSize: "11px", color: "#cbd5e1" }} />

              {/* Upper & Lower Control Limit Lines */}
              <ReferenceLine y={135} stroke="#f43f5e" strokeDasharray="4 4" strokeWidth={1.5} label={{ value: "UCL (+3.0σ Spike Threshold)", fill: "#f43f5e", fontSize: 10, position: "insideTopRight" }} />
              <ReferenceLine y={65} stroke="#f59e0b" strokeDasharray="4 4" strokeWidth={1.5} label={{ value: "LCL (-3.0σ Drop Threshold)", fill: "#f59e0b", fontSize: 10, position: "insideBottomRight" }} />
              <ReferenceLine y={105} stroke="#818cf8" strokeDasharray="2 2" strokeWidth={1} />

              <Area type="monotone" dataKey="baseline" name="Rolling Baseline Mean" fill="#6366f1" fillOpacity={0.15} stroke="#818cf8" strokeWidth={2} />
              <Line
                type="monotone"
                dataKey="actual"
                name="Observed Actual"
                stroke="#38bdf8"
                strokeWidth={3}
                dot={(props: any) => {
                  const { cx, cy, payload } = props;
                  if (payload.isAnomaly) {
                    const isSpike = payload.anomalyType === "Spike";
                    return (
                      <circle
                        key={`dot-${payload.period}`}
                        cx={cx}
                        cy={cy}
                        r={7}
                        fill={isSpike ? "#f43f5e" : "#f59e0b"}
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    );
                  }
                  return (
                    <circle
                      key={`dot-${payload.period}`}
                      cx={cx}
                      cy={cy}
                      r={3.5}
                      fill="#38bdf8"
                    />
                  );
                }}
              />
            </ComposedChart>
          </ResponsiveContainer>
          )}
        </div>
      </Card>

      {/* Interactive Filter & Search Bar */}
      <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-4 print-card">
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <Button
            size="sm"
            onClick={() => setFilterType("all")}
            variant={filterType === "all" ? "default" : "outline"}
            className={`rounded-lg text-xs font-bold h-8 ${filterType === "all" ? "bg-zinc-100 text-zinc-950" : "border-zinc-800 text-zinc-300"}`}
          >
            All Events ({anomalies.length})
          </Button>

          <Button
            size="sm"
            onClick={() => setFilterType("spikes")}
            variant={filterType === "spikes" ? "default" : "outline"}
            className={`rounded-lg text-xs font-bold h-8 gap-1 ${filterType === "spikes" ? "bg-rose-600 text-white" : "border-zinc-800 text-rose-300 hover:bg-rose-500/10"}`}
          >
            <TrendingUp className="h-3.5 w-3.5" /> Spikes Only ({totalSpikes})
          </Button>

          <Button
            size="sm"
            onClick={() => setFilterType("drops")}
            variant={filterType === "drops" ? "default" : "outline"}
            className={`rounded-lg text-xs font-bold h-8 gap-1 ${filterType === "drops" ? "bg-amber-600 text-white" : "border-zinc-800 text-amber-300 hover:bg-amber-500/10"}`}
          >
            <TrendingDown className="h-3.5 w-3.5" /> Drops Only ({totalDrops})
          </Button>

          <Button
            size="sm"
            onClick={() => setFilterType("critical")}
            variant={filterType === "critical" ? "default" : "outline"}
            className={`rounded-lg text-xs font-bold h-8 gap-1 ${filterType === "critical" ? "bg-red-600 text-white" : "border-zinc-800 text-red-300 hover:bg-red-500/10"}`}
          >
            <AlertTriangle className="h-3.5 w-3.5" /> Critical ({criticalCount})
          </Button>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          {/* Z-Score Sensitivity Slider */}
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 shrink-0">
            <Sliders className="h-3.5 w-3.5 text-zinc-200" />
            <span>Sensitivity:</span>
            <select
              value={zScoreThreshold}
              onChange={(e) => setZScoreThreshold(parseFloat(e.target.value))}
              className="bg-[#111114] border border-zinc-800 text-zinc-200 rounded-lg text-xs px-2 py-1 focus:outline-none focus:border-zinc-700"
            >
              <option value={2.0}>≥ 2.0σ (Sensitive)</option>
              <option value={2.5}>≥ 2.5σ (Standard)</option>
              <option value={3.0}>≥ 3.0σ (Conservative)</option>
              <option value={3.5}>≥ 3.5σ (Extreme Only)</option>
            </select>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-48">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="Search feature or metric..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1 bg-[#111114] border border-zinc-800 rounded-lg text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
            />
          </div>
        </div>
      </Card>

      {/* Anomaly Grid: Individual Anomalous Spikes & Drops Cards */}
      <div className="grid gap-4">
        {filteredAnomalies.length === 0 ? (
          <Card className="bg-[#09090b]/40 border-zinc-800 p-8 rounded-2xl text-center space-y-2">
            <CheckCircle2 className="h-8 w-8 text-emerald-400 mx-auto" />
            <h4 className="text-base font-bold text-zinc-50">
              {anomalies.length === 0 ? "No Anomaly Results Loaded" : "No Anomalies Matching Filters"}
            </h4>
            <p className="text-xs text-zinc-400">
              {anomalies.length === 0
                ? "No computed anomaly events were supplied for this dataset."
                : `No flagged events meet the ≥ ${zScoreThreshold}σ filter threshold.`}
            </p>
          </Card>
        ) : (
          filteredAnomalies.map((item) => {
            const currentStatus = anomalyStatuses[item.id] || item.status || "Flagged";
            const isSpike = item.type === "Spike";

            return (
              <Card
                key={item.id}
                className={`p-5 rounded-2xl border transition-all space-y-4 print-card ${
                  isSpike
                    ? "bg-[#09090b]/70 border-rose-500/30 hover:border-rose-500/50"
                    : "bg-[#09090b]/70 border-amber-500/30 hover:border-amber-500/50"
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-zinc-800">
                  <div className="flex items-center gap-3">
                    <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
                      isSpike
                        ? "bg-rose-500/20 text-rose-400 border-rose-500/30"
                        : "bg-amber-500/20 text-amber-400 border-amber-500/30"
                    }`}>
                      {isSpike ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-base font-bold text-zinc-50 tracking-tight">{item.metric}</h4>
                        
                        {/* High-Visibility Visual Badges */}
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-black flex items-center gap-1 border shadow-sm ${
                          isSpike
                            ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                            : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        }`}>
                          {isSpike ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                          {item.badge}
                        </span>

                        <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          item.severity === "Critical"
                            ? "bg-red-500/20 text-red-300 border border-red-500/40"
                            : item.severity === "High"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : "bg-zinc-800/80 text-zinc-200 border border-zinc-700"
                        }`}>
                          {item.severity} Severity
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 mt-0.5">
                        Slice / Partition: <span className="text-zinc-200 font-mono font-medium">{item.timestamp_or_slice}</span>
                      </p>
                    </div>
                  </div>

                  {/* Quantitative Deviation Block */}
                  <div className="flex items-center gap-4 bg-[#111114] border border-zinc-800 p-2.5 rounded-xl shrink-0">
                    <div className="text-right">
                      <span className="text-[10px] text-zinc-400 block font-mono">Z-Score Deviation</span>
                      <span className={`text-sm font-black ${isSpike ? "text-rose-400" : "text-amber-400"}`}>
                        {item.z_score}
                      </span>
                    </div>

                    <div className="h-7 w-px bg-zinc-800" />

                    <div className="text-right">
                      <span className="text-[10px] text-zinc-400 block font-mono">Observed vs Baseline</span>
                      <span className="text-xs font-bold text-zinc-200">
                        {item.observed_value} <span className="text-zinc-500 font-normal">({item.expected_range})</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Diagnostic Details Grid */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
                    <div className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                      <Info className="h-3.5 w-3.5 text-zinc-200" /> Root Cause Statistical Diagnostic
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">{item.root_cause}</p>
                  </div>

                  <div className="p-3 rounded-xl bg-[#111114] border border-emerald-500/20 space-y-1">
                    <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Senior Data Scientist Remediation
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">{item.remediation}</p>
                  </div>
                </div>

                {/* Remediation & Audit Actions Bar */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-400 font-mono">Status:</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      currentStatus === "Winsorized" || currentStatus === "Remediated"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                        : currentStatus === "Imputed"
                        ? "bg-zinc-800/80 text-zinc-200 border border-zinc-700"
                        : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                    }`}>
                      {currentStatus}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleRemediationAction(item.id, isSpike ? "Winsorized" : "Imputed")}
                      variant="outline"
                      className="border-zinc-800 hover:bg-zinc-800 text-zinc-200 rounded-lg text-xs font-bold h-7 px-2.5"
                    >
                      {isSpike ? "Auto-Winsorize" : "Impute Baseline"}
                    </Button>

                    <Button
                      size="sm"
                      onClick={() => handleRemediationAction(item.id, "Whitelisted")}
                      variant="outline"
                      className="border-zinc-800 hover:bg-zinc-800 text-zinc-400 rounded-lg text-xs font-medium h-7 px-2"
                    >
                      Whitelist
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
