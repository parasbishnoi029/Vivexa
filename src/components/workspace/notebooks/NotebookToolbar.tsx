import React from "react";
import { useNavigate } from "react-router-dom";
import {
  Terminal,
  Play,
  RefreshCw,
  Variable,
  HelpCircle,
  Save,
  Search,
  Undo2,
  Redo2,
  BookOpen,
  Bot,
  ArrowLeft,
  Presentation,
  Replace,
  Check,
  Loader2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CollaborativeToolbar } from "@/components/workspace/CollaborativeToolbar";
import { KernelStatus, Notebook } from "@/stores/workspaceStore";
import type { PyodideRuntimeStatus } from "@/lib/pyodideSandbox";

export interface NotebookToolbarProps {
  activeNb: Notebook;
  kernelStatus: KernelStatus;
  pyodideStatus?: PyodideRuntimeStatus;
  selectedDatasetName?: string;
  datasetRowCount?: number;
  isPresentationMode: boolean;
  setIsPresentationMode: (val: boolean) => void;
  setShowSnippetsDrawer: (val: boolean) => void;
  setShowVariableInspectorModal: (val: boolean) => void;
  setCopilotOpen: (val: boolean) => void;
  runAllCells: () => void;
  restartKernel: () => void;
  clearAllOutputs: () => void;
  setShowKeyboardShortcuts: (val: boolean) => void;
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  ctrlMChordActive: boolean;
  notebookMode: "command" | "edit";
  setNotebookMode: (mode: "command" | "edit") => void;
  activeFocusedCellId: string | null;
  focusCellInDOM: (cellId: string, editMode: boolean) => void;
  showFindReplace: boolean;
  setShowFindReplace: (val: boolean | ((prev: boolean) => boolean)) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleAutoSave: () => void;
  isAutosaving: boolean;
  lastAutosavedAt: Date | null;
  handleExport: (format: "ipynb" | "py" | "md" | "html") => void;
}

