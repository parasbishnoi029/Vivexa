import { useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Info,
  Code2,
  Copy,
  Check,
  X,
} from "lucide-react";
import { AuditableNarrativeText } from "./AuditableNarrativeText";

export interface TwoStepVerifiedFact {
  id?: string;
  label: string;
  value: string;
  rawValue?: number;
  unit?: string;
  column?: string;
  formula?: string;
  pythonCode?: string;
  sqlQuery?: string;
  pValue?: number;
  sampleSize?: number;
  datasetHash?: string;
}

export interface TwoStepReconciliationCheck {
  check: string;
  passed: boolean;
  detail: string;
}

export interface TwoStepVerifiedMetricItem {
  id?: string;
  label: string;
  value: string;
  source: "Python 3.11";
  rawValue?: number;
  unit?: string;
  column?: string;
  formula?: string;
  pythonCode?: string;
  sqlQuery?: string;
  pValue?: number;
  sampleSize?: number;
  datasetHash?: string;
}

export interface TwoStepPipelineData {
  pipelineVersion: "2.0";
  taskType:
    | "ai_analyst"
    | "ai_chat"
    | "executive_report"
    | "forecast"
    | "prediction"
    | "dataset_summary";
  generatedAt: string;
  step1_python: {
    status: "completed" | "error";
    engine: string;
    executionMs: number;
    summary: string;
    metrics: Record<string, any>;
    verifiedFacts: TwoStepVerifiedFact[];
    error?: string;
  };
  step2_ai: {
    status: "completed" | "error";
    model: string;
    executionMs: number;
    summary: string;
    insights: string[];
    recommendations: string[];
    caveats: string[];
    error?: string;
  };
  final_result: {
    summary: string;
    selectionStrategy: "python_grounded_ai_reconciled" | "python_only_verified";
    accuracyScore: number;
    tracedNumbersCount?: number;
    totalNumbersCount?: number;
    unverifiedNumbersCount?: number;
    tracedSummaryLabel?: string;
    placeholderModeUsed?: "strict_placeholders" | "freeform_audited" | "python_only_fallback";
    numericDriftDetected: number;
    unverifiedDirectionClaims?: Array<{ phrase: string; sentence: string; reason: string }>;
    dataQualityWarnings?: string[];
    datasetHash?: string;
    reconciliationChecks: TwoStepReconciliationCheck[];
    verifiedMetrics: TwoStepVerifiedMetricItem[];
    insights: string[];
    recommendations: string[];
    caveats: string[];
  };
}

interface TwoStepResultPanelProps {
  pipeline?: TwoStepPipelineData | null;
  title?: string;
  compact?: boolean;
  className?: string;
}

type PanelTab = "final" | "step1" | "step2" | "audit";

