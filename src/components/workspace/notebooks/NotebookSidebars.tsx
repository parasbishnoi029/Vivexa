import React, { useState, useRef } from "react";
import {
  Terminal,
  Plus,
  Trash2,
  RefreshCw,
  FileCode,
  Check,
  AlignLeft,
  History,
  Edit2,
  CopyPlus,
  ArrowRight,
  Shield,
  Variable,
  Package,
  ChevronRight,
  Keyboard,
  Database,
  Table2,
  Loader2,
  Upload,
  Search,
  Play,
  Link2,
  Clock,
  CheckCircle2,
  AlertCircle,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Notebook, Cell, VariableInfo, KernelStatus } from "@/stores/workspaceStore";
import type { PyodideRuntimeStatus } from "@/lib/pyodideSandbox";
import type { ExecutionHistoryEntry } from "./notebookExecutor";
import { STARTER_TEMPLATES } from "./notebookConstants";

export interface MountedSqlTable {
  datasetId: string;
  datasetName: string;
  tableName: string;
  rowCount: number;
  columns: string[];
}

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
  onUploadLocalFile: (file: File) => void;
  onQuickSqlPreview: (colName?: string) => void;
  mountedTables: MountedSqlTable[];
  isMountingTable: boolean;
  onMountSecondaryTable: (datasetId: string) => void;
  onUnmountSecondaryTable: (tableName: string) => void;
  onInsertJoinTemplate: (tableName: string) => void;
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
  onUploadLocalFile,
  onQuickSqlPreview,
  mountedTables,
  isMountingTable,
  onMountSecondaryTable,
  onUnmountSecondaryTable,
  onInsertJoinTemplate,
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
  const [activeTab, setActiveTab] = useState<"schema" | "notebooks" | "outline">("schema");
  const [columnFilter, setColumnFilter] = useState("");
  const [joinDatasetToMount, setJoinDatasetToMount] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mountableDatasets = localDatasets.filter(
    (d) => d.id !== selectedDatasetId && !mountedTables.some((mt) => mt.datasetId === d.id)
  );

  const filteredColumns = datasetSchema.filter((c) =>
    !columnFilter.trim() || c.name.toLowerCase().includes(columnFilter.toLowerCase())
  );

  return (
    <aside className="w-full lg:w-64 xl:w-72 shrink-0 space-y-3">
      {/* Compact 3-Tab Explorer Switcher */}
      <div className="bg-[#111114] border border-zinc-800/90 rounded-xl overflow-hidden">
        <div className="grid grid-cols-3 p-1 bg-[#0d0d10] border-b border-zinc-800/80 gap-1">
          {(
            [
              { id: "schema", label: "Schema" },
              { id: "notebooks", label: "Files" },
              { id: "outline", label: "Outline" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-zinc-800 text-zinc-50"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: DATASET & CLICKABLE SCHEMA EXPLORER */}
        {activeTab === "schema" && (
          <div className="p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-amber-400" /> Active Dataset
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[11px] text-amber-300 hover:text-amber-200 font-medium inline-flex items-center gap-1"
                title="Load a local CSV or JSON file directly into DuckDB & Python"
              >
                <Upload className="h-3 w-3" /> Upload CSV
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadLocalFile(file);
                  e.target.value = "";
                }}
              />
            </div>

            <select
              className="w-full text-xs rounded-lg bg-[#09090b] border border-zinc-800 p-2 text-zinc-200 focus:outline-none focus:border-zinc-600 font-mono"
              value={selectedDatasetId}
              onChange={(e) => handleDatasetChange(e.target.value)}
            >
              <option value="">-- No Dataset --</option>
              {localDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.isSample ? " (Sample)" : d.isLocalUpload ? " (Local)" : ""}
                </option>
              ))}
            </select>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Query as <code className="text-amber-300 font-mono">dataset</code> in SQL or{" "}
              <code className="text-blue-300 font-mono">df</code> in Python.
            </p>

            {isLoadingDatasetRows ? (
              <div className="flex items-center gap-2 text-xs text-zinc-400 py-3 font-mono">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                <span>Hydrating rows...</span>
              </div>
            ) : selectedDataset ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 border-y border-zinc-800/80 py-2 tabular-nums">
                  <span>{datasetRowCount.toLocaleString()} rows</span>
                  <span>{datasetSchema.length} columns</span>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onQuickSqlPreview()}
                  className="w-full h-7 text-xs bg-[#09090b] border-zinc-800 text-zinc-200 hover:text-amber-300 hover:border-amber-500/40 rounded-lg justify-center gap-1.5"
                >
                  <Play className="h-3 w-3 text-amber-400" /> Insert SQL Preview Cell
                </Button>

                {datasetSchema.length > 0 && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2 h-3 w-3 text-zinc-500" />
                      <Input
                        value={columnFilter}
                        onChange={(e) => setColumnFilter(e.target.value)}
                        placeholder="Filter columns..."
                        className="h-7 pl-7 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-zinc-500">
                      <span>Columns ({filteredColumns.length})</span>
                      <span>Click to insert</span>
                    </div>

                    <div className="max-h-72 overflow-y-auto custom-scrollbar space-y-1 pr-0.5">
                      {filteredColumns.map((col) => (
                        <button
                          key={col.name}
                          type="button"
                          onClick={() => onInsertColumn(col.name)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#09090b] border border-zinc-800/80 hover:border-amber-500/40 hover:text-amber-300 text-[11px] font-mono flex items-center justify-between gap-2 transition-colors"
                          title={`Insert ${col.name} into active cell`}
                        >
                          <span className="truncate text-zinc-200">{col.name}</span>
                          <span
                            className={`text-[10px] shrink-0 ${
                              col.type === "NUMBER"
                                ? "text-blue-400"
                                : col.type === "BOOL"
                                  ? "text-emerald-400"
                                  : "text-zinc-500"
                            }`}
                          >
                            {col.type.toLowerCase()}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500 py-2">
                Select a workspace dataset or upload a CSV to explore its schema.
              </p>
            )}

            {/* MULTI-TABLE SQL JOIN MOUNTING */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-emerald-400" /> Join Additional SQL Tables
                </span>
                {mountedTables.length > 0 && (
                  <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                    +{mountedTables.length}
                  </span>
                )}
              </div>

              {mountableDatasets.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={joinDatasetToMount}
                    onChange={(e) => setJoinDatasetToMount(e.target.value)}
                    disabled={isMountingTable}
                    className="flex-1 min-w-0 text-[11px] rounded-lg bg-[#09090b] border border-zinc-800 px-2 py-1.5 text-zinc-200 font-mono focus:outline-none focus:border-zinc-600"
                  >
                    <option value="">Mount table for JOIN...</option>
                    {mountableDatasets.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!joinDatasetToMount || isMountingTable}
                    onClick={() => {
                      if (joinDatasetToMount) {
                        onMountSecondaryTable(joinDatasetToMount);
                        setJoinDatasetToMount("");
                      }
                    }}
                    className="h-7 px-2 text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg shrink-0"
                  >
                    {isMountingTable ? <Loader2 className="h-3 w-3 animate-spin" /> : "Mount"}
                  </Button>
                </div>
              )}

              {mountedTables.length > 0 ? (
                <div className="space-y-1.5">
                  {mountedTables.map((tbl) => (
                    <div
                      key={tbl.tableName}
                      className="p-2 rounded-lg bg-[#09090b] border border-zinc-800/90 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] text-emerald-300 font-medium truncate">
                          {tbl.tableName}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                            {tbl.rowCount.toLocaleString()}r
                          </span>
                          <button
                            type="button"
                            onClick={() => onUnmountSecondaryTable(tbl.tableName)}
                            className="text-zinc-500 hover:text-rose-400 p-0.5"
                            title="Remove mounted table"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onInsertJoinTemplate(tbl.tableName)}
                        className="w-full text-left text-[10px] font-mono text-amber-300 hover:text-amber-200 flex items-center justify-between"
                      >
                        <span>+ Insert SQL JOIN cell</span>
                        <ArrowRight className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500 leading-snug">
                  Mount another dataset into DuckDB to run cross-table SQL JOINs.
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: NOTEBOOKS & TEMPLATES */}
        {activeTab === "notebooks" && (
          <div className="p-3.5 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <FileCode className="h-3.5 w-3.5 text-zinc-400" /> Notebooks ({notebooks.length})
                </span>
                <Button
                  onClick={() => setNewNotebookModal(true)}
                  size="sm"
                  className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 h-6 text-[11px] px-2 rounded-md"
                  title="New Notebook"
                >
                  <Plus className="h-3 w-3 mr-0.5" /> New
                </Button>
              </div>

              <div className="space-y-1 max-h-52 overflow-y-auto custom-scrollbar">
                {notebooks.map((nb) => {
                  const isActive = nb.id === activeNbId;
                  const isRenaming = renamingNbId === nb.id;
                  return (
                    <div
                      key={nb.id}
                      onClick={() => setActiveNbId(nb.id)}
                      className={`group p-2 rounded-lg text-xs flex items-center justify-between cursor-pointer transition-colors ${
                        isActive
                          ? "bg-zinc-800/90 text-zinc-50 border border-zinc-700 font-medium"
                          : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/40 border border-transparent"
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
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <div className="text-xs font-semibold text-zinc-200">Starter Templates</div>
              <div className="space-y-1.5">
                {STARTER_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.id}
                    onClick={() => handleCreateNotebook(tmpl.cells, tmpl.name)}
                    className="w-full text-left p-2.5 rounded-lg bg-[#09090b] border border-zinc-800 hover:border-amber-500/40 transition-colors space-y-0.5 group"
                  >
                    <div className="text-xs font-medium text-zinc-200 group-hover:text-amber-300 flex items-center justify-between gap-1">
                      <span className="truncate">{tmpl.name}</span>
                      <ArrowRight className="h-3 w-3 text-zinc-500 group-hover:text-amber-400 shrink-0" />
                    </div>
                    <p className="text-[11px] text-zinc-400 line-clamp-2 leading-snug">{tmpl.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: OUTLINE, SNAPSHOTS & RUNTIME */}
        {activeTab === "outline" && (
          <div className="p-3.5 space-y-4">
            {/* Cell Outline */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <AlignLeft className="h-3.5 w-3.5 text-emerald-400" /> Cell Outline ({activeNb.cells.length})
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1 custom-scrollbar">
                {activeNb.cells.length === 0 ? (
                  <p className="text-xs text-zinc-500 italic">No cells yet.</p>
                ) : (
                  activeNb.cells.map((cell, idx) => {
                    const label =
                      cell.type === "markdown"
                        ? cell.code.split("\n")[0].replace(/[#*]/g, "").trim().substring(0, 26) || "Markdown"
                        : cell.code.split("\n")[0].substring(0, 26) || "(empty)";
                    return (
                      <button
                        key={cell.id}
                        onClick={() => {
                          const el = document.getElementById(cell.id);
                          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 flex items-center gap-2 transition-colors truncate"
                      >
                        <span className="text-[10px] text-zinc-500 font-mono tabular-nums shrink-0">[{idx + 1}]</span>
                        <span
                          className={`text-[10px] font-mono shrink-0 ${
                            cell.type === "python"
                              ? "text-blue-400"
                              : cell.type === "sql"
                                ? "text-amber-400"
                                : "text-emerald-400"
                          }`}
                        >
                          {cell.type === "sql" ? "SQL" : cell.type === "python" ? "PY" : "MD"}
                        </span>
                        <span className="truncate">{label}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Version Snapshots */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-zinc-400" /> Snapshots
              </div>
              <div className="flex gap-1.5">
                <Input
                  placeholder="Checkpoint name..."
                  value={snapshotName}
                  onChange={(e) => setSnapshotName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && createSnapshot()}
                  className="h-7 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
                />
                <Button onClick={createSnapshot} size="sm" className="bg-emerald-600 hover:bg-emerald-500 h-7 text-xs rounded-lg px-2.5">
                  Save
                </Button>
              </div>
              <div className="space-y-1.5 max-h-32 overflow-y-auto custom-scrollbar">
                {snapshots.length === 0 ? (
                  <p className="text-[11px] text-zinc-500">No checkpoints saved.</p>
                ) : (
                  snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="p-2 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center justify-between gap-1"
                    >
                      <div className="truncate">
                        <div className="text-[11px] font-medium text-zinc-200 truncate">{snap.name}</div>
                        <div className="text-[10px] text-zinc-500 tabular-nums">{snap.timestamp}</div>
                      </div>
                      <Button
                        onClick={() => restoreSnapshot(snap)}
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[11px] text-emerald-400 px-1.5"
                      >
                        Restore
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Runtime Sandbox */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-emerald-400" /> Runtime Sandbox
                </span>
                <span className="text-[11px] font-mono text-zinc-400">
                  {pyodideStatus === "ready" ? "Ready" : pyodideStatus === "loading" ? "Loading" : "Check"}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{pyodideDetail}</p>
              <div className="text-[11px] font-mono text-zinc-400 space-y-1 py-1">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Python</span>
                  <span className="text-zinc-200">Pyodide WASM ({kernelStatus})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">SQL</span>
                  <span className="text-zinc-200">DuckDB-WASM</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowSandboxPolicyModal(true)}
                  className="w-full h-7 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50"
                >
                  Security Policy
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSandboxResetting}
                  onClick={onRestartKernel}
                  className="h-7 text-xs bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-amber-300 shrink-0"
                  title="Restart Kernel & Reset Memory"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSandboxResetting ? "animate-spin" : ""}`} />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

interface RightSidebarProps {
  showVariableExplorer: boolean;
  setShowVariableExplorer: (val: boolean) => void;
  kernelVariables: Record<string, VariableInfo>;
  onInsertVariable: (varName: string) => void;
  lastSqlMeta: { rowCount: number; columns: string[] } | null;
  onCreateSqlDfCell: () => void;
  runHistory: ExecutionHistoryEntry[];
  onClearRunHistory: () => void;
  onLoadHistoryAsCell: (entry: ExecutionHistoryEntry) => void;
  onJumpToCell: (cellId: string) => void;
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
  onInsertVariable,
  lastSqlMeta,
  onCreateSqlDfCell,
  runHistory,
  onClearRunHistory,
  onLoadHistoryAsCell,
  onJumpToCell,
  showPackageManager,
  setShowPackageManager,
  customPackageName,
  setCustomPackageName,
  installingPackage,
  installedPackages,
  handlePackageInstall,
  setShowKeyboardShortcuts,
}: RightSidebarProps) {
  const [showRunHistory, setShowRunHistory] = useState(true);
  return (
    <aside className="w-full lg:w-64 xl:w-72 shrink-0 space-y-3">
      {/* SQL -> PYTHON HANDOFF CARD */}
      {lastSqlMeta && (
        <Card className="bg-[#111114] border-amber-500/30 rounded-xl">
          <CardContent className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Table2 className="h-3.5 w-3.5" /> SQL → Python Bridge
              </div>
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                {lastSqlMeta.rowCount.toLocaleString()} × {lastSqlMeta.columns.length}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Latest SQL result is bound in Python as <code className="text-amber-300 font-mono">sql_df</code>.
            </p>
            <Button
              type="button"
              size="sm"
              onClick={onCreateSqlDfCell}
              className="w-full h-7 text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-lg justify-center gap-1"
            >
              <span>Analyze sql_df in Python</span>
              <ArrowRight className="h-3 w-3" />
            </Button>
          </CardContent>
        </Card>
      )}

      {/* VARIABLE EXPLORER */}
      <Card className="bg-[#111114] border-zinc-800/90 rounded-xl">
        <CardHeader className="p-3.5 border-b border-zinc-800/80 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-zinc-100">
              <Variable className="h-3.5 w-3.5 text-amber-400" /> Kernel Variables
            </CardTitle>
            <CardDescription className="text-[11px]">Click to insert into active cell</CardDescription>
          </div>
          <Button
            onClick={() => setShowVariableExplorer(!showVariableExplorer)}
            variant="ghost"
            size="icon"
            className="h-6 w-6 p-0 rounded-md"
          >
            <ChevronRight
              className={`h-4 w-4 text-zinc-400 transition-transform ${showVariableExplorer ? "rotate-90" : ""}`}
            />
          </Button>
        </CardHeader>

        {showVariableExplorer && (
          <CardContent className="p-3 max-h-72 overflow-y-auto space-y-1.5 custom-scrollbar">
            {Object.keys(kernelVariables).length === 0 ? (
              <p className="text-xs text-zinc-500 p-1">Run a Python cell to inspect variables.</p>
            ) : (
              Object.entries(kernelVariables).map(([name, info]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => onInsertVariable(name)}
                  className="w-full text-left p-2.5 bg-[#09090b] rounded-lg border border-zinc-800/80 hover:border-amber-500/40 font-mono text-[11px] space-y-1 transition-colors"
                  title={`Insert ${name} into active cell`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-300 truncate">{name}</span>
                    <span className="text-[10px] text-zinc-500 shrink-0">{info.type}</span>
                  </div>
                  <div className="text-zinc-300 text-[10px] break-words leading-relaxed tabular-nums">
                    {info.summary || info.value || info.type}
                  </div>
                </button>
              ))
            )}
          </CardContent>
        )}
      </Card>

      {/* PACKAGE MANAGER (REAL PYODIDE MICROPIP) */}
      <Card className="bg-[#111114] border-zinc-800/90 rounded-xl">
        <CardHeader className="p-3.5 border-b border-zinc-800/80 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-zinc-100">
              <Package className="h-3.5 w-3.5 text-emerald-400" /> Python Packages
            </CardTitle>
            <CardDescription className="text-[11px] tabular-nums">
              {installedPackages.length} loaded · micropip
            </CardDescription>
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
          <CardContent className="p-3.5 space-y-3">
            <div className="space-y-2">
              <Input
                placeholder="Package (e.g. scikit-learn)"
                value={customPackageName}
                onChange={(e) => setCustomPackageName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handlePackageInstall()}
                disabled={installingPackage}
                className="h-8 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
              />
              <Button
                onClick={handlePackageInstall}
                disabled={installingPackage || !customPackageName.trim()}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs h-8 rounded-lg"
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

            <div className="space-y-1">
              <div className="text-[11px] text-zinc-400">Loaded</div>
              <p className="text-[11px] font-mono text-emerald-300/90 leading-relaxed">
                {installedPackages.join(" · ")}
              </p>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
              <div className="text-[11px] text-zinc-500">Quick select</div>
              <div className="flex flex-wrap gap-1">
                {RECOMMENDED_PYODIDE_PACKAGES.filter((p) => !installedPackages.includes(p)).map((p) => (
                  <button
                    key={p}
                    disabled={installingPackage}
                    onClick={() => setCustomPackageName(p)}
                    className="px-2 py-0.5 rounded-md bg-[#09090b] border border-zinc-800 hover:border-zinc-600 font-mono text-[10px] text-zinc-300 hover:text-zinc-100"
                  >
                    + {p}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* EXECUTION HISTORY LOG */}
      <Card className="bg-[#111114] border-zinc-800/90 rounded-xl">
        <CardHeader className="p-3.5 border-b border-zinc-800/80 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-zinc-100">
              <Clock className="h-3.5 w-3.5 text-blue-400" /> Run History
            </CardTitle>
            <CardDescription className="text-[11px] tabular-nums">
              {runHistory.length} recent run{runHistory.length === 1 ? "" : "s"}
            </CardDescription>
          </div>
          <div className="flex items-center gap-1">
            {runHistory.length > 0 && (
              <button
                type="button"
                onClick={onClearRunHistory}
                className="text-[10px] text-zinc-500 hover:text-zinc-200 px-1"
              >
                Clear
              </button>
            )}
            <Button
              onClick={() => setShowRunHistory((prev) => !prev)}
              variant="ghost"
              size="icon"
              className="h-6 w-6"
            >
              <ChevronRight
                className={`h-4 w-4 text-zinc-400 transition-transform ${showRunHistory ? "rotate-90" : ""}`}
              />
            </Button>
          </div>
        </CardHeader>

        {showRunHistory && (
          <CardContent className="p-3 max-h-64 overflow-y-auto space-y-1.5 custom-scrollbar">
            {runHistory.length === 0 ? (
              <p className="text-xs text-zinc-500 p-1">Executed SQL and Python queries appear here.</p>
            ) : (
              runHistory.map((item) => (
                <div
                  key={item.id}
                  className="p-2 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1"
                >
                  <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums">
                    <div className="flex items-center gap-1.5">
                      {item.status === "success" ? (
                        <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="h-3 w-3 text-rose-400 shrink-0" />
                      )}
                      <span className={item.cellType === "sql" ? "text-amber-300" : "text-blue-300"}>
                        {item.cellType.toUpperCase()}
                      </span>
                      <span className="text-zinc-500">{item.durationMs}ms</span>
                      {typeof item.rowCount === "number" && (
                        <span className="text-zinc-400">· {item.rowCount.toLocaleString()}r</span>
                      )}
                    </div>
                    <span className="text-zinc-500">{item.timestamp}</span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-300 truncate">{item.snippet}</div>
                  <div className="flex items-center justify-between pt-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => onJumpToCell(item.cellId)}
                      className="text-zinc-400 hover:text-zinc-100"
                    >
                      Jump to cell
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadHistoryAsCell(item)}
                      className="text-amber-400 hover:text-amber-300 font-medium"
                    >
                      + New cell
                    </button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        )}
      </Card>

      {/* COMPACT SHORTCUTS */}
      <Card className="bg-[#111114] border-zinc-800/90 rounded-xl">
        <CardContent className="p-3.5 text-[11px] space-y-2 text-zinc-400">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
              <Keyboard className="h-3.5 w-3.5 text-amber-400" /> Shortcuts
            </div>
            <button
              onClick={() => setShowKeyboardShortcuts(true)}
              className="text-[11px] font-mono text-amber-400 hover:text-amber-300"
            >
              All (H)
            </button>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Run &amp; Advance</span>
            <kbd className="font-mono text-zinc-200">Shift+Enter</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Run in Place</span>
            <kbd className="font-mono text-zinc-200">Ctrl+Enter</kbd>
          </div>
          <div className="flex justify-between border-b border-zinc-800/60 pb-1">
            <span>Insert Above / Below</span>
            <kbd className="font-mono text-zinc-200">A / B</kbd>
          </div>
          <div className="flex justify-between">
            <span>Preloaded vars</span>
            <span className="font-mono text-[10px] text-amber-300">df, sql_df, schema</span>
          </div>
        </CardContent>
      </Card>
    </aside>
  );
}