export const NotebookToolbar: React.FC<NotebookToolbarProps> = ({
  activeNb,
  kernelStatus,
  pyodideStatus = "ready",
  selectedDatasetName,
  datasetRowCount = 0,
  setIsPresentationMode,
  setShowSnippetsDrawer,
  setShowVariableInspectorModal,
  setCopilotOpen,
  runAllCells,
  restartKernel,
  clearAllOutputs,
  setShowKeyboardShortcuts,
  searchQuery,
  setSearchQuery,
  ctrlMChordActive,
  notebookMode,
  setNotebookMode,
  activeFocusedCellId,
  focusCellInDOM,
  showFindReplace,
  setShowFindReplace,
  handleUndo,
  handleRedo,
  handleAutoSave,
  isAutosaving,
  lastAutosavedAt,
  handleExport,
}) => {
  const navigate = useNavigate();
  const errorCount = activeNb.cells.filter((c) => c.output?.type === "error").length;

  return (
    <div className="space-y-3">
      {/* Studio Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#111114] p-4 rounded-2xl border border-zinc-800/80">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Terminal className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base font-bold tracking-tight text-zinc-50 truncate">{activeNb.name}</h1>
              <span
                className={`text-[10px] font-mono font-medium px-2 py-0.5 rounded-md border ${
                  kernelStatus === "Busy" || kernelStatus === "Restarting"
                    ? "text-amber-300 bg-amber-500/10 border-amber-500/25"
                    : pyodideStatus === "loading"
                      ? "text-blue-300 bg-blue-500/10 border-blue-500/25"
                      : pyodideStatus === "error"
                        ? "text-rose-300 bg-rose-500/10 border-rose-500/25"
                        : "text-emerald-300 bg-emerald-500/10 border-emerald-500/25"
                }`}
              >
                {kernelStatus === "Busy"
                  ? "Running..."
                  : kernelStatus === "Restarting"
                    ? "Restarting..."
                    : pyodideStatus === "loading"
                      ? "Loading Python..."
                      : pyodideStatus === "error"
                        ? "Python Offline"
                        : "Kernel Ready"}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5 truncate tabular-nums">
              Dataset:{" "}
              <span className="text-zinc-200 font-medium">
                {selectedDatasetName || "No dataset attached"}
              </span>
              {datasetRowCount > 0 && (
                <span className="text-zinc-500"> • {datasetRowCount.toLocaleString()} rows loaded</span>
              )}
            </p>
          </div>
        </div>

        {/* Primary Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <CollaborativeToolbar roomTitle={activeNb.name} />

          <Button
            onClick={() => setIsPresentationMode(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 font-medium text-xs h-8 px-2.5 rounded-xl flex items-center gap-1.5"
            title="Presentation View"
          >
            <Presentation className="h-3.5 w-3.5" /> Present
          </Button>

          <Button
            onClick={() => setShowSnippetsDrawer(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-amber-300 font-medium text-xs h-8 px-2.5 rounded-xl flex items-center gap-1.5"
            title="Code Recipes"
          >
            <BookOpen className="h-3.5 w-3.5" /> Recipes
          </Button>

          <Button
            onClick={() => setShowVariableInspectorModal(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-blue-300 font-medium text-xs h-8 px-2.5 rounded-xl flex items-center gap-1.5"
            title="Inspect Variables"
          >
            <Variable className="h-3.5 w-3.5" /> Variables
          </Button>

          <Button
            onClick={() => setCopilotOpen(true)}
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs h-8 px-3 rounded-xl flex items-center gap-1.5"
          >
            <Bot className="h-3.5 w-3.5" />
            AI Copilot
            {errorCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 text-[10px] bg-rose-600 text-white rounded font-mono tabular-nums">
                {errorCount}
              </span>
            )}
          </Button>

          <Button
            onClick={runAllCells}
            className="bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs h-8 px-3 rounded-xl"
          >
            <Play className="h-3.5 w-3.5 mr-1.5" /> Run All
          </Button>

          <Button
            onClick={restartKernel}
            variant="outline"
            className="bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 text-xs h-8 px-2.5 rounded-xl"
            title="Restart Kernel"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1" /> Restart
          </Button>

          <Button
            onClick={clearAllOutputs}
            variant="ghost"
            className="text-zinc-400 hover:text-zinc-100 text-xs h-8 px-2 rounded-xl"
          >
            Clear
          </Button>

          <Button
            onClick={() => navigate("/workspace")}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800 border-zinc-800 text-zinc-300 font-medium text-xs h-8 px-2.5 rounded-xl flex items-center gap-1"
            title="Back to Workspace"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Button>
        </div>
      </div>

      {/* Search, Mode, Autosave & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111114] px-3 py-2.5 rounded-xl border border-zinc-800/80">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <Input
            placeholder="Filter cells by code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 pl-9 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {ctrlMChordActive ? (
            <div className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/35 flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-amber-400" />
              <span>Ctrl+M Active</span>
            </div>
          ) : notebookMode === "command" ? (
            <button
              onClick={() => {
                if (activeFocusedCellId) focusCellInDOM(activeFocusedCellId, true);
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-[#09090b] hover:bg-zinc-800/80 text-zinc-300 border border-zinc-800 flex items-center gap-1.5 transition-colors"
              title="Press Enter to edit the focused cell"
            >
              <span>CMD</span>
              <span className="text-[10px] font-normal text-zinc-500 hidden xl:inline">[Enter]</span>
            </button>
          ) : (
            <button
              onClick={() => setNotebookMode("command")}
              className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5 transition-colors"
              title="Press Esc to exit to Command Mode"
            >
              <span>EDIT</span>
              <span className="text-[10px] font-normal text-zinc-400 hidden xl:inline">[Esc]</span>
            </button>
          )}

          <Button
            onClick={() => setShowKeyboardShortcuts(true)}
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs rounded-lg flex items-center gap-1.5 bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50"
            title="Keyboard Shortcuts (H / ?)"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Shortcuts</span>
          </Button>

          <Button
            onClick={() => setShowFindReplace(!showFindReplace)}
            variant="outline"
            size="sm"
            className={`h-8 px-2.5 text-xs rounded-lg flex items-center gap-1.5 ${
              showFindReplace
                ? "bg-zinc-100 text-zinc-950 border-zinc-200"
                : "bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50"
            }`}
          >
            <Replace className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Find</span>
          </Button>

          <div className="h-4 w-[1px] bg-zinc-800 mx-0.5" />

          <Button onClick={handleUndo} variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-zinc-400 hover:text-zinc-50" title="Undo">
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={handleRedo} variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-zinc-400 hover:text-zinc-50" title="Redo">
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={handleAutoSave} variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-zinc-400 hover:text-zinc-50" title="Save (Ctrl+S)">
            <Save className="h-3.5 w-3.5" />
          </Button>

          {/* Save Status */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#09090b] border border-zinc-800 text-[10px] font-mono tabular-nums">
            {isAutosaving ? (
              <>
                <Loader2 className="h-3 w-3 text-amber-400 animate-spin" />
                <span className="text-amber-300">Saving...</span>
              </>
            ) : (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-zinc-300">Saved</span>
                {lastAutosavedAt && (
                  <span className="text-zinc-500 hidden sm:inline">
                    {lastAutosavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Export */}
          <div className="flex items-center border border-zinc-800 rounded-lg p-0.5 bg-[#09090b]">
            <span className="text-[10px] text-zinc-500 px-1.5 font-mono">Export:</span>
            <button onClick={() => handleExport("ipynb")} className="px-1.5 py-1 text-[10px] text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-semibold">.ipynb</button>
            <button onClick={() => handleExport("py")} className="px-1.5 py-1 text-[10px] text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-semibold">.py</button>
            <button onClick={() => handleExport("md")} className="px-1.5 py-1 text-[10px] text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-semibold">.md</button>
            <button onClick={() => handleExport("html")} className="px-1.5 py-1 text-[10px] text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-semibold">.html</button>
          </div>
        </div>
      </div>
    </div>
  );
};
