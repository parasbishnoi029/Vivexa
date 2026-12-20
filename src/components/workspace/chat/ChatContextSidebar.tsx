import { Copy, RotateCcw, X } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { DatasetProfile } from "@/lib/dataEngine";
import { toast } from "sonner";

export interface CopilotTokenUsage {
  prompt: number;
  completion: number;
  total: number;
  costUsd: number;
  lastPrompt: number;
  lastCompletion: number;
  source: "none" | "provider" | "estimated" | "local_fallback";
  lastModel: string;
  lastProvider: string;
  lastLatencyMs: number;
}

interface ChatContextSidebarProps {
  isOpen: boolean;
  onClose?: () => void;
  datasetName: string;
  selectedDataset: any;
  computedProfile: DatasetProfile | null;
  generatedSqlList: string[];
  generatedPythonList: string[];
  tokenUsage?: CopilotTokenUsage;
  onResetTokens?: () => void;
  onSuggestPrompt: (prompt: string) => void;
}

const SUGGESTED_PROMPTS = [
  "Summarize key distributions and anomalies",
  "Identify the strongest numeric correlations",
  "Write a read-only SQL breakdown by top segment",
  "Generate a Python EDA script for this dataset",
];

function scoreTone(val?: number): string {
  if (val === undefined) return "text-zinc-500";
  if (val >= 85) return "text-emerald-400";
  if (val >= 70) return "text-amber-400";
  return "text-rose-400";
}

