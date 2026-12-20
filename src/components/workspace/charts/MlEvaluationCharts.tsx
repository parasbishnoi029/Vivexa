import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { computeMlDiagnostics } from "@/lib/advancedChartStats";
import type { AuditPointPayload } from "./ChartLineageDrawer";

interface MlEvaluationChartsProps {
  rows: Record<string, unknown>[];
  targetCol: string;
  numericCols: string[];
  datasetName?: string;
  onAuditPoint?: (payload: AuditPointPayload) => void;
}

type MlTab = "roc" | "pr" | "calibration" | "confusion" | "residual" | "beeswarm";

export const MlEvaluationCharts: React.FC<MlEvaluationChartsProps> = ({
  rows,
  targetCol,
  numericCols,
  datasetName = "dataset",
  onAuditPoint,
}) => {
  const [tab, setTab] = useState<MlTab>("roc");
  const [threshold, setThreshold] = useState(0.5);

  const suite = useMemo(
    () => computeMlDiagnostics(rows, targetCol, numericCols),
    [rows, targetCol, numericCols]
  );

  const confusion = useMemo(() => {
    if (!suite) return { tp: 0, fp: 0, tn: 0, fn: 0, precision: 0, recall: 0, f1: 0, accuracy: 0 };
    let tp = 0, fp = 0, tn = 0, fn = 0;
    for (const s of suite.scoredRows) {
      const pred = s.prob >= threshold ? 1 : 0;
      if (pred === 1 && s.yTrue === 1) tp++;
      else if (pred === 1 && s.yTrue === 0) fp++;
      else if (pred === 0 && s.yTrue === 0) tn++;
      else fn++;
    }
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const accuracy = (tp + tn) / Math.max(1, tp + fp + tn + fn);
    return { tp, fp, tn, fn, precision, recall, f1, accuracy };
  }, [suite, threshold]);

  if (!suite) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-400">
        Need at least 12 rows and 2 numeric columns (target + feature) to compute ML evaluation diagnostics.
      </div>
    );
  }

  const tabs: Array<{ id: MlTab; label: string }> = [
    { id: "roc", label: `ROC (AUC ${suite.auc})` },
    { id: "pr", label: "Precision-Recall" },
    { id: "calibration", label: `Calibration (Brier ${suite.brierScore})` },
    { id: "confusion", label: "Confusion Matrix" },
    { id: "residual", label: `Residual & Q-Q (R² ${suite.r2})` },
    { id: "beeswarm", label: "Feature Impact" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                tab === t.id
                  ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
                  : "border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            onAuditPoint?.({
              label: `ML Diagnostic Suite (${targetCol})`,
              metric: `AUC=${suite.auc} · R²=${suite.r2} · Brier=${suite.brierScore}`,
              value: `n=${suite.scoredRows.length}`,
              rowCount: suite.scoredRows.length,
              datasetName,
              sqlQuery: `SELECT "${targetCol}", ${suite.featureCols.map((f) => `"${f}"`).join(", ")} FROM ${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, "_") || "dataset"};`,
              pythonFormula: `roc_auc_score(y_true, y_prob); brier_score_loss(y_true, y_prob); r2_score(y_val, y_hat)`,
            })
          }
          className="text-[11px] text-sky-400 hover:underline"
        >
          Audit Metrics
        </button>
      </div>

      {tab === "roc" && (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={suite.rocCurve} margin={{ top: 10, right: 16, left: 0, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis
                type="number"
                dataKey="fpr"
                domain={[0, 1]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                label={{ value: "False Positive Rate", position: "insideBottom", offset: -8, fill: "#71717a", fontSize: 10 }}
              />
              <YAxis
                type="number"
                domain={[0, 1]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                label={{ value: "True Positive Rate", angle: -90, position: "insideLeft", fill: "#71717a", fontSize: 10 }}
              />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
              />
              <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="#52525b" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="tpr" name="TPR" stroke="#10b981" strokeWidth={2.5} dot={{ r: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {tab === "pr" && (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={suite.prCurve} margin={{ top: 10, right: 16, left: 0, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis
                type="number"
                dataKey="recall"
                domain={[0, 1]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                label={{ value: "Recall", position: "insideBottom", offset: -8, fill: "#71717a", fontSize: 10 }}
              />
              <YAxis
                type="number"
                domain={[0, 1]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                label={{ value: "Precision", angle: -90, position: "insideLeft", fill: "#71717a", fontSize: 10 }}
              />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
              />
              <Line type="monotone" dataKey="precision" name="Precision" stroke="#38bdf8" strokeWidth={2.5} dot={{ r: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {tab === "calibration" && (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={suite.calibrationCurve} margin={{ top: 10, right: 16, left: 0, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis
                type="number"
                dataKey="meanPredicted"
                domain={[0, 1]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                label={{ value: "Mean Predicted Prob.", position: "insideBottom", offset: -8, fill: "#71717a", fontSize: 10 }}
              />
              <YAxis
                type="number"
                domain={[0, 1]}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                label={{ value: "Observed Positive Rate", angle: -90, position: "insideLeft", fill: "#71717a", fontSize: 10 }}
              />
              <Tooltip
                contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
              />
              <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="#52525b" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="observedRate" name="Observed" stroke="#a78bfa" strokeWidth={2.5} dot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {tab === "confusion" && (
        <div className="space-y-4">
          <div className="flex items-center gap-4 rounded-lg border border-zinc-800 bg-[#111114] px-4 py-2.5 text-xs">
            <label htmlFor="conf-threshold" className="text-zinc-300">
              Decision Threshold: <strong className="font-mono text-white">{threshold.toFixed(2)}</strong>
            </label>
            <input
              id="conf-threshold"
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="flex-1 accent-sky-500"
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid grid-cols-2 gap-2 text-center font-mono tabular-nums">
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-4">
                <div className="text-[10px] uppercase text-emerald-300">True Positive (TP)</div>
                <div className="mt-1 text-2xl font-bold text-white">{confusion.tp}</div>
              </div>
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
                <div className="text-[10px] uppercase text-rose-300">False Positive (FP)</div>
                <div className="mt-1 text-2xl font-bold text-white">{confusion.fp}</div>
              </div>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
                <div className="text-[10px] uppercase text-amber-300">False Negative (FN)</div>
                <div className="mt-1 text-2xl font-bold text-white">{confusion.fn}</div>
              </div>
              <div className="rounded-lg border border-sky-500/40 bg-sky-500/15 p-4">
                <div className="text-[10px] uppercase text-sky-300">True Negative (TN)</div>
                <div className="mt-1 text-2xl font-bold text-white">{confusion.tn}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
              {[
                { label: "Accuracy", val: `${(confusion.accuracy * 100).toFixed(1)}%` },
                { label: "Precision", val: `${(confusion.precision * 100).toFixed(1)}%` },
                { label: "Recall", val: `${(confusion.recall * 100).toFixed(1)}%` },
                { label: "F1 Score", val: confusion.f1.toFixed(3) },
              ].map((m) => (
                <div key={m.label} className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">{m.label}</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">{m.val}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "residual" && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
            <div className="mb-2 text-[11px] font-medium text-zinc-300">Residuals vs. Fitted Values</div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis type="number" dataKey="fitted" name="Fitted" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                  <YAxis type="number" dataKey="residual" name="Residual" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                  <ReferenceLine y={0} stroke="#f59e0b" strokeDasharray="3 3" />
                  <Tooltip
                    contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 11 }}
                  />
                  <Scatter data={suite.residualPoints} fill="#38bdf8" fillOpacity={0.75} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
            <div className="mb-2 text-[11px] font-medium text-zinc-300">Normal Q-Q Plot</div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis type="number" dataKey="theoretical" name="Theoretical Z" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                  <YAxis type="number" dataKey="sample" name="Sample Z" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                  <ReferenceLine segment={[{ x: -2.5, y: -2.5 }, { x: 2.5, y: 2.5 }]} stroke="#10b981" strokeDasharray="3 3" />
                  <Tooltip
                    contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 11 }}
                  />
                  <Scatter data={suite.qqPoints} fill="#a78bfa" fillOpacity={0.8} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {tab === "beeswarm" && (
        <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#111114] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Standardized Feature-Impact Beeswarm (target: {targetCol})</span>
            <span>Low (blue) → High (rose) feature value</span>
          </div>
          {suite.featureImpacts.map((fi) => (
            <div key={fi.feature} className="grid grid-cols-12 items-center gap-3">
              <div className="col-span-4 truncate text-xs text-zinc-200 sm:col-span-3">
                {fi.feature}
                <span className="ml-1.5 font-mono text-[10px] text-zinc-500">r={fi.correlation}</span>
              </div>
              <div className="relative col-span-8 h-7 rounded bg-zinc-900/80 sm:col-span-9">
                <div className="absolute inset-y-0 left-1/2 w-px bg-zinc-700" />
                {fi.points.map((pt, idx) => {
                  const leftPct = Math.max(3, Math.min(97, 50 + pt.impact * 28));
                  const topJitter = 22 + ((idx * 37) % 56);
                  const color = pt.val >= 0.4 ? "#f43f5e" : pt.val <= -0.4 ? "#38bdf8" : "#a78bfa";
                  return (
                    <span
                      key={idx}
                      className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-80"
                      style={{ left: `${leftPct}%`, top: `${topJitter}%`, backgroundColor: color }}
                      title={`z=${pt.val}, impact=${pt.impact}`}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
