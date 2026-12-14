import React, { useState, useMemo } from "react";
import {
  GitBranch,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { CellExecutionMeta } from "./notebooks/notebookExecutor";

export interface DAGNode {
  cellId: string;
  cellIndex: number;
  cellType: "python" | "sql" | "markdown";
  definedVariables: string[];
  referencedVariables: string[];
  status: "synced" | "stale" | "unrun" | "running" | "error";
  executionCount?: number;
  executionDurationMs?: number;
  upstreamNodeIds: string[];
  downstreamNodeIds: string[];
  snippet: string;
}

interface NotebookReactiveDAGModalProps {
  isOpen: boolean;
  onClose: () => void;
  cells: Array<{
    id: string;
    type: "python" | "sql" | "markdown";
    code: string;
    isExecuting?: boolean;
    output?: any;
  }>;
  cellExecutionMeta?: Record<string, CellExecutionMeta>;
  onExecuteCell: (cellId: string) => void;
  onCascadeRun: (cellIds: string[]) => void;
}

const PYTHON_KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break",
  "class", "continue", "def", "del", "elif", "else", "except", "finally", "for",
  "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or",
  "pass", "raise", "return", "try", "while", "with", "yield", "print", "len", "range",
]);

export const NotebookReactiveDAGModal: React.FC<NotebookReactiveDAGModalProps> = ({
  isOpen,
  onClose,
  cells,
  cellExecutionMeta = {},
  onExecuteCell,
  onCascadeRun,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Sequential variable & SQL->Python (sql_df) lineage extraction
  const dagNodes: DAGNode[] = useMemo(() => {
    const definedMap = new Map<string, string>(); // variableName -> most recent upstream cellId defining it
    const nodes: DAGNode[] = [];
    const nodeById = new Map<string, DAGNode>();

    cells.forEach((cell, idx) => {
      if (cell.type === "markdown") {
        const mdNode: DAGNode = {
          cellId: cell.id,
          cellIndex: idx + 1,
          cellType: "markdown",
          definedVariables: [],
          referencedVariables: [],
          status: "synced",
          upstreamNodeIds: [],
          downstreamNodeIds: [],
          snippet: cell.code.split("\n")[0]?.replace(/[#*]/g, "").trim().slice(0, 80) || "Markdown note",
        };
        nodes.push(mdNode);
        nodeById.set(mdNode.cellId, mdNode);
        return;
      }

      const defined: string[] = [];
      const referenced: string[] = [];
      const upstreamIds: string[] = [];

      if (cell.type === "sql") {
        // Every SQL cell binds its output to Python's `sql_df`
        defined.push("sql_df");

        // Track {{param}} references in SQL
        const paramRegex = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
        let pm: RegExpExecArray | null;
        while ((pm = paramRegex.exec(cell.code)) !== null) {
          const pLabel = `{{${pm[1]}}}`;
          if (!referenced.includes(pLabel)) referenced.push(pLabel);
        }
      } else {
        // Python: extract top-level assignments & function/class defs
        const assignMatches = cell.code.matchAll(
          /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=(?!=)|\+=|-=|\*=|\/=)/gm
        );
        for (const m of assignMatches) {
          const name = m[1];
          if (name && !PYTHON_KEYWORDS.has(name) && !defined.includes(name)) {
            defined.push(name);
          }
        }
        const defMatches = cell.code.matchAll(/^\s*(?:def|class)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gm);
        for (const m of defMatches) {
          if (m[1] && !defined.includes(m[1])) {
            defined.push(m[1]);
          }
        }

        // Resolve references against ONLY previously defined upstream variables (sequential order!)
        const strippedCode = cell.code
          .replace(/#.*$/gm, "")
          .replace(/(["'])(?:\\.|(?!\1).)*\1/g, " ");
        const tokenMatches = strippedCode.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
        for (const token of tokenMatches) {
          if (PYTHON_KEYWORDS.has(token)) continue;
          const parentId = definedMap.get(token);
          if (parentId && parentId !== cell.id) {
            if (!referenced.includes(token)) referenced.push(token);
            if (!upstreamIds.includes(parentId)) upstreamIds.push(parentId);
          }
        }
      }

      // Register definitions for downstream cells AFTER resolving this cell's upstream edges
      for (const d of defined) {
        definedMap.set(d, cell.id);
      }

      const meta = cellExecutionMeta[cell.id];
      const isError = cell.output?.type === "error";
      const isExecuting = Boolean(cell.isExecuting);
      const isCodeModified = Boolean(meta && meta.lastExecutedCode !== cell.code);
      const hasStaleOrNewerUpstream = upstreamIds.some((uId) => {
        const parentNode = nodeById.get(uId);
        const parentMeta = cellExecutionMeta[uId];
        if (!parentNode) return false;
        if (parentNode.status === "stale" || parentNode.status === "error") return true;
        if (meta && parentMeta && parentMeta.executionCount > meta.executionCount) return true;
        return false;
      });

      let status: DAGNode["status"] = "unrun";
      if (isExecuting) status = "running";
      else if (isError) status = "error";
      else if (isCodeModified || (meta && hasStaleOrNewerUpstream)) status = "stale";
      else if (meta || cell.output) status = "synced";

      const firstMeaningfulLine =
        cell.code
          .split("\n")
          .find((l) => l.trim().length > 0)
          ?.trim()
          .slice(0, 88) || "(empty cell)";

      const node: DAGNode = {
        cellId: cell.id,
        cellIndex: idx + 1,
        cellType: cell.type,
        definedVariables: defined,
        referencedVariables: referenced,
        status,
        executionCount: meta?.executionCount,
        executionDurationMs: meta?.durationMs,
        upstreamNodeIds: upstreamIds,
        downstreamNodeIds: [],
        snippet: firstMeaningfulLine,
      };

      // Wire downstream links on parent nodes
      for (const uId of upstreamIds) {
        const parent = nodeById.get(uId);
        if (parent && !parent.downstreamNodeIds.includes(node.cellId)) {
          parent.downstreamNodeIds.push(node.cellId);
        }
      }

      nodes.push(node);
      nodeById.set(node.cellId, node);
    });

    return nodes;
  }, [cells, cellExecutionMeta]);

  const executableNodes = useMemo(
    () => dagNodes.filter((n) => n.cellType !== "markdown"),
    [dagNodes]
  );

  const staleCount = useMemo(
    () => executableNodes.filter((n) => n.status === "stale").length,
    [executableNodes]
  );

  const activeSelectedNode = useMemo(() => {
    return dagNodes.find((n) => n.cellId === selectedNodeId) || executableNodes[0] || dagNodes[0] || null;
  }, [dagNodes, executableNodes, selectedNodeId]);

  // Topological BFS of downstream cells depending on the selected node
  const downstreamCascadeList = useMemo(() => {
    if (!activeSelectedNode) return [];
    const visited = new Set<string>();
    const queue = [...activeSelectedNode.downstreamNodeIds];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      if (!visited.has(currentId)) {
        visited.add(currentId);
        const node = dagNodes.find((n) => n.cellId === currentId);
        if (node) queue.push(...node.downstreamNodeIds);
      }
    }
    // Preserve notebook execution order
    return dagNodes
      .filter((n) => visited.has(n.cellId))
      .map((n) => n.cellId);
  }, [activeSelectedNode, dagNodes]);

  const handleTriggerCascade = () => {
    if (!activeSelectedNode) return;
    const runSequence = [activeSelectedNode.cellId, ...downstreamCascadeList];
    onCascadeRun(runSequence);
    toast.success(`Running ${runSequence.length} cell${runSequence.length === 1 ? "" : "s"} in dependency order.`);
    onClose();
  };

  const handleRunAllStale = () => {
    const staleIds = executableNodes
      .filter((n) => n.status === "stale" || n.status === "unrun")
      .map((n) => n.cellId);
    if (staleIds.length === 0) {
      toast.info("All cells are up to date.");
      return;
    }
    onCascadeRun(staleIds);
    toast.success(`Running ${staleIds.length} stale/unrun cell${staleIds.length === 1 ? "" : "s"}.`);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="bg-[#111114] border border-zinc-800 rounded-2xl max-w-5xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-zinc-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between bg-[#0d0d10]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <GitBranch className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-50 tracking-tight">
                Cell Lineage &amp; Dependency Graph
              </h2>
              <p className="text-xs text-zinc-400">
                Tracks SQL → <code className="font-mono text-amber-300">sql_df</code> and Python variable dependencies with stale downstream detection.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {staleCount > 0 && (
              <Button
                size="sm"
                onClick={handleRunAllStale}
                className="h-8 text-xs bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold rounded-lg gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Run {staleCount} Stale
              </Button>
            )}
            <button
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-zinc-50 rounded-lg hover:bg-zinc-800 transition-colors"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Split Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Left: Directed Cell Flow */}
          <div className="flex-1 p-5 overflow-y-auto border-r border-zinc-800 space-y-3 custom-scrollbar bg-[#09090b]/50">
            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 pb-1 tabular-nums">
              <span>{executableNodes.length} code cells</span>
              <span>
                {executableNodes.filter((n) => n.status === "synced").length} synced ·{" "}
                <span className={staleCount > 0 ? "text-amber-300" : ""}>{staleCount} stale</span>
              </span>
            </div>

            <div className="space-y-2.5">
              {executableNodes.map((node) => {
                const isSelected = activeSelectedNode?.cellId === node.cellId;
                const isDownstreamOfSelected = downstreamCascadeList.includes(node.cellId);

                return (
                  <div
                    key={node.cellId}
                    onClick={() => setSelectedNodeId(node.cellId)}
                    className={`cursor-pointer p-3.5 rounded-xl border transition-colors ${
                      isSelected
                        ? "bg-zinc-800/80 border-zinc-600"
                        : isDownstreamOfSelected
                          ? "bg-amber-500/5 border-amber-500/30 hover:border-amber-500/50"
                          : "bg-[#111114] border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                        <span className="text-zinc-400">Cell [{node.cellIndex}]</span>
                        <span
                          className={
                            node.cellType === "sql"
                              ? "text-amber-300 font-semibold"
                              : "text-blue-300 font-semibold"
                          }
                        >
                          {node.cellType.toUpperCase()}
                        </span>
                        {typeof node.executionCount === "number" && (
                          <span className="text-zinc-500">In [{node.executionCount}]</span>
                        )}
                        {typeof node.executionDurationMs === "number" && (
                          <span className="text-zinc-500">· {node.executionDurationMs}ms</span>
                        )}
                      </div>

                      <div className="text-[11px] font-mono">
                        {node.status === "running" && <span className="text-blue-300">Running</span>}
                        {node.status === "error" && <span className="text-rose-400">Error</span>}
                        {node.status === "stale" && (
                          <span className="text-amber-300 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> Stale
                          </span>
                        )}
                        {node.status === "synced" && (
                          <span className="text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Synced
                          </span>
                        )}
                        {node.status === "unrun" && <span className="text-zinc-500">Not run</span>}
                      </div>
                    </div>

                    <div className="text-xs font-mono text-zinc-200 bg-[#09090b] px-2.5 py-1.5 rounded-lg border border-zinc-800/80 truncate">
                      {node.snippet}
                    </div>

                    {(node.definedVariables.length > 0 || node.referencedVariables.length > 0) && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono">
                        {node.definedVariables.length > 0 && (
                          <div className="text-emerald-400/90">
                            <span className="text-zinc-500 mr-1">Defines:</span>
                            {node.definedVariables.join(", ")}
                          </div>
                        )}
                        {node.referencedVariables.length > 0 && (
                          <div className="text-blue-300/90">
                            <span className="text-zinc-500 mr-1">Reads:</span>
                            {node.referencedVariables.join(", ")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {executableNodes.length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-8">
                  Add Python or SQL cells to inspect notebook lineage.
                </p>
              )}
            </div>
          </div>

          {/* Right: Inspector & Cascade Actions */}
          <div className="w-full md:w-80 p-5 bg-[#111114] flex flex-col justify-between gap-4">
            {activeSelectedNode ? (
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-mono text-zinc-500">Selected Cell</div>
                  <h3 className="text-sm font-semibold text-zinc-50 mt-0.5">
                    Cell [{activeSelectedNode.cellIndex}] · {activeSelectedNode.cellType.toUpperCase()}
                  </h3>
                </div>

                <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1.5 text-xs">
                  <div className="font-medium text-zinc-300 tabular-nums">
                    Upstream Inputs ({activeSelectedNode.upstreamNodeIds.length})
                  </div>
                  {activeSelectedNode.upstreamNodeIds.length === 0 ? (
                    <div className="text-zinc-500 text-[11px]">Root cell (reads attached dataset directly)</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {activeSelectedNode.upstreamNodeIds.map((uId) => {
                        const uNode = dagNodes.find((n) => n.cellId === uId);
                        return (
                          <button
                            key={uId}
                            type="button"
                            onClick={() => setSelectedNodeId(uId)}
                            className="px-2 py-0.5 rounded-md bg-[#111114] border border-zinc-700 hover:border-zinc-500 text-zinc-200 font-mono text-[10px]"
                          >
                            Cell [{uNode?.cellIndex ?? "?"}] ({uNode?.cellType.toUpperCase()})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1.5 text-xs">
                  <div className="font-medium text-zinc-300 tabular-nums">
                    Downstream Dependents ({downstreamCascadeList.length})
                  </div>
                  {downstreamCascadeList.length === 0 ? (
                    <div className="text-zinc-500 text-[11px]">Terminal cell (no downstream consumers)</div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-zinc-400 leading-snug">
                        Updating this cell affects {downstreamCascadeList.length} downstream cell
                        {downstreamCascadeList.length === 1 ? "" : "s"}.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {downstreamCascadeList.map((dId) => {
                          const dNode = dagNodes.find((n) => n.cellId === dId);
                          return (
                            <button
                              key={dId}
                              type="button"
                              onClick={() => setSelectedNodeId(dId)}
                              className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono text-[10px]"
                            >
                              Cell [{dNode?.cellIndex ?? "?"}] ({dNode?.cellType.toUpperCase()})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <Button
                    onClick={() => {
                      onExecuteCell(activeSelectedNode.cellId);
                      onClose();
                    }}
                    className="w-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs h-8 rounded-lg gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" /> Run Cell [{activeSelectedNode.cellIndex}] Only
                  </Button>

                  <Button
                    onClick={handleTriggerCascade}
                    disabled={downstreamCascadeList.length === 0}
                    className="w-full bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs h-8 rounded-lg gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Cascade Run ({1 + downstreamCascadeList.length} Cells)
                  </Button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-zinc-500 text-center py-12">
                Select a cell to inspect its dependencies.
              </div>
            )}

            <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 text-[11px] text-zinc-400 leading-relaxed">
              SQL cells automatically feed downstream Python cells referencing{" "}
              <code className="font-mono text-amber-300">sql_df</code>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default NotebookReactiveDAGModal;
