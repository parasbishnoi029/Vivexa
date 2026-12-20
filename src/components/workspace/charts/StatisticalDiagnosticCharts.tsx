import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine,
} from "recharts";
import {
  computeDistributionBoxAndHist,
  computeCorrelationMatrix,
  computeControlChart,
  toFiniteNumber,
  type CorrelationCell,
} from "@/lib/advancedChartStats";
import type { AuditPointPayload } from "./ChartLineageDrawer";

export type DiagnosticChartMode = "boxplot_hist" | "corr_heatmap" | "spc_control";

interface StatisticalDiagnosticChartsProps {
  mode: DiagnosticChartMode;
  rows: Record<string, unknown>[];
  measureCol: string;
  dimensionCol: string;
  numericCols: string[];
  datasetName?: string;
  onAuditPoint?: (payload: AuditPointPayload) => void;
}

const formatNum = (v: number) =>
  !Number.isFinite(v) ? "0" : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(2);

export const StatisticalDiagnosticCharts: React.FC<StatisticalDiagnosticChartsProps> = ({
  mode,
  rows,
  measureCol,
  dimensionCol,
  numericCols,
  datasetName = "dataset",
  onAuditPoint,
}) => {
  const [selectedPair, setSelectedPair] = useState<CorrelationCell | null>(null);
  const [showViolin, setShowViolin] = useState(true);
  const safeTable = datasetName.toLowerCase().replace(/[^a-z0-9_]/g, "_") || "dataset";

  const dist = useMemo(
    () => (mode === "boxplot_hist" ? computeDistributionBoxAndHist(rows, measureCol) : null),
    [mode, rows, measureCol]
  );

  const corrMatrix = useMemo(
    () => (mode === "corr_heatmap" ? computeCorrelationMatrix(rows, numericCols) : null),
    [mode, rows, numericCols]
  );

  const pairScatter = useMemo(() => {
    if (!selectedPair) return [];
    const pts: Array<{ x: number; y: number }> = [];
    for (const r of rows) {
      const x = toFiniteNumber(r[selectedPair.colX]);
      const y = toFiniteNumber(r[selectedPair.colY]);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y });
    }
    return pts.slice(0, 200);
  }, [rows, selectedPair]);

  const spc = useMemo(() => {
    if (mode !== "spc_control") return null;
    const pts = rows
      .map((r, i) => ({
        name: String(r[dimensionCol] ?? `#${i + 1}`).slice(0, 14),
        value: toFiniteNumber(r[measureCol]),
      }))
      .filter((p) => Number.isFinite(p.value))
      .slice(0, 60);
    return computeControlChart(pts);
  }, [mode, rows, dimensionCol, measureCol]);

  if (mode === "boxplot_hist") {
    if (!dist) {
      return (
        <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
          Need at least 4 finite numeric values in {measureCol} to compute Box Plot & Histogram.
        </div>
      );
    }

    const span = Math.max(1e-9, dist.max - dist.min);
    const toPct = (v: number) => Math.max(2, Math.min(98, ((v - dist.min) / span) * 100));

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-6 tabular-nums">
          {[
            { label: "Median", val: formatNum(dist.median) },
            { label: "IQR", val: formatNum(dist.iqr) },
            { label: "Mean", val: formatNum(dist.mean) },
            { label: "Std Dev", val: formatNum(dist.std) },
            { label: "Skewness", val: dist.skewness.toFixed(2) },
            { label: "Outliers", val: `${dist.outlierCount} (${((dist.outlierCount / Math.max(1, dist.n)) * 100).toFixed(1)}%)` },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">{item.label}</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-zinc-100">{item.val}</div>
            </div>
          ))}
        </div>

        {/* SVG Box Plot + Gaussian KDE Violin Overlay with Tukey Fences */}
        <div className="rounded-lg border border-zinc-800 bg-[#111114] px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span>
              {showViolin ? "Violin KDE Density + Tukey Box Plot" : "Tukey Box Plot"} (Q1–Q3 box, median line, ±1.5×IQR whiskers)
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowViolin((v) => !v)}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  showViolin
                    ? "border-violet-500/50 bg-violet-500/15 text-violet-300"
                    : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {showViolin ? "Violin On" : "Violin Off"}
              </button>
              <button
                type="button"
                onClick={() =>
                  onAuditPoint?.({
                    label: `${measureCol} Distribution`,
                    metric: "Violin KDE & Tukey Outlier Fences",
                    value: `median=${dist.median}, IQR=${dist.iqr}`,
                    rowCount: dist.n,
                    excludedNulls: dist.nullCount,
                    datasetName,
                    measureCol,
                    sqlQuery: `SELECT PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY "${measureCol}") AS q1, PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY "${measureCol}") AS median, PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY "${measureCol}") AS q3 FROM ${safeTable};`,
                    pythonFormula: `q1, med, q3 = np.percentile(vals, [25, 50, 75]); iqr = q3 - q1; kde = scipy.stats.gaussian_kde(vals)`,
                  })
                }
                className="text-sky-400 hover:underline"
              >
                Audit Stats
              </button>
            </div>
          </div>
          <svg viewBox="0 0 100 28" className="h-16 w-full overflow-visible" preserveAspectRatio="none">
            {showViolin && dist.kdeCurve.length > 2 && (
              <polygon
                points={[
                  ...dist.kdeCurve.map((p) => `${toPct(p.x)},${14 - p.density * 11}`),
                  ...[...dist.kdeCurve].reverse().map((p) => `${toPct(p.x)},${14 + p.density * 11}`),
                ].join(" ")}
                fill="#8b5cf6"
                fillOpacity={0.22}
                stroke="#a78bfa"
                strokeOpacity={0.7}
                strokeWidth={0.35}
              />
            )}
            <line
              x1={toPct(Math.max(dist.min, dist.lowerFence))}
              x2={toPct(Math.min(dist.max, dist.upperFence))}
              y1={14}
              y2={14}
              stroke="#71717a"
              strokeWidth={0.5}
            />
            <line
              x1={toPct(Math.max(dist.min, dist.lowerFence))}
              x2={toPct(Math.max(dist.min, dist.lowerFence))}
              y1={9}
              y2={19}
              stroke="#a1a1aa"
              strokeWidth={0.5}
            />
            <line
              x1={toPct(Math.min(dist.max, dist.upperFence))}
              x2={toPct(Math.min(dist.max, dist.upperFence))}
              y1={9}
              y2={19}
              stroke="#a1a1aa"
              strokeWidth={0.5}
            />
            <rect
              x={toPct(dist.q1)}
              y={9}
              width={Math.max(0.8, toPct(dist.q3) - toPct(dist.q1))}
              height={10}
              fill="#0ea5e9"
              fillOpacity={0.35}
              stroke="#38bdf8"
              strokeWidth={0.5}
              rx={0.8}
            />
            <line
              x1={toPct(dist.median)}
              x2={toPct(dist.median)}
              y1={7.8}
              y2={20.2}
              stroke="#34d399"
              strokeWidth={0.9}
            />
            {dist.outliers.map((o, i) => (
              <circle key={i} cx={toPct(o)} cy={14} r={1.15} fill="#f43f5e" />
            ))}
          </svg>
          <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
            <span>Min {formatNum(dist.min)}</span>
            <span>Q1 {formatNum(dist.q1)}</span>
            <span>Med {formatNum(dist.median)}</span>
            <span>Q3 {formatNum(dist.q3)}</span>
            <span>Max {formatNum(dist.max)}</span>
          </div>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dist.histogram} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis dataKey="bin" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
              <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
              />
              <Bar dataKey="count" name="Frequency" radius={[3, 3, 0, 0]}>
                {dist.histogram.map((b, i) => (
                  <Cell key={`h-${i}`} fill={b.isOutlierBin ? "#f43f5e" : "#38bdf8"} fillOpacity={0.8} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (mode === "corr_heatmap") {
    if (!corrMatrix || corrMatrix.cols.length < 2) {
      return (
        <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
          Need at least 2 numeric columns to compute the Correlation Matrix Heatmap.
        </div>
      );
    }

    return (
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="overflow-x-auto lg:col-span-7">
          <table className="w-full border-separate border-spacing-1 text-[11px] tabular-nums">
            <thead>
              <tr>
                <th className="p-1 text-left text-zinc-500">Feature</th>
                {corrMatrix.cols.map((c) => (
                  <th key={c} className="max-w-[72px] truncate p-1 text-center font-medium text-zinc-300">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {corrMatrix.cells.map((rowCells, rIdx) => (
                <tr key={corrMatrix.cols[rIdx]}>
                  <td className="max-w-[96px] truncate pr-2 font-medium text-zinc-300">
                    {corrMatrix.cols[rIdx]}
                  </td>
                  {rowCells.map((cell, cIdx) => {
                    const intensity = Math.max(0.1, Math.min(0.85, Math.abs(cell.r)));
                    const bg =
                      cell.r >= 0
                        ? `rgba(16, 185, 129, ${intensity})`
                        : `rgba(244, 63, 94, ${intensity})`;
                    const isSelected =
                      selectedPair?.colX === cell.colX && selectedPair?.colY === cell.colY;
                    return (
                      <td key={cIdx} className="p-0">
                        <button
                          type="button"
                          onClick={() => setSelectedPair(cell)}
                          style={{ backgroundColor: bg }}
                          className={`w-full rounded px-1.5 py-2 text-center font-mono text-[10px] font-semibold text-white transition-transform hover:scale-[1.04] ${
                            isSelected ? "ring-2 ring-white" : ""
                          }`}
                          title={`r=${cell.r}, p=${cell.pValue}, q(FDR)=${cell.qValue}, n=${cell.n}`}
                        >
                          {cell.r.toFixed(2)}
                          {cell.significantFdr ? "*" : ""}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-zinc-500">
            Click any cell to inspect scatter plot, Pearson r, exact p-value & Benjamini-Hochberg FDR q-value (* q &lt; 0.05).
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3 lg:col-span-5">
          {selectedPair ? (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white">
                    {selectedPair.colY} vs. {selectedPair.colX}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-400">
                    r = {selectedPair.r} · p = {selectedPair.pValue} · FDR q = {selectedPair.qValue} · n = {selectedPair.n}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onAuditPoint?.({
                      label: `${selectedPair.colY} × ${selectedPair.colX}`,
                      metric: "Pearson Correlation + BH-FDR",
                      value: `r=${selectedPair.r}, q=${selectedPair.qValue}`,
                      rowCount: selectedPair.n,
                      datasetName,
                      sqlQuery: `SELECT CORR("${selectedPair.colX}", "${selectedPair.colY}") AS pearson_r, COUNT(*) AS n FROM ${safeTable};`,
                      pythonFormula: `r, p = scipy.stats.pearsonr(df["${selectedPair.colX}"], df["${selectedPair.colY}"])  # FDR q=${selectedPair.qValue}`,
                    })
                  }
                  className="text-[11px] text-sky-400 hover:underline"
                >
                  Audit
                </button>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis type="number" dataKey="x" name={selectedPair.colX} tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                    <YAxis type="number" dataKey="y" name={selectedPair.colY} tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 11 }}
                    />
                    <Scatter data={pairScatter} fill={selectedPair.r >= 0 ? "#10b981" : "#f43f5e"} fillOpacity={0.75} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-[180px] items-center justify-center text-center text-xs text-zinc-500">
              Select a correlation cell on the left to inspect its paired scatter plot and statistical significance.
            </div>
          )}
        </div>
      </div>
    );
  }

  // SPC Control Chart (±2σ / ±3σ anomaly bands)
  if (!spc || !spc.data.length) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
        Need at least 3 numeric observations to render the SPC Control Chart.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 tabular-nums">
        <span>
          Mean <strong className="text-zinc-100">{formatNum(spc.mean)}</strong> · σ ={" "}
          <strong className="text-zinc-100">{formatNum(spc.std)}</strong>
        </span>
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="text-amber-400">±2σ Warnings: {spc.warningCount}</span>
          <span className="text-rose-400">±3σ Critical: {spc.criticalCount}</span>
        </div>
      </div>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={spc.data} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
            <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={formatNum} />
            <Tooltip
              contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
            />
            <ReferenceLine y={spc.mean} stroke="#10b981" strokeDasharray="3 3" label={{ value: "μ", fill: "#10b981", fontSize: 10 }} />
            <ReferenceLine y={spc.mean + 2 * spc.std} stroke="#f59e0b" strokeDasharray="4 4" />
            <ReferenceLine y={spc.mean - 2 * spc.std} stroke="#f59e0b" strokeDasharray="4 4" />
            <ReferenceLine y={spc.mean + 3 * spc.std} stroke="#f43f5e" strokeDasharray="2 2" />
            <ReferenceLine y={spc.mean - 3 * spc.std} stroke="#f43f5e" strokeDasharray="2 2" />
            <Line
              type="monotone"
              dataKey="value"
              name={measureCol}
              stroke="#38bdf8"
              strokeWidth={2}
              dot={(props: { cx?: number; cy?: number; payload?: (typeof spc.data)[number] }) => {
                const { cx = 0, cy = 0, payload } = props;
                const fill =
                  payload?.severity === "critical"
                    ? "#f43f5e"
                    : payload?.severity === "warning"
                      ? "#f59e0b"
                      : "#38bdf8";
                return (
                  <circle
                    key={`${payload?.name}-${cx}`}
                    cx={cx}
                    cy={cy}
                    r={payload?.severity === "normal" ? 2.5 : 5}
                    fill={fill}
                    stroke="#09090b"
                    strokeWidth={1}
                    style={{ cursor: "pointer" }}
                    onClick={() =>
                      payload &&
                      onAuditPoint?.({
                        label: `${payload.name} (${payload.severity.toUpperCase()})`,
                        metric: `SPC Control · ${measureCol}`,
                        value: payload.value,
                        rowCount: spc.data.length,
                        datasetName,
                        sqlQuery: `SELECT "${dimensionCol}", "${measureCol}" FROM ${safeTable} WHERE "${dimensionCol}" = '${payload.name.replace(/'/g, "''")}';`,
                        pythonFormula: `z = abs(x - mean) / std  # μ=${spc.mean}, σ=${spc.std}, severity='${payload.severity}'`,
                      })
                    }
                  />
                );
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
