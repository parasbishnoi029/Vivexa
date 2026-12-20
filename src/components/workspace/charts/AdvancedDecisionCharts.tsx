import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import {
  computeDumbbellVariance,
  computeMarimekkoSegments,
  computeLtvCacPayback,
  computeSankeyFlow,
  computeBumpRanking,
  computeCalendarHeatmap,
  computeKaplanMeier,
  computeRadarProfile,
  computeParallelCoordinates,
} from "@/lib/advancedDecisionMath";
import { toFiniteNumber } from "@/lib/advancedChartStats";
import type { AuditPointPayload } from "./ChartLineageDrawer";

export type AdvancedDecisionChartMode =
  | "dumbbell"
  | "marimekko"
  | "ltv_cac"
  | "sankey"
  | "bump"
  | "calendar_heatmap"
  | "gantt"
  | "kaplan_meier"
  | "geo_map"
  | "radar"
  | "parallel_coords";

interface AdvancedDecisionChartsProps {
  mode: AdvancedDecisionChartMode;
  rows: Record<string, unknown>[];
  dimensionCol: string;
  secondaryDimCol?: string;
  tertiaryDimCol?: string;
  measureCol: string;
  numericCols: string[];
  dateCol?: string | null;
  datasetName?: string;
  onAuditPoint?: (payload: AuditPointPayload) => void;
}

const PALETTE = ["#38bdf8", "#10b981", "#a78bfa", "#f59e0b", "#f43f5e", "#14b8a6", "#6366f1"];

const formatCompact = (v: number) => {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return v.toFixed(Math.abs(v) < 10 ? 1 : 0);
};

// Simplified SVG regional anchor coordinates (equirectangular 0..100 x 0..50)
const GEO_ANCHORS: Array<{ match: RegExp; x: number; y: number; regionLabel: string }> = [
  { match: /north america|usa|us|united states|canada|na/i, x: 22, y: 17, regionLabel: "North America" },
  { match: /latam|latin|south america|brazil|mexico/i, x: 30, y: 34, regionLabel: "LATAM" },
  { match: /emea|europe|uk|eu|germany|france|london|berlin/i, x: 52, y: 16, regionLabel: "EMEA" },
  { match: /africa|mea|middle east|uae|dubai/i, x: 56, y: 28, regionLabel: "MEA" },
  { match: /apac|asia|india|japan|singapore|china|australia/i, x: 76, y: 24, regionLabel: "APAC" },
];

