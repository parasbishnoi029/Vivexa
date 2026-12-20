import { useMemo } from "react";
import { BarChart3 } from "lucide-react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";

const CHART_COLORS = ["#10b981", "#f59e0b", "#6366f1", "#06b6d4", "#ec4899", "#8b5cf6"];

export interface CopilotChartSpec {
  title: string;
  type: string;
  interpretation: string;
  data: any[];
}

function truncateLabel(value: unknown, maxLen = 14): string {
  const s = String(value ?? "");
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

export function CopilotChart({ chart }: { chart: CopilotChartSpec }) {
  const chartData = useMemo(() => {
    if (!chart.data || !Array.isArray(chart.data) || chart.data.length === 0) {
      return [];
    }
    return chart.data
      .map((item: any, idx: number) => {
        if (typeof item !== "object" || item === null) {
          const num = Number(item);
          return Number.isFinite(num) ? { label: `Item ${idx + 1}`, value: num } : null;
        }
        const keys = Object.keys(item);
        if (keys.length === 0) return null;
        const labelKey =
          keys.find((k) =>
            ["label", "name", "x", "category", "month", "segment", "date", "year"].includes(
              k.toLowerCase()
            )
          ) || keys[0];
        const valueKey =
          keys.find((k) =>
            ["value", "y", "sales", "revenue", "profit", "units", "count", "amount"].includes(
              k.toLowerCase()
            )
          ) ||
          keys[1] ||
          keys[0];

        const rawVal = item[valueKey];
        const parsedVal =
          typeof rawVal === "number"
            ? rawVal
            : parseFloat(String(rawVal ?? "").replace(/[^0-9.-]/g, ""));
        if (!Number.isFinite(parsedVal)) return null;

        const rawProjected = item.projected;
        const parsedProjected =
          rawProjected !== undefined && rawProjected !== null && rawProjected !== ""
            ? typeof rawProjected === "number"
              ? rawProjected
              : parseFloat(String(rawProjected).replace(/[^0-9.-]/g, ""))
            : undefined;

        return {
          ...item,
          label: String(item[labelKey] ?? `Point ${idx + 1}`),
          value: parsedVal,
          projected:
            parsedProjected !== undefined && Number.isFinite(parsedProjected)
              ? parsedProjected
              : undefined,
        };
      })
      .filter((d): d is Record<string, any> & { label: string; value: number } => d !== null);
  }, [chart.data]);

  const hasProjected = chartData.some((d) => d.projected !== undefined);

  return (
    <div className="mt-4 p-4 rounded-xl bg-[#09090b] border border-zinc-800 space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-zinc-100 flex items-center gap-2 min-w-0 truncate">
          <BarChart3 className="h-4 w-4 text-zinc-400 shrink-0" />
          <span className="truncate">{chart.title || "Dataset Visualization"}</span>
        </h4>
        <span className="text-[11px] text-zinc-500 whitespace-nowrap tabular-nums">
          {chart.type || "bar"} · {chartData.length} points
        </span>
      </div>

      {chartData.length === 0 ? (
        <div className="aspect-[16/9] min-h-[180px] max-h-[260px] w-full flex items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-[#111114]/60 px-4 text-center">
          <p className="text-xs text-zinc-500">
            No numeric data points were returned for this chart. Ask the copilot to aggregate a numeric column.
          </p>
        </div>
      ) : (
        <div className="aspect-[16/9] min-h-[220px] max-h-[340px] w-full min-w-0 pt-1">
          <ResponsiveContainer width="100%" height="100%">
            {chart.type === "line" ? (
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: -4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis
                  dataKey="label"
                  stroke="#71717a"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(v) => truncateLabel(v)}
                />
                <YAxis stroke="#71717a" fontSize={11} tickLine={false} width={52} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#111114",
                    borderColor: "#3f3f46",
                    borderRadius: "8px",
                    color: "#f4f4f5",
                    fontSize: "12px",
                  }}
                />
                {hasProjected && <Legend wrapperStyle={{ fontSize: "11px" }} />}
                <Line
                  type="monotone"
                  dataKey="value"
                  name="Actual"
                  stroke="#10b981"
                  strokeWidth={2}
                  dot={{ fill: "#10b981", r: 3 }}
                  activeDot={{ r: 5 }}
                />
                {hasProjected && (
                  <Line
                    type="monotone"
                    dataKey="projected"
                    name="Projected"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                )}
              </LineChart>
            ) : chart.type === "area" ? (
              <AreaChart data={chartData} margin={{ top: 10, right: 16, left: -4, bottom: 4 }}>
                <defs>
                  <linearGradient id="copilotAreaVal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis
                  dataKey="label"
                  stroke="#71717a"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(v) => truncateLabel(v)}
                />
                <YAxis stroke="#71717a" fontSize={11} tickLine={false} width={52} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#111114",
                    borderColor: "#3f3f46",
                    borderRadius: "8px",
                    color: "#f4f4f5",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#copilotAreaVal)"
                />
              </AreaChart>
            ) : chart.type === "pie" ? (
              <PieChart margin={{ top: 4, right: 8, left: 8, bottom: 4 }}>
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#111114",
                    borderColor: "#3f3f46",
                    borderRadius: "8px",
                    color: "#f4f4f5",
                    fontSize: "12px",
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: "11px" }}
                  formatter={(value) => truncateLabel(value, 18)}
                />
                <Pie
                  data={chartData.slice(0, 10)}
                  dataKey="value"
                  nameKey="label"
                  cx="50%"
                  cy="46%"
                  innerRadius="38%"
                  outerRadius="72%"
                  paddingAngle={2}
                >
                  {chartData.slice(0, 10).map((_, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={CHART_COLORS[index % CHART_COLORS.length]}
                    />
                  ))}
                </Pie>
              </PieChart>
            ) : (
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: -4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis
                  dataKey="label"
                  stroke="#71717a"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(v) => truncateLabel(v)}
                />
                <YAxis stroke="#71717a" fontSize={11} tickLine={false} width={52} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#111114",
                    borderColor: "#3f3f46",
                    borderRadius: "8px",
                    color: "#f4f4f5",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={56}>
                  {chartData.map((_, index) => (
                    <Cell
                      key={`bar-${index}`}
                      fill={CHART_COLORS[index % CHART_COLORS.length]}
                    />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      {chart.interpretation && (
        <p className="text-xs text-zinc-400 leading-relaxed pt-2 border-t border-zinc-800/80">
          <span className="font-medium text-zinc-300">Takeaway: </span>
          {chart.interpretation}
        </p>
      )}
    </div>
  );
}
