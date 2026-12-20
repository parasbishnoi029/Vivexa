import React, { useMemo, useState } from "react";
import { X, GitCompareArrows, Sparkles, ShieldCheck, AlertTriangle, CheckCircle2 } from "lucide-react";
import { computeTrustDiff, runHypothesisTest, type HypothesisVerdict } from "@/lib/advancedDecisionMath";
import type { AuditPointPayload } from "./ChartLineageDrawer";

interface TrustDiffAndHypothesisPanelProps {
  open: boolean;
  initialTab?: "trust_diff" | "hypothesis";
  onClose: () => void;
  rows: Record<string, unknown>[];
  numericCols: string[];
  allCols: string[];
  dimCol: string;
  measureCol: string;
  datasetName?: string;
  onAuditPoint?: (payload: AuditPointPayload) => void;
  onSelectChartMode?: (mode: string) => void;
}

const fmt = (v: number) => {
  if (!Number.isFinite(v)) return "0";
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return v.toFixed(2);
};

export const TrustDiffAndHypothesisPanel: React.FC<TrustDiffAndHypothesisPanelProps> = ({
  open,
  initialTab = "trust_diff",
  onClose,
  rows,
  numericCols,
  allCols,
  dimCol,
  measureCol,
  datasetName = "dataset",
  onAuditPoint,
  onSelectChartMode,
}) => {
  const [tab, setTab] = useState<"trust_diff" | "hypothesis">(initialTab);
  const [colA, setColA] = useState<string>(measureCol || numericCols[0] || "");
  const [colB, setColB] = useState<string>(numericCols[1] || measureCol || numericCols[0] || "");
  const [dedupeCol, setDedupeCol] = useState<string>("");
  const [question, setQuestion] = useState<string>("");
  const [verdict, setVerdict] = useState<HypothesisVerdict | null>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  React.useEffect(() => {
    if (!colA && numericCols[0]) setColA(measureCol || numericCols[0]);
    if (!colB && (numericCols[1] || numericCols[0])) setColB(numericCols[1] || measureCol || numericCols[0]);
  }, [numericCols, measureCol, colA, colB]);

  const diff = useMemo(() => {
    if (!open || !rows.length || !colA || !colB) return null;
    return computeTrustDiff(rows, colA, colB, dedupeCol || null);
  }, [open, rows, colA, colB, dedupeCol]);

  if (!open) return null;

  const safeTable = datasetName.toLowerCase().replace(/[^a-z0-9_]/g, "_") || "dataset";

  const handleRunHypothesis = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim() || `Did ${measureCol} shift significantly over time?`;
    setVerdict(runHypothesisTest(q, rows, measureCol, dimCol));
  };

  const quickPrompts = [
    `Did ${measureCol || "revenue"} change significantly?`,
    dimCol ? `Does the top segment in ${dimCol} differ from peers?` : "Is there a statistically significant period shift?",
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="relative flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-[#09090b] text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            {tab === "trust_diff" ? (
              <GitCompareArrows className="h-4 w-4 text-sky-400" />
            ) : (
              <Sparkles className="h-4 w-4 text-emerald-400" />
            )}
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                {tab === "trust_diff" ? "Side-by-Side Trust Diff" : "Hypothesis Tester"}
              </h2>
              <p className="text-xs text-zinc-500">
                {tab === "trust_diff"
                  ? "Reconcile conflicting metric columns into exact drivers"
                  : "Ask a business question for an exact Welch t-test verdict"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex border-b border-zinc-800 px-5">
          <button
            onClick={() => setTab("trust_diff")}
            className={`mr-5 border-b-2 py-2.5 text-xs font-medium transition ${
              tab === "trust_diff"
                ? "border-sky-400 text-zinc-100"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            Trust Diff Reconciler
          </button>
          <button
            onClick={() => setTab("hypothesis")}
            className={`border-b-2 py-2.5 text-xs font-medium transition ${
              tab === "hypothesis"
                ? "border-emerald-400 text-zinc-100"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            Hypothesis Tester
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {tab === "trust_diff" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Column A (Baseline)
                  </span>
                  <select
                    value={colA}
                    onChange={(e) => setColA(e.target.value)}
                    className="w-full rounded-md border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                  >
                    {numericCols.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Column B (Compare)
                  </span>
                  <select
                    value={colB}
                    onChange={(e) => setColB(e.target.value)}
                    className="w-full rounded-md border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                  >
                    {numericCols.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  Optional Deduplication Key
                </span>
                <select
                  value={dedupeCol}
                  onChange={(e) => setDedupeCol(e.target.value)}
                  className="w-full rounded-md border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="">None (include all rows)</option>
                  {allCols.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              {diff ? (
                <>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
                      <div className="text-[11px] text-zinc-500">Total A ({colA})</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-zinc-100">
                        {fmt(diff.totalA)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-zinc-500">{diff.rowsA} finite rows</div>
                    </div>
                    <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
                      <div className="text-[11px] text-zinc-500">Total B ({colB})</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-zinc-100">
                        {fmt(diff.totalB)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-zinc-500">{diff.rowsB} finite rows</div>
                    </div>
                    <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
                      <div className="text-[11px] text-zinc-500">Net Variance</div>
                      <div
                        className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                          Math.abs(diff.gap) < 0.01 ? "text-emerald-400" : "text-amber-400"
                        }`}
                      >
                        {diff.gap > 0 ? "+" : ""}
                        {fmt(diff.gap)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-zinc-500">
                        {diff.gapPct > 0 ? "+" : ""}
                        {diff.gapPct}% vs A
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#111114] p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-zinc-200">Reconciliation Bridge</span>
                      <span className="text-[11px] text-zinc-500">B − A explained</span>
                    </div>
                    <div className="space-y-2 pt-1">
                      {diff.bridge.map((item) => (
                        <div
                          key={item.label}
                          className="flex items-center justify-between border-b border-zinc-800/60 pb-2 text-xs last:border-0 last:pb-0"
                        >
                          <span className="text-zinc-400">{item.label}</span>
                          <span
                            className={`font-mono tabular-nums ${
                              item.delta === 0
                                ? "text-zinc-500"
                                : item.delta > 0
                                  ? "text-emerald-400"
                                  : "text-rose-400"
                            }`}
                          >
                            {item.delta > 0 ? "+" : ""}
                            {fmt(item.delta)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {onAuditPoint && (
                    <button
                      onClick={() =>
                        onAuditPoint({
                          label: `Trust Diff: ${colA} vs ${colB}`,
                          metric: `${colA} vs ${colB} Reconciliation`,
                          value: `${diff.gap > 0 ? "+" : ""}${fmt(diff.gap)} (${diff.gapPct}%)`,
                          rowCount: rows.length,
                          excludedNulls: Math.abs(diff.rowsA - diff.rowsB),
                          datasetName,
                          dimensionCol: dimCol,
                          measureCol: colA,
                          sqlQuery: `SELECT SUM("${colA}") AS total_a, SUM("${colB}") AS total_b, SUM("${colB}") - SUM("${colA}") AS gap FROM ${safeTable};`,
                          pythonFormula: `df["${colB}"].sum() - df["${colA}"].sum()`,
                        })
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Audit &amp; Sign Reconciliation
                    </button>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                  Load a dataset with at least one numeric column to reconcile totals.
                </div>
              )}
            </>
          ) : (
            <>
              <form onSubmit={handleRunHypothesis} className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Business Question
                  </span>
                  <textarea
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    rows={3}
                    placeholder={`e.g. "Did West underperform on ${measureCol || "revenue"}?"`}
                    className="w-full resize-none rounded-md border border-zinc-800 bg-[#111114] px-3 py-2.5 text-xs text-zinc-100 placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {quickPrompts.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => {
                        setQuestion(qp);
                        setVerdict(runHypothesisTest(qp, rows, measureCol, dimCol));
                      }}
                      className="rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
                    >
                      {qp}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Run Statistical Test
                </button>
              </form>

              {verdict && (
                <div className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {verdict.significant ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                      )}
                      <span className="text-xs font-semibold text-zinc-100">{verdict.testUsed}</span>
                    </div>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        verdict.significant ? "text-emerald-400" : "text-amber-400"
                      }`}
                    >
                      p = {verdict.pValue.toFixed(4)}
                    </span>
                  </div>

                  <p className="text-sm font-medium leading-snug text-zinc-100">{verdict.headline}</p>
                  <p className="text-xs leading-relaxed text-zinc-400">{verdict.detail}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3 text-[11px]">
                    <span className="font-mono text-zinc-400 tabular-nums">{verdict.statistic}</span>
                    {onSelectChartMode && (
                      <div className="flex items-center gap-2">
                        {(verdict.recommendedCharts || [verdict.recommendedChart]).map((chartId) => (
                          <button
                            key={chartId}
                            type="button"
                            onClick={() => {
                              onSelectChartMode(chartId);
                              onClose();
                            }}
                            className="font-medium text-sky-400 hover:text-sky-300"
                          >
                            Open {chartId} →
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
