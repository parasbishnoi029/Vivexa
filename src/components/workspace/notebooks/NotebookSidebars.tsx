import React from "react";
import {
  Terminal,
  Plus,
  Trash2,
  Sparkles,
  RefreshCw,
  Cpu,
  FileCode,
  Check,
  AlignLeft,
  History,
  Edit2,
  CopyPlus,
  ArrowRight,
  Shield,
  Lock,
  Activity,
  Variable,
  Package,
  ChevronRight,
  Keyboard,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pyodideSandbox } from "@/lib/pyodideSandbox";
import type { Notebook, Cell, VariableInfo } from "@/stores/workspaceStore";
import { STARTER_TEMPLATES } from "./notebookConstants";

export interface NotebookSnapshot {
  id: string;
  name: string;
  timestamp: string;
  data: Notebook[];
}

interface LeftSidebarProps {
  notebooks: Notebook[];
  activeNbId: string;
  activeNb: Notebook;
  renamingNbId: string | null;
  renameTitle: string;
  localDatasets: any[];
  selectedDatasetId: string;
  selectedDataset: any;
  kernelStatus: string;
  isSandboxResetting: boolean;
  snapshots: NotebookSnapshot[];
  snapshotName: string;
  setActiveNbId: (id: string) => void;
  setNewNotebookModal: (open: boolean) => void;
  setRenamingNbId: (id: string | null) => void;
  setRenameTitle: (val: string) => void;
  handleRenameNotebook: (nbId: string) => void;
  handleDuplicateNotebook: (nbId: string) => void;
  handleDeleteNotebook: (nbId: string) => void;
  handleCreateNotebook: (templateCells?: Cell[], title?: string) => void;
  handleDatasetChange: (datasetId: string) => void;
  setShowSandboxPolicyModal: (open: boolean) => void;
  setIsSandboxResetting: (val: boolean) => void;
  setSnapshotName: (val: string) => void;
  createSnapshot: () => void;
  restoreSnapshot: (snap: NotebookSnapshot) => void;
}

