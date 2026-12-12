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
  Database,
  Table2,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Notebook, Cell, VariableInfo, KernelStatus } from "@/stores/workspaceStore";
import type { PyodideRuntimeStatus } from "@/lib/pyodideSandbox";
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
  datasetRowCount: number;
  datasetSchema: { name: string; type: string }[];
  isLoadingDatasetRows: boolean;
  onInsertColumn: (colName: string) => void;
  kernelStatus: KernelStatus;
  pyodideStatus: PyodideRuntimeStatus;
  pyodideDetail: string;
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
  onRestartKernel: () => void;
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
  datasetRowCount,
  datasetSchema,
  isLoadingDatasetRows,
  onInsertColumn,
  kernelStatus,
  pyodideStatus,
  pyodideDetail,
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
  onRestartKernel,
  setSnapshotName,
  createSnapshot,
  restoreSnapshot,
}: LeftSidebarProps) {
  return (
    <div className="w-full lg:w-64 shrink-0 space-y-5">
      {/* WORKSPACE NOTEBOOKS */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
              <FileCode className="h-4 w-4 text-zinc-300" /> Notebooks
            </CardTitle>
            <CardDescription className="text-xs tabular-nums">{notebooks.length} saved</CardDescription>
          </div>
          <Button
            onClick={() => setNewNotebookModal(true)}
            size="sm"
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 h-7 text-xs px-2 rounded-lg"
            title="New Notebook"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-2 space-y-1 max-h-48 overflow-y-auto custom-scrollbar">
          {notebooks.map((nb) => {
            const isActive = nb.id === activeNbId;
            const isRenaming = renamingNbId === nb.id;
            return (
              <div
                key={nb.id}
                onClick={() => setActiveNbId(nb.id)}
                className={`group p-2 rounded-xl text-xs flex items-center justify-between cursor-pointer transition-colors ${
                  isActive
                    ? "bg-zinc-900 text-zinc-100 border border-zinc-700 font-semibold"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/50 border border-transparent"
                }`}
              >
                {isRenaming ? (
                  <div className="flex items-center gap-1 w-full" onClick={(e) => e.stopPropagation()}>
                    <Input
                      value={renameTitle}
                      onChange={(e) => setRenameTitle(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleRenameNotebook(nb.id)}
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
                      <Terminal className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-amber-400" : "text-zinc-500"}`} />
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
                        className="text-zinc-400 hover:text-zinc-100 p-0.5"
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

      {/* ATTACHED DATASET & CLICKABLE SCHEMA EXPLORER */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
            <Database className="h-4 w-4 text-amber-400" /> Dataset & Schema
          </CardTitle>
          <CardDescription className="text-[11px] text-zinc-400">
            Query as <code className="text-amber-300">dataset</code> (SQL) or <code className="text-blue-300">df</code> (Python)
          </CardDescription>
        </CardHeader>
        <CardContent className="p-3.5 space-y-3">
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400">
              Active Dataset
            </label>
            <select
              className="w-full text-xs rounded-xl bg-[#09090b] border border-zinc-800 p-2 text-zinc-200 focus:outline-none focus:border-zinc-600 font-mono"
              value={selectedDatasetId}
              onChange={(e) => handleDatasetChange(e.target.value)}
            >
              <option value="">-- No Dataset --</option>
              {localDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}{d.isSample ? " (Sample)" : ""}
                </option>
              ))}
            </select>
          </div>

          {isLoadingDatasetRows ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400 py-2 font-mono">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <span>Loading dataset rows...</span>
            </div>
          ) : selectedDataset ? (
            <div className="space-y-2.5">
              <div className="p-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-[10px] space-y-1 font-mono text-zinc-300 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Rows loaded:</span>
                  <span className="text-zinc-100 font-semibold">{datasetRowCount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Columns:</span>
                  <span className="text-zinc-100 font-semibold">{datasetSchema.length}</span>
                </div>
              </div>

              {datasetSchema.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-zinc-500">
                    <span className="uppercase tracking-wider font-semibold">Columns</span>
                    <span>Click to insert</span>
                  </div>
                  <div className="max-h-44 overflow-y-auto custom-scrollbar space-y-1 pr-0.5">
                    {datasetSchema.map((col) => (
                      <button
                        key={col.name}
                        onClick={() => onInsertColumn(col.name)}
                        className="w-full text-left px-2 py-1 rounded-lg bg-[#09090b] border border-zinc-800/80 hover:border-amber-500/40 hover:text-amber-300 text-[11px] font-mono flex items-center justify-between gap-2 transition-colors"
                        title={`Insert ${col.name} into active cell`}
                      >
                        <span className="truncate text-zinc-200">{col.name}</span>
                        <span
                          className={`text-[9px] px-1 py-0.2 rounded shrink-0 ${
                            col.type === "NUMBER"
                              ? "bg-blue-500/10 text-blue-300"
                              : col.type === "BOOL"
                                ? "bg-emerald-500/10 text-emerald-300"
                                : "bg-zinc-800 text-zinc-400"
                          }`}
                        >
                          {col.type}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Select a dataset above to explore columns.</p>
          )}
        </CardContent>
      </Card>

      {/* STARTER WORKFLOW TEMPLATES */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
            <Sparkles className="h-4 w-4 text-amber-400" /> Templates
          </CardTitle>
          <CardDescription className="text-xs">1-click starter notebooks</CardDescription>
        </CardHeader>
        <CardContent className="p-3 space-y-2">
          {STARTER_TEMPLATES.map((tmpl) => (
            <button
              key={tmpl.id}
              onClick={() => handleCreateNotebook(tmpl.cells, tmpl.name.replace(/[^a-zA-Z0-9 ]/g, "").trim())}
              className="w-full text-left p-2.5 rounded-xl bg-[#09090b] border border-zinc-800 hover:border-amber-500/40 transition-colors space-y-1 group"
            >
              <div className="text-xs font-semibold text-zinc-200 group-hover:text-amber-300 flex items-center justify-between gap-1">
                <span className="truncate">{tmpl.name}</span>
                <ArrowRight className="h-3 w-3 text-zinc-500 group-hover:text-amber-400 shrink-0" />
              </div>
              <p className="text-[10px] text-zinc-400 line-clamp-2 leading-relaxed">{tmpl.desc}</p>
            </button>
          ))}
        </CardContent>
      </Card>

      {/* SECTION OUTLINE */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
            <AlignLeft className="h-4 w-4 text-emerald-400" /> Outline
          </CardTitle>
        </CardHeader>
        <CardContent className="p-2.5 max-h-48 overflow-y-auto space-y-1 custom-scrollbar">
          {activeNb.cells.length === 0 ? (
            <p className="text-xs text-zinc-500 italic p-1">No cells yet.</p>
          ) : (
            activeNb.cells.map((cell, idx) => {
              const label =
                cell.type === "markdown"
                  ? cell.code.split("\n")[0].replace(/[#*]/g, "").trim().substring(0, 22) || "Markdown"
                  : cell.code.split("\n")[0].substring(0, 24) || "(empty)";
              return (
                <button
                  key={cell.id}
                  onClick={() => {
                    const el = document.getElementById(cell.id);
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 flex items-center gap-1.5 transition-colors truncate"
                >
                  <span className="text-[10px] text-zinc-500 font-mono tabular-nums">[{idx + 1}]</span>
                  <span
                    className={`px-1 py-0.5 rounded text-[8px] uppercase font-bold font-mono shrink-0 ${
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

      {/* RUNTIME & SANDBOX PANEL */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
              <Shield className="h-4 w-4 text-emerald-400" /> Runtime Sandbox
            </CardTitle>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px] font-mono">
              {pyodideStatus === "ready" ? "READY" : pyodideStatus === "loading" ? "LOADING" : "CHECK"}
            </span>
          </div>
          <CardDescription className="text-[10px] text-zinc-400 mt-1">{pyodideDetail}</CardDescription>
        </CardHeader>
        <CardContent className="p-3.5 space-y-2.5">
          <div className="space-y-1.5 font-mono text-[10px]">
            <div className="flex justify-between items-center p-2 rounded-lg bg-[#09090b] border border-zinc-800">
              <span className="text-zinc-500 flex items-center gap-1.5">
                <Lock className="h-3 w-3 text-amber-400" /> Isolation
              </span>
              <span className="text-emerald-400 font-semibold">Browser WASM</span>
            </div>
            <div className="flex justify-between items-center p-2 rounded-lg bg-[#09090b] border border-zinc-800">
              <span className="text-zinc-500 flex items-center gap-1.5">
                <Cpu className="h-3 w-3 text-zinc-300" /> Kernel
              </span>
              <span className="text-zinc-200 font-semibold">{kernelStatus}</span>
            </div>
            <div className="flex justify-between items-center p-2 rounded-lg bg-[#09090b] border border-zinc-800">
              <span className="text-zinc-500 flex items-center gap-1.5">
                <Activity className="h-3 w-3 text-blue-400" /> SQL Engine
              </span>
              <span className="text-zinc-200 font-semibold">DuckDB-WASM</span>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSandboxPolicyModal(true)}
              className="w-full text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50"
            >
              <Shield className="h-3.5 w-3.5 mr-1.5 text-emerald-400" /> Policy
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={isSandboxResetting}
              onClick={onRestartKernel}
              className="text-xs bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-amber-300 shrink-0"
              title="Restart Kernel & Reset Memory"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSandboxResetting ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* VERSION SNAPSHOTS */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800">
          <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
            <History className="h-4 w-4 text-emerald-400" /> Snapshots
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3.5 space-y-2.5">
          <div className="flex gap-1.5">
            <Input
              placeholder="Snapshot name..."
              value={snapshotName}
              onChange={(e) => setSnapshotName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createSnapshot()}
              className="h-8 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
            />
            <Button onClick={createSnapshot} size="sm" className="bg-emerald-600 hover:bg-emerald-500 h-8 text-xs rounded-lg">
              Save
            </Button>
          </div>
          <div className="space-y-1.5 max-h-32 overflow-y-auto custom-scrollbar">
            {snapshots.length === 0 ? (
              <p className="text-[10px] text-zinc-500 italic">No snapshots saved.</p>
            ) : (
              snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="p-2 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center justify-between gap-1"
                >
                  <div className="truncate">
                    <div className="text-[10px] font-semibold text-zinc-200 truncate">{snap.name}</div>
                    <div className="text-[9px] text-zinc-500">{snap.timestamp}</div>
                  </div>
                  <Button
                    onClick={() => restoreSnapshot(snap)}
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[10px] text-emerald-400 px-1.5"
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
  lastSqlMeta: { rowCount: number; columns: string[] } | null;
  showPackageManager: boolean;
  setShowPackageManager: (val: boolean) => void;
  customPackageName: string;
  setCustomPackageName: (val: string) => void;
  installingPackage: boolean;
  installedPackages: string[];
  handlePackageInstall: () => void;
  setShowKeyboardShortcuts: (val: boolean) => void;
}

const RECOMMENDED_PYODIDE_PACKAGES = ["scikit-learn", "statsmodels", "sympy", "networkx"];

export function NotebookRightSidebar({
  showVariableExplorer,
  setShowVariableExplorer,
  kernelVariables,
  lastSqlMeta,
  showPackageManager,
  setShowPackageManager,
  customPackageName,
  setCustomPackageName,
  installingPackage,
  installedPackages,
  handlePackageInstall,
  setShowKeyboardShortcuts,
}: RightSidebarProps) {
  return (
    <div className="w-full lg:w-64 shrink-0 space-y-5">
      {/* SQL -> PYTHON HANDOFF INDICATOR */}
      {lastSqlMeta && (
        <Card className="bg-[#111114] border-amber-500/30">
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <Table2 className="h-3.5 w-3.5" /> SQL → Python Ready
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed tabular-nums">
              Latest SQL query ({lastSqlMeta.rowCount.toLocaleString()} × {lastSqlMeta.columns.length}) is available in
              Python cells as <code className="text-amber-300 font-mono">sql_df</code>.
            </p>
          </CardContent>
        </Card>
      )}

      {/* VARIABLE EXPLORER */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
              <Variable className="h-4 w-4 text-amber-400" /> Variables
            </CardTitle>
            <CardDescription className="text-xs">Live kernel memory</CardDescription>
          </div>
          <Button
            onClick={() => setShowVariableExplorer(!showVariableExplorer)}
            variant="ghost"
            size="icon"
            className="h-6 w-6 p-0 rounded-lg"
          >
            <ChevronRight
              className={`h-4 w-4 text-zinc-400 transition-transform ${showVariableExplorer ? "rotate-90" : ""}`}
            />
          </Button>
        </CardHeader>

        {showVariableExplorer && (
          <CardContent className="p-3 max-h-72 overflow-y-auto space-y-2 custom-scrollbar">
            {Object.keys(kernelVariables).length === 0 ? (
              <p className="text-xs text-zinc-500 italic p-1">Run a Python cell to inspect variables.</p>
            ) : (
              Object.entries(kernelVariables).map(([name, info]) => (
                <div
                  key={name}
                  className="p-2.5 bg-[#09090b] rounded-xl border border-zinc-800 font-mono text-[10px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-300 truncate">{name}</span>
                    <span className="text-[9px] text-zinc-500 uppercase font-sans font-semibold shrink-0">
                      {info.type}
                    </span>
                  </div>
                  <div className="text-zinc-300 text-[10px] select-text break-words leading-relaxed tabular-nums">
                    {info.summary || info.value || info.type}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        )}
      </Card>

      {/* PACKAGE MANAGER (REAL PYODIDE MICROPIP) */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardHeader className="p-3.5 border-b border-zinc-800 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2 text-zinc-100">
              <Package className="h-4 w-4 text-emerald-400" /> Python Packages
            </CardTitle>
            <CardDescription className="text-xs">Pyodide / micropip</CardDescription>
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
          <CardContent className="p-3.5 space-y-3.5">
            <div className="space-y-2">
              <Input
                placeholder="Package name (e.g. scikit-learn)"
                value={customPackageName}
                onChange={(e) => setCustomPackageName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handlePackageInstall()}
                disabled={installingPackage}
                className="h-8 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
              />
              <Button
                onClick={handlePackageInstall}
                disabled={installingPackage || !customPackageName.trim()}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-8 rounded-lg"
              >
                {installingPackage ? (
                  <>
                    <RefreshCw className="h-3 w-3 animate-spin mr-1.5" /> Installing...
                  </>
                ) : (
                  "Install in Browser Runtime"
                )}
              </Button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold text-zinc-400">Loaded Packages ({installedPackages.length})</div>
              <div className="flex flex-wrap gap-1">
                {installedPackages.map((p) => (
                  <span
                    key={p}
                    className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 font-mono text-[9px] text-emerald-300"
                  >
                    {p}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-zinc-800">
              <div className="text-[10px] text-zinc-500">Quick add:</div>
              <div className="flex flex-wrap gap-1">
                {RECOMMENDED_PYODIDE_PACKAGES.filter((p) => !installedPackages.includes(p)).map((p) => (
                  <button
                    key={p}
                    disabled={installingPackage}
                    onClick={() => setCustomPackageName(p)}
                    className="px-1.5 py-0.5 rounded bg-[#09090b] border border-zinc-800 hover:border-zinc-600 font-mono text-[9px] text-zinc-400 hover:text-zinc-200"
                  >
                    + {p}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* KEYBOARD SHORTCUTS */}
      <Card className="bg-[#111114] border-zinc-800">
        <CardContent className="p-3.5 text-[10px] space-y-2 text-zinc-400">
          <div className="flex items-center justify-between">
            <div className="font-bold text-zinc-200 flex items-center gap-1.5">
              <Keyboard className="h-3.5 w-3.5 text-amber-400" /> Shortcuts
            </div>
            <button
              onClick={() => setShowKeyboardShortcuts(true)}
              className="text-[10px] font-mono text-amber-400 hover:text-amber-300 underline"
            >
              All (H)
            </button>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Run &amp; Advance</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">Shift+Enter</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Run in Place</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">Ctrl+Enter</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Insert Above / Below</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">A / B</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Delete Cell</span>
            <kbd className="font-mono bg-[#09090b] px-1 rounded text-zinc-200">D D</kbd>
          </div>
          <div className="flex justify-between pt-0.5">
            <span>Preloaded vars</span>
            <span className="font-mono text-[9px] text-amber-400">df, sql_df, schema</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