export const AdvancedDecisionCharts: React.FC<AdvancedDecisionChartsProps> = ({
  mode,
  rows,
  dimensionCol,
  secondaryDimCol,
  tertiaryDimCol,
  measureCol,
  numericCols,
  dateCol = null,
  datasetName = "dataset",
  onAuditPoint,
}) => {
  const [grossMarginPct, setGrossMarginPct] = useState(75);
  const [churnPct, setChurnPct] = useState(3.5);
  const [cacMultiple, setCacMultiple] = useState(4.2);

  const allColumns = useMemo(
    () => (rows.length > 0 ? Object.keys(rows[0]) : Array.from(new Set([dimensionCol, measureCol, ...numericCols].filter(Boolean)))),
    [rows, dimensionCol, measureCol, numericCols]
  );

  // Explicit user-selectable column mappings (replaces heuristic assumptions)
  const [ganttStartCol, setGanttStartCol] = useState<string>("");
  const [ganttEndCol, setGanttEndCol] = useState<string>("");
  const [kmEventCol, setKmEventCol] = useState<string>("");
  const [geoLatCol, setGeoLatCol] = useState<string>("");
  const [geoLonCol, setGeoLonCol] = useState<string>("");

  const safeTable = datasetName.toLowerCase().replace(/[^a-z0-9_]/g, "_") || "dataset";
  const dim2 = secondaryDimCol && secondaryDimCol !== dimensionCol ? secondaryDimCol : dimensionCol;
  const dim3 = tertiaryDimCol && tertiaryDimCol !== dimensionCol && tertiaryDimCol !== dim2 ? tertiaryDimCol : dim2;

  const dumbbell = useMemo(
    () => (mode === "dumbbell" ? computeDumbbellVariance(rows, dimensionCol, measureCol, dateCol, 10) : []),
    [mode, rows, dimensionCol, measureCol, dateCol]
  );

  const marimekko = useMemo(
    () => (mode === "marimekko" ? computeMarimekkoSegments(rows, dimensionCol, dim2, measureCol) : null),
    [mode, rows, dimensionCol, dim2, measureCol]
  );

  const payback = useMemo(
    () => (mode === "ltv_cac" ? computeLtvCacPayback(rows, measureCol, grossMarginPct, churnPct, cacMultiple) : null),
    [mode, rows, measureCol, grossMarginPct, churnPct, cacMultiple]
  );

  const sankey = useMemo(
    () => (mode === "sankey" ? computeSankeyFlow(rows, dimensionCol, dim2, dim3, measureCol) : null),
    [mode, rows, dimensionCol, dim2, dim3, measureCol]
  );

  const bump = useMemo(
    () => (mode === "bump" ? computeBumpRanking(rows, dimensionCol, measureCol, dateCol, 6) : null),
    [mode, rows, dimensionCol, measureCol, dateCol]
  );

  const cal = useMemo(
    () => (mode === "calendar_heatmap" ? computeCalendarHeatmap(rows, dateCol, measureCol) : null),
    [mode, rows, dateCol, measureCol]
  );

  const km = useMemo(
    () => (mode === "kaplan_meier" ? computeKaplanMeier(rows, measureCol, dimensionCol, kmEventCol || null) : null),
    [mode, rows, measureCol, dimensionCol, kmEventCol]
  );

  const radar = useMemo(
    () => (mode === "radar" ? computeRadarProfile(rows, dimensionCol, numericCols, 3) : null),
    [mode, rows, dimensionCol, numericCols]
  );

  const parallel = useMemo(
    () => (mode === "parallel_coords" ? computeParallelCoordinates(rows, dimensionCol, numericCols, 48) : null),
    [mode, rows, dimensionCol, numericCols]
  );

  if (mode === "dumbbell") {
    if (!dumbbell.length) {
      return <div className="flex h-56 items-center justify-center text-xs text-zinc-400">Need numeric rows to render Dumbbell variance.</div>;
    }
    const maxV = Math.max(1, ...dumbbell.flatMap((d) => [d.prior, d.actual, d.plan]));
    const toPct = (v: number) => Math.max(2, Math.min(96, (Math.max(0, v) / (maxV * 1.08)) * 100));

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span>Prior Period (zinc dot) → Actual (emerald/rose dot) · White tick = Plan (+8%)</span>
          <span>Click any segment to audit Welch p-value</span>
        </div>
        {dumbbell.map((d) => {
          const up = d.actual >= d.prior;
          const x1 = toPct(d.prior);
          const x2 = toPct(d.actual);
          const xp = toPct(d.plan);
          return (
            <button
              key={d.segment}
              type="button"
              onClick={() =>
                onAuditPoint?.({
                  label: d.segment,
                  metric: `Dumbbell Variance · ${measureCol}`,
                  value: `${d.delta >= 0 ? "+" : ""}${formatCompact(d.delta)} (${d.deltaPct}%)`,
                  rowCount: d.rowCount,
                  datasetName,
                  dimensionCol,
                  measureCol,
                  dateCol,
                  sqlQuery: `SELECT "${dimensionCol}", SUM("${measureCol}") FROM ${safeTable} WHERE "${dimensionCol}" = '${d.segment.replace(/'/g, "''")}' GROUP BY 1;`,
                  pythonFormula: `t, p = scipy.stats.ttest_ind(actual, prior, equal_var=False)  # p=${d.pValue}`,
                })
              }
              className="grid w-full grid-cols-12 items-center gap-3 rounded-lg border border-zinc-800/80 bg-[#111114] px-3 py-2 text-left text-xs hover:border-sky-500/40"
            >
              <span className="col-span-3 truncate font-medium text-zinc-200">{d.segment}</span>
              <div className="relative col-span-6 h-5">
                <div className="absolute inset-x-0 top-1/2 h-px bg-zinc-800" />
                <div
                  className={`absolute top-1/2 h-1 -translate-y-1/2 rounded ${up ? "bg-emerald-500/60" : "bg-rose-500/60"}`}
                  style={{ left: `${Math.min(x1, x2)}%`, width: `${Math.max(1, Math.abs(x2 - x1))}%` }}
                />
                <div className="absolute top-1 bottom-1 w-0.5 bg-white/80" style={{ left: `${xp}%` }} title={`Plan: ${formatCompact(d.plan)}`} />
                <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-zinc-300 bg-zinc-600" style={{ left: `${x1}%` }} />
                <span className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${up ? "bg-emerald-400" : "bg-rose-400"}`} style={{ left: `${x2}%` }} />
              </div>
              <span className={`col-span-3 text-right font-mono text-[11px] tabular-nums ${up ? "text-emerald-400" : "text-rose-400"}`}>
                {d.delta >= 0 ? "+" : ""}{d.deltaPct}% (p={d.pValue.toFixed(2)})
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (mode === "marimekko") {
    if (!marimekko || !marimekko.cols.length) {
      return <div className="flex h-56 items-center justify-center text-xs text-zinc-400">Need positive values to render Marimekko chart.</div>;
    }
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span>Width = Segment size · Height = Internal mix share ({dim2})</span>
          <div className="flex flex-wrap gap-2">
            {marimekko.stackKeys.map((k, i) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: PALETTE[i % PALETTE.length] }} />
                {k}
              </span>
            ))}
          </div>
        </div>
        <div className="flex h-64 w-full gap-1 overflow-hidden rounded-lg border border-zinc-800 bg-[#0d0d10] p-1">
          {marimekko.cols.map((col) => (
            <div
              key={col.name}
              style={{ width: `${Math.max(6, col.widthPct)}%` }}
              className="flex h-full flex-col overflow-hidden rounded-sm border border-zinc-900"
              title={`${col.name}: ${formatCompact(col.total)} (${col.widthPct}% of total)`}
            >
              <div className="flex flex-1 flex-col">
                {col.segments.map((seg, i) => {
                  if (seg.sharePct <= 0) return null;
                  return (
                    <button
                      key={seg.key}
                      type="button"
                      onClick={() =>
                        onAuditPoint?.({
                          label: `${col.name} · ${seg.key}`,
                          metric: `Marimekko Mix Share`,
                          value: `${seg.sharePct}% (${formatCompact(seg.value)})`,
                          rowCount: rows.length,
                          datasetName,
                          dimensionCol,
                          measureCol,
                          sqlQuery: `SELECT "${dimensionCol}", "${dim2}", SUM("${measureCol}") FROM ${safeTable} GROUP BY 1, 2;`,
                          pythonFormula: `pd.crosstab(df["${dimensionCol}"], df["${dim2}"], values=df["${measureCol}"], aggfunc="sum", normalize="index")`,
                        })
                      }
                      style={{ height: `${seg.sharePct}%`, backgroundColor: PALETTE[i % PALETTE.length], opacity: 0.72 }}
                      className="flex w-full items-center justify-center border-b border-black/30 text-[9px] font-semibold text-white transition-opacity hover:opacity-100"
                    >
                      {seg.sharePct >= 14 && col.widthPct >= 12 ? `${seg.sharePct.toFixed(0)}%` : ""}
                    </button>
                  );
                })}
              </div>
              <div className="truncate bg-zinc-900/90 px-1 py-1 text-center text-[10px] font-medium text-zinc-300">
                {col.name}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === "ltv_cac" && payback) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4 tabular-nums">
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
            <div className="text-[10px] uppercase text-zinc-500">Observed ARPU</div>
            <div className="font-mono text-sm font-semibold text-white">${formatCompact(payback.arpu)}</div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
            <div className="text-[10px] uppercase text-zinc-500">Modeled CAC</div>
            <div className="font-mono text-sm font-semibold text-amber-400">${formatCompact(payback.cac)}</div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
            <div className="text-[10px] uppercase text-zinc-500">Payback Month</div>
            <div className="font-mono text-sm font-semibold text-emerald-400">
              {payback.paybackMonth ? `Month ${payback.paybackMonth}` : "> 36 mo"}
            </div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
            <div className="text-[10px] uppercase text-zinc-500">36m LTV:CAC</div>
            <div className="font-mono text-sm font-semibold text-sky-400">
              {(payback.ltv36 / Math.max(1e-6, payback.cac)).toFixed(2)}×
            </div>
          </div>
        </div>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={payback.points} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis dataKey="month" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
              <YAxis tick={{ fill: "#a1a1aa", fontSize: 10 }} tickFormatter={(v) => `$${formatCompact(Number(v))}`} />
              <Tooltip contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} />
              <ReferenceLine y={payback.cac} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: "CAC Breakeven", fill: "#f59e0b", fontSize: 10 }} />
              <Area type="monotone" dataKey="cumulativeGrossProfit" name="Cum. Gross Profit" stroke="#10b981" fill="#10b981" fillOpacity={0.2} strokeWidth={2.5} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="grid gap-3 border-t border-zinc-800 pt-3 sm:grid-cols-3 text-xs">
          <label className="space-y-1">
            <div className="flex justify-between text-zinc-400"><span>Gross Margin</span><span className="font-mono text-white">{grossMarginPct}%</span></div>
            <input type="range" min={30} max={95} value={grossMarginPct} onChange={(e) => setGrossMarginPct(Number(e.target.value))} className="w-full accent-emerald-500" />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between text-zinc-400"><span>Monthly Churn</span><span className="font-mono text-white">{churnPct}%</span></div>
            <input type="range" min={0.5} max={15} step={0.5} value={churnPct} onChange={(e) => setChurnPct(Number(e.target.value))} className="w-full accent-rose-500" />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between text-zinc-400"><span>CAC Payback Multiple</span><span className="font-mono text-white">{cacMultiple.toFixed(1)}× GP</span></div>
            <input type="range" min={1} max={18} step={0.5} value={cacMultiple} onChange={(e) => setCacMultiple(Number(e.target.value))} className="w-full accent-amber-500" />
          </label>
        </div>
      </div>
    );
  }

  if (mode === "sankey" && sankey) {
    const colGroups: Array<typeof sankey.nodes> = [[], [], []];
    for (const n of sankey.nodes) colGroups[n.col].push(n);
    const coords = new Map<string, { x: number; y: number; h: number }>();
    const colX = [10, 48, 86];

    colGroups.forEach((group, cIdx) => {
      const total = Math.max(1, group.reduce((s, n) => s + n.value, 0));
      let cursorY = 6;
      const avail = 84 - Math.max(0, group.length - 1) * 3;
      group.sort((a, b) => b.value - a.value).forEach((n) => {
        const h = Math.max(5, (n.value / total) * avail);
        coords.set(n.id, { x: colX[cIdx], y: cursorY, h });
        cursorY += h + 3;
      });
    });

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>Flow Attribution: {dimensionCol} → {dim2} → {dim3}</span>
          <span className="font-mono text-zinc-500">Total Flow: {formatCompact(sankey.totalFlow)}</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-[#0d0d10] p-2">
          <svg viewBox="0 0 100 96" className="h-64 w-full">
            {sankey.links.map((lk, i) => {
              const s = coords.get(lk.source);
              const t = coords.get(lk.target);
              if (!s || !t) return null;
              const y1 = s.y + s.h / 2;
              const y2 = t.y + t.h / 2;
              const sw = Math.max(0.6, Math.min(4.5, (lk.value / Math.max(1, sankey.totalFlow)) * 18));
              return (
                <path
                  key={i}
                  d={`M ${s.x + 3} ${y1} C ${(s.x + t.x) / 2} ${y1}, ${(s.x + t.x) / 2} ${y2}, ${t.x} ${y2}`}
                  fill="none"
                  stroke={PALETTE[i % PALETTE.length]}
                  strokeOpacity={0.35}
                  strokeWidth={sw}
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    onAuditPoint?.({
                      label: `${lk.source.slice(2)} → ${lk.target.slice(2)}`,
                      metric: `Sankey Flow (${measureCol})`,
                      value: formatCompact(lk.value),
                      rowCount: rows.length,
                      datasetName,
                      sqlQuery: `SELECT "${dimensionCol}", "${dim2}", "${dim3}", SUM("${measureCol}") FROM ${safeTable} GROUP BY 1,2,3;`,
                      pythonFormula: `df.groupby(["${dimensionCol}", "${dim2}", "${dim3}"])["${measureCol}"].sum()`,
                    })
                  }
                />
              );
            })}
            {sankey.nodes.map((n, i) => {
              const c = coords.get(n.id);
              if (!c) return null;
              return (
                <g key={n.id}>
                  <rect x={c.x} y={c.y} width={3} height={c.h} rx={0.6} fill={PALETTE[i % PALETTE.length]} />
                  <text
                    x={n.col === 2 ? c.x - 1 : c.x + 4}
                    y={c.y + c.h / 2 + 1}
                    textAnchor={n.col === 2 ? "end" : "start"}
                    fill="#e4e4e7"
                    fontSize={2.8}
                  >
                    {n.label.slice(0, 14)} ({formatCompact(n.value)})
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  }

  if (mode === "bump" && bump) {
    return (
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={bump.rows} margin={{ top: 10, right: 20, left: 4, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis dataKey="period" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
            <YAxis reversed domain={[1, Math.max(2, bump.segments.length)]} allowDecimals={false} tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={(v) => `#${v}`} />
            <Tooltip contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {bump.segments.map((seg, i) => (
              <Line key={seg} type="monotone" dataKey={seg} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2.5} dot={{ r: 4 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (mode === "calendar_heatmap" && cal) {
    return (
      <div className="space-y-2.5">
        <div className="text-[11px] text-zinc-400">
          {cal.hasRealTimestamps
            ? "Observed Day-of-Week × 4-Hour UTC activity intensity."
            : "Distributed bucket intensity grid (include ISO timestamps for exact weekday/hour clustering)."}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-[11px] tabular-nums">
            <thead>
              <tr>
                <th className="p-1 text-left text-zinc-500">Day</th>
                {cal.slots.map((s) => (
                  <th key={s} className="p-1 text-center font-medium text-zinc-400">{s}h</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cal.days.map((day, dIdx) => (
                <tr key={day}>
                  <td className="pr-2 font-medium text-zinc-300">{day}</td>
                  {cal.grid[dIdx].map((val, sIdx) => {
                    const alpha = Math.max(0.08, Math.min(0.9, val / cal.maxValue));
                    return (
                      <td key={sIdx} className="p-0">
                        <button
                          type="button"
                          onClick={() =>
                            onAuditPoint?.({
                              label: `${day} · ${cal.slots[sIdx]}h UTC`,
                              metric: `Activity Intensity (${measureCol})`,
                              value: formatCompact(val),
                              rowCount: rows.length,
                              datasetName,
                              sqlQuery: `SELECT EXTRACT(DOW FROM "${dateCol || "created_at"}") AS dow, FLOOR(EXTRACT(HOUR FROM "${dateCol || "created_at"}")/4) AS slot, SUM("${measureCol}") FROM ${safeTable} GROUP BY 1,2;`,
                              pythonFormula: `df.groupby([df.ts.dt.day_name(), df.ts.dt.hour // 4])["${measureCol}"].sum()`,
                            })
                          }
                          style={{ backgroundColor: `rgba(56, 189, 248, ${alpha})` }}
                          className="w-full rounded py-2 font-mono text-[10px] font-semibold text-white hover:ring-1 hover:ring-white"
                        >
                          {formatCompact(val)}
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

  if (mode === "gantt") {
    const useDates = Boolean(ganttStartCol && ganttEndCol);
    const parsedItems = rows.slice(0, 12).map((r, i) => {
      const label = String(r[dimensionCol] ?? `Initiative ${i + 1}`).slice(0, 22);
      const val = Math.max(1, Math.abs(toFiniteNumber(r[measureCol]) || i + 1));
      const sMs = useDates ? Date.parse(String(r[ganttStartCol] ?? "")) : NaN;
      const eMs = useDates ? Date.parse(String(r[ganttEndCol] ?? "")) : NaN;
      const validDates = Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs;
      return { label, val, idx: i, sMs, eMs, validDates };
    });

    const dated = parsedItems.filter((x) => x.validDates);
    const hasExactTimeline = useDates && dated.length >= 1;
    const minMs = hasExactTimeline ? Math.min(...dated.map((x) => x.sMs)) : 0;
    const maxMs = hasExactTimeline ? Math.max(...dated.map((x) => x.eMs)) : 1;
    const spanMs = Math.max(86_400_000, maxMs - minMs);
    const maxV = Math.max(1, ...parsedItems.map((x) => x.val));

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ganttStartCol}
              onChange={(e) => setGanttStartCol(e.target.value)}
              className="rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="">Start date column…</option>
              {allColumns.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={ganttEndCol}
              onChange={(e) => setGanttEndCol(e.target.value)}
              className="rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="">End date column…</option>
              {allColumns.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <span className={hasExactTimeline ? "text-emerald-400" : "text-amber-400"}>
            {hasExactTimeline
              ? `Exact calendar span: ${new Date(minMs).toISOString().slice(0, 10)} → ${new Date(maxMs).toISOString().slice(0, 10)}`
              : "Relative order fallback — pick Start & End date columns for exact timeline"}
          </span>
        </div>
        {parsedItems.map((it) => {
          const left = hasExactTimeline && it.validDates ? ((it.sMs - minMs) / spanMs) * 100 : (it.idx * 7) % 52;
          const width = hasExactTimeline && it.validDates
            ? Math.max(4, ((it.eMs - it.sMs) / spanMs) * 100)
            : Math.max(12, Math.min(48, (it.val / maxV) * 44));
          const display = hasExactTimeline && it.validDates
            ? `${new Date(it.sMs).toISOString().slice(5, 10)}→${new Date(it.eMs).toISOString().slice(5, 10)}`
            : formatCompact(it.val);
          return (
            <div key={`${it.label}-${it.idx}`} className="grid grid-cols-12 items-center gap-2 text-xs">
              <span className="col-span-3 truncate text-zinc-300">{it.label}</span>
              <div className="relative col-span-9 h-6 rounded bg-zinc-900">
                <div
                  className="absolute top-1 bottom-1 flex items-center rounded px-2 font-mono text-[10px] text-white"
                  style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%`, backgroundColor: PALETTE[it.idx % PALETTE.length] }}
                >
                  {display}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (mode === "kaplan_meier") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="text-zinc-500">Event / Churned (0/1):</span>
            <select
              value={kmEventCol}
              onChange={(e) => setKmEventCol(e.target.value)}
              className="rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="">Auto-inferred top-8% censored</option>
              {allColumns.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {km && (
            <span className={km.censoringMode === "explicit" ? "text-emerald-400" : "text-amber-400"}>
              {km.censoringMode === "explicit"
                ? `Explicit event flag: ${km.eventColUsed}`
                : "Approximate fallback: top 8% inferred right-censored"}
            </span>
          )}
        </div>
        {!km ? (
          <div className="flex h-52 items-center justify-center text-xs text-zinc-400">
            Need ≥8 positive numeric observations in {measureCol} for Kaplan–Meier survival estimation.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 tabular-nums">
              <span>
                Median Survival ({km.groupALabel}): <strong className="text-zinc-100">{km.medianA ?? "Not reached"}</strong> · n = {km.nA}{km.groupBLabel ? ` vs ${km.groupBLabel} (n=${km.nB})` : ""}
              </span>
              {km.groupBLabel && (
                <span className={`font-mono text-[11px] ${km.logRankPValue < 0.05 ? "text-emerald-400" : "text-zinc-400"}`}>
                  Log-Rank χ² = {km.logRankChi2} · p = {km.logRankPValue.toFixed(4)}
                </span>
              )}
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={km.points} margin={{ top: 10, right: 16, left: 0, bottom: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="time" tick={{ fill: "#a1a1aa", fontSize: 10 }} label={{ value: measureCol, position: "insideBottom", offset: -6, fill: "#71717a", fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: "#a1a1aa", fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                  <Tooltip contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area type="stepAfter" dataKey="ciHighA" stroke="none" fill="#38bdf8" fillOpacity={0.12} legendType="none" />
                  <Area type="stepAfter" dataKey="survivalA" name={`${km.groupALabel} (KM)`} stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.15} strokeWidth={2.5} />
                  {km.groupBLabel && (
                    <Area type="stepAfter" dataKey="survivalB" name={`${km.groupBLabel} (KM)`} stroke="#10b981" fill="none" strokeWidth={2} strokeDasharray="4 4" />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
    );
  }

  if (mode === "geo_map") {
    const useCoords = Boolean(geoLatCol && geoLonCol);
    const coordBubbles = useCoords
      ? rows
          .slice(0, 60)
          .map((r, i) => {
            const lat = toFiniteNumber(r[geoLatCol]);
            const lon = toFiniteNumber(r[geoLonCol]);
            if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
            return {
              name: String(r[dimensionCol] ?? `Pt ${i + 1}`),
              val: Math.max(0.1, Math.abs(toFiniteNumber(r[measureCol]) || 1)),
              x: ((lon + 180) / 360) * 100,
              y: ((90 - lat) / 180) * 46,
            };
          })
          .filter((x): x is { name: string; val: number; x: number; y: number } => Boolean(x))
      : [];
    const hasExactCoords = useCoords && coordBubbles.length > 0;

    const bubbles = hasExactCoords
      ? coordBubbles
      : (() => {
          const agg = new Map<string, number>();
          for (const r of rows) {
            const k = String(r[dimensionCol] ?? "Global");
            agg.set(k, (agg.get(k) || 0) + Math.max(0, toFiniteNumber(r[measureCol]) || 1));
          }
          return Array.from(agg.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([name, val], i) => {
              const hit = GEO_ANCHORS.find((g) => g.match.test(name));
              return {
                name,
                val,
                x: hit ? hit.x : 18 + ((i * 19) % 68),
                y: hit ? hit.y : 16 + ((i * 11) % 24),
              };
            });
        })();
    const maxV = Math.max(1, ...bubbles.map((b) => b.val));

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={geoLatCol}
              onChange={(e) => setGeoLatCol(e.target.value)}
              className="rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="">Latitude column…</option>
              {numericCols.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={geoLonCol}
              onChange={(e) => setGeoLonCol(e.target.value)}
              className="rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="">Longitude column…</option>
              {numericCols.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <span className={hasExactCoords ? "text-emerald-400" : "text-amber-400"}>
            {hasExactCoords
              ? `Exact equirectangular projection (${bubbles.length} coordinates)`
              : "Named-region anchor fallback — pick Lat/Lon columns for exact projection"}
          </span>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-2">
          <svg viewBox="0 0 100 46" className="h-60 w-full">
            <rect x={0} y={0} width={100} height={46} fill="#09090b" rx={2} />
            {[11.5, 23, 34.5].map((y) => <line key={y} x1={0} x2={100} y1={y} y2={y} stroke="#18181b" strokeWidth={0.25} />)}
            {[25, 50, 75].map((x) => <line key={x} x1={x} x2={x} y1={0} y2={46} stroke="#18181b" strokeWidth={0.25} />)}
            {/* Simplified world continent landmass silhouettes (equirectangular) */}
            <path d="M8,10 L26,8 L31,14 L26,20 L21,23 L14,19 Z" fill="#18181b" stroke="#27272a" strokeWidth={0.3} />
            <path d="M25,24 L33,26 L36,34 L31,42 L26,35 Z" fill="#18181b" stroke="#27272a" strokeWidth={0.3} />
            <path d="M46,9 L58,8 L60,15 L52,18 L46,16 Z" fill="#18181b" stroke="#27272a" strokeWidth={0.3} />
            <path d="M47,19 L58,20 L61,32 L54,39 L47,29 Z" fill="#18181b" stroke="#27272a" strokeWidth={0.3} />
            <path d="M59,9 L86,10 L89,22 L76,28 L66,24 L60,18 Z" fill="#18181b" stroke="#27272a" strokeWidth={0.3} />
            <path d="M77,31 L88,31 L89,39 L78,38 Z" fill="#18181b" stroke="#27272a" strokeWidth={0.3} />
            {bubbles.map((b, i) => {
              const r = 1.6 + Math.sqrt(b.val / maxV) * (hasExactCoords ? 4.2 : 6.2);
              return (
                <g
                  key={`${b.name}-${i}`}
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    onAuditPoint?.({
                      label: b.name,
                      metric: hasExactCoords ? `Coord Point (${measureCol})` : `Regional Total (${measureCol})`,
                      value: formatCompact(b.val),
                      rowCount: rows.length,
                      datasetName,
                      sqlQuery: `SELECT "${dimensionCol}", SUM("${measureCol}") FROM ${safeTable} WHERE "${dimensionCol}" = '${b.name.replace(/'/g, "''")}' GROUP BY 1;`,
                      pythonFormula: `df[df["${dimensionCol}"] == "${b.name}"]["${measureCol}"].sum()`,
                    })
                  }
                >
                  <circle cx={b.x} cy={b.y} r={r} fill={PALETTE[i % PALETTE.length]} fillOpacity={0.38} stroke={PALETTE[i % PALETTE.length]} strokeWidth={0.5} />
                  {(!hasExactCoords || i < 10) && (
                    <text x={b.x} y={b.y + r + 2.4} textAnchor="middle" fill="#e4e4e7" fontSize={2.1}>
                      {b.name.slice(0, 12)} · {formatCompact(b.val)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  }

  if (mode === "parallel_coords") {
    if (!parallel || parallel.axes.length < 3) {
      return <div className="flex h-56 items-center justify-center text-xs text-zinc-400">Need at least 3 numeric columns to render Parallel Coordinates.</div>;
    }
    const W = 100;
    const H = 56;
    const padX = 8;
    const padY = 9;
    const stepX = (W - padX * 2) / Math.max(1, parallel.axes.length - 1);
    const segColor = (seg: string) => {
      const idx = parallel.segments.indexOf(seg);
      return idx >= 0 ? PALETTE[idx % PALETTE.length] : "#52525b";
    };

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span>Parallel Coordinates ({parallel.lines.length} sampled records across {parallel.axes.length} normalized KPIs)</span>
          <div className="flex flex-wrap items-center gap-3">
            {parallel.segments.map((s) => (
              <span key={s} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: segColor(s) }} />
                {s}
              </span>
            ))}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-3">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-64 w-full">
            {parallel.lines.map((line, i) => {
              const pts = line.normValues
                .map((nv, axIdx) => {
                  const x = padX + axIdx * stepX;
                  const y = H - padY - nv * (H - padY * 2);
                  return `${x.toFixed(2)},${y.toFixed(2)}`;
                })
                .join(" ");
              return (
                <polyline
                  key={i}
                  points={pts}
                  fill="none"
                  stroke={segColor(line.segment)}
                  strokeWidth={0.35}
                  strokeOpacity={0.55}
                />
              );
            })}
            {parallel.axes.map((ax, axIdx) => {
              const x = padX + axIdx * stepX;
              return (
                <g key={ax.col}>
                  <line x1={x} x2={x} y1={padY} y2={H - padY} stroke="#52525b" strokeWidth={0.3} />
                  <text x={x} y={4.5} textAnchor="middle" fill="#e4e4e7" fontSize={2.3}>
                    {ax.col.slice(0, 12)}
                  </text>
                  <text x={x} y={padY - 1.2} textAnchor="middle" fill="#71717a" fontSize={1.7}>
                    {formatCompact(ax.max)}
                  </text>
                  <text x={x} y={H - padY + 3} textAnchor="middle" fill="#71717a" fontSize={1.7}>
                    {formatCompact(ax.min)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  }

  // Radar / Multi-KPI Comparison
  if (!radar || !radar.data.length) {
    return <div className="flex h-56 items-center justify-center text-xs text-zinc-400">Need at least 3 numeric columns to render Radar KPI comparison.</div>;
  }

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={radar.data}>
          <PolarGrid stroke="#27272a" />
          <PolarAngleAxis dataKey="metric" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
          <PolarRadiusAxis domain={[0, 100]} tick={{ fill: "#71717a", fontSize: 9 }} />
          <Tooltip contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {radar.segments.map((seg, i) => (
            <Radar key={seg} name={seg} dataKey={seg} stroke={PALETTE[i % PALETTE.length]} fill={PALETTE[i % PALETTE.length]} fillOpacity={0.18} />
          ))}
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
};