export function NotebookLeftSidebar({
  notebooks,
  activeNbId,
  activeNb,
  renamingNbId,
  renameTitle,
  localDatasets,
  selectedDatasetId,
  selectedDataset,
  kernelStatus,
  isSandboxResetting,
  snapshots,
  snapshotName,
  setActiveNbId,
  setNewNotebookModal,
  setRenamingNbId,
  setRenameTitle,
  handleRenameNotebook,
  handleDuplicateNotebook,
  handleDeleteNotebook,
  handleCreateNotebook,
  handleDatasetChange,
  setShowSandboxPolicyModal,
  setIsSandboxResetting,
  setSnapshotName,
  createSnapshot,
  restoreSnapshot,
}: LeftSidebarProps) {
  return (
    <div className="w-full lg:w-64 shrink-0 space-y-6">
      {/* WORKSPACE NOTEBOOKS MANAGER */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <FileCode className="h-4 w-4 text-zinc-200" /> Workspace Notebooks
            </CardTitle>
            <CardDescription className="text-xs">{notebooks.length} active notebook files</CardDescription>
          </div>
          <Button
            onClick={() => setNewNotebookModal(true)}
            size="sm"
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 h-7 text-xs px-2.5 rounded-lg"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-2 space-y-1 max-h-52 overflow-y-auto custom-scrollbar">
          {notebooks.map((nb) => {
            const isActive = nb.id === activeNbId;
            const isRenaming = renamingNbId === nb.id;
            return (
              <div
                key={nb.id}
                onClick={() => setActiveNbId(nb.id)}
                className={`group p-2 rounded-xl text-xs flex items-center justify-between cursor-pointer transition-all ${
                  isActive
                    ? "bg-zinc-900 text-zinc-200 border border-zinc-700 font-semibold"
                    : "text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800/60 border border-transparent"
                }`}
              >
                {isRenaming ? (
                  <div className="flex items-center gap-1 w-full" onClick={(e) => e.stopPropagation()}>
                    <Input
                      value={renameTitle}
                      onChange={(e) => setRenameTitle(e.target.value)}
                      className="h-6 text-xs bg-[#09090b] border-zinc-700 rounded p-1"
                      autoFocus
                    />
                    <Button onClick={() => handleRenameNotebook(nb.id)} size="icon" className="h-6 w-6 bg-emerald-600">
                      <Check className="h-3 w-3" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2 truncate">
                      <Terminal className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-zinc-200" : "text-zinc-500"}`} />
                      <span className="truncate">{nb.name}</span>
                    </div>
                    <div
                      className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => {
                          setRenamingNbId(nb.id);
                          setRenameTitle(nb.name);
                        }}
                        className="text-zinc-400 hover:text-zinc-200 p-0.5"
                        title="Rename"
                      >
                        <Edit2 className="h-3 w-3" />
                      </button>
                      <button
                        onClick={() => handleDuplicateNotebook(nb.id)}
                        className="text-zinc-400 hover:text-emerald-400 p-0.5"
                        title="Duplicate"
                      >
                        <CopyPlus className="h-3 w-3" />
                      </button>
                      {notebooks.length > 1 && (
                        <button
                          onClick={() => handleDeleteNotebook(nb.id)}
                          className="text-zinc-400 hover:text-rose-400 p-0.5"
                          title="Delete"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* STARTER WORKFLOW TEMPLATES */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400" /> Starter Workflows
          </CardTitle>
          <CardDescription className="text-xs">1-click data science templates</CardDescription>
        </CardHeader>
        <CardContent className="p-3 space-y-2">
          {STARTER_TEMPLATES.map((tmpl) => (
            <button
              key={tmpl.id}
              onClick={() => handleCreateNotebook(tmpl.cells, tmpl.name.replace(/[^a-zA-Z0-9 ]/g, ""))}
              className="w-full text-left p-2.5 rounded-xl bg-[#09090b]/70 border border-zinc-800 hover:border-amber-500/40 hover:bg-[#111114] transition-all space-y-1 group"
            >
              <div className="text-xs font-bold text-zinc-200 group-hover:text-amber-300 flex items-center justify-between">
                <span>{tmpl.name}</span>
                <ArrowRight className="h-3 w-3 text-zinc-500 group-hover:text-amber-400 transition-transform group-hover:translate-x-0.5" />
              </div>
              <p className="text-[10px] text-zinc-400 line-clamp-2 leading-relaxed">{tmpl.desc}</p>
            </button>
          ))}
        </CardContent>
      </Card>

      {/* NOTEBOOK OUTLINE */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <AlignLeft className="h-4 w-4 text-emerald-400" /> Section Outline
          </CardTitle>
          <CardDescription className="text-xs">Jump to cell anchors</CardDescription>
        </CardHeader>
        <CardContent className="p-3 max-h-56 overflow-y-auto space-y-1.5 custom-scrollbar">
          {activeNb.cells.length === 0 ? (
            <p className="text-xs text-zinc-500 italic">No cells inside this notebook.</p>
          ) : (
            activeNb.cells.map((cell, idx) => {
              const label =
                cell.type === "markdown"
                  ? cell.code.split("\n")[0].replace(/[#*]/g, "").trim().substring(0, 22) || "Markdown commentary"
                  : cell.code.substring(0, 24).replace(/\n/g, " ") + "...";
              return (
                <button
                  key={cell.id}
                  onClick={() => {
                    const el = document.getElementById(cell.id);
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  className="w-full text-left p-1.5 rounded text-xs text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 flex items-center gap-1.5 transition-colors truncate"
                >
                  <span className="text-[10px] text-zinc-500 font-mono">[{idx + 1}]</span>
                  <span
                    className={`px-1 py-0.5 rounded text-[8px] uppercase font-bold font-mono ${
                      cell.type === "python"
                        ? "bg-blue-500/10 text-blue-400"
                        : cell.type === "sql"
                          ? "bg-amber-500/10 text-amber-400"
                          : "bg-emerald-500/10 text-emerald-400"
                    }`}
                  >
                    {cell.type}
                  </span>
                  <span className="truncate">{label}</span>
                </button>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* KERNEL & STORAGE CONTEXT PANEL */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800 bg-[#111114]">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Cpu className="h-4 w-4 text-zinc-200" /> Kernel & Dataset Context
          </CardTitle>
          <CardDescription className="text-[10px] uppercase tracking-wider text-emerald-500 font-bold mt-1">
            Status: {kernelStatus}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400">
              Attached Dataset Volume
            </label>
            <select
              className="w-full text-xs rounded-xl bg-[#09090b] border border-zinc-800 p-2 text-zinc-200 focus:outline-none focus:border-zinc-700 font-mono"
              value={selectedDatasetId}
              onChange={(e) => handleDatasetChange(e.target.value)}
            >
              <option value="">-- No Attached Volume --</option>
              {localDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {selectedDataset && (
            <div className="p-2.5 rounded-xl bg-zinc-800/80 border border-zinc-700 text-[10px] space-y-1.5 font-mono text-zinc-300">
              <div className="flex justify-between">
                <span className="text-zinc-500">Vol Type:</span>
                <span className="text-zinc-200 font-bold uppercase">{selectedDataset.type || "table"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Shape:</span>
                <span>
                  {selectedDataset.rows || "N/A"} rows × {selectedDataset.cols || "N/A"} cols
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ISOLATED PYODIDE WASM SANDBOX SECURITY CARD */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800 bg-[#111114]">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-400" /> Pyodide WASM Sandbox
            </CardTitle>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px] font-mono font-bold">
              Zero-Trust
            </span>
          </div>
          <CardDescription className="text-[10px] text-zinc-400 mt-1">
            Client-side isolated worker runtime with restricted system privileges.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 space-y-3">
          <div className="space-y-2 font-mono text-[10px]">
            <div className="flex justify-between items-center p-2 rounded-lg bg-[#09090b]/80 border border-zinc-800">
              <span className="text-zinc-500 flex items-center gap-1.5">
                <Lock className="h-3 w-3 text-amber-400" /> Syscall Guard
              </span>
              <span className="text-emerald-400 font-bold">ACTIVE</span>
            </div>

            <div className="flex justify-between items-center p-2 rounded-lg bg-[#09090b]/80 border border-zinc-800">
              <span className="text-zinc-500 flex items-center gap-1.5">
                <Cpu className="h-3 w-3 text-zinc-200" /> WASM Limits
              </span>
              <span className="text-zinc-200 font-bold">512 MB / 15s</span>
            </div>

            <div className="flex justify-between items-center p-2 rounded-lg bg-[#09090b]/80 border border-zinc-800">
              <span className="text-zinc-500 flex items-center gap-1.5">
                <Activity className="h-3 w-3 text-blue-400" /> Scientific Stack
              </span>
              <span className="text-zinc-300 font-bold">pandas, numpy, scipy</span>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSandboxPolicyModal(true)}
              className="w-full text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50"
            >
              <Shield className="h-3.5 w-3.5 mr-1.5 text-emerald-400" /> Policy Rules
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={isSandboxResetting}
              onClick={async () => {
                setIsSandboxResetting(true);
                await pyodideSandbox.resetSandbox();
                setIsSandboxResetting(false);
                toast.success("Reset Pyodide WASM memory and isolated session.");
              }}
              className="text-xs bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-amber-300 shrink-0"
              title="Reset Sandbox Session"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSandboxResetting ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* VERSIONING SNAPSHOTS */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <History className="h-4 w-4 text-emerald-400" /> Version Backups
          </CardTitle>
          <CardDescription className="text-xs">Rollback notebook states</CardDescription>
        </CardHeader>
        <CardContent className="p-4 space-y-3">
          <div className="flex gap-1.5">
            <Input
              placeholder="Backup name..."
              value={snapshotName}
              onChange={(e) => setSnapshotName(e.target.value)}
              className="h-8 text-xs bg-[#09090b] border-zinc-800 rounded-xl"
            />
            <Button onClick={createSnapshot} size="sm" className="bg-emerald-600 hover:bg-emerald-500 h-8 text-xs rounded-xl">
              Save
            </Button>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto custom-scrollbar pt-1.5">
            {snapshots.length === 0 ? (
              <p className="text-[10px] text-zinc-500 italic">No custom versions saved.</p>
            ) : (
              snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="p-2 rounded bg-[#09090b] border border-zinc-800 flex items-center justify-between gap-1"
                >
                  <div className="truncate">
                    <div className="text-[10px] font-bold text-zinc-200 truncate">{snap.name}</div>
                    <div className="text-[9px] text-zinc-500">{snap.timestamp}</div>
                  </div>
                  <Button
                    onClick={() => restoreSnapshot(snap)}
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[10px] text-emerald-400 p-1"
                  >
                    Restore
                  </Button>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

interface RightSidebarProps {
  showVariableExplorer: boolean;
  setShowVariableExplorer: (val: boolean) => void;
  kernelVariables: Record<string, VariableInfo>;
  showPackageManager: boolean;
  setShowPackageManager: (val: boolean) => void;
  customPackageName: string;
  setCustomPackageName: (val: string) => void;
  installingPackage: boolean;
  handlePackageInstall: () => void;
  setShowKeyboardShortcuts: (val: boolean) => void;
}

export function NotebookRightSidebar({
  showVariableExplorer,
  setShowVariableExplorer,
  kernelVariables,
  showPackageManager,
  setShowPackageManager,
  customPackageName,
  setCustomPackageName,
  installingPackage,
  handlePackageInstall,
  setShowKeyboardShortcuts,
}: RightSidebarProps) {
  return (
    <div className="w-full lg:w-64 shrink-0 space-y-6">
      {/* VARIABLE EXPLORER */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Variable className="h-4 w-4 text-amber-400" /> Active Variables
            </CardTitle>
            <CardDescription className="text-xs">Kernel memory inspector</CardDescription>
          </div>
          <Button
            onClick={() => setShowVariableExplorer(!showVariableExplorer)}
            variant="ghost"
            size="icon"
            className="h-6 w-6 p-0 rounded-lg"
          >
            <RefreshCw className="h-3 w-3 text-zinc-400 hover:text-zinc-50" />
          </Button>
        </CardHeader>

        {showVariableExplorer && (
          <CardContent className="p-3 max-h-72 overflow-y-auto space-y-2 custom-scrollbar">
            {Object.keys(kernelVariables).length === 0 ? (
              <p className="text-xs text-zinc-500 italic p-1.5">No variables declared in current session.</p>
            ) : (
              Object.entries(kernelVariables).map(([name, info]) => (
                <div
                  key={name}
                  className="p-2.5 bg-[#09090b]/60 rounded-xl border border-zinc-800/80 font-mono text-[10px] space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-300">{name}</span>
                    <span className="text-[9px] text-zinc-500 uppercase font-sans font-semibold">{info.type}</span>
                  </div>
                  <div className="text-zinc-400 text-[10px] select-text break-words leading-relaxed">{info.summary}</div>
                </div>
              ))
            )}
          </CardContent>
        )}
      </Card>

      {/* PACKAGE MANAGER */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardHeader className="p-4 border-b border-zinc-800 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Package className="h-4 w-4 text-emerald-400" /> Package Manager
            </CardTitle>
            <CardDescription className="text-xs">Pip compiler setup</CardDescription>
          </div>
          <Button
            onClick={() => setShowPackageManager(!showPackageManager)}
            variant="ghost"
            size="icon"
            className="h-6 w-6"
          >
            <ChevronRight
              className={`h-4 w-4 text-zinc-400 transition-transform ${showPackageManager ? "rotate-90" : ""}`}
            />
          </Button>
        </CardHeader>

        {showPackageManager && (
          <CardContent className="p-4 space-y-4">
            <div className="space-y-2">
              <Input
                placeholder="Install package (e.g. polars)"
                value={customPackageName}
                onChange={(e) => setCustomPackageName(e.target.value)}
                disabled={installingPackage}
                className="h-8 text-xs bg-[#09090b] border-zinc-800 rounded-xl"
              />
              <Button
                onClick={handlePackageInstall}
                disabled={installingPackage}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-8 rounded-xl"
              >
                {installingPackage ? (
                  <>
                    <RefreshCw className="h-3 w-3 animate-spin mr-1.5" /> Compiling...
                  </>
                ) : (
                  "Install Pip Package"
                )}
              </Button>
            </div>

            <div className="text-[9px] text-zinc-400 space-y-1.5 leading-relaxed bg-[#09090b]/40 p-2.5 rounded-xl border border-zinc-800">
              <div className="font-semibold text-zinc-300">Installed Modules:</div>
              <div className="flex flex-wrap gap-1">
                {["pandas", "numpy", "matplotlib", "seaborn", "scikit-learn", "scipy", "statsmodels", "xgboost", "duckdb"].map(
                  (p) => (
                    <span
                      key={p}
                      className="px-1.5 py-0.5 rounded bg-[#09090b] border border-zinc-800 font-mono text-[9px] text-zinc-400"
                    >
                      {p}
                    </span>
                  )
                )}
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* CHEATSHEET SHORTCUTS CARD */}
      <Card className="bg-[#111114] border-zinc-800 backdrop-blur-xl">
        <CardContent className="p-4 text-[10px] space-y-2 text-zinc-400">
          <div className="flex items-center justify-between">
            <div className="font-bold text-zinc-300 flex items-center gap-1">
              <Keyboard className="h-3.5 w-3.5 text-amber-400" /> Jupyter Shortcuts
            </div>
            <button
              onClick={() => setShowKeyboardShortcuts(true)}
              className="text-[9px] font-mono text-amber-400 hover:text-amber-300 underline"
            >
              View all (H)
            </button>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Run &amp; Advance:</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">Shift + Enter</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Run in Place:</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">Ctrl + Enter</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Insert Cell Above:</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">A / Ctrl+M A</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Insert Cell Below:</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">B / Ctrl+M B</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Delete Active Cell:</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">D D / Ctrl+M D</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Convert Type:</span>
            <span className="font-mono text-zinc-200">Y (Code) / M (Text)</span>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Mode Switch:</span>
            <span className="font-mono text-zinc-200">Esc (Cmd) / Enter (Edit)</span>
          </div>
          <div className="flex justify-between pt-0.5">
            <span>Exposed variables:</span>
            <span className="font-mono text-[9px] text-amber-400">df, schema, summary</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