export function ChatContextSidebar({
  isOpen,
  onClose,
  datasetName,
  selectedDataset,
  computedProfile,
  generatedSqlList,
  generatedPythonList,
  tokenUsage,
  onResetTokens,
  onSuggestPrompt,
}: ChatContextSidebarProps) {
  const rowCount = computedProfile?.totalRows ?? selectedDataset?.rows ?? selectedDataset?.row_count;
  const colCount = computedProfile?.totalCols ?? selectedDataset?.cols ?? selectedDataset?.column_count;
  const dqScore = computedProfile?.scores?.dataQualityScore;
  const bizScore = computedProfile?.scores?.businessReadinessScore;
  const mlScore = computedProfile?.scores?.mlReadinessScore;
  const activeName = datasetName || selectedDataset?.name || "No dataset attached";

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.aside
          initial={{ x: 24, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 24, opacity: 0 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="w-[280px] xl:w-[300px] bg-[#111114] border-l border-zinc-800 flex flex-col shrink-0 overflow-y-auto p-4 space-y-5 z-20 absolute xl:static right-0 top-0 bottom-0 shadow-2xl xl:shadow-none"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <span className="text-xs font-semibold text-zinc-200">Context & Usage</span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="xl:hidden p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                aria-label="Close context panel"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Attached Dataset */}
          <div className="border-b border-zinc-800 pb-4 space-y-2.5">
            <span className="text-xs font-medium text-zinc-400 block">Attached dataset</span>
            <h4 className="text-sm font-semibold text-zinc-50 truncate" title={activeName}>
              {activeName}
            </h4>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-[#09090b] border border-zinc-800/80">
                <span className="text-[11px] text-zinc-500 block">Rows</span>
                <span className="text-sm font-semibold text-zinc-100 font-mono tabular-nums">
                  {typeof rowCount === "number" ? rowCount.toLocaleString() : "—"}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#09090b] border border-zinc-800/80">
                <span className="text-[11px] text-zinc-500 block">Columns</span>
                <span className="text-sm font-semibold text-zinc-100 font-mono tabular-nums">
                  {typeof colCount === "number" ? colCount.toLocaleString() : "—"}
                </span>
              </div>
            </div>
          </div>

          {/* Real Measured Health Scores */}
          <div className="border-b border-zinc-800 pb-4 space-y-2">
            <span className="text-xs font-medium text-zinc-400 block">Measured profile scores</span>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between items-center py-1.5 border-b border-zinc-800/50">
                <span className="text-zinc-400">Data quality</span>
                <span className={`font-mono font-semibold tabular-nums ${scoreTone(dqScore)}`}>
                  {dqScore !== undefined ? `${dqScore}/100` : "—"}
                </span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-zinc-800/50">
                <span className="text-zinc-400">Business readiness</span>
                <span className={`font-mono font-semibold tabular-nums ${scoreTone(bizScore)}`}>
                  {bizScore !== undefined ? `${bizScore}/100` : "—"}
                </span>
              </div>
              <div className="flex justify-between items-center py-1.5">
                <span className="text-zinc-400">ML readiness</span>
                <span className={`font-mono font-semibold tabular-nums ${scoreTone(mlScore)}`}>
                  {mlScore !== undefined ? `${mlScore}/100` : "—"}
                </span>
              </div>
            </div>
          </div>

          {/* Real Session Token Usage */}
          {tokenUsage && (
            <div className="border-b border-zinc-800 pb-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">Session tokens</span>
                {onResetTokens && tokenUsage.total > 0 && (
                  <button
                    type="button"
                    onClick={onResetTokens}
                    className="text-[11px] text-zinc-500 hover:text-zinc-200 flex items-center gap-1"
                    title="Reset session token counter"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                )}
              </div>
              <div className="space-y-1 text-xs font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="text-zinc-500 font-sans">Prompt</span>
                  <span className="text-zinc-200">{tokenUsage.prompt.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500 font-sans">Completion</span>
                  <span className="text-zinc-200">{tokenUsage.completion.toLocaleString()}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-zinc-800/70">
                  <span className="text-zinc-300 font-sans font-medium">Total</span>
                  <span className="text-zinc-50 font-semibold">{tokenUsage.total.toLocaleString()}</span>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-zinc-500 font-sans">Est. cost</span>
                  <span className="text-emerald-400">
                    {tokenUsage.costUsd === 0 ? "$0.00 (Free tier)" : `$${tokenUsage.costUsd.toFixed(4)}`}
                  </span>
                </div>
              </div>
              {tokenUsage.source !== "none" && (
                <p className="text-[11px] text-zinc-500 leading-snug pt-1">
                  {tokenUsage.source === "provider"
                    ? "Exact count from provider response"
                    : tokenUsage.source === "local_fallback"
                      ? "Local Python summary fallback"
                      : "Estimated from character count"}
                  {tokenUsage.lastModel ? ` · ${tokenUsage.lastModel}` : ""}
                  {tokenUsage.lastLatencyMs > 0 ? ` · ${Math.round(tokenUsage.lastLatencyMs)}ms` : ""}
                </p>
              )}
            </div>
          )}

          {/* Generated SQL Snippets */}
          {generatedSqlList.length > 0 && (
            <div className="border-b border-zinc-800 pb-4 space-y-2">
              <span className="text-xs font-medium text-zinc-400 block">
                Generated SQL ({generatedSqlList.length})
              </span>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {generatedSqlList.map((sql, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(sql);
                      toast.success("SQL copied to clipboard.");
                    }}
                    className="w-full text-left p-2 rounded-lg bg-[#09090b] border border-zinc-800 hover:border-zinc-700 text-[11px] font-mono text-zinc-300 flex items-center justify-between gap-2 group"
                  >
                    <span className="truncate">{sql.replace(/\s+/g, " ").trim().slice(0, 48)}</span>
                    <Copy className="h-3 w-3 text-zinc-500 group-hover:text-zinc-200 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Generated Python Snippets */}
          {generatedPythonList.length > 0 && (
            <div className="border-b border-zinc-800 pb-4 space-y-2">
              <span className="text-xs font-medium text-zinc-400 block">
                Generated Python ({generatedPythonList.length})
              </span>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {generatedPythonList.map((py, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(py);
                      toast.success("Python code copied to clipboard.");
                    }}
                    className="w-full text-left p-2 rounded-lg bg-[#09090b] border border-zinc-800 hover:border-zinc-700 text-[11px] font-mono text-zinc-300 flex items-center justify-between gap-2 group"
                  >
                    <span className="truncate">{py.replace(/\s+/g, " ").trim().slice(0, 48)}</span>
                    <Copy className="h-3 w-3 text-zinc-500 group-hover:text-zinc-200 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick Prompts */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-400 block">Suggested prompts</span>
            {SUGGESTED_PROMPTS.map((q, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSuggestPrompt(q)}
                className="w-full text-left p-2.5 rounded-lg bg-[#09090b] hover:bg-zinc-800 text-xs text-zinc-300 hover:text-zinc-50 border border-zinc-800/80 transition-colors leading-snug"
              >
                {q}
              </button>
            ))}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
