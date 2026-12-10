import { useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Info,
} from "lucide-react";

export interface TwoStepVerifiedFact {
  label: string;
  value: string;
  rawValue?: number;
  column?: string;
}

export interface TwoStepReconciliationCheck {
  check: string;
  passed: boolean;
  detail: string;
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
    numericDriftDetected: number;
    reconciliationChecks: TwoStepReconciliationCheck[];
    verifiedMetrics: Array<{ label: string; value: string; source: "Python 3.11" }>;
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

  if (!pipeline || !pipeline.final_result) return null;

  const { step1_python, step2_ai, final_result } = pipeline;
  const isReconciled = final_result.selectionStrategy === "python_grounded_ai_reconciled";
  const passedChecks = final_result.reconciliationChecks.filter((c) => c.passed).length;
  const totalChecks = final_result.reconciliationChecks.length;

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
                : "AI Unavailable"}
            </span>
            <span className="text-zinc-600">&rarr;</span>
            <span className="text-zinc-200">
              Final {final_result.accuracyScore}% fidelity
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
          <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 pb-3.5">
            {(
              [
                { id: "final", label: "Final Result" },
                { id: "step1", label: "Step 1: Python" },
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

          {/* TAB 1: FINAL MOST-ACCURATE RESULT */}
          {activeTab === "final" && (
            <div className="space-y-5">
              <div className="p-4 rounded-lg bg-[#0d0d10] border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-400">Final Reconciled Summary</span>
                  <span className="font-mono text-zinc-500 tabular-nums">
                    {final_result.numericDriftDetected === 0
                      ? "0 numeric drifts"
                      : `${final_result.numericDriftDetected} drift(s) flagged`}
                  </span>
                </div>
                <p className="text-sm text-zinc-100 leading-relaxed whitespace-pre-line">
                  {final_result.summary}
                </p>
              </div>

              {/* Python-Locked Verified Metrics */}
              {final_result.verifiedMetrics.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-zinc-400">
                    Quantitative Ground Truth &middot; Locked to Python 3.11
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800/80 border border-zinc-800 rounded-lg overflow-hidden">
                    {final_result.verifiedMetrics.map((m, idx) => (
                      <div key={idx} className="p-3.5 bg-[#0d0d10] flex flex-col justify-between">
                        <span className="text-xs text-zinc-500 truncate" title={m.label}>
                          {m.label}
                        </span>
                        <span
                          className="text-sm font-semibold text-zinc-50 font-mono tabular-nums mt-1 truncate"
                          title={m.value}
                        >
                          {m.value}
                        </span>
                      </div>
                    ))}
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
                            <span className="leading-relaxed">{item}</span>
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
                            <span className="leading-relaxed">{item}</span>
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

          {/* TAB 2: STEP 1 PYTHON LIB */}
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
                  <div className="bg-[#0d0d10] px-4 py-2.5 text-xs font-medium text-zinc-400 border-b border-zinc-800">
                    Verified Facts Ledger ({step1_python.verifiedFacts.length})
                  </div>
                  <div className="overflow-x-auto max-h-64 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#09090b] text-zinc-500 border-b border-zinc-800">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Metric</th>
                          <th className="px-4 py-2.5 font-medium">Python Value</th>
                          <th className="px-4 py-2.5 font-medium">Scope</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70 font-mono tabular-nums">
                        {step1_python.verifiedFacts.map((fact, idx) => (
                          <tr key={idx} className="hover:bg-zinc-900/40">
                            <td className="px-4 py-2 text-zinc-300">{fact.label}</td>
                            <td className="px-4 py-2 text-zinc-100 font-medium">{fact.value}</td>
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
                  <div className="text-xs text-zinc-500">Fidelity Score</div>
                  <div className="text-base font-semibold text-zinc-50 mt-0.5 font-mono tabular-nums">
                    {final_result.accuracyScore}%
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
