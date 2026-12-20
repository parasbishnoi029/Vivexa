import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine,
  Treemap,
  AreaChart,
  Area,
  LabelList,
} from "recharts";
import {
  computeWaterfallBridge,
  computeCohortRetention,
  computeFunnelStats,
  computeParetoData,
  toFiniteNumber,
} from "@/lib/advancedChartStats";
import type { AuditPointPayload } from "./ChartLineageDrawer";

export type ExecutiveChartMode =
  | "waterfall"
  | "cohort"
  | "funnel"
  | "pareto"
  | "treemap"
  | "bullet";

interface ExecutiveDecisionChartsProps {
  mode: ExecutiveChartMode;
  rows: Record<string, unknown>[];
  dimensionCol: string;
  measureCol: string;
  dateCol?: string | null;
  datasetName?: string;
  onAuditPoint?: (payload: AuditPointPayload) => void;
}

const TREEMAP_PALETTE = [
  "#0ea5e9",
  "#10b981",
  "#6366f1",
  "#f59e0b",
  "#ec4899",
  "#14b8a6",
  "#8b5cf6",
  "#3b82f6",
];

const formatCompact = (v: number) => {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return v.toFixed(Math.abs(v) < 10 ? 2 : 0);
};

interface CustomTreemapContentProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  name?: string;
  value?: number;
  onSelect?: (name: string, value: number) => void;
}

const TreemapNode: React.FC<CustomTreemapContentProps> = ({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index = 0,
  name = "",
  value = 0,
  onSelect,
}) => {
  if (width <= 6 || height <= 6) return null;
  const fill = TREEMAP_PALETTE[index % TREEMAP_PALETTE.length];
  return (
    <g
      onClick={() => onSelect?.(name, value)}
      style={{ cursor: onSelect ? "pointer" : "default" }}
    >
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={4}
        fill={fill}
        fillOpacity={0.28}
        stroke={fill}
        strokeWidth={1.25}
      />
      {width > 64 && height > 34 && (
        <>
          <text
            x={x + 8}
            y={y + 18}
            fill="#f4f4f5"
            fontSize={11}
            fontWeight={600}
          >
            {String(name).slice(0, Math.floor((width - 14) / 6.5))}
          </text>
          <text
            x={x + 8}
            y={y + 34}
            fill="#d4d4d8"
            fontSize={10}
            fontFamily="monospace"
          >
            {formatCompact(Number(value || 0))}
          </text>
        </>
      )}
    </g>
  );
};

