import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore, Notebook, Cell, NotebookParameter, createStarterNotebook } from "@/stores/workspaceStore";
import { useNotebookModalStore } from "@/stores/notebookModalStore";
import { useCollaborationStore } from "@/stores/collaborationStore";
import { ENTERPRISE_SAMPLE_DATASETS } from "@/lib/biDatasets";
import { duckdbEngine } from "@/lib/duckdbEngine";
import { pyodideSandbox, PyodideRuntimeStatus } from "@/lib/pyodideSandbox";
import { lspClient } from "@/lib/lspClient";
import { checkAndConsumeQuota, triggerLimitModal } from "@/lib/limits";
import { getAuthHeaders } from "@/lib/workspaceApi";
import { fetchVerifiedMetricsBlock, detectMetricDrift, type VerifiedMetricRecord } from "@/lib/verifiedMetricsClient";
import { clientLogger } from "@/lib/clientLogger";
import NotebookCopilot from "@/components/workspace/NotebookCopilot";
import { NotebookToolbar } from "@/components/workspace/notebooks/NotebookToolbar";
import { NotebookParametersBar } from "@/components/workspace/notebooks/NotebookParametersBar";
import { NotebookCellList } from "@/components/workspace/notebooks/NotebookCellList";
import { NotebookFindReplaceBar } from "@/components/workspace/NotebookFindReplaceBar";
import { NotebookPresentationView } from "@/components/workspace/NotebookPresentationView";
import { NotebookModalsProvider } from "@/components/workspace/NotebookModalsProvider";
import {
  CODE_SNIPPETS,
  extractCodeFromMarkdown,
  buildNotebookExportPayload,
} from "@/components/workspace/notebooks/notebookConstants";
import {
  NotebookLeftSidebar,
  NotebookRightSidebar,
  NotebookSnapshot,
  MountedSqlTable,
} from "@/components/workspace/notebooks/NotebookSidebars";
import { NotebookInlineModals } from "@/components/workspace/notebooks/NotebookInlineModals";
import {
  runNotebookCell,
  explainSqlCell,
  parseStudioCsvText,
  CellExecutionMeta,
  ExecutionHistoryEntry,
} from "@/components/workspace/notebooks/notebookExecutor";

interface SchemaColumn {
  name: string;
  type: string;
}

function inferSchemaFromRows(rows: Record<string, any>[]): SchemaColumn[] {
  if (!rows || rows.length === 0) return [];
  const sample = rows.slice(0, 25);
  return Object.keys(rows[0]).map((col) => {
    let numericCount = 0;
    let boolCount = 0;
    let nonNullCount = 0;
    for (const r of sample) {
      const val = r[col];
      if (val === null || val === undefined || val === "") continue;
      nonNullCount++;
      if (typeof val === "number") numericCount++;
      else if (typeof val === "boolean") boolCount++;
      else if (typeof val === "string") {
        const cleaned = val.replace(/[$,£€¥%\s,]/g, "");
        if (cleaned !== "" && !Number.isNaN(Number(cleaned))) numericCount++;
      }
    }
    let type = "TEXT";
    if (nonNullCount > 0 && numericCount === nonNullCount) type = "NUMBER";
    else if (nonNullCount > 0 && boolCount === nonNullCount) type = "BOOL";
    return { name: col, type };
  });
}

