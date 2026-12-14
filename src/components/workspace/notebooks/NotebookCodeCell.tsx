import React from "react";
import { Copy, RefreshCw, Ban, AlertCircle, Bot, Sparkle, Download, ArrowRight, GitBranch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Cell } from "@/stores/workspaceStore";
import { NotebookCellEditor } from "@/components/workspace/NotebookCellEditor";
import { NotebookTableOutput } from "@/components/workspace/NotebookTableOutput";
import { toast } from "sonner";

export interface NotebookCodeCellProps {
  cell: Cell;
  index: number;
  isActive: boolean;
  notebookMode: "command" | "edit";
  lockingPeer: {
    name: string;
    role?: string;
    color: string;
    isTyping: boolean;
  } | null;
  execMeta?: {
    durationMs: number;
    timestamp: string;
    executionCount?: number;
    lastExecutedCode?: string;
  };
  runtime: "wasm" | "microvm";
  onRuntimeChange: (rt: "wasm" | "microvm") => void;
  onExecute: () => void;
  onExplainSql?: () => void;
  onAnalyzeInPython?: () => void;
  onRunAndAdvance: () => void;
  onRunInPlace: () => void;
  onRunAndInsertBelow: () => void;
  onEnterCommandMode: () => void;
  onCancel: () => void;
  onRunAbove: () => void;
  onRunBelow: () => void;
  onUpdateCode: (code: string) => void;
  onUpdateType: (type: "python" | "sql" | "markdown") => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onTriggerCopilot: () => void;
  onQuickAiAction: (action: "explain" | "optimize" | "visualize" | "fix" | "docstring") => void;
  onFocus: () => void;
  onBlur: () => void;
  onClearOutput: () => void;
  codeSnippets: { label: string; code: string; type: string }[];
  onInjectSnippet: (code: string) => void;
  onFixWithCopilot?: (cellId: string, errorText: string) => void;
}