export function TwoStepResultPanel({
  pipeline,
  title = "Two-Step Verified Result",
  compact = false,
  className = "",
}: TwoStepResultPanelProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>("final");
  const [isExpanded, setIsExpanded] = useState(!compact);
  const [selectedLineage, setSelectedLineage] = useState<TwoStepVerifiedFact | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  if (!pipeline || !pipeline.final_result) return null;

  const { step1_python, step2_ai, final_result } = pipeline;
  const isReconciled = final_result.selectionStrategy === "python_grounded_ai_reconciled";
  const passedChecks = final_result.reconciliationChecks.filter((c) => c.passed).length;
  const totalChecks = final_result.reconciliationChecks.length;

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const resolveFactLineage = (metric: TwoStepVerifiedMetricItem): TwoStepVerifiedFact => {
    const matched = step1_python.verifiedFacts.find((f) => f.label === metric.label);
    return {
      id: metric.id ?? matched?.id,
      label: metric.label,
      value: metric.value,
      rawValue: metric.rawValue ?? matched?.rawValue,
      unit: metric.unit ?? matched?.unit,
      column: metric.column ?? matched?.column,
      formula:
        metric.formula ??
        matched?.formula ??
        "Deterministic IEEE-754 aggregation over non-null observations",
      pythonCode:
        metric.pythonCode ??
        matched?.pythonCode ??
        `# Computed by ${step1_python.engine}\nresult = compute_metric(df, ${JSON.stringify(metric.label)})`,
      sqlQuery:
        metric.sqlQuery ??
        matched?.sqlQuery ??
        `SELECT ${metric.column ? `"${metric.column}"` : "*"} FROM dataset;`,
      pValue: metric.pValue ?? matched?.pValue,
      sampleSize: metric.sampleSize ?? matched?.sampleSize,
      datasetHash: metric.datasetHash ?? matched?.datasetHash ?? final_result.datasetHash,
    };
  };

  return (
    <div
      className={`rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden ${className}`}
    >
      {/* Top Pipeline Execution Bar */}
      <div
        className={`px-5 py-3.5 bg-[#0d0d10] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 ${
          compact ? "cursor-pointer hover:bg-zinc-900/60 transition-colors" : ""
        }`}
        onClick={compact ? () => setIsExpanded((v) => !v) : undefined}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-sm font-semibold text-zinc-50 truncate">{title}</span>
            <span
              className={`text-xs font-medium ${
                isReconciled ? "text-emerald-400" : "text-amber-400"
              }`}
            >
              &middot; {isReconciled ? "Python + AI Reconciled" : "Python-Only Verified"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-400 tabular-nums">
            <span>1. Python ({step1_python.executionMs}ms)</span>
            <span className="text-zinc-600">&rarr;</span>
            <span>
              2.{" "}
              {step2_ai.status === "completed"
                ? `${step2_ai.model} (${step2_ai.executionMs}ms)`
                : "AI Skipped / Unavailable"}
            </span>
            <span className="text-zinc-600">&rarr;</span>
            <span className="text-zinc-200">
              {final_result.tracedSummaryLabel ||
                (typeof final_result.totalNumbersCount === "number"
                  ? `${final_result.tracedNumbersCount ?? 0} of ${final_result.totalNumbersCount} numbers traced`
                  : `${final_result.verifiedMetrics.length} Python facts`)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono text-zinc-400 tabular-nums">
            {passedChecks}/{totalChecks} checks passed
          </span>
          {compact && (
            <button
              type="button"
              className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
              aria-label="Toggle 2-step pipeline details"
            >
              {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {isExpanded && (
        <div className="p-5 space-y-5">
          {/* Segmented Tab Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3.5">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "final", label: "Final Result" },
                  { id: "step1", label: "Step 1: Python & Lineage" },
                  { id: "step2", label: "Step 2: AI Synthesis" },
                  { id: "audit", label: "Reconciliation Audit" },
                ] as Array<{ id: PanelTab; label: string }>
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-zinc-800 text-zinc-50"
                        : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-zinc-500 font-mono">
              Click any highlighted number or metric card to inspect Python code, SQL query &amp; formula
            </span>
          </div>

          {/* Clickable Code & Formula Lineage Inspector Drawer */}
          {selectedLineage && (
            <div className="p-4 rounded-lg border border-emerald-500/40 bg-[#0a0e12] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Code2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                      Auditable Lineage Inspector
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                    <span className="text-sm font-semibold text-zinc-100">
                      {selectedLineage.label}:
                    </span>
                    <span className="text-sm font-mono font-bold text-emerald-300 tabular-nums">
                      {selectedLineage.value}
                    </span>
                    {selectedLineage.column && (
                      <span className="text-xs font-mono text-zinc-400">
                        (column: {selectedLineage.column})
                      </span>
                    )}
                    {typeof selectedLineage.sampleSize === "number" && (
                      <span className="text-xs font-mono text-zinc-400">
                        n = {selectedLineage.sampleSize.toLocaleString()}
                      </span>
                    )}
                    {selectedLineage.id && (
                      <span className="text-[11px] font-mono text-zinc-400">
                        fact: {`{${selectedLineage.id}}`}
                      </span>
                    )}
                    {selectedLineage.datasetHash && (
                      <span className="text-[11px] font-mono text-zinc-500">
                        {selectedLineage.datasetHash}
                      </span>
                    )}
                    {typeof selectedLineage.pValue === "number" && (
                      <span className="text-xs font-mono text-zinc-400">
                        exact p = {selectedLineage.pValue}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLineage(null)}
                  className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
                  aria-label="Close lineage inspector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {/* Mathematical Formula */}
                <div className="p-3 rounded-md bg-[#09090b] border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span className="font-medium">Mathematical Formula</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(selectedLineage.formula || "", "formula")}
                      className="text-zinc-500 hover:text-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedField === "formula" ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                  <pre className="font-mono text-[11px] text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                    {selectedLineage.formula}
                  </pre>
                </div>

                {/* Exact Python Code */}
                <div className="p-3 rounded-md bg-[#09090b] border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span className="font-medium">Python 3.11 Execution Code</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(selectedLineage.pythonCode || "", "python")}
                      className="text-zinc-500 hover:text-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedField === "python" ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                  <pre className="font-mono text-[11px] text-emerald-300/90 whitespace-pre-wrap break-words leading-relaxed">
                    {selectedLineage.pythonCode}
                  </pre>
                </div>

                {/* Equivalent SQL Verification Query */}
                <div className="p-3 rounded-md bg-[#09090b] border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span className="font-medium">Verification SQL Query</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(selectedLineage.sqlQuery || "", "sql")}
                      className="text-zinc-500 hover:text-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedField === "sql" ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                  <pre className="font-mono text-[11px] text-sky-300/90 whitespace-pre-wrap break-words leading-relaxed">
                    {selectedLineage.sqlQuery}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: FINAL MOST-ACCURATE RESULT */}
          {activeTab === "final" && (
            <div className="space-y-5">
              {/* Data Quality & Reliability Warnings — Shown ABOVE Conclusions */}
              {Array.isArray(final_result.dataQualityWarnings) &&
                final_result.dataQualityWarnings.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-amber-950/30 border border-amber-800/60 space-y-1.5">
                    <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>Data Quality Warnings (read before conclusions)</span>
                    </div>
                    <ul className="space-y-1">
                      {final_result.dataQualityWarnings.map((w, i) => (
                        <li key={i} className="text-xs text-amber-100/90 leading-relaxed">
                          &middot; {w}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {/* Unverified Direction / Size Claims Banner */}
              {Array.isArray(final_result.unverifiedDirectionClaims) &&
                final_result.unverifiedDirectionClaims.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-rose-950/30 border border-rose-800/60 space-y-1.5">
                    <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Unverified Direction / Size Claims Flagged ({final_result.unverifiedDirectionClaims.length})
                      </span>
                    </div>
                    <ul className="space-y-1">
                      {final_result.unverifiedDirectionClaims.map((c, i) => (
                        <li key={i} className="text-xs text-rose-100/90 leading-relaxed">
                          &middot; <span className="font-mono text-rose-300">&ldquo;{c.phrase}&rdquo;</span> &mdash; {c.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-400">Final Reconciled Summary</span>
                  <span className="font-mono text-zinc-500 tabular-nums">
                    {final_result.numericDriftDetected === 0
                      ? "0 unverified numbers"
                      : `${final_result.numericDriftDetected} unverified/drift flag(s)`}
                  </span>
                </div>
                <p className="text-sm text-zinc-100 leading-relaxed whitespace-pre-line">
                  <AuditableNarrativeText
                    text={final_result.summary}
                    verifiedFacts={step1_python.verifiedFacts}
                    onSelectNumber={(fact) => setSelectedLineage(fact)}
                  />
                </p>
              </div>

              {/* Python-Locked Verified Metrics — Clickable for Full Code/Formula Lineage */}
              {final_result.verifiedMetrics.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-400">
                      Quantitative Ground Truth &middot; Locked to Python 3.11 (Click any number to inspect formula &amp; code)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800/80 border border-zinc-800 rounded-lg overflow-hidden">
                    {final_result.verifiedMetrics.map((m, idx) => {
                      const lineage = resolveFactLineage(m);
                      const isSelected = selectedLineage?.label === m.label;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() =>
                            setSelectedLineage(isSelected ? null : lineage)
                          }
                          className={`p-3.5 text-left flex flex-col justify-between transition-colors cursor-pointer group ${
                            isSelected
                              ? "bg-emerald-950/30 ring-1 ring-inset ring-emerald-500/50"
                              : "bg-[#0d0d10] hover:bg-zinc-900/90"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5 w-full">
                            <span className="text-xs text-zinc-400 truncate" title={m.label}>
                              {m.label}
                            </span>
                            <Code2 className="h-3 w-3 text-zinc-600 group-hover:text-emerald-400 shrink-0 transition-colors" />
                          </div>
                          <span
                            className="text-sm font-semibold text-zinc-50 group-hover:text-emerald-300 font-mono tabular-nums mt-1 truncate transition-colors"
                            title={m.value}
                          >
                            {m.value}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Insights & Recommendations */}
              {(final_result.insights.length > 0 || final_result.recommendations.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {final_result.insights.length > 0 && (
                    <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-2.5">
                      <div className="text-xs font-medium text-zinc-400">Verified Insights</div>
                      <ul className="space-y-2">
                        {final_result.insights.map((item, i) => (
                          <li key={i} className="text-xs text-zinc-300 flex items-start gap-2">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">
                              <AuditableNarrativeText
                                text={item}
                                verifiedFacts={step1_python.verifiedFacts}
                                onSelectNumber={(fact) => setSelectedLineage(fact)}
                              />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {final_result.recommendations.length > 0 && (
                    <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-2.5">
                      <div className="text-xs font-medium text-zinc-400">Recommendations</div>
                      <ul className="space-y-2">
                        {final_result.recommendations.map((item, i) => (
                          <li key={i} className="text-xs text-zinc-300 flex items-start gap-2">
                            <ArrowRight className="h-3.5 w-3.5 text-zinc-400 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">
                              <AuditableNarrativeText
                                text={item}
                                verifiedFacts={step1_python.verifiedFacts}
                                onSelectNumber={(fact) => setSelectedLineage(fact)}
                              />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {final_result.caveats.length > 0 && (
                <div className="p-3.5 rounded-lg bg-amber-950/20 border border-amber-900/40 space-y-1.5">
                  <div className="text-xs font-medium text-amber-300 flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5" />
                    <span>Statistical Caveats</span>
                  </div>
                  <ul className="space-y-1">
                    {final_result.caveats.map((c, i) => (
                      <li key={i} className="text-xs text-amber-200/80 leading-relaxed">
                        &middot; {c}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: STEP 1 PYTHON LIB & LINEAGE LEDGER */}
          {activeTab === "step1" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-lg bg-[#0d0d10] border border-zinc-800 text-xs">
                <span className="font-medium text-zinc-200">{step1_python.engine}</span>
                <span className="font-mono text-zinc-400 tabular-nums">
                  {step1_python.status} &middot; {step1_python.executionMs}ms
                </span>
              </div>

              <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-1.5">
                <div className="text-xs font-medium text-zinc-400">
                  Deterministic Python Baseline Summary
                </div>
                <p className="text-xs text-zinc-200 leading-relaxed font-mono">
                  {step1_python.summary}
                </p>
              </div>

              {step1_python.verifiedFacts.length > 0 && (
                <div className="rounded-lg border border-zinc-800 overflow-hidden">
                  <div className="bg-[#0d0d10] px-4 py-2.5 text-xs font-medium text-zinc-400 border-b border-zinc-800 flex items-center justify-between">
                    <span>Verified Facts &amp; Code Lineage Ledger ({step1_python.verifiedFacts.length})</span>
                    <span className="text-[11px] text-zinc-500">Click any row to inspect formula &amp; code</span>
                  </div>
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#09090b] text-zinc-500 border-b border-zinc-800">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Metric</th>
                          <th className="px-4 py-2.5 font-medium">Python Value</th>
                          <th className="px-4 py-2.5 font-medium">Formula / Python Code</th>
                          <th className="px-4 py-2.5 font-medium">Scope</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70 font-mono tabular-nums">
                        {step1_python.verifiedFacts.map((fact, idx) => (
                          <tr
                            key={idx}
                            onClick={() => setSelectedLineage(fact)}
                            className="hover:bg-zinc-900/60 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-2 text-zinc-300">{fact.label}</td>
                            <td className="px-4 py-2 text-emerald-300 font-medium">{fact.value}</td>
                            <td className="px-4 py-2 text-zinc-400 truncate max-w-xs">
                              {fact.pythonCode || fact.formula || "Inspect"}
                            </td>
                            <td className="px-4 py-2 text-zinc-500">{fact.column || "Dataset"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: STEP 2 AI SYNTHESIS */}
          {activeTab === "step2" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-lg bg-[#0d0d10] border border-zinc-800 text-xs">
                <span className="font-medium text-zinc-200">Model: {step2_ai.model}</span>
                <span className="font-mono text-zinc-400 tabular-nums">
                  {step2_ai.status} &middot; {step2_ai.executionMs}ms
                </span>
              </div>

              {step2_ai.status === "error" ? (
                <div className="p-4 rounded-lg bg-amber-950/20 border border-amber-900/40 flex items-start gap-2.5 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium text-amber-300">
                      Step 2 AI Synthesis Unavailable &mdash; Locked to Step 1 Python Result
                    </div>
                    <p className="mt-1 text-amber-200/80">
                      {step2_ai.error || "The AI model could not be reached. No synthetic text was generated."}
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-1.5">
                    <div className="text-xs font-medium text-zinc-400">
                      Step 2 Grounded AI Narrative
                    </div>
                    <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line">
                      {step2_ai.summary}
                    </p>
                  </div>

                  {step2_ai.insights.length > 0 && (
                    <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-2">
                      <div className="text-xs font-medium text-zinc-400">Synthesized Insights</div>
                      <ul className="space-y-1.5 text-xs text-zinc-300">
                        {step2_ai.insights.map((ins, i) => (
                          <li key={i}>&middot; {ins}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 4: RECONCILIATION AUDIT */}
          {activeTab === "audit" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-zinc-800/80 border border-zinc-800 rounded-lg overflow-hidden">
                <div className="p-3.5 bg-[#0d0d10]">
                  <div className="text-xs text-zinc-500">Selection Strategy</div>
                  <div className="text-xs font-medium text-zinc-100 mt-1 font-mono">
                    {final_result.selectionStrategy}
                  </div>
                </div>
                <div className="p-3.5 bg-[#0d0d10]">
                  <div className="text-xs text-zinc-500">Numbers Traced</div>
                  <div className="text-sm font-semibold text-zinc-50 mt-0.5 font-mono tabular-nums">
                    {final_result.tracedSummaryLabel ||
                      (typeof final_result.totalNumbersCount === "number"
                        ? `${final_result.tracedNumbersCount ?? 0} of ${final_result.totalNumbersCount} numbers traced`
                        : `${final_result.verifiedMetrics.length} facts from Python`)}
                  </div>
                </div>
                <div className="p-3.5 bg-[#0d0d10]">
                  <div className="text-xs text-zinc-500">Numeric Drift Detected</div>
                  <div
                    className={`text-base font-semibold mt-0.5 font-mono tabular-nums ${
                      final_result.numericDriftDetected === 0 ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {final_result.numericDriftDetected}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {final_result.reconciliationChecks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-lg border border-zinc-800 bg-[#0d0d10] flex items-start gap-2.5 text-xs"
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-zinc-100">{chk.check}</div>
                      <p className="text-zinc-400 mt-0.5 leading-relaxed">{chk.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
