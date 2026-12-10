import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  BarChart3, Lightbulb, TrendingUp, AlertTriangle, 
  ShieldCheck, ArrowRight, Download, ChevronRight 
} from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { TelemetryPoint } from "@/pages/workspace/Dashboard";

interface DashboardTelemetryViewProps {
  analyticsData: TelemetryPoint[];
  chartMetric: "throughput" | "queries" | "inferenceMs" | "accuracy";
  timeRange: "24H" | "7D" | "30D";
  isStreaming: boolean;
  latencyCheck: number;
  stats: any;
  realAnomalies: any[];
  onMetricChange: (metric: "throughput" | "queries" | "inferenceMs" | "accuracy") => void;
  onTimeRangeChange: (t: "24H" | "7D" | "30D") => void;
  onToggleStreaming: () => void;
  onExportCsv: () => void;
  onNavigate: (path: string) => void;
}

const DashboardTelemetryViewComponent: React.FC<DashboardTelemetryViewProps> = ({
  analyticsData,
  chartMetric,
  timeRange,
  isStreaming,
  latencyCheck,
  stats,
  realAnomalies,
  onMetricChange,
  onTimeRangeChange,
  onToggleStreaming,
  onExportCsv,
  onNavigate
}) => {
  const metricColor =
    chartMetric === "throughput" ? "#e4e4e7" :
    chartMetric === "queries" ? "#a1a1aa" :
    chartMetric === "inferenceMs" ? "#d4d4d8" : "#34d399";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <Card className="lg:col-span-8 p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-800/80">
          <div>
            <h3 className="text-base font-semibold text-zinc-100 tracking-tight">Pipeline performance & latency</h3>
            <p className="text-xs text-zinc-500 mt-0.5">Execution throughput, query volume, and response time.</p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onToggleStreaming}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                isStreaming
                  ? "bg-zinc-900 border-zinc-700 text-zinc-100"
                  : "bg-[#09090b] border-zinc-800 text-zinc-500"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isStreaming ? "bg-emerald-400" : "bg-zinc-600"}`} />
              {isStreaming ? "Auto-refresh" : "Paused"}
            </button>
            <div className="flex rounded-lg bg-[#09090b] p-0.5 border border-zinc-800 text-xs font-medium">
              {(["24H", "7D", "30D"] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onTimeRangeChange(t)}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${timeRange === t ? "bg-zinc-800 text-zinc-50" : "text-zinc-500 hover:text-zinc-200"}`}
                >
                  {t}
                </button>
              ))}
            </div>
            <Button
              onClick={onExportCsv}
              variant="outline"
              size="sm"
              title="Export series to CSV"
            >
              <Download className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800/80 rounded-lg overflow-hidden border border-zinc-800/80">
          {[
            {
              key: "throughput",
              label: "Throughput",
              val: `${analyticsData[analyticsData.length - 1]?.throughput || 0} MB/s`,
            },
            {
              key: "queries",
              label: "Logged queries",
              val: `${analyticsData[analyticsData.length - 1]?.queries || 0} ops`,
            },
            {
              key: "inferenceMs",
              label: "Latency",
              val: `${latencyCheck} ms`,
            },
            {
              key: "accuracy",
              label: "Quality score",
              val: `${stats.avgQuality}%`,
            },
          ].map(m => (
            <button
              key={m.key}
              type="button"
              onClick={() => onMetricChange(m.key as any)}
              className={`p-3.5 text-left transition-colors cursor-pointer ${
                chartMetric === m.key
                  ? "bg-zinc-900"
                  : "bg-[#0d0d10] hover:bg-zinc-900/60"
              }`}
            >
              <div className="text-[11px] text-zinc-500">{m.label}</div>
              <div className="text-base font-semibold text-zinc-100 mt-1 font-mono tabular-nums">{m.val}</div>
            </button>
          ))}
        </div>

        <div className="h-[260px] w-full pt-1">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={analyticsData}>
              <defs>
                <linearGradient id="metricGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={metricColor} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={metricColor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis dataKey="time" stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "8px", color: "#f4f4f5", fontSize: "12px" }}
              />
              <Area
                type="monotone"
                dataKey={chartMetric}
                stroke={metricColor}
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#metricGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="lg:col-span-4 p-5 flex flex-col justify-between space-y-4">
        <div>
          <div className="flex items-center justify-between pb-3.5 border-b border-zinc-800/80">
            <h3 className="text-sm font-semibold text-zinc-100">Detected anomalies</h3>
            <span className="text-[11px] font-mono text-zinc-500">{realAnomalies.length} active</span>
          </div>

          <div className="divide-y divide-zinc-800/70 mt-2">
            {realAnomalies.length > 0 ? (
              realAnomalies.map((insight, i) => (
                <div key={i} className="py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-100 flex items-center gap-1.5 min-w-0">
                      {insight.type === 'warning' && <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
                      {insight.type === 'opportunity' && <TrendingUp className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                      {insight.type === 'info' && <ShieldCheck className="h-3.5 w-3.5 text-zinc-400 shrink-0" />}
                      <span className="truncate">{insight.title}</span>
                    </span>
                    <span className="text-[11px] text-zinc-500 font-mono shrink-0">{insight.time}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">{insight.desc}</p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-mono text-zinc-500">
                      {insight.confidence}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/workspace/ai/chat?q=${encodeURIComponent(insight.title)}`)}
                      className="text-xs font-medium text-zinc-300 hover:text-zinc-50 flex items-center gap-1 cursor-pointer"
                    >
                      Investigate <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center py-10 space-y-2">
                <ShieldCheck className="h-6 w-6 text-zinc-600 mx-auto" />
                <p className="text-xs text-zinc-300 font-medium">All datasets within nominal range</p>
                <p className="text-[11px] text-zinc-500">No statistical outliers flagged.</p>
              </div>
            )}
          </div>
        </div>

        <Button
          onClick={() => onNavigate('/workspace/reports')}
          variant="outline"
          className="w-full"
        >
          View reports <ChevronRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      </Card>
    </div>
  );
};

export const DashboardTelemetryView = React.memo(DashboardTelemetryViewComponent);