export const ExecutiveDecisionCharts: React.FC<ExecutiveDecisionChartsProps> = ({
  mode,
  rows,
  dimensionCol,
  measureCol,
  dateCol = null,
  datasetName = "dataset",
  onAuditPoint,
}) => {
  const [cohortGranularity, setCohortGranularity] = useState<"month" | "week">("month");
  const safeTable = datasetName.toLowerCase().replace(/[^a-z0-9_]/g, "_") || "dataset";

  const emitAudit = (
    label: string,
    metric: string,
    value: number | string,
    rowCount: number,
    sqlQuery: string,
    pythonFormula: string
  ) => {
    onAuditPoint?.({
      label,
      metric,
      value,
      rowCount,
      sqlQuery,
      pythonFormula,
      datasetName,
      dimensionCol,
      measureCol,
      dateCol,
    });
  };

  const waterfall = useMemo(
    () => (mode === "waterfall" ? computeWaterfallBridge(rows, dimensionCol, measureCol, dateCol, 6) : null),
    [mode, rows, dimensionCol, measureCol, dateCol]
  );

  const cohort = useMemo(
    () => (mode === "cohort" ? computeCohortRetention(rows, dimensionCol, dateCol, measureCol, cohortGranularity) : null),
    [mode, rows, dimensionCol, dateCol, measureCol, cohortGranularity]
  );

  const funnel = useMemo(
    () => (mode === "funnel" ? computeFunnelStats(rows, dimensionCol, measureCol) : []),
    [mode, rows, dimensionCol, measureCol]
  );

  const pareto = useMemo(
    () => (mode === "pareto" ? computeParetoData(rows, dimensionCol, measureCol, 14) : null),
    [mode, rows, dimensionCol, measureCol]
  );

  const segmentSummary = useMemo(() => {
    if (mode !== "treemap" && mode !== "bullet") return [];
    const map = new Map<string, { total: number; count: number; spark: number[] }>();
    for (const r of rows) {
      const key = String(r[dimensionCol] ?? "Other");
      const v = toFiniteNumber(r[measureCol]);
      if (!Number.isFinite(v)) continue;
      if (!map.has(key)) map.set(key, { total: 0, count: 0, spark: [] });
      const entry = map.get(key)!;
      entry.total += v;
      entry.count += 1;
      if (entry.spark.length < 16) entry.spark.push(v);
    }
    return Array.from(map.entries())
      .map(([name, info]) => ({
        name,
        value: Number(Math.max(0, info.total).toFixed(2)),
        signedTotal: Number(info.total.toFixed(2)),
        count: info.count,
        avg: Number((info.total / Math.max(1, info.count)).toFixed(2)),
        spark: info.spark.map((v, i) => ({ i, v })),
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 24);
  }, [mode, rows, dimensionCol, measureCol]);

  if (mode === "waterfall") {
    if (!waterfall) {
      return (
        <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
          Need at least 2 rows with a dimension and numeric measure to build the Variance Bridge.
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <div>
            <span className="font-semibold text-zinc-100">Variance Bridge:</span>{" "}
            {waterfall.periodALabel} → {waterfall.periodBLabel}
          </div>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            <span>Start: {formatCompact(waterfall.startTotal)}</span>
            <span className={waterfall.netDelta >= 0 ? "text-emerald-400" : "text-rose-400"}>
              Net: {waterfall.netDelta >= 0 ? "+" : ""}
              {formatCompact(waterfall.netDelta)} ({waterfall.netDeltaPct}%)
            </span>
            <span>End: {formatCompact(waterfall.endTotal)}</span>
          </div>
        </div>

        {(() => {
          const topDriver = waterfall.steps.find((s) => s.type === "increase" || s.type === "decrease");
          if (!topDriver) return null;
          return (
            <div className="inline-flex flex-wrap items-center gap-2 rounded border border-zinc-800 bg-[#111114] px-2.5 py-1 text-[11px] text-zinc-300 tabular-nums">
              <span className="font-medium text-sky-300">On-Canvas Annotation:</span>
              <span>
                Top driver: <strong className="text-white">{topDriver.name}</strong>{" "}
                ({topDriver.delta >= 0 ? "+" : ""}{formatCompact(topDriver.delta)}
                {topDriver.pValue !== undefined ? `, Welch p = ${topDriver.pValue.toFixed(3)}` : ""}
                {`, n = ${topDriver.rowCount}`})
              </span>
            </div>
          );
        })()}

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={waterfall.steps} margin={{ top: 20, right: 16, left: 4, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                interval={0}
                angle={-15}
                textAnchor="end"
              />
              <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={formatCompact} />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
                formatter={(_value: unknown, name: string, item: { payload?: (typeof waterfall.steps)[number] }) => {
                  if (name === "base") return [null, null];
                  const step = item?.payload;
                  if (!step) return ["0", "Delta"];
                  const pText = step.pValue !== undefined ? ` (p=${step.pValue.toFixed(3)})` : "";
                  return [`${step.delta >= 0 && step.type !== "start" && step.type !== "total" ? "+" : ""}${formatCompact(step.delta)}${pText}`, step.type === "start" || step.type === "total" ? "Total" : "Contribution"];
                }}
              />
              <ReferenceLine y={0} stroke="#52525b" />
              <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
              <Bar
                dataKey="barSize"
                stackId="wf"
                radius={[4, 4, 0, 0]}
                cursor="pointer"
                onClick={(data) => {
                  const s = data as unknown as (typeof waterfall.steps)[number];
                  emitAudit(
                    s.name,
                    `Waterfall Bridge · ${measureCol}`,
                    s.delta,
                    s.rowCount,
                    `SELECT "${dimensionCol}", SUM("${measureCol}") AS delta FROM ${safeTable} WHERE "${dimensionCol}" = '${s.name.replace(/'/g, "''")}' GROUP BY 1;`,
                    `df_b.groupby("${dimensionCol}")["${measureCol}"].sum() - df_a.groupby("${dimensionCol}")["${measureCol}"].sum()`
                  );
                }}
              >
                <LabelList
                  dataKey="delta"
                  position="top"
                  formatter={(v: unknown) => {
                    const num = Number(v || 0);
                    return num >= 0 ? `+${formatCompact(num)}` : formatCompact(num);
                  }}
                  style={{ fill: "#d4d4d8", fontSize: 10, fontFamily: "monospace" }}
                />
                {waterfall.steps.map((step, i) => (
                  <Cell
                    key={`wf-${i}`}
                    fill={
                      step.type === "start" || step.type === "total"
                        ? "#38bdf8"
                        : step.type === "increase"
                          ? "#10b981"
                          : "#f43f5e"
                    }
                    fillOpacity={0.85}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[11px] text-zinc-500">
          Click any bar to open SQL/Python lineage, Welch p-value, and Ed25519 receipt signing.
        </p>
      </div>
    );
  }

  if (mode === "cohort") {
    if (!cohort) {
      return (
        <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
          Select a cohort/segment column to compute the retention matrix.
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span>
            {cohort.mode === "observed"
              ? `Observed ${cohortGranularity === "week" ? "week-over-week" : "month-over-month"} entity retention across time buckets.`
              : "Quantile activity retention matrix (add a multi-period date column for time-based cohorts)."}
          </span>
          <div className="flex items-center gap-2">
            <div className="flex overflow-hidden rounded border border-zinc-800 bg-[#0d0d10] text-[10px]">
              <button
                type="button"
                onClick={() => setCohortGranularity("month")}
                className={`px-2 py-0.5 font-medium ${cohortGranularity === "month" ? "bg-emerald-500/20 text-emerald-300" : "text-zinc-400 hover:text-white"}`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCohortGranularity("week")}
                className={`px-2 py-0.5 font-medium ${cohortGranularity === "week" ? "bg-emerald-500/20 text-emerald-300" : "text-zinc-400 hover:text-white"}`}
              >
                Weekly
              </button>
            </div>
            <span className="font-mono text-[11px] text-zinc-500">{cohort.cohorts.length} cohorts</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-xs tabular-nums">
            <thead>
              <tr className="text-zinc-400">
                <th className="px-2 py-1.5 text-left font-medium">Cohort</th>
                <th className="px-2 py-1.5 text-right font-medium">Size</th>
                {cohort.periods.map((p) => (
                  <th key={p} className="px-2 py-1.5 text-center font-medium">
                    {cohort.mode === "observed" ? `${cohortGranularity === "week" ? "W" : "M"}+${p}` : `Q${p + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cohort.cohorts.map((label, rIdx) => (
                <tr key={label}>
                  <td className="whitespace-nowrap px-2 py-1.5 font-medium text-zinc-200">{label}</td>
                  <td className="px-2 py-1.5 text-right font-mono text-zinc-400">{cohort.sizes[rIdx]}</td>
                  {cohort.values[rIdx].map((val, cIdx) => {
                    if (val === null) {
                      return <td key={cIdx} className="rounded bg-zinc-900/40 px-2 py-2 text-center text-zinc-600">—</td>;
                    }
                    const alpha = Math.max(0.12, Math.min(0.88, val / 100));
                    return (
                      <td key={cIdx} className="p-0">
                        <button
                          type="button"
                          onClick={() =>
                            emitAudit(
                              `${label} · ${cohort.mode === "observed" ? `M+${cIdx}` : `Q${cIdx + 1}`}`,
                              `Cohort Retention (%)`,
                              `${val}%`,
                              cohort.sizes[rIdx],
                              `SELECT COUNT(DISTINCT "${dimensionCol}") * 100.0 / ${Math.max(1, cohort.sizes[rIdx])} AS retention_pct FROM ${safeTable};`,
                              `cohort_table.div(cohort_table.iloc[:, 0], axis=0) * 100`
                            )
                          }
                          style={{ backgroundColor: `rgba(16, 185, 129, ${alpha})` }}
                          className="w-full rounded px-2 py-2 text-center font-mono text-[11px] font-semibold text-white transition-transform hover:scale-[1.03]"
                        >
                          {val.toFixed(0)}%
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === "funnel") {
    if (!funnel.length) {
      return (
        <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
          No funnel stages found for {dimensionCol}.
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        {funnel.map((stage, idx) => (
          <button
            key={stage.stage}
            type="button"
            onClick={() =>
              emitAudit(
                stage.stage,
                `Funnel Stage Conversion`,
                `${stage.conversionFromTopPct}% (${stage.count.toLocaleString()})`,
                stage.count,
                `SELECT "${dimensionCol}", COUNT(*) AS stage_count FROM ${safeTable} WHERE "${dimensionCol}" = '${stage.stage.replace(/'/g, "''")}' GROUP BY 1;`,
                `z_stat = abs(p1 - p2) / sqrt(pooled * (1 - pooled) * (2 / n_prev))  # p = ${stage.pValue}`
              )
            }
            className="block w-full rounded-lg border border-zinc-800/90 bg-[#111114] p-3 text-left transition-colors hover:border-sky-500/40"
          >
            <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 font-medium text-zinc-100">
                <span className="font-mono text-[10px] text-zinc-500">0{idx + 1}</span>
                <span>{stage.stage}</span>
                {idx > 0 && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      stage.significantDrop
                        ? "bg-rose-500/15 text-rose-300"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    -{stage.dropOffPct}% drop · {stage.significantDrop ? `sig. p=${stage.pValue.toFixed(3)}` : `n.s. p=${stage.pValue.toFixed(3)}`}
                  </span>
                )}
              </div>
              <div className="font-mono tabular-nums text-zinc-200">
                {stage.count.toLocaleString()} ({stage.conversionFromTopPct}%)
              </div>
            </div>
            <div className="h-3 w-full overflow-hidden rounded bg-zinc-900">
              <div
                className="h-full rounded transition-all"
                style={{
                  width: `${Math.max(4, stage.conversionFromTopPct)}%`,
                  background: stage.significantDrop
                    ? "linear-gradient(90deg, #f43f5e, #fb7185)"
                    : "linear-gradient(90deg, #0ea5e9, #38bdf8)",
                }}
              />
            </div>
          </button>
        ))}
      </div>
    );
  }

  if (mode === "pareto") {
    if (!pareto || !pareto.points.length) {
      return (
        <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
          Need positive numeric values in {measureCol} to compute 80/20 Pareto curve.
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span>
            <strong className="text-emerald-400">{pareto.vitalFewCount}</strong> of {pareto.points.length} segments (
            {pareto.vitalFewPct}%) drive <strong className="text-zinc-100">80%+</strong> of total {measureCol}.
          </span>
          <span className="font-mono tabular-nums text-zinc-500">Total: {formatCompact(pareto.total)}</span>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={pareto.points} margin={{ top: 10, right: 20, left: 4, bottom: 26 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: "#a1a1aa", fontSize: 10 }}
                interval={0}
                angle={-22}
                textAnchor="end"
              />
              <YAxis yAxisId="left" tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={formatCompact} />
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={[0, 100]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
              />
              <ReferenceLine yAxisId="right" y={80} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: "80%", fill: "#f59e0b", fontSize: 10, position: "insideTopRight" }} />
              <Bar
                yAxisId="left"
                dataKey="value"
                name={measureCol}
                radius={[4, 4, 0, 0]}
                cursor="pointer"
                onClick={(d) => {
                  const pt = d as unknown as (typeof pareto.points)[number];
                  emitAudit(
                    pt.name,
                    `Pareto 80/20 · ${measureCol}`,
                    `${formatCompact(pt.value)} (${pt.cumulativePct}% cum.)`,
                    rows.length,
                    `SELECT "${dimensionCol}", SUM("${measureCol}") AS val, SUM(SUM("${measureCol}")) OVER (ORDER BY SUM("${measureCol}") DESC) * 100.0 / SUM(SUM("${measureCol}")) OVER () AS cum_pct FROM ${safeTable} GROUP BY 1 ORDER BY 2 DESC;`,
                    `df.groupby("${dimensionCol}")["${measureCol}"].sum().sort_values(ascending=False).cumsum()`
                  );
                }}
              >
                {pareto.points.map((pt, i) => (
                  <Cell key={`pr-${i}`} fill={pt.inVitalFew ? "#10b981" : "#52525b"} />
                ))}
              </Bar>
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="cumulativePct"
                name="Cumulative %"
                stroke="#38bdf8"
                strokeWidth={2}
                dot={{ r: 3, fill: "#38bdf8" }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (mode === "treemap") {
    return (
      <div className="space-y-4">
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={segmentSummary}
              dataKey="value"
              aspectRatio={4 / 3}
              stroke="#09090b"
              content={
                <TreemapNode
                  onSelect={(name, val) =>
                    emitAudit(
                      name,
                      `Treemap Share · ${measureCol}`,
                      formatCompact(val),
                      segmentSummary.find((s) => s.name === name)?.count || 0,
                      `SELECT "${dimensionCol}", SUM("${measureCol}") AS total FROM ${safeTable} WHERE "${dimensionCol}" = '${name.replace(/'/g, "''")}' GROUP BY 1;`,
                      `df[df["${dimensionCol}"] == "${name}"]["${measureCol}"].sum()`
                    )
                  }
                />
              }
            />
          </ResponsiveContainer>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {segmentSummary.slice(0, 24).map((seg, idx) => (
            <button
              key={seg.name}
              type="button"
              onClick={() =>
                emitAudit(
                  seg.name,
                  `Small Multiple · ${measureCol}`,
                  formatCompact(seg.signedTotal),
                  seg.count,
                  `SELECT "${dimensionCol}", COUNT(*), AVG("${measureCol}"), SUM("${measureCol}") FROM ${safeTable} WHERE "${dimensionCol}" = '${seg.name.replace(/'/g, "''")}' GROUP BY 1;`,
                  `df.groupby("${dimensionCol}")["${measureCol}"].agg(["count", "mean", "sum"])`
                )
              }
              className="rounded-lg border border-zinc-800 bg-[#111114] p-2.5 text-left transition-colors hover:border-sky-500/40"
            >
              <div className="truncate text-[11px] font-medium text-zinc-200">{seg.name}</div>
              <div className="font-mono text-xs font-semibold text-white tabular-nums">
                {formatCompact(seg.signedTotal)}
              </div>
              <div className="mt-1 h-10 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={seg.spark}>
                    <Area
                      type="monotone"
                      dataKey="v"
                      stroke={TREEMAP_PALETTE[idx % TREEMAP_PALETTE.length]}
                      fill={TREEMAP_PALETTE[idx % TREEMAP_PALETTE.length]}
                      fillOpacity={0.2}
                      strokeWidth={1.5}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Bullet / Actual-vs-Target Gauge
  const maxRef = Math.max(1, ...segmentSummary.map((s) => s.value));
  const globalMean =
    segmentSummary.reduce((sum, s) => sum + s.value, 0) / Math.max(1, segmentSummary.length);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span>Actual vs. peer benchmark target (vertical marker = 110% of segment mean).</span>
        <span className="font-mono text-[11px] text-zinc-500">Benchmark: {formatCompact(globalMean * 1.1)}</span>
      </div>
      {segmentSummary.slice(0, 7).map((seg) => {
        const target = globalMean * 1.1;
        const pctActual = Math.min(100, (seg.value / (maxRef * 1.15)) * 100);
        const pctTarget = Math.min(100, (target / (maxRef * 1.15)) * 100);
        const onTrack = seg.value >= target;
        return (
          <button
            key={seg.name}
            type="button"
            onClick={() =>
              emitAudit(
                seg.name,
                `Bullet Actual vs Target · ${measureCol}`,
                `${formatCompact(seg.value)} / target ${formatCompact(target)}`,
                seg.count,
                `SELECT "${dimensionCol}", SUM("${measureCol}") AS actual FROM ${safeTable} WHERE "${dimensionCol}" = '${seg.name.replace(/'/g, "''")}' GROUP BY 1;`,
                `target = segment_totals.mean() * 1.10; attainment = actual / target`
              )
            }
            className="block w-full rounded-lg border border-zinc-800/80 bg-[#111114] px-3 py-2.5 text-left transition-colors hover:border-sky-500/40"
          >
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="truncate font-medium text-zinc-200">{seg.name}</span>
              <span className="font-mono tabular-nums text-zinc-300">
                {formatCompact(seg.value)}{" "}
                <span className={onTrack ? "text-emerald-400" : "text-amber-400"}>
                  ({((seg.value / Math.max(1e-9, target)) * 100).toFixed(0)}%)
                </span>
              </span>
            </div>
            <div className="relative h-4 w-full overflow-hidden rounded bg-zinc-900">
              <div className="absolute inset-y-0 left-0 w-[60%] bg-zinc-800/70" />
              <div className="absolute inset-y-0 left-[60%] w-[25%] bg-zinc-700/50" />
              <div
                className={`relative top-1 h-2 rounded-r ${onTrack ? "bg-emerald-500" : "bg-sky-500"}`}
                style={{ width: `${Math.max(2, pctActual)}%` }}
              />
              <div
                className="absolute inset-y-0 w-0.5 bg-white"
                style={{ left: `${pctTarget}%` }}
                title={`Target: ${formatCompact(target)}`}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
};
