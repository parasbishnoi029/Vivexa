import React from "react";
import { useNotebookModalStore } from "@/stores/notebookModalStore";
import { NotebookReactiveDAGModal } from "./NotebookReactiveDAGModal";
import { NotebookCodeDoctorDrawer } from "./NotebookCodeDoctorDrawer";
import { NotebookShortcutsModal } from "./NotebookShortcutsModal";
import { NotebookSnippetsDrawer } from "./NotebookSnippetsDrawer";
import { NotebookVariableInspectorModal } from "./NotebookVariableInspectorModal";
import { Cell } from "@/stores/workspaceStore";
import { toast } from "sonner";
import { ShieldCheck, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";

import type { CellExecutionMeta } from "./notebooks/notebookExecutor";

interface NotebookModalsProviderProps {
  activeNbId: string;
  cells: Cell[];
  selectedDataset: any;
  activeDatasetRows?: Record<string, any>[];
  lastSqlRows?: Record<string, any>[];
  cellExecutionMeta?: Record<string, CellExecutionMeta>;
  kernelVariables: Record<string, any>;
  activeFocusedCellId: string | null;
  updateCellCode: (cellId: string, code: string) => void;
  updateCellType: (cellId: string, type: "python" | "sql" | "markdown") => void;
  onAddCell?: (type: "python" | "sql" | "markdown", code: string) => void;
  executeCell: (cellId: string) => Promise<void>;
}

export function NotebookModalsProvider({
  cells,
  selectedDataset,
  activeDatasetRows,
  lastSqlRows,
  cellExecutionMeta,
  kernelVariables,
  activeFocusedCellId,
  updateCellCode,
  updateCellType,
  onAddCell,
  executeCell,
}: NotebookModalsProviderProps) {
  const modalStore = useNotebookModalStore();

  return (
    <>
      {/* Keyboard Shortcuts Modal */}
      <NotebookShortcutsModal
        isOpen={modalStore.showKeyboardShortcuts}
        onClose={() => modalStore.closeModal("showKeyboardShortcuts")}
      />

      {/* WASM Execution Sandbox Policy Modal */}
      {modalStore.showSandboxPolicyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/80 backdrop-blur-md p-4 animate-in fade-in">
          <div className="bg-[#111114] border border-zinc-800 rounded-3xl p-6 max-w-xl w-full shadow-2xl relative space-y-5 text-left">
            <button
              onClick={() => modalStore.closeModal("showSandboxPolicyModal")}
              className="absolute top-5 right-5 text-zinc-400 hover:text-zinc-50"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-3">
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-emerald-400">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-zinc-50">Pyodide WASM Execution Sandbox</h3>
                <p className="text-xs text-zinc-400 font-mono">Isolated WebAssembly Runtime Security Policy</p>
              </div>
            </div>
            <div className="space-y-3 text-xs text-zinc-300 bg-[#09090b]/80 p-4 rounded-2xl border border-zinc-800 font-mono leading-relaxed">
              <div className="flex items-start gap-2">
                <Lock className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>Blocked: Network sockets (`socket`, `urllib`), subprocess spawns, and filesystem write access.</span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>Allowed: Vectorized NumPy, Pandas, SciPy, Matplotlib, and DuckDB in-memory aggregations.</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                onClick={() => modalStore.closeModal("showSandboxPolicyModal")}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl"
              >
                Acknowledge Security Policy
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Data Science Recipes / Snippets Drawer */}
      <NotebookSnippetsDrawer
        isOpen={modalStore.showSnippetsDrawer}
        onClose={() => modalStore.closeModal("showSnippetsDrawer")}
        onInjectSnippet={(code, type) => {
          if (activeFocusedCellId) {
            updateCellCode(activeFocusedCellId, code);
            updateCellType(activeFocusedCellId, type);
          } else if (cells.length > 0) {
            updateCellCode(cells[0].id, code);
            updateCellType(cells[0].id, type);
          } else if (onAddCell) {
            onAddCell(type, code);
          }
        }}
        onAddSnippetAsCell={(code, type) => {
          if (onAddCell) {
            onAddCell(type, code);
          } else if (activeFocusedCellId) {
            updateCellCode(activeFocusedCellId, code);
            updateCellType(activeFocusedCellId, type);
          }
        }}
      />

      {/* Kernel Variable Inspector */}
      <NotebookVariableInspectorModal
        isOpen={modalStore.showVariableInspectorModal}
        onClose={() => modalStore.closeModal("showVariableInspectorModal")}
        variables={kernelVariables}
        selectedDataset={selectedDataset}
        activeDatasetRows={activeDatasetRows}
        lastSqlRows={lastSqlRows}
      />

      {/* Reactive DAG Lineage Modal */}
      <NotebookReactiveDAGModal
        isOpen={modalStore.showReactiveDAGModal}
        onClose={() => modalStore.closeModal("showReactiveDAGModal")}
        cells={cells}
        cellExecutionMeta={cellExecutionMeta}
        onExecuteCell={(cellId) => {
          executeCell(cellId);
        }}
        onCascadeRun={(cellIds) => {
          (async () => {
            for (const cId of cellIds) {
              await executeCell(cId);
            }
          })();
        }}
      />

      {/* Self-Healing Code Doctor Drawer */}
      {modalStore.doctorErrorDetails && (
        <NotebookCodeDoctorDrawer
          isOpen={modalStore.showCodeDoctorDrawer}
          onClose={() => modalStore.closeModal("showCodeDoctorDrawer")}
          cellId={modalStore.doctorErrorDetails.cellId}
          errorTraceback={modalStore.doctorErrorDetails.traceback || modalStore.doctorErrorDetails.message}
          currentCode={modalStore.doctorErrorDetails.code}
          onApplyFixAndRerun={(cellId, patchedCode) => {
            updateCellCode(cellId, patchedCode);
            executeCell(cellId);
            toast.success("Applied doctor remediation & re-executed cell!");
          }}
        />
      )}
    </>
  );
}
