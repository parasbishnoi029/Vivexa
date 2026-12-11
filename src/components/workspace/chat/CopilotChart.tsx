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
} from "recharts";

const CHART_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4"];

export interface CopilotChartSpec {
  title: string;
  type: string;
  interpretation: string;
  data: any[];
}

export function CopilotChart({ chart }: { chart: CopilotChartSpec }) {
  const chartData = useMemo(() => {
    if (!chart.data || !Array.isArray(chart.data) || chart.data.length === 0) {
      return [
        { label: "Jan", value: 120, projected: 130 },
        { label: "Feb", value: 145, projected: 160 },
        { label: "Mar", value: 168, projected: 185 },
        { label: "Apr", value: 192, projected: 210 },
        { label: "May", value: 215, projected: 240 },
        { label: "Jun", value: 240, projected: 270 },
      ];
    }
    return chart.data.map((item: any, idx: number) => {
      if (typeof item !== "object" || item === null) {
        return { label: `Item ${idx + 1}`, value: Number(item) || 0 };
      }
      const keys = Object.keys(item);
      const labelKey =
        keys.find((k) =>
          ["label", "name", "x", "category", "month", "segment", "date", "year"].includes(k.toLowerCase())
        ) || keys[0];
      const valueKey =
        keys.find((k) =>
          ["value", "y", "sales", "revenue", "profit", "units", "count", "amount"].includes(k.toLowerCase())
        ) ||
        keys[1] ||
        keys[0];

      const rawVal = item[valueKey];
      const parsedVal =
        typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal).replace(/[^0-9.-]/g, "")) || 0;

      return {
        ...item,
        label: String(item[labelKey] ?? `Point ${idx + 1}`),
        value: parsedVal,
        projected: item.projected
          ? typeof item.projected === "number"
            ? item.projected
            : parseFloat(String(item.projected)) || 0
          : undefined,
      };
    });
  }, [chart.data]);

  return (
    <div className="mt-4 p-4 rounded-xl bg-[#09090b] border border-zinc-800 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-zinc-200 flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-zinc-200" /> {chart.title || "Dataset Visualization"}
        </h4>
        <span className="text-[10px] text-zinc-500 uppercase font-semibold">Interactive Recharts</span>
      </div>

      <div className="w-full h-[220px] min-h-[220px] pt-2 relative">
        <ResponsiveContainer width="100%" height={220} minHeight={220}>
          {chart.type === "line" ? (
            <LineChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} tickLine={false} />
              <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  color: "#f8fafc",
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#6366f1"
                strokeWidth={2.5}
                dot={{ fill: "#6366f1", r: 4 }}
                activeDot={{ r: 6 }}
              />
              {chartData.some((d) => d.projected !== undefined) && (
                <Line
                  type="monotone"
                  dataKey="projected"
                  stroke="#10b981"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                />
              )}
            </LineChart>
          ) : chart.type === "area" ? (
            <AreaChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="colorVal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  color: "#f8fafc",
                }}
              />
              <Area type="monotone" dataKey="value" stroke="#6366f1" fillOpacity={1} fill="url(#colorVal)" />
            </AreaChart>
          ) : chart.type === "pie" ? (
            <PieChart margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  color: "#f8fafc",
                }}
              />
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                outerRadius={70}
                label={(entry: any) => entry.label || entry.name}
              >
                {chartData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          ) : (
            <BarChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} tickLine={false} />
              <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  color: "#f8fafc",
                }}
              />
              <Bar dataKey="value" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      {chart.interpretation && (
        <p className="text-[11px] text-zinc-400 italic pt-1 border-t border-zinc-800">
          💡 <span className="font-semibold text-zinc-300">Copilot Interpretation:</span> {chart.interpretation}
        </p>
      )}
    </div>
  );
}
