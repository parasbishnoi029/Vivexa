import React from "react";
import { Terminal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Cell } from "@/stores/workspaceStore";
import { NotebookCodeCell } from "./NotebookCodeCell";
import { NotebookMarkdownCell } from "./NotebookMarkdownCell";

export interface NotebookCellListProps {
  filteredCells: Cell[];
  notebookMode: "command" | "edit";
  activeFocusedCellId: string | null;
  cellExecutionMeta: Record<
    string,
    {
      durationMs: number;
      timestamp: string;
      executionCount?: number;
      lastExecutedCode?: string;
    }
  >;
  activeLocks: Record<string, string>;
  collaborators: any[];
  currentUserId?: string;
  cellRuntimes: Record<string, "wasm" | "microvm">;
  setCellRuntimes: React.Dispatch<React.SetStateAction<Record<string, "wasm" | "microvm">>>;
  insertCellAt: (index: number, type: "python" | "sql" | "markdown") => void;
  executeCell: (cellId: string) => void;
  explainSqlCellById: (cellId: string) => void;
  analyzeSqlResultInPython: (afterCellId: string) => void;
  runAndAdvanceCell: (cellId: string) => void;
  runInPlaceCell: (cellId: string) => void;
  runAndInsertBelow: (cellId: string) => void;
  setNotebookMode: (mode: "command" | "edit") => void;
  setActiveFocusedCellId: (cellId: string | null) => void;
  cancelCellExecution: (cellId: string) => void;
  runCellsAbove: (cellId: string) => void;
  runCellsBelow: (cellId: string) => void;
  updateCellCode: (cellId: string, code: string) => void;
  updateCellType: (cellId: string, type: "python" | "sql" | "markdown") => void;
  duplicateCell: (cellId: string) => void;
  deleteCell: (cellId: string) => void;
  moveCell: (cellId: string, direction: "up" | "down") => void;
  setTargetCellId: (cellId: string) => void;
  setCopilotOpen: (open: boolean) => void;
  handleQuickAiAction: (cellId: string, action: "explain" | "optimize" | "visualize" | "fix" | "docstring") => void;
  focusCell: (cellId: string | null) => void;
  setTyping: (typing: boolean) => void;
  clearOutput: (cellId: string) => void;
  codeSnippets: { label: string; code: string; type: string }[];
  injectSnippet: (cellId: string, snippetCode: string) => void;
  addCell: (type: "python" | "sql" | "markdown") => void;
  onFixWithCopilot?: (cellId: string, errorText: string) => void;
}