export default function Notebooks() {
  const { user, session } = useAuthStore();
  const modalStore = useNotebookModalStore();
  const {
    notebooks,
    activeNbId,
    kernelVariables,
    kernelStatus,
    selectedDatasetId,
    selectedDataset,
    activeDatasetRows,
    setNotebooks,
    setActiveNbId,
    setKernelVariables,
    setKernelStatus,
    setSelectedDatasetId,
    setSelectedDataset,
    setActiveDatasetRows,
  } = useWorkspaceStore();

  const [showSandboxPolicyModal, setShowSandboxPolicyModal] = useState(false);
  const [isSandboxResetting, setIsSandboxResetting] = useState(false);
  const [pyodideStatus, setPyodideStatus] = useState<PyodideRuntimeStatus>(() => pyodideSandbox.getRuntimeStatus().status);
  const [pyodideDetail, setPyodideDetail] = useState<string>(() => pyodideSandbox.getRuntimeStatus().detail);
  const [installedPackages, setInstalledPackages] = useState<string[]>(() => pyodideSandbox.getInstalledPackages());
  const [isLoadingDatasetRows, setIsLoadingDatasetRows] = useState(false);

  const abortControllersRef = useRef<Record<string, AbortController>>({});
  const executionCounterRef = useRef<number>(0);
  const lastSqlRowsRef = useRef<Record<string, any>[]>([]);
  const lastSqlKeyRef = useRef<string>("");
  const [lastSqlRowsState, setLastSqlRowsState] = useState<Record<string, any>[]>([]);
  const [lastSqlMeta, setLastSqlMeta] = useState<{ rowCount: number; columns: string[] } | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showRightSidebar, setShowRightSidebar] = useState(true);
  const [showParametersBar, setShowParametersBar] = useState(false);
  const [mountedTables, setMountedTables] = useState<MountedSqlTable[]>([]);
  const [isMountingTable, setIsMountingTable] = useState(false);
  const [runHistory, setRunHistory] = useState<ExecutionHistoryEntry[]>([]);
  const [showVariableExplorer, setShowVariableExplorer] = useState(true);
  const [showPackageManager, setShowPackageManager] = useState(false);
  const [customPackageName, setCustomPackageName] = useState("");
  const [installingPackage, setInstallingPackage] = useState(false);

  const [isPresentationMode, setIsPresentationMode] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [activeFocusedCellId, setActiveFocusedCellId] = useState<string | null>(null);

  const [notebookMode, setNotebookMode] = useState<"command" | "edit">("command");
  const [ctrlMChordActive, setCtrlMChordActive] = useState(false);
  const [copiedCell, setCopiedCell] = useState<Cell | null>(null);
  const lastKeyPressRef = useRef<{ key: string; time: number }>({ key: "", time: 0 });
  const ctrlMTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState(() => {
    try {
      return localStorage.getItem("vivexa_notebook_ai_prompt") || "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("vivexa_notebook_ai_prompt", aiPrompt);
    } catch {
      // ignore storage errors
    }
  }, [aiPrompt]);

  const [targetCellId, setTargetCellId] = useState<string | null>(null);
  const [newNotebookModal, setNewNotebookModal] = useState(false);
  const [newNbTitle, setNewNbTitle] = useState("");
  const [renamingNbId, setRenamingNbId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [cellRuntimes, setCellRuntimes] = useState<Record<string, "wasm" | "microvm">>({});

  const [lastAutosavedAt, setLastAutosavedAt] = useState<Date | null>(() => {
    try {
      const saved = localStorage.getItem("vivexa_notebooks_saved_at");
      return saved ? new Date(saved) : null;
    } catch {
      return null;
    }
  });
  const [isAutosaving, setIsAutosaving] = useState(false);
  const autosaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasHydratedNotebooksRef = useRef(false);

  const [, setMarkdownEditModes] = useState<Record<string, boolean>>({});
  const [localDatasets, setLocalDatasets] = useState<any[]>([]);
  const [undoStack, setUndoStack] = useState<Notebook[][]>([]);
  const [redoStack, setRedoStack] = useState<Notebook[][]>([]);
  const [cellExecutionMeta, setCellExecutionMeta] = useState<
    Record<string, CellExecutionMeta>
  >({});

  const [snapshots, setSnapshots] = useState<NotebookSnapshot[]>(() => {
    try {
      const saved = localStorage.getItem("vivexa_notebook_snapshots");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [snapshotName, setSnapshotName] = useState("");
  const [governedMetrics, setGovernedMetrics] = useState<VerifiedMetricRecord[]>([]);
  const [governedMetricsBlock, setGovernedMetricsBlock] = useState<string>("");

  useEffect(() => {
    let active = true;
    fetchVerifiedMetricsBlock().then(({ metrics, promptBlock }) => {
      if (active) {
        setGovernedMetrics(metrics);
        setGovernedMetricsBlock(promptBlock);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to live Pyodide WASM worker status
  useEffect(() => {
    return pyodideSandbox.subscribeStatus((status, detail) => {
      setPyodideStatus(status);
      if (detail) setPyodideDetail(detail);
      setInstalledPackages(pyodideSandbox.getInstalledPackages());
    });
  }, []);

  // Ensure notebooks state ALWAYS has at least one real notebook in the store
  useEffect(() => {
    if (notebooks.length === 0) {
      const starter = createStarterNotebook();
      setNotebooks([starter]);
      setActiveNbId(starter.id);
    } else if (!notebooks.some((n) => n.id === activeNbId)) {
      setActiveNbId(notebooks[0].id);
    }
  }, [notebooks, activeNbId, setNotebooks, setActiveNbId]);

  const activeNb = useMemo(
    () => notebooks.find((n) => n.id === activeNbId) || notebooks[0] || createStarterNotebook(),
    [notebooks, activeNbId]
  );

  const datasetSchema = useMemo<SchemaColumn[]>(() => {
    if (activeDatasetRows && activeDatasetRows.length > 0) {
      return inferSchemaFromRows(activeDatasetRows);
    }
    if (Array.isArray(selectedDataset?.columns)) {
      return selectedDataset.columns.map((c: any) =>
        typeof c === "string"
          ? { name: c, type: "TEXT" }
          : { name: c.name || String(c), type: (c.type || "TEXT").toUpperCase() }
      );
    }
    return [];
  }, [activeDatasetRows, selectedDataset]);

  // Keep CodeMirror LSP autocomplete & hover docs synced with live dataset schema & kernel variables
  useEffect(() => {
    const cleanTableAlias = selectedDataset?.name
      ? String(selectedDataset.name)
          .replace(/\.[^/.]+$/, "")
          .replace(/[^a-zA-Z0-9_]/g, "_")
          .replace(/^_+|_+$/g, "")
          .toLowerCase()
      : null;

    const tableNames = Array.from(
      new Set([
        "dataset",
        "df",
        "data",
        ...(cleanTableAlias ? [cleanTableAlias] : []),
        ...mountedTables.map((t) => t.tableName),
      ])
    );

    const paramVars = (activeNb.parameters || []).map((p) => ({
      name: p.name,
      type: `param:${p.type}`,
      summary: `Notebook parameter = ${p.value}`,
    }));

    const variables = [
      ...Object.entries(kernelVariables).map(([name, info]) => ({
        name,
        type: info.type,
        summary: info.summary || info.value,
      })),
      ...paramVars,
    ];

    lspClient.setSchemaContext({
      columns: datasetSchema,
      tableNames,
      variables,
    });
  }, [datasetSchema, selectedDataset?.name, kernelVariables, mountedTables, activeNb.parameters]);

  const saveNotebooksToLocalStorage = useCallback(() => {
    try {
      setIsAutosaving(true);
      const now = new Date();
      localStorage.setItem("vivexa_notebooks_autosave", JSON.stringify(notebooks));
      localStorage.setItem("vivexa_notebook_active_id", activeNbId);
      localStorage.setItem("vivexa_notebooks_saved_at", now.toISOString());
      setLastAutosavedAt(now);
    } catch (err) {
      clientLogger.warn("notebooks_local_write_failed", { error: String(err) });
    } finally {
      setIsAutosaving(false);
    }
  }, [notebooks, activeNbId]);

  // Sync active notebook to backend persistence (/api/v1/notebook/saved) when signed in
  const syncActiveNotebookToServer = useCallback(
    async (nb: Notebook) => {
      if (!session?.access_token || !nb || !nb.name) return;
      try {
        const res = await fetch("/api/v1/notebook/saved", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders(),
          },
          body: JSON.stringify({
            id: nb.savedId,
            title: nb.name,
            datasetId: selectedDatasetId || null,
            cells: nb.cells.map(({ id, type, code }) => ({ id, type, code })),
          }),
        });
        if (res.ok) {
          const json = await res.json().catch(() => null);
          const serverId = json?.data?.notebook?.id || json?.data?.id;
          if (serverId && !nb.savedId) {
            setNotebooks((prev) =>
              prev.map((item) => (item.id === nb.id ? { ...item, savedId: String(serverId) } : item))
            );
          }
        }
      } catch {
        // local persistence still holds notebook state
      }
    },
    [session?.access_token, selectedDatasetId, setNotebooks]
  );

  // Hydrate notebooks from localStorage + backend /api/v1/notebook/saved on mount
  useEffect(() => {
    let cancelled = false;
    async function hydrateNotebooks() {
      let hydrated: Notebook[] = [];
      try {
        const savedRaw = localStorage.getItem("vivexa_notebooks_autosave");
        const savedActiveId = localStorage.getItem("vivexa_notebook_active_id");
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            hydrated = parsed;
            if (notebooks.length === 0 || (notebooks.length === 1 && notebooks[0].id === "nb-starter-1")) {
              setNotebooks(parsed);
              if (savedActiveId && parsed.some((n: Notebook) => n.id === savedActiveId)) {
                setActiveNbId(savedActiveId);
              }
            }
          }
        }
      } catch (err) {
        clientLogger.warn("notebooks_local_hydrate_failed", { error: String(err) });
      }

      if (session?.access_token) {
        try {
          const resp = await fetch("/api/v1/notebook/saved", {
            headers: getAuthHeaders(),
          });
          if (resp.ok && !cancelled) {
            const payload = await resp.json().catch(() => null);
            const rows = Array.isArray(payload?.data?.notebooks)
              ? payload.data.notebooks
              : Array.isArray(payload?.data)
                ? payload.data
                : [];
            if (rows.length > 0) {
              const serverNotebooks: Notebook[] = rows.map((row: any) => ({
                id: `saved-${row.id}`,
                savedId: String(row.id),
                name: row.title || "Untitled Notebook",
                cells: Array.isArray(row.cells_json)
                  ? row.cells_json
                  : Array.isArray(row.cells)
                    ? row.cells
                    : [],
                updatedAt: row.updated_at || new Date().toISOString(),
              }));
              setNotebooks((prev) => {
                const existingSavedIds = new Set(prev.map((p) => p.savedId).filter(Boolean));
                const existingNames = new Set(prev.map((p) => p.name));
                const merged = [...prev];
                for (const snb of serverNotebooks) {
                  if (!existingSavedIds.has(snb.savedId) && !existingNames.has(snb.name)) {
                    merged.push(snb);
                  }
                }
                return merged.length > 0 ? merged : hydrated.length > 0 ? hydrated : [createStarterNotebook()];
              });
            }
          }
        } catch {
          // ignore network failure on initial sync
        }
      }

      hasHydratedNotebooksRef.current = true;
    }
    hydrateNotebooks();
    return () => {
      cancelled = true;
    };
  }, [session?.access_token]);

  // Debounced autosave (localStorage + cloud backup)
  useEffect(() => {
    if (!hasHydratedNotebooksRef.current || notebooks.length === 0) return;
    if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current);
    if (cloudSaveTimeoutRef.current) clearTimeout(cloudSaveTimeoutRef.current);

    setIsAutosaving(true);
    autosaveTimeoutRef.current = setTimeout(() => {
      saveNotebooksToLocalStorage();
    }, 500);

    if (session?.access_token && activeNb) {
      cloudSaveTimeoutRef.current = setTimeout(() => {
        syncActiveNotebookToServer(activeNb);
      }, 2500);
    }

    return () => {
      if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current);
      if (cloudSaveTimeoutRef.current) clearTimeout(cloudSaveTimeoutRef.current);
    };
  }, [notebooks, activeNbId, activeNb, session?.access_token, saveNotebooksToLocalStorage, syncActiveNotebookToServer]);

  useEffect(() => {
    const handleBeforeUnload = () => saveNotebooksToLocalStorage();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") saveNotebooksToLocalStorage();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [saveNotebooksToLocalStorage]);

  const {
    joinRoom,
    leaveRoom,
    updateCursor,
    focusCell,
    setTyping,
    collaborators,
    activeLocks,
    currentUserId,
  } = useCollaborationStore();

  useEffect(() => {
    if (activeNb?.id) {
      joinRoom(`notebook-${activeNb.id}`, {
        id: user?.id || "analyst-self",
        name: user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Data Lead",
        email: user?.email || "analyst@vivexa.ai",
        role: "Analytics Engineer",
      });
    }
    return () => {
      leaveRoom();
    };
  }, [activeNb?.id, user]);

  // Hydrate rows for a dataset and register into DuckDB + kernel variables
  const hydrateDatasetRows = useCallback(
    async (ds: any) => {
      if (!ds) {
        setActiveDatasetRows([]);
        return;
      }

      setIsLoadingDatasetRows(true);
      try {
        let rows: Record<string, any>[] = [];

        // 1. Check built-in sample datasets first
        const sampleDef = ENTERPRISE_SAMPLE_DATASETS.find((s) => s.id === ds.id);
        if (sampleDef) {
          rows = sampleDef.generateRows();
        } else if (Array.isArray(ds.sample_rows) && ds.sample_rows.length > 0) {
          rows = ds.sample_rows;
        } else if (Array.isArray(ds.preview_data) && ds.preview_data.length > 0) {
          rows = ds.preview_data;
        } else if (Array.isArray(ds.rows) && ds.rows.length > 0) {
          rows = ds.rows;
        } else if (ds.id && !String(ds.id).startsWith("sample-")) {
          // 2. Fetch hydrated rows from backend dataset virtual-rows API
          try {
            const headers: Record<string, string> = {};
            if (session?.access_token) {
              headers["Authorization"] = `Bearer ${session.access_token}`;
            }
            const vrRes = await fetch(`/api/v1/datasets/${encodeURIComponent(ds.id)}/virtual-rows?limit=5000`, {
              headers,
            });
            if (vrRes.ok) {
              const vrJson = await vrRes.json().catch(() => null);
              const fetchedRows = vrJson?.rows || vrJson?.data?.rows || vrJson?.data || [];
              if (Array.isArray(fetchedRows) && fetchedRows.length > 0) {
                rows = fetchedRows;
              }
            }
          } catch (err) {
            clientLogger.warn("notebooks_virtual_rows_failed", { error: String(err) });
          }
        }

        setActiveDatasetRows(rows);

        const colNames = rows.length > 0 ? Object.keys(rows[0]) : [];
        const enrichedDs = {
          ...ds,
          row_count: rows.length || ds.row_count || ds.rows || 0,
          col_count: colNames.length || ds.cols || (Array.isArray(ds.columns) ? ds.columns.length : 0),
          columns: colNames.length > 0 ? colNames : ds.columns || [],
          sample_rows: rows,
        };
        setSelectedDataset(enrichedDs);

        // Pre-register into DuckDB-WASM so SQL queries run instantly
        if (rows.length > 0) {
          duckdbEngine.registerDatasetAliases(rows, ds.name).catch((e) => {
            clientLogger.warn("notebooks_duckdb_prereg_skipped", { error: String(e) });
          });
        }

        // Keep kernel variables panel in sync with actual loaded shape
        setKernelVariables({
          df: {
            type: "DataFrame",
            summary:
              rows.length > 0
                ? `DataFrame (${rows.length.toLocaleString()} × ${colNames.length})`
                : "Empty DataFrame",
          },
          ...(lastSqlRowsRef.current.length > 0
            ? {
                sql_df: {
                  type: "DataFrame",
                  summary: `DataFrame (${lastSqlRowsRef.current.length.toLocaleString()} × ${Object.keys(lastSqlRowsRef.current[0] || {}).length})`,
                },
              }
            : {}),
          metadata: { type: "dict", summary: `${ds.name} (${rows.length.toLocaleString()} rows)` },
          schema: { type: "dict", summary: `${colNames.length} columns` },
        });
      } finally {
        setIsLoadingDatasetRows(false);
      }
    },
    [session?.access_token, setActiveDatasetRows, setSelectedDataset, setKernelVariables]
  );

  // Load workspace datasets (backend API -> Supabase fallback + built-in sample datasets)
  useEffect(() => {
    let cancelled = false;

    async function loadDatasets() {
      const sampleList = ENTERPRISE_SAMPLE_DATASETS.map((s) => ({
        id: s.id,
        name: s.name,
        type: "sample",
        row_count: s.rowCount,
        cols: s.columns.length,
        columns: s.columns,
        description: s.description,
        isSample: true,
      }));

      let remoteDatasets: any[] = [];

      // 1. Load workspace datasets through unified /api/v1/datasets (works in both Pure-Postgres and Supabase modes)
      if (session?.access_token) {
        try {
          const resp = await fetch("/api/v1/datasets", {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          if (resp.ok) {
            const payload = await resp.json().catch(() => null);
            const items = Array.isArray(payload?.data)
              ? payload.data
              : Array.isArray(payload?.datasets)
                ? payload.datasets
                : Array.isArray(payload)
                  ? payload
                  : [];
            remoteDatasets = items;
          }
        } catch {
          // Graceful fallback to built-in enterprise sample datasets
        }
      }

      if (cancelled) return;

      const combined = [
        ...remoteDatasets.map((d) => ({ ...d, isSample: false })),
        ...sampleList.filter((s) => !remoteDatasets.some((r) => r.id === s.id)),
      ];

      setLocalDatasets(combined);

      // Select persisted dataset or first available dataset and hydrate rows
      const currentTarget =
        combined.find((d) => d.id === selectedDatasetId) ||
        combined[0] ||
        null;

      if (currentTarget) {
        if (currentTarget.id !== selectedDatasetId) {
          setSelectedDatasetId(currentTarget.id);
        }
        await hydrateDatasetRows(currentTarget);
      }
    }

    loadDatasets();
    return () => {
      cancelled = true;
    };
  }, [user?.id, session?.access_token]);

  const handleDatasetChange = async (datasetId: string) => {
    setSelectedDatasetId(datasetId);
    if (!datasetId) {
      setSelectedDataset(null);
      setActiveDatasetRows([]);
      return;
    }
    const ds = localDatasets.find((d) => d.id === datasetId);
    if (ds) {
      await hydrateDatasetRows(ds);
      toast.success(`Attached dataset: ${ds.name}`);
    }
  };

  // Instant local CSV or JSON upload directly into DuckDB-WASM and Pyodide df
  const handleUploadLocalFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        let rows: Record<string, any>[] = [];
        if (file.name.toLowerCase().endsWith(".json")) {
          const parsed = JSON.parse(text);
          rows = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.rows)
              ? parsed.rows
              : Array.isArray(parsed?.data)
                ? parsed.data
                : [];
        } else {
          rows = parseStudioCsvText(text);
        }

        if (!rows || rows.length === 0) {
          toast.error("Could not parse any rows from that file.");
          return;
        }

        const localId = `local-${Date.now()}`;
        const localDs = {
          id: localId,
          name: file.name,
          type: "local_upload",
          row_count: rows.length,
          cols: Object.keys(rows[0] || {}).length,
          columns: Object.keys(rows[0] || {}),
          sample_rows: rows,
          isLocalUpload: true,
          isSample: false,
        };

        setLocalDatasets((prev) => [localDs, ...prev]);
        setSelectedDatasetId(localId);
        await hydrateDatasetRows(localDs);
        toast.success(`Loaded "${file.name}" (${rows.length.toLocaleString()} rows) into SQL & Python.`);
      } catch (err: any) {
        toast.error(`Failed to load file: ${err?.message || "Invalid CSV/JSON format"}`);
      }
    },
    [hydrateDatasetRows, setSelectedDatasetId]
  );

  // Mount secondary workspace/sample/local datasets into DuckDB-WASM for real multi-table SQL JOINs
  const handleMountSecondaryTable = useCallback(
    async (datasetId: string) => {
      const ds = localDatasets.find((d) => d.id === datasetId);
      if (!ds) return;
      setIsMountingTable(true);
      try {
        let rows: Record<string, any>[] = [];
        const sampleDef = ENTERPRISE_SAMPLE_DATASETS.find((s) => s.id === ds.id);
        if (sampleDef) {
          rows = sampleDef.generateRows();
        } else if (Array.isArray(ds.sample_rows) && ds.sample_rows.length > 0) {
          rows = ds.sample_rows;
        } else if (Array.isArray(ds.preview_data) && ds.preview_data.length > 0) {
          rows = ds.preview_data;
        } else if (ds.id && !String(ds.id).startsWith("sample-")) {
          const headers: Record<string, string> = {};
          if (session?.access_token) headers["Authorization"] = `Bearer ${session.access_token}`;
          const vrRes = await fetch(`/api/v1/datasets/${encodeURIComponent(ds.id)}/virtual-rows?limit=5000`, {
            headers,
          });
          if (vrRes.ok) {
            const vrJson = await vrRes.json().catch(() => null);
            const fetched = vrJson?.rows || vrJson?.data?.rows || vrJson?.data || [];
            if (Array.isArray(fetched)) rows = fetched;
          }
        }

        if (rows.length === 0) {
          toast.error(`No rows available to mount for "${ds.name}".`);
          return;
        }

        const tableInfo = await duckdbEngine.registerTableFromJson(ds.name, rows);
        setMountedTables((prev) => [
          ...prev.filter((t) => t.tableName !== tableInfo.name),
          {
            datasetId: ds.id,
            datasetName: ds.name,
            tableName: tableInfo.name,
            rowCount: rows.length,
            columns: tableInfo.columns.map((c) => c.name),
          },
        ]);
        toast.success(`Mounted SQL table "${tableInfo.name}" (${rows.length.toLocaleString()} rows) for JOINs.`);
      } catch (err: any) {
        toast.error(err?.message || "Failed to mount secondary SQL table.");
      } finally {
        setIsMountingTable(false);
      }
    },
    [localDatasets, session?.access_token]
  );

  const handleUnmountSecondaryTable = useCallback((tableName: string) => {
    setMountedTables((prev) => prev.filter((t) => t.tableName !== tableName));
    toast.info(`Removed "${tableName}" from mounted SQL tables.`);
  }, []);

  // Notebook parameter CRUD handlers
  const handleAddParameter = useCallback(
    (param: Omit<NotebookParameter, "id">) => {
      const nextParam: NotebookParameter = { ...param, id: `param-${Date.now()}` };
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId ? nb : { ...nb, parameters: [...(nb.parameters || []), nextParam] }
        )
      );
      toast.success(`Added parameter "${param.name}". Use {{${param.name}}} in SQL or params["${param.name}"] in Python.`);
    },
    [activeNbId, setNotebooks]
  );

  const handleUpdateParameter = useCallback(
    (paramId: string, value: string) => {
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : {
                ...nb,
                parameters: (nb.parameters || []).map((p) => (p.id === paramId ? { ...p, value } : p)),
              }
        )
      );
    },
    [activeNbId, setNotebooks]
  );

  const handleDeleteParameter = useCallback(
    (paramId: string) => {
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : { ...nb, parameters: (nb.parameters || []).filter((p) => p.id !== paramId) }
        )
      );
    },
    [activeNbId, setNotebooks]
  );

  const updateNotebooksWithUndo = useCallback(
    (newNotebooks: Notebook[]) => {
      setUndoStack((prev) => [...prev.slice(-29), notebooks]);
      setRedoStack([]);
      setNotebooks(newNotebooks);
    },
    [notebooks, setNotebooks]
  );

  const handleUndo = () => {
    if (undoStack.length === 0) {
      toast.info("Nothing to undo.");
      return;
    }
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, notebooks]);
    setNotebooks(previous);
    toast.success("Undid last change.");
  };

  const handleRedo = () => {
    if (redoStack.length === 0) {
      toast.info("Nothing to redo.");
      return;
    }
    const nextState = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, notebooks]);
    setNotebooks(nextState);
    toast.success("Redid change.");
  };

  const handleCreateNotebook = (templateCells?: Cell[], title?: string) => {
    const newId = `nb-${Date.now()}`;
    const name = title || newNbTitle.trim() || `Notebook ${notebooks.length + 1}`;
    const defaultCells: Cell[] = templateCells
      ? templateCells.map((c, idx) => ({ ...c, id: `c-${Date.now()}-${idx}` }))
      : [
          {
            id: `c-${Date.now()}-1`,
            type: "markdown",
            code: `# ${name}\n*Python & SQL analysis grounded in the attached dataset.*`,
            output: {
              type: "markdown",
              text: `# ${name}\n*Python & SQL analysis grounded in the attached dataset.*`,
            },
          },
          {
            id: `c-${Date.now()}-2`,
            type: "sql",
            code: "SELECT *\nFROM dataset\nLIMIT 15;",
          },
          {
            id: `c-${Date.now()}-3`,
            type: "python",
            code: "# Start analysis\nprint(df.shape)\ndf.head(10)",
          },
        ];

    const newNb: Notebook = {
      id: newId,
      name,
      updatedAt: new Date().toISOString(),
      cells: defaultCells,
    };

    updateNotebooksWithUndo([...notebooks, newNb]);
    setActiveNbId(newId);
    setNewNotebookModal(false);
    setNewNbTitle("");
    toast.success(`Created notebook: "${name}"`);
  };

  const handleRenameNotebook = (nbId: string) => {
    if (!renameTitle.trim()) return;
    updateNotebooksWithUndo(notebooks.map((nb) => (nb.id === nbId ? { ...nb, name: renameTitle.trim() } : nb)));
    setRenamingNbId(null);
    setRenameTitle("");
    toast.success("Notebook renamed.");
  };

  const handleInlineRenameActiveNotebook = (newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    updateNotebooksWithUndo(notebooks.map((nb) => (nb.id === activeNb.id ? { ...nb, name: clean } : nb)));
    toast.success(`Renamed notebook to "${clean}".`);
  };

  const handleDuplicateNotebook = (nbId: string) => {
    const target = notebooks.find((n) => n.id === nbId);
    if (!target) return;
    const dupId = `nb-${Date.now()}`;
    const dupName = `${target.name} (Copy)`;
    const dupCells = target.cells.map((c, i) => ({ ...c, id: `c-${Date.now()}-${i}` }));
    updateNotebooksWithUndo([
      ...notebooks,
      { id: dupId, name: dupName, updatedAt: new Date().toISOString(), cells: dupCells },
    ]);
    setActiveNbId(dupId);
    toast.success(`Duplicated notebook: "${dupName}"`);
  };

  const handleDeleteNotebook = async (nbId: string) => {
    if (notebooks.length <= 1) {
      toast.error("Cannot delete the last remaining notebook.");
      return;
    }
    const target = notebooks.find((n) => n.id === nbId);
    const filtered = notebooks.filter((n) => n.id !== nbId);
    updateNotebooksWithUndo(filtered);
    if (activeNbId === nbId) setActiveNbId(filtered[0].id);

    if (target?.savedId && session?.access_token) {
      fetch(`/api/v1/notebook/saved/${encodeURIComponent(target.savedId)}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      }).catch(() => {});
    }
    toast.success("Deleted notebook.");
  };

  const handleAutoSave = async () => {
    saveNotebooksToLocalStorage();
    if (session?.access_token && activeNb) {
      await syncActiveNotebookToServer(activeNb);
    }
    toast.success("Notebook saved.");
  };

  const createSnapshot = () => {
    if (!snapshotName.trim()) {
      toast.error("Enter a name for this version snapshot.");
      return;
    }
    const newSnapshot: NotebookSnapshot = {
      id: `snap-${Date.now()}`,
      name: snapshotName.trim(),
      timestamp: `${new Date().toLocaleTimeString()} (${new Date().toLocaleDateString()})`,
      data: JSON.parse(JSON.stringify(notebooks)),
    };
    const updated = [newSnapshot, ...snapshots];
    setSnapshots(updated);
    localStorage.setItem("vivexa_notebook_snapshots", JSON.stringify(updated));
    setSnapshotName("");
    toast.success(`Saved snapshot "${newSnapshot.name}".`);
  };

  const restoreSnapshot = (snap: NotebookSnapshot) => {
    updateNotebooksWithUndo(snap.data);
    toast.success(`Restored snapshot "${snap.name}".`);
  };

  const updateCellCode = useCallback(
    (cellId: string, code: string) => {
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : { ...nb, cells: nb.cells.map((c) => (c.id === cellId ? { ...c, code } : c)) }
        )
      );
    },
    [activeNbId, setNotebooks]
  );

  const updateCellType = useCallback(
    (cellId: string, type: "python" | "sql" | "markdown") => {
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : { ...nb, cells: nb.cells.map((c) => (c.id === cellId ? { ...c, type } : c)) }
        )
      );
    },
    [activeNbId, setNotebooks]
  );

  const insertCellAt = useCallback(
    (index: number, type: "python" | "sql" | "markdown", initialCode = "") => {
      const newCell: Cell = {
        id: `c-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type,
        code:
          initialCode ||
          (type === "markdown"
            ? "## Analysis Notes\n"
            : type === "sql"
              ? "SELECT * FROM dataset LIMIT 15;"
              : "# Python analysis\ndf.head(10)"),
      };
      const updatedCells = [...activeNb.cells];
      updatedCells.splice(index, 0, newCell);
      updateNotebooksWithUndo(
        notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
      );
      return newCell.id;
    },
    [activeNb.cells, activeNbId, notebooks, updateNotebooksWithUndo]
  );

  const handleInsertColumnIntoActiveCell = useCallback(
    (columnName: string) => {
      const targetId = activeFocusedCellId || activeNb.cells.find((c) => c.type !== "markdown")?.id;
      if (!targetId) {
        navigator.clipboard?.writeText(columnName).catch(() => {});
        toast.success(`Copied column "${columnName}"`);
        return;
      }
      const cell = activeNb.cells.find((c) => c.id === targetId);
      if (!cell) return;
      const snippet = cell.type === "python" ? `df["${columnName}"]` : `"${columnName}"`;
      const separator = cell.code && !cell.code.endsWith("\n") && !cell.code.endsWith(" ") ? " " : "";
      updateCellCode(targetId, `${cell.code}${separator}${snippet}`);
      toast.success(`Inserted ${snippet}`);
    },
    [activeFocusedCellId, activeNb.cells, updateCellCode]
  );

  const handleInsertVariableIntoActiveCell = useCallback(
    (varName: string) => {
      const targetId = activeFocusedCellId || activeNb.cells.find((c) => c.type === "python")?.id;
      if (!targetId) {
        navigator.clipboard?.writeText(varName).catch(() => {});
        toast.success(`Copied "${varName}"`);
        return;
      }
      const cell = activeNb.cells.find((c) => c.id === targetId);
      if (!cell) return;
      const separator = cell.code && !cell.code.endsWith("\n") && !cell.code.endsWith(" ") ? "\n" : "";
      updateCellCode(targetId, `${cell.code}${separator}${varName}`);
      toast.success(`Inserted ${varName}`);
    },
    [activeFocusedCellId, activeNb.cells, updateCellCode]
  );

  const handleQuickSqlPreview = useCallback(() => {
    const previewCols = datasetSchema.slice(0, 6).map((c) => `"${c.name}"`).join(", ");
    const sqlQuery = previewCols
      ? `SELECT ${previewCols}\nFROM dataset\nLIMIT 25;`
      : "SELECT *\nFROM dataset\nLIMIT 25;";
    const newId = insertCellAt(activeNb.cells.length, "sql", sqlQuery);
    setActiveFocusedCellId(newId);
    setTimeout(() => {
      document.getElementById(newId)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }, [datasetSchema, insertCellAt, activeNb.cells.length]);

  const handleInsertJoinTemplate = useCallback(
    (tableName: string) => {
      const mounted = mountedTables.find((t) => t.tableName === tableName);
      const primaryCols = new Set(datasetSchema.map((c) => c.name));
      const sharedCol = mounted?.columns.find((c) => primaryCols.has(c)) || datasetSchema[0]?.name || "id";
      const rightCol = mounted?.columns.includes(sharedCol) ? sharedCol : mounted?.columns[0] || "id";
      const joinSql = [
        `-- Multi-table DuckDB SQL JOIN between primary dataset and ${tableName}`,
        `SELECT a.*, b.*`,
        `FROM dataset AS a`,
        `LEFT JOIN ${tableName} AS b`,
        `  ON a."${sharedCol}" = b."${rightCol}"`,
        `LIMIT 50;`,
      ].join("\n");
      const newId = insertCellAt(activeNb.cells.length, "sql", joinSql);
      setActiveFocusedCellId(newId);
      setTimeout(() => {
        document.getElementById(newId)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    },
    [mountedTables, datasetSchema, insertCellAt, activeNb.cells.length]
  );

  const executeCell = useCallback(
    async (cellId: string) => {
      const latestNotebooks = useWorkspaceStore.getState().notebooks;
      const latestNb = latestNotebooks.find((n) => n.id === activeNbId) || activeNb;
      const controller = new AbortController();
      abortControllersRef.current[cellId] = controller;
      executionCounterRef.current += 1;
      const currentExecCount = executionCounterRef.current;

      await runNotebookCell({
        cellId,
        activeNb: latestNb,
        activeNbId,
        selectedDatasetId,
        selectedDataset,
        datasetRows: useWorkspaceStore.getState().activeDatasetRows,
        lastSqlRows: lastSqlRowsRef.current,
        lastSqlKey: lastSqlKeyRef.current,
        parameters: latestNb.parameters || [],
        executionCount: currentExecCount,
        accessToken: session?.access_token,
        controller,
        setNotebooks,
        setMarkdownEditModes,
        setCellExecutionMeta,
        setKernelVariables,
        setKernelStatus,
        onSqlResultRows: (rows, columns) => {
          lastSqlRowsRef.current = rows;
          lastSqlKeyRef.current = `sql-${Date.now()}-${rows.length}`;
          setLastSqlRowsState(rows);
          setLastSqlMeta({ rowCount: rows.length, columns });
          const currentVars = useWorkspaceStore.getState().kernelVariables;
          setKernelVariables({
            ...currentVars,
            sql_df: {
              type: "DataFrame",
              summary: `DataFrame (${rows.length.toLocaleString()} × ${columns.length}) from SQL`,
            },
          });
        },
        onRecordHistory: (entry) => {
          setRunHistory((prev) => [entry, ...prev].slice(0, 25));
        },
        onToastError: (msg) => toast.error(msg),
        onCleanupController: () => {
          delete abortControllersRef.current[cellId];
        },
      });
    },
    [
      activeNb,
      activeNbId,
      selectedDatasetId,
      selectedDataset,
      session?.access_token,
      setNotebooks,
      setKernelVariables,
      setKernelStatus,
    ]
  );

  const runCellSequence = useCallback(
    async (cellIds: string[]) => {
      for (const id of cellIds) {
        await executeCell(id);
      }
    },
    [executeCell]
  );

  const handleExplainSqlCell = useCallback(
    async (cellId: string) => {
      const latestNotebooks = useWorkspaceStore.getState().notebooks;
      const latestNb = latestNotebooks.find((n) => n.id === activeNbId) || activeNb;
      const cell = latestNb.cells.find((c) => c.id === cellId);
      if (!cell || cell.type !== "sql") return;

      const res = await explainSqlCell(
        cell.code,
        useWorkspaceStore.getState().activeDatasetRows,
        selectedDataset?.name,
        latestNb.parameters || []
      );

      if (!res.success || !res.plan) {
        toast.error(res.error || "Could not generate DuckDB EXPLAIN plan.");
        return;
      }

      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : {
                ...nb,
                cells: nb.cells.map((c) => {
                  if (c.id !== cellId) return c;
                  return {
                    ...c,
                    output: c.output
                      ? { ...c.output, explainPlan: res.plan }
                      : {
                          type: "text" as const,
                          engine: "DuckDB-WASM",
                          text: "EXPLAIN query plan generated.",
                          explainPlan: res.plan,
                        },
                  };
                }),
              }
        )
      );
      toast.success("Generated DuckDB physical execution plan.");
    },
    [activeNb, activeNbId, selectedDataset?.name, setNotebooks]
  );

  const handleAnalyzeSqlInPython = useCallback(
    (afterCellId?: string) => {
      const latestCells = useWorkspaceStore.getState().notebooks.find((n) => n.id === activeNbId)?.cells || activeNb.cells;
      const idx = afterCellId ? latestCells.findIndex((c) => c.id === afterCellId) : latestCells.length - 1;
      const insertIdx = idx !== -1 ? idx + 1 : latestCells.length;
      const pyCode = [
        "# Analyze latest SQL query output (bound automatically as sql_df)",
        "print(f'sql_df shape: {sql_df.shape[0]:,} rows x {sql_df.shape[1]} columns')",
        "sql_df.describe(include='all').T",
      ].join("\n");
      const newId = insertCellAt(insertIdx, "python", pyCode);
      setActiveFocusedCellId(newId);
      toast.success("Added Python analysis cell connected to sql_df.");
      setTimeout(() => {
        document.getElementById(newId)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    },
    [activeNb.cells, activeNbId, insertCellAt]
  );

  const cancelCellExecution = (cellId: string) => {
    if (abortControllersRef.current[cellId]) {
      abortControllersRef.current[cellId].abort();
      delete abortControllersRef.current[cellId];
    }
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id !== activeNbId
          ? nb
          : {
              ...nb,
              cells: nb.cells.map((c) =>
                c.id === cellId
                  ? { ...c, isExecuting: false, output: { type: "text", text: "Execution cancelled by user." } }
                  : c
              ),
            }
      )
    );
    toast.info("Cell execution cancelled.");
    setKernelStatus("Idle");
  };

  const focusCellInDOM = (cellId: string, enterEditMode = false) => {
    setActiveFocusedCellId(cellId);
    focusCell(cellId);

    if (enterEditMode) {
      setNotebookMode("edit");
      setTimeout(() => {
        const cmContent = document.querySelector(
          `[data-cell-editor="${cellId}"] .cm-content`
        ) as HTMLElement | null;
        if (cmContent) {
          cmContent.focus();
          return;
        }
        const textarea = document.querySelector(`textarea[data-cell-id="${cellId}"]`) as HTMLTextAreaElement | null;
        if (textarea) {
          textarea.focus();
        }
      }, 40);
    } else {
      setNotebookMode("command");
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement) {
        activeEl.blur();
      }
    }

    setTimeout(() => {
      const el = document.getElementById(cellId);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top < 90 || rect.bottom > window.innerHeight - 50) {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    }, 60);
  };

  const runAndAdvanceCell = async (cellId: string) => {
    await executeCell(cellId);
    const currentCells = useWorkspaceStore.getState().notebooks.find((n) => n.id === activeNbId)?.cells || activeNb.cells;
    const idx = currentCells.findIndex((c) => c.id === cellId);
    if (idx !== -1) {
      if (idx < currentCells.length - 1) {
        focusCellInDOM(currentCells[idx + 1].id, true);
      } else {
        const newCellId = insertCellAt(currentCells.length, currentCells[idx].type === "sql" ? "sql" : "python", "");
        focusCellInDOM(newCellId, true);
      }
    }
  };

  const runInPlaceCell = async (cellId: string) => {
    await executeCell(cellId);
  };

  const runAndInsertBelow = async (cellId: string) => {
    await executeCell(cellId);
    const currentCells = useWorkspaceStore.getState().notebooks.find((n) => n.id === activeNbId)?.cells || activeNb.cells;
    const idx = currentCells.findIndex((c) => c.id === cellId);
    const insertIdx = idx !== -1 ? idx + 1 : currentCells.length;
    const newCellId = insertCellAt(insertIdx, "python", "");
    focusCellInDOM(newCellId, true);
  };

  const insertCellAbove = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId || activeNb.cells[0]?.id;
    const idx = targetId ? activeNb.cells.findIndex((c) => c.id === targetId) : 0;
    const insertIdx = idx !== -1 ? Math.max(0, idx) : 0;
    const newCellId = insertCellAt(insertIdx, "python", "");
    focusCellInDOM(newCellId, true);
  };

  const insertCellBelow = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId || activeNb.cells[activeNb.cells.length - 1]?.id;
    const idx = targetId ? activeNb.cells.findIndex((c) => c.id === targetId) : activeNb.cells.length - 1;
    const insertIdx = idx !== -1 ? idx + 1 : activeNb.cells.length;
    const newCellId = insertCellAt(insertIdx, "python", "");
    focusCellInDOM(newCellId, true);
  };

  const deleteCell = (cellId: string) => {
    updateNotebooksWithUndo(
      notebooks.map((nb) => (nb.id !== activeNbId ? nb : { ...nb, cells: nb.cells.filter((c) => c.id !== cellId) }))
    );
    toast.success("Deleted cell.");
  };

  const deleteActiveCell = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId;
    if (!targetId) return;
    const idx = activeNb.cells.findIndex((c) => c.id === targetId);
    if (idx === -1) return;
    const neighborCell = activeNb.cells[idx + 1] || activeNb.cells[idx - 1];
    deleteCell(targetId);
    if (neighborCell) focusCellInDOM(neighborCell.id, false);
  };

  const copyActiveCell = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId;
    if (!targetId) return;
    const cell = activeNb.cells.find((c) => c.id === targetId);
    if (!cell) return;
    setCopiedCell({ ...cell });
    toast.info("Copied cell.");
  };

  const pasteActiveCell = (cellId?: string | null) => {
    if (!copiedCell) {
      toast.error("Clipboard buffer is empty.");
      return;
    }
    const targetId = cellId || activeFocusedCellId;
    const idx = targetId ? activeNb.cells.findIndex((c) => c.id === targetId) : activeNb.cells.length - 1;
    const insertIdx = idx !== -1 ? idx + 1 : activeNb.cells.length;
    const newCellId = `c-${Date.now()}`;
    const updatedCells = [...activeNb.cells];
    updatedCells.splice(insertIdx, 0, { ...copiedCell, id: newCellId, output: undefined });
    updateNotebooksWithUndo(
      notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
    );
    focusCellInDOM(newCellId, false);
  };

  const cutActiveCell = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId;
    if (!targetId) return;
    const cell = activeNb.cells.find((c) => c.id === targetId);
    if (!cell) return;
    setCopiedCell({ ...cell });
    deleteActiveCell(targetId);
  };

  const moveCell = (cellId: string, direction: "up" | "down") => {
    const idx = activeNb.cells.findIndex((c) => c.id === cellId);
    if (idx === -1) return;
    const newIdx = direction === "up" ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= activeNb.cells.length) return;
    const newCells = [...activeNb.cells];
    [newCells[idx], newCells[newIdx]] = [newCells[newIdx], newCells[idx]];
    setNotebooks(notebooks.map((nb) => (nb.id !== activeNbId ? nb : { ...nb, cells: newCells })));
  };

  const restartKernel = async () => {
    setKernelStatus("Restarting");
    setIsSandboxResetting(true);
    executionCounterRef.current = 0;
    setCellExecutionMeta({});
    lastSqlRowsRef.current = [];
    lastSqlKeyRef.current = "";
    setLastSqlRowsState([]);
    setLastSqlMeta(null);
    await pyodideSandbox.resetSandbox();
    const rowCount = activeDatasetRows.length;
    const colCount = rowCount > 0 ? Object.keys(activeDatasetRows[0]).length : 0;
    setKernelVariables({
      df: {
        type: "DataFrame",
        summary: rowCount > 0 ? `DataFrame (${rowCount.toLocaleString()} × ${colCount})` : "Empty DataFrame",
      },
      metadata: { type: "dict", summary: selectedDataset?.name || "Dataset metadata" },
      schema: { type: "dict", summary: `${colCount} columns` },
    });
    setIsSandboxResetting(false);
    setKernelStatus("Idle");
    toast.success("Python & SQL kernel restarted.");
  };

  // Global Jupyter Command Mode shortcuts (properly ignoring CodeMirror & inputs while typing!)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const cellEditorEl = activeEl?.closest("[data-cell-editor]") as HTMLElement | null;
      const isInsideCodeEditor = Boolean(
        cellEditorEl ||
          activeEl?.closest(".cm-editor") ||
          activeEl?.isContentEditable ||
          (activeEl?.tagName === "TEXTAREA" && activeEl.hasAttribute("data-cell-id"))
      );
      const isOtherInput =
        !isInsideCodeEditor &&
        Boolean(activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.tagName === "SELECT"));

      if (isOtherInput && e.key !== "Escape") return;

      const currentCellId =
        cellEditorEl?.getAttribute("data-cell-editor") ||
        (activeEl?.tagName === "TEXTAREA" ? activeEl.getAttribute("data-cell-id") : null) ||
        activeFocusedCellId ||
        activeNb.cells[0]?.id;

      // Save shortcut
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleAutoSave();
        return;
      }

      // Ctrl+M Jupyter chord
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setNotebookMode("command");
        if (activeEl instanceof HTMLElement) activeEl.blur();
        setCtrlMChordActive(true);
        if (ctrlMTimerRef.current) clearTimeout(ctrlMTimerRef.current);
        ctrlMTimerRef.current = setTimeout(() => setCtrlMChordActive(false), 2200);
        return;
      }

      if (ctrlMChordActive) {
        const key = e.key.toLowerCase();
        let handled = true;
        if (key === "a") insertCellAbove(currentCellId);
        else if (key === "b") insertCellBelow(currentCellId);
        else if (key === "d") deleteActiveCell(currentCellId);
        else if (key === "m" && currentCellId) updateCellType(currentCellId, "markdown");
        else if (key === "y" && currentCellId) updateCellType(currentCellId, "python");
        else if (key === "q" && currentCellId) updateCellType(currentCellId, "sql");
        else if (key === "c") copyActiveCell(currentCellId);
        else if (key === "v") pasteActiveCell(currentCellId);
        else if (key === "x") cutActiveCell(currentCellId);
        else if (key === "k" || key === "arrowup") {
          const idx = activeNb.cells.findIndex((c) => c.id === currentCellId);
          if (idx > 0) focusCellInDOM(activeNb.cells[idx - 1].id, false);
        } else if (key === "j" || key === "arrowdown") {
          const idx = activeNb.cells.findIndex((c) => c.id === currentCellId);
          if (idx !== -1 && idx < activeNb.cells.length - 1) focusCellInDOM(activeNb.cells[idx + 1].id, false);
        } else if (key === "h") modalStore.openModal("showKeyboardShortcuts");
        else if (key === "i") restartKernel();
        else handled = false;

        if (handled) {
          e.preventDefault();
          setCtrlMChordActive(false);
          if (ctrlMTimerRef.current) clearTimeout(ctrlMTimerRef.current);
          return;
        }
      }

      // If user is typing inside CodeMirror or a cell textarea, only intercept Escape (run shortcuts are handled by cell editor)
      if (isInsideCodeEditor) {
        if (e.key === "Escape") {
          e.preventDefault();
          setNotebookMode("command");
          if (activeEl instanceof HTMLElement) activeEl.blur();
          if (currentCellId) focusCellInDOM(currentCellId, false);
        }
        return;
      }

      // Run shortcuts when in Command Mode
      if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (currentCellId) runAndAdvanceCell(currentCellId);
        return;
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (currentCellId) runInPlaceCell(currentCellId);
        return;
      }
      if (e.key === "Enter" && e.altKey) {
        e.preventDefault();
        if (currentCellId) runAndInsertBelow(currentCellId);
        return;
      }

      const now = Date.now();
      const lastKey = lastKeyPressRef.current;
      const key = e.key.toLowerCase();

      if (e.key === "Enter") {
        e.preventDefault();
        if (currentCellId) focusCellInDOM(currentCellId, true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setNotebookMode("command");
      } else if (key === "a" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        insertCellAbove(currentCellId);
      } else if (key === "b" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        insertCellBelow(currentCellId);
      } else if (key === "d" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (lastKey.key === "d" && now - lastKey.time < 900) {
          deleteActiveCell(currentCellId);
          lastKeyPressRef.current = { key: "", time: 0 };
        } else {
          lastKeyPressRef.current = { key: "d", time: now };
          toast.info("Press 'd' again to delete cell");
        }
      } else if (key === "0" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (lastKey.key === "0" && now - lastKey.time < 900) {
          restartKernel();
          lastKeyPressRef.current = { key: "", time: 0 };
        } else {
          lastKeyPressRef.current = { key: "0", time: now };
          toast.info("Press '0' again to restart kernel");
        }
      } else if (key === "y" && !e.ctrlKey && !e.metaKey && currentCellId) {
        e.preventDefault();
        updateCellType(currentCellId, "python");
      } else if (key === "m" && !e.ctrlKey && !e.metaKey && currentCellId) {
        e.preventDefault();
        updateCellType(currentCellId, "markdown");
      } else if (key === "q" && !e.ctrlKey && !e.metaKey && currentCellId) {
        e.preventDefault();
        updateCellType(currentCellId, "sql");
      } else if (key === "c" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        copyActiveCell(currentCellId);
      } else if (key === "v" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        pasteActiveCell(currentCellId);
      } else if (key === "x" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        cutActiveCell(currentCellId);
      } else if (key === "z" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === "k" || e.key === "ArrowUp") && !e.shiftKey) {
        e.preventDefault();
        const idx = activeNb.cells.findIndex((c) => c.id === currentCellId);
        if (idx > 0) focusCellInDOM(activeNb.cells[idx - 1].id, false);
      } else if ((key === "j" || e.key === "ArrowDown") && !e.shiftKey) {
        e.preventDefault();
        const idx = activeNb.cells.findIndex((c) => c.id === currentCellId);
        if (idx !== -1 && idx < activeNb.cells.length - 1) focusCellInDOM(activeNb.cells[idx + 1].id, false);
      } else if ((key === "k" || e.key === "ArrowUp") && e.shiftKey && currentCellId) {
        e.preventDefault();
        moveCell(currentCellId, "up");
      } else if ((key === "j" || e.key === "ArrowDown") && e.shiftKey && currentCellId) {
        e.preventDefault();
        moveCell(currentCellId, "down");
      } else if (key === "f" || ((e.ctrlKey || e.metaKey) && key === "f")) {
        e.preventDefault();
        setShowFindReplace((prev) => !prev);
      } else if (key === "h" || e.key === "?") {
        e.preventDefault();
        modalStore.openModal("showKeyboardShortcuts");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [notebooks, activeNbId, selectedDatasetId, activeFocusedCellId, ctrlMChordActive, copiedCell, undoStack]);

  // Install package directly into browser Pyodide WASM runtime via loadPackage / micropip
  const installPackageByName = async (packageName: string) => {
    const cleanPkg = packageName.trim();
    if (!cleanPkg) return;
    try {
      const res = await pyodideSandbox.installPackage(cleanPkg);
      if (res.success) {
        setInstalledPackages(res.installedPackages);
        toast.success(`Installed "${cleanPkg}" into Python WASM runtime.`);
      } else {
        toast.error(res.error || `Could not install "${cleanPkg}".`);
      }
    } catch (err: any) {
      toast.error(`Package install failed: ${err?.message || "Unknown error"}`);
    }
  };

  const handlePackageInstall = async () => {
    if (!customPackageName.trim()) return;
    setInstallingPackage(true);
    toast.info(`Installing ${customPackageName.trim()} via Pyodide...`);
    await installPackageByName(customPackageName);
    setCustomPackageName("");
    setInstallingPackage(false);
  };

  const handleAiAutoFix = async (cellId: string, errMessage: string) => {
    const quota = checkAndConsumeQuota(1, (session?.user as any)?.id);
    if (!quota.allowed) {
      triggerLimitModal();
      toast.error("Monthly AI API quota limit reached for your plan.");
      return;
    }

    toast.info("AI Error Doctor analyzing trace & generating fix...");
    const cell = activeNb.cells.find((c) => c.id === cellId);
    if (!cell) return;

    try {
      const response = await fetch("/api/v1/notebook/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          mode: "fix_error",
          cellCode: cell.code,
          cellType: cell.type,
          cellError: cell.output?.error || { message: errMessage },
          allCells: activeNb.cells,
          datasetMeta: selectedDataset
            ? {
                name: selectedDataset.name,
                columns: datasetSchema.map((c) => c.name),
                rows: activeDatasetRows.length || selectedDataset.row_count,
              }
            : null,
        }),
      });

      const resJson = await response.json();
      if (resJson.success && resJson.data) {
        const {
          repaired_code,
          root_cause,
          suggested_fix_summary,
          requires_package_install,
          package_name,
          target_type,
        } = resJson.data;

        if (requires_package_install && package_name) {
          toast.info(`Installing required Python package: ${package_name}...`);
          await installPackageByName(package_name);
        }

        if (repaired_code) {
          const cleanCode = extractCodeFromMarkdown(repaired_code);
          const drifts = detectMetricDrift(cleanCode, governedMetrics);
          if (drifts.length > 0) {
            toast.warning(`Metric Layer Drift: ${drifts[0].reason}`);
          }
          updateCellCode(cellId, cleanCode);
          if (
            target_type &&
            (target_type === "python" || target_type === "sql" || target_type === "markdown") &&
            target_type !== cell.type
          ) {
            updateCellType(cellId, target_type);
          }
          toast.success(`Repaired: ${suggested_fix_summary || "Updated cell code"}`);
          setTimeout(() => executeCell(cellId), 250);
        } else {
          toast.error(`Root Cause: ${root_cause || "Unable to generate repair."}`);
        }
      } else {
        throw new Error(resJson.error || "Unable to generate repair suggestions.");
      }
    } catch (e: any) {
      toast.error("AI Repair failed: " + e.message);
    }
  };

  const handleQuickAiAction = async (
    cellId: string,
    action: "explain" | "optimize" | "visualize" | "fix" | "docstring"
  ) => {
    const cell = activeNb.cells.find((c) => c.id === cellId);
    if (!cell) return;

    if (action === "fix") {
      handleAiAutoFix(cellId, cell.output?.error?.message || "runtime error");
      return;
    }

    const quota = checkAndConsumeQuota(1, (session?.user as any)?.id);
    if (!quota.allowed) {
      triggerLimitModal();
      toast.error("Monthly AI API quota limit reached for your plan.");
      return;
    }

    toast.info(`Running AI ${action}...`);
    const modeMap: Record<string, string> = {
      explain: "explain_cell",
      optimize: "refactor_cell",
      visualize: "generate_cell",
      docstring: "explain_cell",
    };
    const promptMap: Record<string, string> = {
      explain: "Explain this cell concisely in Markdown bullet points.",
      optimize: "Optimize this code for vectorization, readability, and performance.",
      visualize: `Generate a matplotlib chart in Python based on this logic and dataset columns (${datasetSchema.map((c) => c.name).join(", ")}).`,
      docstring: "Write a brief Markdown heading and executive summary describing what this cell computes.",
    };

    try {
      const response = await fetch("/api/v1/notebook/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          mode: modeMap[action],
          prompt: [governedMetricsBlock, promptMap[action]].filter(Boolean).join("\n\n"),
          cellCode: cell.code,
          cellType: cell.type,
          allCells: activeNb.cells,
          datasetMeta: selectedDataset
            ? {
                name: selectedDataset.name,
                columns: datasetSchema.map((c) => c.name),
                rows: activeDatasetRows.length || selectedDataset.row_count,
              }
            : null,
        }),
      });

      const result = await response.json();
      if (!result.success || !result.data) {
        throw new Error(result.error || "Copilot action failed.");
      }

      const data = result.data;
      const cellIdx = activeNb.cells.findIndex((c) => c.id === cellId);

      if (action === "explain" || action === "docstring") {
        const mdText = data.explanation || data.text || "";
        if (mdText) {
          insertCellAt(Math.max(0, cellIdx), "markdown", mdText);
          toast.success("Inserted Markdown summary.");
        }
      } else if (action === "optimize") {
        const optimized = extractCodeFromMarkdown(data.new_code || data.code || data.text || "");
        if (optimized) {
          updateCellCode(cellId, optimized);
          toast.success("Optimized cell code.");
        }
      } else if (action === "visualize") {
        const plotCode = extractCodeFromMarkdown(data.code || data.new_code || data.code_snippet || data.text || "");
        if (plotCode) {
          insertCellAt(cellIdx + 1, "python", plotCode);
          toast.success("Added visualization cell.");
        }
      }
    } catch (e: any) {
      toast.error(`AI Action failed: ${e.message}`);
    }
  };

  const handleAiGenerate = async () => {
    if (!aiPrompt.trim()) return;
    const quota = checkAndConsumeQuota(1, (session?.user as any)?.id);
    if (!quota.allowed) {
      triggerLimitModal();
      toast.error("Monthly AI API quota limit reached for your plan.");
      return;
    }

    toast.info("Generating notebook code...");
    try {
      const response = await fetch("/api/v1/notebook/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          mode: "generate_cell",
          prompt: [governedMetricsBlock, aiPrompt].filter(Boolean).join("\n\n"),
          allCells: activeNb.cells,
          datasetMeta: selectedDataset
            ? {
                name: selectedDataset.name,
                columns: datasetSchema.map((c) => c.name),
                rows: activeDatasetRows.length || selectedDataset.row_count,
              }
            : null,
        }),
      });
      const result = await response.json();
      if (result.success && result.data) {
        const data = result.data;
        const cleanCode = extractCodeFromMarkdown(data.code || data.code_snippet || data.text || "");
        const cellType: "python" | "sql" = data.cell_type === "sql" || data.snippet_type === "sql" ? "sql" : "python";
        if (targetCellId) {
          updateCellCode(targetCellId, cleanCode);
          updateCellType(targetCellId, cellType);
        } else {
          insertCellAt(activeNb.cells.length, cellType, cleanCode);
        }
        setAiModalOpen(false);
        setAiPrompt("");
        toast.success("Code generated and added.");
      } else {
        throw new Error(result.error || "Code generation failed.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate code.");
    }
  };

  const handleExport = (format: string) => {
    const { content, mimeType, fileName } = buildNotebookExportPayload(activeNb, format, selectedDataset?.name);
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported .${format}`);
  };

  const filteredCells = useMemo(() => {
    if (!searchQuery.trim()) return activeNb.cells;
    return activeNb.cells.filter((c) => c.code.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [activeNb.cells, searchQuery]);

  return (
    <div
      onMouseMove={(e) => updateCursor(e.clientX, e.clientY)}
      className="flex flex-col lg:flex-row gap-5 relative z-10 w-full max-w-[1600px] mx-auto pb-12"
    >
      {showLeftSidebar && (
        <NotebookLeftSidebar
          notebooks={notebooks}
          activeNbId={activeNb.id}
          activeNb={activeNb}
          renamingNbId={renamingNbId}
          renameTitle={renameTitle}
          localDatasets={localDatasets}
          selectedDatasetId={selectedDatasetId}
          selectedDataset={selectedDataset}
          datasetRowCount={activeDatasetRows.length}
          datasetSchema={datasetSchema}
          isLoadingDatasetRows={isLoadingDatasetRows}
          onInsertColumn={handleInsertColumnIntoActiveCell}
          onUploadLocalFile={handleUploadLocalFile}
          onQuickSqlPreview={handleQuickSqlPreview}
          mountedTables={mountedTables}
          isMountingTable={isMountingTable}
          onMountSecondaryTable={handleMountSecondaryTable}
          onUnmountSecondaryTable={handleUnmountSecondaryTable}
          onInsertJoinTemplate={handleInsertJoinTemplate}
          kernelStatus={kernelStatus}
          pyodideStatus={pyodideStatus}
          pyodideDetail={pyodideDetail}
          isSandboxResetting={isSandboxResetting}
          snapshots={snapshots}
          snapshotName={snapshotName}
          setActiveNbId={setActiveNbId}
          setNewNotebookModal={setNewNotebookModal}
          setRenamingNbId={setRenamingNbId}
          setRenameTitle={setRenameTitle}
          handleRenameNotebook={handleRenameNotebook}
          handleDuplicateNotebook={handleDuplicateNotebook}
          handleDeleteNotebook={handleDeleteNotebook}
          handleCreateNotebook={handleCreateNotebook}
          handleDatasetChange={handleDatasetChange}
          setShowSandboxPolicyModal={setShowSandboxPolicyModal}
          onRestartKernel={restartKernel}
          setSnapshotName={setSnapshotName}
          createSnapshot={createSnapshot}
          restoreSnapshot={restoreSnapshot}
        />
      )}

      <div className="flex-1 min-w-0 space-y-4">
        <NotebookToolbar
          activeNb={activeNb}
          kernelStatus={kernelStatus}
          pyodideStatus={pyodideStatus}
          selectedDatasetName={selectedDataset?.name}
          datasetRowCount={activeDatasetRows.length}
          datasetColumnCount={datasetSchema.length}
          showLeftSidebar={showLeftSidebar}
          setShowLeftSidebar={setShowLeftSidebar}
          showRightSidebar={showRightSidebar}
          setShowRightSidebar={setShowRightSidebar}
          showParametersBar={showParametersBar}
          setShowParametersBar={setShowParametersBar}
          parameterCount={(activeNb.parameters || []).length}
          onRenameActiveNotebook={handleInlineRenameActiveNotebook}
          isPresentationMode={isPresentationMode}
          setIsPresentationMode={setIsPresentationMode}
          setShowSnippetsDrawer={(val) =>
            val ? modalStore.openModal("showSnippetsDrawer") : modalStore.closeModal("showSnippetsDrawer")
          }
          setShowVariableInspectorModal={(val) =>
            val
              ? modalStore.openModal("showVariableInspectorModal")
              : modalStore.closeModal("showVariableInspectorModal")
          }
          setShowReactiveDAGModal={(val) =>
            val ? modalStore.openModal("showReactiveDAGModal") : modalStore.closeModal("showReactiveDAGModal")
          }
          setCopilotOpen={setCopilotOpen}
          runAllCells={() => {
            const runnableIds = activeNb.cells.map((c) => c.id);
            if (runnableIds.length === 0) return;
            toast.info(`Running ${runnableIds.length} cells in sequence...`);
            runCellSequence(runnableIds);
          }}
          restartKernel={restartKernel}
          clearAllOutputs={() => {
            setNotebooks((prev) =>
              prev.map((nb) =>
                nb.id !== activeNb.id ? nb : { ...nb, cells: nb.cells.map((c) => ({ ...c, output: undefined })) }
              )
            );
            toast.success("Cleared all outputs.");
          }}
          setShowKeyboardShortcuts={(val) =>
            val ? modalStore.openModal("showKeyboardShortcuts") : modalStore.closeModal("showKeyboardShortcuts")
          }
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          ctrlMChordActive={ctrlMChordActive}
          notebookMode={notebookMode}
          setNotebookMode={setNotebookMode}
          activeFocusedCellId={activeFocusedCellId}
          focusCellInDOM={focusCellInDOM}
          showFindReplace={showFindReplace}
          setShowFindReplace={setShowFindReplace}
          handleUndo={handleUndo}
          handleRedo={handleRedo}
          handleAutoSave={handleAutoSave}
          isAutosaving={isAutosaving}
          lastAutosavedAt={lastAutosavedAt}
          handleExport={handleExport}
        />

        {!isPresentationMode && (
          <NotebookParametersBar
            parameters={activeNb.parameters || []}
            isOpen={showParametersBar}
            onClose={() => setShowParametersBar(false)}
            onAddParameter={handleAddParameter}
            onUpdateParameter={handleUpdateParameter}
            onDeleteParameter={handleDeleteParameter}
            onApplyAndRunAll={() => {
              const runnableIds = activeNb.cells.filter((c) => c.type !== "markdown").map((c) => c.id);
              if (runnableIds.length === 0) return;
              toast.info(`Re-running ${runnableIds.length} cells with updated parameters...`);
              runCellSequence(runnableIds);
            }}
          />
        )}

        {isPresentationMode ? (
          <NotebookPresentationView
            notebook={activeNb}
            datasetName={selectedDataset?.name}
            onExit={() => setIsPresentationMode(false)}
          />
        ) : (
          <>
            {showFindReplace && (
              <div className="space-y-3">
                <NotebookFindReplaceBar
                  isOpen={showFindReplace}
                  onClose={() => setShowFindReplace(false)}
                  cells={activeNb.cells}
                  onReplaceInCell={(cId, newCode) => updateCellCode(cId, newCode)}
                  onReplaceAll={(searchTerm, replaceTerm) => {
                    if (!searchTerm) return;
                    const regex = new RegExp(searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
                    const updatedCells = activeNb.cells.map((c) => ({ ...c, code: c.code.replace(regex, replaceTerm) }));
                    updateNotebooksWithUndo(
                      notebooks.map((nb) => (nb.id === activeNb.id ? { ...nb, cells: updatedCells } : nb))
                    );
                  }}
                  onJumpToCell={(cId) => document.getElementById(cId)?.scrollIntoView({ behavior: "smooth" })}
                />
              </div>
            )}

            <NotebookCellList
              filteredCells={filteredCells}
              notebookMode={notebookMode}
              activeFocusedCellId={activeFocusedCellId}
              cellExecutionMeta={cellExecutionMeta}
              activeLocks={activeLocks}
              collaborators={collaborators}
              currentUserId={currentUserId}
              cellRuntimes={cellRuntimes}
              setCellRuntimes={setCellRuntimes}
              insertCellAt={(index, type) => {
                insertCellAt(index, type);
              }}
              executeCell={executeCell}
              explainSqlCellById={handleExplainSqlCell}
              analyzeSqlResultInPython={handleAnalyzeSqlInPython}
              runAndAdvanceCell={runAndAdvanceCell}
              runInPlaceCell={runInPlaceCell}
              runAndInsertBelow={runAndInsertBelow}
              setNotebookMode={setNotebookMode}
              setActiveFocusedCellId={setActiveFocusedCellId}
              cancelCellExecution={cancelCellExecution}
              runCellsAbove={(cellId) => {
                const idx = activeNb.cells.findIndex((c) => c.id === cellId);
                if (idx <= 0) {
                  toast.info("No cells above to run.");
                  return;
                }
                const aboveIds = activeNb.cells.slice(0, idx).map((c) => c.id);
                toast.info(`Running ${aboveIds.length} cells above in sequence...`);
                runCellSequence(aboveIds);
              }}
              runCellsBelow={(cellId) => {
                const idx = activeNb.cells.findIndex((c) => c.id === cellId);
                if (idx === -1 || idx === activeNb.cells.length - 1) {
                  toast.info("No cells below to run.");
                  return;
                }
                const belowIds = activeNb.cells.slice(idx + 1).map((c) => c.id);
                toast.info(`Running ${belowIds.length} cells below in sequence...`);
                runCellSequence(belowIds);
              }}
              updateCellCode={updateCellCode}
              updateCellType={updateCellType}
              duplicateCell={(cellId) => {
                const cell = activeNb.cells.find((c) => c.id === cellId);
                if (!cell) return;
                const idx = activeNb.cells.findIndex((c) => c.id === cellId);
                const newCells = [...activeNb.cells];
                newCells.splice(idx + 1, 0, { ...cell, id: `c-${Date.now()}`, output: undefined });
                updateNotebooksWithUndo(notebooks.map((nb) => (nb.id === activeNb.id ? { ...nb, cells: newCells } : nb)));
                toast.success("Cell duplicated.");
              }}
              deleteCell={deleteCell}
              moveCell={moveCell}
              setTargetCellId={setTargetCellId}
              setCopilotOpen={setCopilotOpen}
              handleQuickAiAction={handleQuickAiAction}
              focusCell={focusCell}
              setTyping={setTyping}
              clearOutput={(cellId) =>
                setNotebooks((prev) =>
                  prev.map((nb) =>
                    nb.id !== activeNb.id
                      ? nb
                      : { ...nb, cells: nb.cells.map((c) => (c.id === cellId ? { ...c, output: undefined } : c)) }
                  )
                )
              }
              codeSnippets={CODE_SNIPPETS}
              injectSnippet={(cellId, snippetCode) => {
                const cell = activeNb.cells.find((c) => c.id === cellId);
                if (!cell) return;
                updateCellCode(cellId, cell.code ? `${cell.code}\n\n${snippetCode}` : snippetCode);
                toast.success("Inserted snippet.");
              }}
              addCell={(type, initialCode?: string) => {
                insertCellAt(activeNb.cells.length, type, initialCode);
              }}
              onFixWithCopilot={(cellId, errorText) => {
                const cell = activeNb.cells.find((c) => c.id === cellId);
                modalStore.setDoctorErrorDetails({
                  cellId,
                  errorClass: cell?.output?.error?.error_class || "ExecutionException",
                  message: errorText || "ExecutionException",
                  line: cell?.output?.error?.line_number ?? null,
                  code: cell?.code || "",
                  traceback: cell?.output?.error?.traceback || errorText,
                });
                modalStore.openModal("showCodeDoctorDrawer");
              }}
            />
          </>
        )}
      </div>

      {showRightSidebar && (
        <NotebookRightSidebar
          showVariableExplorer={showVariableExplorer}
          setShowVariableExplorer={setShowVariableExplorer}
          kernelVariables={kernelVariables}
          onInsertVariable={handleInsertVariableIntoActiveCell}
          lastSqlMeta={lastSqlMeta}
          onCreateSqlDfCell={() => handleAnalyzeSqlInPython()}
          runHistory={runHistory}
          onClearRunHistory={() => setRunHistory([])}
          onLoadHistoryAsCell={(entry) => {
            const newId = insertCellAt(activeNb.cells.length, entry.cellType, entry.code);
            setActiveFocusedCellId(newId);
            setTimeout(() => {
              document.getElementById(newId)?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 60);
            toast.success(`Loaded ${entry.cellType.toUpperCase()} query into new cell.`);
          }}
          onJumpToCell={(cellId) => {
            focusCellInDOM(cellId, false);
          }}
          showPackageManager={showPackageManager}
          setShowPackageManager={setShowPackageManager}
          customPackageName={customPackageName}
          setCustomPackageName={setCustomPackageName}
          installingPackage={installingPackage}
          installedPackages={installedPackages}
          handlePackageInstall={handlePackageInstall}
          setShowKeyboardShortcuts={(val) =>
            val ? modalStore.openModal("showKeyboardShortcuts") : modalStore.closeModal("showKeyboardShortcuts")
          }
        />
      )}

      <NotebookInlineModals
        newNotebookModal={newNotebookModal}
        setNewNotebookModal={setNewNotebookModal}
        newNbTitle={newNbTitle}
        setNewNbTitle={setNewNbTitle}
        handleCreateNotebook={handleCreateNotebook}
        aiModalOpen={aiModalOpen}
        setAiModalOpen={setAiModalOpen}
        aiPrompt={aiPrompt}
        setAiPrompt={setAiPrompt}
        selectedDatasetName={selectedDataset?.name}
        handleAiGenerate={handleAiGenerate}
        showSandboxPolicyModal={showSandboxPolicyModal}
        setShowSandboxPolicyModal={setShowSandboxPolicyModal}
      />

      <NotebookCopilot
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        activeNotebook={activeNb}
        selectedDataset={selectedDataset}
        activeCellId={targetCellId}
        onUpdateCellCode={(cellId, newCode, newType) => {
          updateCellCode(cellId, newCode);
          if (newType) updateCellType(cellId, newType);
        }}
        onAddCell={(type, initialCode) => {
          insertCellAt(activeNb.cells.length, type, initialCode || "");
        }}
        onExecuteCell={executeCell}
        onInstallPackage={installPackageByName}
        sessionToken={session?.access_token}
      />

      <NotebookModalsProvider
        activeNbId={activeNb.id}
        cells={activeNb.cells}
        selectedDataset={selectedDataset}
        activeDatasetRows={activeDatasetRows}
        lastSqlRows={lastSqlRowsState}
        cellExecutionMeta={cellExecutionMeta}
        kernelVariables={kernelVariables}
        activeFocusedCellId={activeFocusedCellId}
        updateCellCode={updateCellCode}
        updateCellType={updateCellType}
        onAddCell={(type, code) => {
          insertCellAt(activeNb.cells.length, type, code);
        }}
        executeCell={executeCell}
      />
    </div>
  );
}
