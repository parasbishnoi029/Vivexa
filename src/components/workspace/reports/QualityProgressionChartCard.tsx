import { FileBarChart, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";

export type QualityChartMetric = "overall" | "completeness" | "consistency" | "mlReadiness";

export interface QualityProgressionChartCardProps {
  selectedChartMetric: QualityChartMetric;
  onSelectChartMetric: (metric: QualityChartMetric) => void;
  realTrendData: Array<Record<string, any>>;
  realSummaryStats: {
    count: number;
    avgOverall: number | null;
    latestCompleteness: number | null;
  };
}

export function QualityProgressionChartCard({
  selectedChartMetric,
  onSelectChartMetric,
  realTrendData,
  realSummaryStats,
}: QualityProgressionChartCardProps) {
  return (
    <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl p-5 rounded-2xl shadow-xl space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-800">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-400" />
            <h3 className="text-base font-extrabold text-zinc-50">
              Audited Report Quality Progression
            </h3>
            <span className="text-[11px] font-mono text-zinc-400">
              · Computed from saved reports
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-0.5">
            Plotted strictly from measured Data Quality Index, Completeness, Consistency, and ML Readiness scores recorded in your workspace reports.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#09090b] p-1 rounded-xl border border-zinc-800 overflow-x-auto">
          {(
            [
              { id: "overall", label: "Quality Index (%)" },
              { id: "completeness", label: "Completeness (%)" },
              { id: "consistency", label: "Consistency (%)" },
              { id: "mlReadiness", label: "ML Readiness (%)" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => onSelectChartMetric(m.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap ${
                selectedChartMetric === m.id
                  ? "bg-zinc-100 text-zinc-950 shadow-md"
                  : "text-zinc-400 hover:text-zinc-50"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 py-1">
        <div className="bg-[#09090b]/60 p-3 rounded-xl border border-zinc-800/80">
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 block">
            Verification Architecture
          </span>
          <span className="text-lg font-black text-emerald-400 font-mono">2-Step Lineage</span>
          <span className="text-[10px] text-zinc-500 block">Python First → AI Grounded</span>
        </div>
        <div className="bg-[#09090b]/60 p-3 rounded-xl border border-zinc-800/80">
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 block">
            Audited Reports
          </span>
          <span className="text-lg font-black text-zinc-100 font-mono tabular-nums">
            {realSummaryStats.count}
          </span>
          <span className="text-[10px] text-zinc-500 block">Recorded in history</span>
        </div>
        <div className="bg-[#09090b]/60 p-3 rounded-xl border border-zinc-800/80">
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 block">
            Mean Quality Index
          </span>
          <span className="text-lg font-black text-zinc-100 font-mono tabular-nums">
            {realSummaryStats.avgOverall !== null ? `${realSummaryStats.avgOverall}%` : "—"}
          </span>
          <span className="text-[10px] text-zinc-500 block">Across saved reports</span>
        </div>
        <div className="bg-[#09090b]/60 p-3 rounded-xl border border-zinc-800/80">
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-400 block">
            Latest Completeness
          </span>
          <span className="text-lg font-black text-emerald-400 font-mono tabular-nums">
            {realSummaryStats.latestCompleteness !== null
              ? `${realSummaryStats.latestCompleteness}%`
              : "—"}
          </span>
          <span className="text-[10px] text-zinc-500 block">Most recent audit</span>
        </div>
      </div>

      <div className="h-64 w-full pt-2">
        {realTrendData.length === 0 ? (
          <div className="h-full w-full rounded-xl border border-dashed border-zinc-800 bg-[#09090b]/60 flex flex-col items-center justify-center text-center px-6">
            <FileBarChart className="h-7 w-7 text-zinc-600 mb-2" />
            <p className="text-sm font-semibold text-zinc-200">No audited report metrics yet</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-md">
              Synthesize your first Executive Report from an uploaded dataset. Real DQI, Completeness, Consistency, and ML Readiness scores will plot here automatically.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={realTrendData} margin={{ top: 10, right: 20, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="precisionGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="passRateGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 11 }} />
              <YAxis stroke="#64748b" tick={{ fontSize: 11 }} domain={[0, 100]} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "12px",
                  color: "#f8fafc",
                }}
                formatter={(val: any, name: string) => [
                  `${typeof val === "number" ? val.toFixed(2) : val}%`,
                  name === "overall"
                    ? "Quality Index (DQI)"
                    : name === "completeness"
                    ? "Completeness"
                    : name === "consistency"
                    ? "Consistency"
                    : "ML Readiness",
                ]}
              />
              <Area
                type="monotone"
                dataKey={selectedChartMetric}
                stroke={selectedChartMetric === "completeness" ? "#8b5cf6" : "#10b981"}
                strokeWidth={2.5}
                fillOpacity={1}
                fill={selectedChartMetric === "completeness" ? "url(#passRateGrad)" : "url(#precisionGrad)"}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}