export const NotebookCellList: React.FC<NotebookCellListProps> = ({
  filteredCells,
  notebookMode,
  activeFocusedCellId,
  cellExecutionMeta,
  activeLocks,
  collaborators,
  currentUserId,
  cellRuntimes,
  setCellRuntimes,
  insertCellAt,
  executeCell,
  explainSqlCellById,
  analyzeSqlResultInPython,
  runAndAdvanceCell,
  runInPlaceCell,
  runAndInsertBelow,
  setNotebookMode,
  setActiveFocusedCellId,
  cancelCellExecution,
  runCellsAbove,
  runCellsBelow,
  updateCellCode,
  updateCellType,
  duplicateCell,
  deleteCell,
  moveCell,
  setTargetCellId,
  setCopilotOpen,
  handleQuickAiAction,
  focusCell,
  setTyping,
  clearOutput,
  codeSnippets,
  injectSnippet,
  addCell,
  onFixWithCopilot,
}) => {
  if (filteredCells.length === 0) {
    return (
      <div className="p-8 text-center bg-[#111114] border border-zinc-800 rounded-xl">
        <Terminal className="h-7 w-7 text-zinc-600 mx-auto mb-2" />
        <h3 className="text-sm font-semibold text-zinc-200">No matching cells</h3>
        <p className="text-xs text-zinc-500 mt-1 mb-4">Add a new cell below or clear your cell filter.</p>
        <div className="flex justify-center gap-2 flex-wrap">
          <Button onClick={() => addCell("python")} size="sm" className="bg-blue-600 hover:bg-blue-500 text-xs">
            + Python Cell
          </Button>
          <Button onClick={() => addCell("sql")} size="sm" className="bg-amber-600 hover:bg-amber-500 text-xs">
            + SQL Cell
          </Button>
          <Button onClick={() => addCell("markdown")} size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-xs">
            + Markdown Cell
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {filteredCells.map((cell, idx) => {
        const execMeta = cellExecutionMeta[cell.id];
        const lockingUserId = activeLocks[cell.id];
        const lockingPeer =
          lockingUserId && lockingUserId !== currentUserId
            ? collaborators.find((c) => c.id === lockingUserId)
            : null;

        return (
          <React.Fragment key={cell.id}>
            {/* Subtle In-Between Insert Divider */}
            <div className="group/divider relative py-1 flex items-center justify-center opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-zinc-800/80" />
              </div>
              <div className="relative z-10 flex items-center gap-1 bg-[#111114] px-2.5 py-0.5 rounded-lg border border-zinc-800 text-[11px]">
                <span className="text-zinc-500 pr-1">Insert</span>
                <button
                  onClick={() => insertCellAt(idx, "python")}
                  className="px-2 py-0.5 rounded-md text-blue-300 hover:bg-blue-500/15 font-medium transition-colors"
                >
                  + Python
                </button>
                <button
                  onClick={() => insertCellAt(idx, "sql")}
                  className="px-2 py-0.5 rounded-md text-amber-300 hover:bg-amber-500/15 font-medium transition-colors"
                >
                  + SQL
                </button>
                <button
                  onClick={() => insertCellAt(idx, "markdown")}
                  className="px-2 py-0.5 rounded-md text-emerald-300 hover:bg-emerald-500/15 font-medium transition-colors"
                >
                  + Markdown
                </button>
              </div>
            </div>

            {cell.type === "markdown" ? (
              <NotebookMarkdownCell
                cell={cell}
                index={idx}
                isActive={activeFocusedCellId === cell.id}
                notebookMode={notebookMode}
                onUpdateCode={(code) => {
                  updateCellCode(cell.id, code);
                  setTyping(true);
                }}
                onUpdateType={(type) => updateCellType(cell.id, type)}
                onDelete={() => deleteCell(cell.id)}
                onDuplicate={() => duplicateCell(cell.id)}
                onMoveUp={() => moveCell(cell.id, "up")}
                onMoveDown={() => moveCell(cell.id, "down")}
                onFocus={() => {
                  setActiveFocusedCellId(cell.id);
                  focusCell(cell.id);
                }}
                onBlur={() => {
                  focusCell(null);
                  setTyping(false);
                }}
              />
            ) : (
              <NotebookCodeCell
                cell={cell}
                index={idx}
                isActive={activeFocusedCellId === cell.id}
                notebookMode={notebookMode}
                lockingPeer={
                  lockingPeer
                    ? {
                        name: lockingPeer.name,
                        role: lockingPeer.role,
                        color: lockingPeer.color,
                        isTyping: Boolean(lockingPeer.isTyping),
                      }
                    : null
                }
                execMeta={
                  execMeta
                    ? {
                        durationMs: execMeta.durationMs,
                        timestamp: execMeta.timestamp,
                        executionCount: execMeta.executionCount,
                        lastExecutedCode: execMeta.lastExecutedCode,
                      }
                    : undefined
                }
                runtime={cellRuntimes[cell.id] || "wasm"}
                onRuntimeChange={(rt) => setCellRuntimes((prev) => ({ ...prev, [cell.id]: rt }))}
                onExecute={() => executeCell(cell.id)}
                onExplainSql={cell.type === "sql" ? () => explainSqlCellById(cell.id) : undefined}
                onAnalyzeInPython={cell.type === "sql" ? () => analyzeSqlResultInPython(cell.id) : undefined}
                onRunAndAdvance={() => runAndAdvanceCell(cell.id)}
                onRunInPlace={() => runInPlaceCell(cell.id)}
                onRunAndInsertBelow={() => runAndInsertBelow(cell.id)}
                onEnterCommandMode={() => {
                  setNotebookMode("command");
                  setActiveFocusedCellId(cell.id);
                }}
                onCancel={() => cancelCellExecution(cell.id)}
                onRunAbove={() => runCellsAbove(cell.id)}
                onRunBelow={() => runCellsBelow(cell.id)}
                onUpdateCode={(code) => {
                  updateCellCode(cell.id, code);
                  setTyping(true);
                }}
                onUpdateType={(type) => updateCellType(cell.id, type)}
                onDuplicate={() => duplicateCell(cell.id)}
                onDelete={() => deleteCell(cell.id)}
                onMoveUp={() => moveCell(cell.id, "up")}
                onMoveDown={() => moveCell(cell.id, "down")}
                onTriggerCopilot={() => {
                  setTargetCellId(cell.id);
                  setCopilotOpen(true);
                }}
                onQuickAiAction={(action) => handleQuickAiAction(cell.id, action)}
                onFocus={() => {
                  setActiveFocusedCellId(cell.id);
                  setNotebookMode("edit");
                  focusCell(cell.id);
                  setTyping(true);
                }}
                onBlur={() => {
                  focusCell(null);
                  setTyping(false);
                }}
                onClearOutput={() => clearOutput(cell.id)}
                codeSnippets={codeSnippets}
                onInjectSnippet={(snippetCode) => injectSnippet(cell.id, snippetCode)}
                onFixWithCopilot={onFixWithCopilot}
              />
            )}
          </React.Fragment>
        );
      })}

      {/* Bottom Add Cell Action Bar */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 p-3.5 bg-[#111114] border border-zinc-800/90 rounded-xl">
        <Button
          onClick={() => addCell("python")}
          size="sm"
          className="bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs h-8 px-3 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" /> Python Cell
        </Button>
        <Button
          onClick={() => addCell("sql")}
          size="sm"
          className="bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 text-xs h-8 px-3 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" /> SQL Cell
        </Button>
        <Button
          onClick={() => addCell("markdown")}
          size="sm"
          className="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs h-8 px-3 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" /> Markdown Cell
        </Button>
      </div>
    </div>
  );
};
