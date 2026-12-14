import React, { useState, useEffect } from "react";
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
  PanelLeft,
  PanelRight,
  Pencil,
  GitBranch,
  SlidersHorizontal,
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
  datasetColumnCount?: number;
  showLeftSidebar: boolean;
  setShowLeftSidebar: (val: boolean | ((prev: boolean) => boolean)) => void;
  showRightSidebar: boolean;
  setShowRightSidebar: (val: boolean | ((prev: boolean) => boolean)) => void;
  showParametersBar: boolean;
  setShowParametersBar: (val: boolean | ((prev: boolean) => boolean)) => void;
  parameterCount: number;
  onRenameActiveNotebook: (newName: string) => void;
  isPresentationMode: boolean;
  setIsPresentationMode: (val: boolean) => void;
  setShowSnippetsDrawer: (val: boolean) => void;
  setShowVariableInspectorModal: (val: boolean) => void;
  setShowReactiveDAGModal: (val: boolean) => void;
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
  handleExport: (format: "ipynb" | "py" | "sql" | "md" | "html") => void;
}

export const NotebookToolbar: React.FC<NotebookToolbarProps> = ({
  activeNb,
  kernelStatus,
  pyodideStatus = "ready",
  selectedDatasetName,
  datasetRowCount = 0,
  datasetColumnCount = 0,
  showLeftSidebar,
  setShowLeftSidebar,
  showRightSidebar,
  setShowRightSidebar,
  showParametersBar,
  setShowParametersBar,
  parameterCount,
  onRenameActiveNotebook,
  setIsPresentationMode,
  setShowSnippetsDrawer,
  setShowVariableInspectorModal,
  setShowReactiveDAGModal,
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

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(activeNb.name);

  useEffect(() => {
    setDraftTitle(activeNb.name);
    setEditingTitle(false);
  }, [activeNb.id, activeNb.name]);

  const commitTitle = () => {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== activeNb.name) {
      onRenameActiveNotebook(trimmed);
    }
    setEditingTitle(false);
  };

  const kernelLabel =
    kernelStatus === "Busy"
      ? "Running"
      : kernelStatus === "Restarting"
        ? "Restarting"
        : pyodideStatus === "loading"
          ? "Loading Python"
          : pyodideStatus === "error"
            ? "Python Offline"
            : "Kernel Ready";

  const kernelColorClass =
    kernelStatus === "Busy" || kernelStatus === "Restarting"
      ? "text-amber-300"
      : pyodideStatus === "loading"
        ? "text-blue-300"
        : pyodideStatus === "error"
          ? "text-rose-400"
          : "text-emerald-400";

  return (
    <div className="space-y-2.5">
      {/* Studio Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 bg-[#111114] px-4 py-3.5 rounded-xl border border-zinc-800/90">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Terminal className="h-4.5 w-4.5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              {editingTitle ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={commitTitle}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitTitle();
                      if (e.key === "Escape") {
                        setDraftTitle(activeNb.name);
                        setEditingTitle(false);
                      }
                    }}
                    className="h-7 text-sm font-semibold bg-[#09090b] border-zinc-700 px-2 w-56"
                    autoFocus
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  className="group/title flex items-center gap-1.5 text-left min-w-0"
                  title="Click to rename notebook"
                >
                  <h1 className="text-base font-semibold tracking-tight text-zinc-50 truncate">
                    {activeNb.name}
                  </h1>
                  <Pencil className="h-3 w-3 text-zinc-500 opacity-0 group-hover/title:opacity-100 transition-opacity shrink-0" />
                </button>
              )}
            </div>

            {/* Quiet unboxed metadata strip */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400 mt-0.5 tabular-nums">
              <span className={`font-medium ${kernelColorClass}`}>{kernelLabel}</span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="truncate max-w-[220px] text-zinc-200 font-medium">
                {selectedDatasetName || "No dataset attached"}
              </span>
              {datasetRowCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {datasetRowCount.toLocaleString()} rows × {datasetColumnCount} cols
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Primary Actions */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 mr-0.5">
            <Button
              onClick={() => setShowLeftSidebar((prev) => !prev)}
              variant="outline"
              size="sm"
              className={`h-8 px-2 text-xs rounded-lg border whitespace-nowrap shrink-0 ${
                showLeftSidebar
                  ? "bg-zinc-800/80 border-zinc-700 text-zinc-100"
                  : "bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-zinc-100"
              }`}
              title={showLeftSidebar ? "Hide Explorer panel" : "Show Explorer panel"}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              onClick={() => setShowRightSidebar((prev) => !prev)}
              variant="outline"
              size="sm"
              className={`h-8 px-2 text-xs rounded-lg border whitespace-nowrap shrink-0 ${
                showRightSidebar
                  ? "bg-zinc-800/80 border-zinc-700 text-zinc-100"
                  : "bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-zinc-100"
              }`}
              title={showRightSidebar ? "Hide Inspector panel" : "Show Inspector panel"}
            >
              <PanelRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <CollaborativeToolbar roomTitle={activeNb.name} />

          <Button
            onClick={() => setShowParametersBar((prev) => !prev)}
            variant="outline"
            className={`font-medium text-xs h-8 px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 border ${
              showParametersBar || parameterCount > 0
                ? "bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20"
                : "bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 hover:text-zinc-100"
            }`}
            title="Notebook Parameters for SQL {{param}} & Python params"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Params</span>
            {parameterCount > 0 && (
              <span className="font-mono text-[10px] tabular-nums">({parameterCount})</span>
            )}
          </Button>

          <Button
            onClick={() => setShowReactiveDAGModal(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 hover:text-zinc-100 font-medium text-xs h-8 px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Reactive Cell Lineage & Dependency DAG"
          >
            <GitBranch className="h-3.5 w-3.5 text-emerald-400" /> Lineage
          </Button>

          <Button
            onClick={() => setShowSnippetsDrawer(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 hover:text-zinc-100 font-medium text-xs h-8 px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Code Recipes"
          >
            <BookOpen className="h-3.5 w-3.5 text-amber-400" /> Recipes
          </Button>

          <Button
            onClick={() => setShowVariableInspectorModal(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 hover:text-zinc-100 font-medium text-xs h-8 px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Inspect Variables"
          >
            <Variable className="h-3.5 w-3.5 text-blue-400" /> Variables
          </Button>

          <Button
            onClick={() => setIsPresentationMode(true)}
            variant="outline"
            className="bg-[#09090b] hover:bg-zinc-800/80 border-zinc-800 text-zinc-300 hover:text-zinc-100 font-medium text-xs h-8 px-2.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Presentation View"
          >
            <Presentation className="h-3.5 w-3.5" /> Present
          </Button>

          <Button
            onClick={() => setCopilotOpen(true)}
            variant="outline"
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 border-zinc-200 font-semibold text-xs h-8 px-3 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Bot className="h-3.5 w-3.5" />
            Copilot
            {errorCount > 0 && (
              <span className="ml-0.5 text-[11px] text-rose-600 font-mono font-bold tabular-nums">
                ({errorCount})
              </span>
            )}
          </Button>

          <Button
            onClick={runAllCells}
            className="bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs h-8 px-3 rounded-lg whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5 mr-1.5 fill-current" /> Run All
          </Button>

          <Button
            onClick={restartKernel}
            variant="outline"
            className="bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 text-xs h-8 px-2.5 rounded-lg whitespace-nowrap shrink-0"
            title="Restart Kernel"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1" /> Restart
          </Button>

          <Button
            onClick={clearAllOutputs}
            variant="ghost"
            className="text-zinc-400 hover:text-zinc-100 text-xs h-8 px-2 rounded-lg whitespace-nowrap shrink-0"
          >
            Clear
          </Button>

          <Button
            onClick={() => navigate("/workspace")}
            variant="ghost"
            className="text-zinc-400 hover:text-zinc-100 text-xs h-8 px-2 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0"
            title="Back to Workspace"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Utility Strip: Filter, Mode, History, Save & Export */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#111114] px-3 py-2 rounded-xl border border-zinc-800/90">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
          <Input
            placeholder="Filter cells..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-7 pl-8 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {ctrlMChordActive ? (
            <span className="px-2 py-1 text-[11px] font-mono font-medium text-amber-300">
              Ctrl+M chord active
            </span>
          ) : notebookMode === "command" ? (
            <button
              onClick={() => {
                if (activeFocusedCellId) focusCellInDOM(activeFocusedCellId, true);
              }}
              className="px-2 py-1 rounded-md text-[11px] font-mono bg-[#09090b] hover:bg-zinc-800 text-zinc-300 border border-zinc-800 transition-colors whitespace-nowrap"
              title="Press Enter to edit the focused cell"
            >
              CMD <span className="text-zinc-500 hidden xl:inline">[Enter]</span>
            </button>
          ) : (
            <button
              onClick={() => setNotebookMode("command")}
              className="px-2 py-1 rounded-md text-[11px] font-mono bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition-colors whitespace-nowrap"
              title="Press Esc to exit to Command Mode"
            >
              EDIT <span className="text-zinc-400 hidden xl:inline">[Esc]</span>
            </button>
          )}

          <Button
            onClick={() => setShowKeyboardShortcuts(true)}
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs rounded-md flex items-center gap-1 text-zinc-400 hover:text-zinc-100"
            title="Keyboard Shortcuts (H / ?)"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Shortcuts</span>
          </Button>

          <Button
            onClick={() => setShowFindReplace(!showFindReplace)}
            variant="ghost"
            size="sm"
            className={`h-7 px-2 text-xs rounded-md flex items-center gap-1 ${
              showFindReplace
                ? "bg-zinc-100 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Replace className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Find</span>
          </Button>

          <div className="h-4 w-[1px] bg-zinc-800 mx-0.5" />

          <Button onClick={handleUndo} variant="ghost" size="icon" className="h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-50" title="Undo">
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={handleRedo} variant="ghost" size="icon" className="h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-50" title="Redo">
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={handleAutoSave} variant="ghost" size="icon" className="h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-50" title="Save (Ctrl+S)">
            <Save className="h-3.5 w-3.5" />
          </Button>

          {/* Quiet Save Indicator */}
          <div className="flex items-center gap-1 px-1.5 text-[11px] font-mono text-zinc-400 tabular-nums">
            {isAutosaving ? (
              <>
                <Loader2 className="h-3 w-3 text-amber-400 animate-spin" />
                <span className="text-amber-300">Saving</span>
              </>
            ) : (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-zinc-400">
                  {lastAutosavedAt
                    ? lastAutosavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                    : "Saved"}
                </span>
              </>
            )}
          </div>

          <div className="h-4 w-[1px] bg-zinc-800 mx-0.5" />

          {/* Export */}
          <div className="flex items-center border border-zinc-800 rounded-lg p-0.5 bg-[#09090b]">
            <span className="text-[10px] text-zinc-500 px-1.5 font-mono hidden sm:inline">Export</span>
            {(["ipynb", "py", "sql", "md", "html"] as const).map((fmt) => (
              <button
                key={fmt}
                onClick={() => handleExport(fmt)}
                className="px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-medium font-mono"
              >
                .{fmt}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