export const NotebookCodeCell: React.FC<NotebookCodeCellProps> = ({
  cell,
  index,
  isActive,
  notebookMode,
  lockingPeer,
  execMeta,
  runtime,
  onRuntimeChange,
  onExecute,
  onExplainSql,
  onAnalyzeInPython,
  onRunAndAdvance,
  onRunInPlace,
  onRunAndInsertBelow,
  onEnterCommandMode,
  onCancel,
  onRunAbove,
  onRunBelow,
  onUpdateCode,
  onUpdateType,
  onDuplicate,
  onDelete,
  onMoveUp,
  onMoveDown,
  onTriggerCopilot,
  onQuickAiAction,
  onFocus,
  onBlur,
  onClearOutput,
  codeSnippets,
  onInjectSnippet,
  onFixWithCopilot,
}) => {
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard.");
  };

  const tableRows: Record<string, any>[] =
    Array.isArray(cell.output?.data)
      ? cell.output.data
      : Array.isArray(cell.output?.rows)
        ? cell.output.rows
        : [];

  return (
    <NotebookCellEditor
      cell={cell}
      index={index}
      isActive={isActive}
      notebookMode={notebookMode}
      isLockedByPeer={
        lockingPeer
          ? {
              name: lockingPeer.name,
              role: lockingPeer.role || "Collaborator",
              color: lockingPeer.color,
              isTyping: Boolean(lockingPeer.isTyping),
            }
          : null
      }
      executionMeta={execMeta}
      runtime={runtime}
      onRuntimeChange={onRuntimeChange}
      onExecute={onExecute}
      onExplainSql={onExplainSql}
      onRunAndAdvance={onRunAndAdvance}
      onRunInPlace={onRunInPlace}
      onRunAndInsertBelow={onRunAndInsertBelow}
      onEnterCommandMode={onEnterCommandMode}
      onCancel={onCancel}
      onRunAbove={onRunAbove}
      onRunBelow={onRunBelow}
      onUpdateCode={onUpdateCode}
      onUpdateType={onUpdateType}
      onDuplicate={onDuplicate}
      onDelete={onDelete}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      onTriggerCopilot={onTriggerCopilot}
      onQuickAiAction={onQuickAiAction}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {/* Quick Snippets Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pt-0.5 pb-0.5 text-[11px]">
        <span className="text-zinc-500 font-mono shrink-0 select-none">Insert:</span>
        {codeSnippets
          .filter((s) => s.type === cell.type)
          .map((s, i) => (
            <button
              key={i}
              onClick={() => onInjectSnippet(s.code)}
              className="px-2 py-0.5 rounded-md bg-[#09090b] border border-zinc-800/90 text-zinc-400 hover:text-amber-300 hover:border-amber-500/40 shrink-0 font-mono transition-colors whitespace-nowrap"
            >
              + {s.label}
            </button>
          ))}
      </div>

      {/* Cell Output Panel */}
      {cell.isExecuting ? (
        <div className="bg-[#09090b] p-3.5 rounded-xl border border-zinc-800 flex items-center justify-between gap-2 text-xs text-zinc-300 font-mono">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-400" />
            <span className="text-zinc-400">
              {cell.type === "sql" ? "Executing SQL query..." : "Running Python cell..."}
            </span>
          </div>
          <Button
            onClick={onCancel}
            size="sm"
            variant="outline"
            className="bg-rose-500/10 border-rose-500/30 text-rose-300 hover:bg-rose-500/20 text-xs h-6 px-2.5 rounded-lg flex items-center gap-1 font-sans"
          >
            <Ban className="h-3 w-3" /> Stop
          </Button>
        </div>
      ) : cell.output ? (
        <div className="bg-[#09090b] rounded-xl border border-zinc-800/90 overflow-hidden text-xs font-mono">
          <div className="bg-[#111114] px-3 py-1.5 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 text-[11px] text-zinc-400 tabular-nums">
              <span className="font-semibold text-zinc-300">
                {cell.output.type === "error" ? "Error" : "Output"}
              </span>
              {cell.output.engine && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-zinc-400">{cell.output.engine}</span>
                </>
              )}
              {(cell.output.type === "table" || tableRows.length > 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-zinc-300">
                    {(cell.output.rowCount ?? tableRows.length).toLocaleString()} rows
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {cell.type === "sql" && cell.output.type === "table" && tableRows.length > 0 && onAnalyzeInPython && (
                <Button
                  onClick={onAnalyzeInPython}
                  size="sm"
                  variant="outline"
                  className="h-6 text-[11px] font-sans bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20 px-2 rounded-md flex items-center gap-1 whitespace-nowrap"
                  title="Insert a Python cell below using sql_df"
                >
                  <span>Analyze in Python (sql_df)</span>
                  <ArrowRight className="h-3 w-3" />
                </Button>
              )}
              <Button
                onClick={onClearOutput}
                variant="ghost"
                size="sm"
                className="h-6 text-[11px] font-sans text-zinc-400 hover:text-zinc-100 px-2 rounded-md"
              >
                Clear
              </Button>
            </div>
          </div>

          <div className="p-3.5 overflow-x-auto space-y-3">
            {/* DuckDB Physical Query Plan if present */}
            {cell.output.explainPlan && (
              <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-sans text-amber-300 font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <GitBranch className="h-3.5 w-3.5" /> DuckDB Physical Execution Plan
                  </span>
                  <button
                    onClick={() => copyToClipboard(cell.output?.explainPlan || "")}
                    className="text-zinc-400 hover:text-zinc-100 text-[11px]"
                  >
                    Copy Plan
                  </button>
                </div>
                <pre className="whitespace-pre text-[11px] text-zinc-300 font-mono overflow-x-auto leading-relaxed select-text">
                  {cell.output.explainPlan}
                </pre>
              </div>
            )}

            {/* Text / stdout Output */}
            {cell.output.type === "text" && (
              <div className="space-y-2">
                <pre className="whitespace-pre-wrap leading-relaxed text-zinc-200 text-xs font-mono select-text">
                  {cell.output.text}
                </pre>
                <div className="flex justify-end pt-1">
                  <Button
                    onClick={() => copyToClipboard(cell.output?.text || "")}
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] font-sans text-zinc-400 hover:text-zinc-50 px-2 flex items-center gap-1"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </Button>
                </div>
              </div>
            )}

            {/* Error Output Panel */}
            {cell.output.type === "error" && (
              <div className="bg-rose-500/5 border border-rose-500/20 rounded-lg p-4 space-y-3 font-sans text-zinc-300">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1 min-w-0">
                    <h4 className="text-sm font-semibold text-rose-400 break-words">
                      {cell.output.error?.error_class || "ExecutionException"}: {cell.output.error?.message}
                    </h4>
                    {cell.output.error?.line_number && (
                      <div className="text-xs text-rose-400 font-mono">Line {cell.output.error.line_number}</div>
                    )}
                  </div>
                </div>

                {cell.output.error?.suggested_fix && (
                  <div className="bg-[#111114] border border-zinc-800 rounded-lg p-2.5 text-xs">
                    <span className="text-emerald-400 font-medium flex items-center gap-1 mb-1">
                      <Sparkle className="h-3.5 w-3.5" /> Suggested Fix
                    </span>
                    <p className="text-zinc-400">{cell.output.error.suggested_fix}</p>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    onClick={() => {
                      if (onFixWithCopilot) {
                        onFixWithCopilot(cell.id, cell.output?.error?.message || "");
                      } else {
                        onTriggerCopilot();
                      }
                    }}
                    size="sm"
                    className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 text-xs h-7 rounded-lg flex items-center gap-1.5"
                  >
                    <Bot className="h-3.5 w-3.5" /> Open Code Doctor
                  </Button>
                  <Button
                    onClick={() => onQuickAiAction("fix")}
                    variant="outline"
                    size="sm"
                    className="bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 text-xs h-7 rounded-lg"
                  >
                    Auto-Repair
                  </Button>
                </div>
              </div>
            )}

            {/* Table Output (SQL & Python DataFrames) */}
            {cell.output.type === "table" && (
              <div className="space-y-3">
                {cell.output.text && (
                  <div className="text-[11px] text-zinc-400 font-mono whitespace-pre-wrap">{cell.output.text}</div>
                )}
                {tableRows.length > 0 ? (
                  <NotebookTableOutput data={tableRows} />
                ) : (
                  <div className="text-xs text-zinc-500 py-3 font-sans">
                    Query completed and returned 0 rows.
                  </div>
                )}
              </div>
            )}

            {/* Chart Output (plus optional companion DataFrame table & stdout) */}
            {cell.output.type === "chart" && (
              <div className="space-y-4">
                {cell.output.images && cell.output.images.length > 0 && (
                  <div className="space-y-4 pt-1">
                    {cell.output.images.map((imgB64: string, i: number) => (
                      <div
                        key={i}
                        className="rounded-xl border border-zinc-800 overflow-hidden bg-[#111114] p-3 max-w-2xl mx-auto flex flex-col items-center relative group"
                      >
                        <img
                          loading="lazy"
                          src={`data:image/png;base64,${imgB64}`}
                          referrerPolicy="no-referrer"
                          alt={`Notebook Chart ${i + 1}`}
                          className="w-full h-auto object-contain rounded"
                        />
                        <a
                          href={`data:image/png;base64,${imgB64}`}
                          download={`plot_${i + 1}.png`}
                          className="absolute bottom-3 right-3 bg-[#09090b]/90 border border-zinc-700 text-zinc-100 px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity text-xs font-sans flex items-center gap-1"
                        >
                          <Download className="h-3 w-3" /> Save PNG
                        </a>
                      </div>
                    ))}
                  </div>
                )}
                {tableRows.length > 0 && <NotebookTableOutput data={tableRows} />}
                {cell.output.text && (
                  <pre className="whitespace-pre-wrap leading-relaxed text-zinc-300 text-xs font-mono border-t border-zinc-800 pt-3">
                    {cell.output.text}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </NotebookCellEditor>
  );
};
