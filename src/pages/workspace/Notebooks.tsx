import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore, Notebook, Cell } from "@/stores/workspaceStore";
import { useNotebookModalStore } from "@/stores/notebookModalStore";
import { useCollaborationStore } from "@/stores/collaborationStore";
import { supabase } from "@/lib/supabase";
import { checkAndConsumeQuota, triggerLimitModal } from "@/lib/limits";
import NotebookCopilot from "@/components/workspace/NotebookCopilot";
import { NotebookToolbar } from "@/components/workspace/notebooks/NotebookToolbar";
import { NotebookCellList } from "@/components/workspace/notebooks/NotebookCellList";
import { NotebookFindReplaceBar } from "@/components/workspace/NotebookFindReplaceBar";
import { NotebookPresentationView } from "@/components/workspace/NotebookPresentationView";
import { NotebookShortcutsModal } from "@/components/workspace/NotebookShortcutsModal";
import { NotebookModalsProvider } from "@/components/workspace/NotebookModalsProvider";
import { CollaborativeCursorOverlay } from "@/components/workspace/CollaborativeCursorOverlay";
import {
  CODE_SNIPPETS,
  extractCodeFromMarkdown,
  buildNotebookExportPayload,
} from "@/components/workspace/notebooks/notebookConstants";
import {
  NotebookLeftSidebar,
  NotebookRightSidebar,
  NotebookSnapshot,
} from "@/components/workspace/notebooks/NotebookSidebars";
import { NotebookInlineModals } from "@/components/workspace/notebooks/NotebookInlineModals";
import { runNotebookCell } from "@/components/workspace/notebooks/notebookExecutor";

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
    setNotebooks,
    setActiveNbId,
    setKernelVariables,
    setKernelStatus,
    setSelectedDatasetId,
    setSelectedDataset,
  } = useWorkspaceStore();

  const [showSandboxPolicyModal, setShowSandboxPolicyModal] = useState(false);
  const [isSandboxResetting, setIsSandboxResetting] = useState(false);
  const abortControllersRef = useRef<Record<string, AbortController>>({});

  const [searchQuery, setSearchQuery] = useState("");
  const [showVariableExplorer, setShowVariableExplorer] = useState(true);
  const [showPackageManager, setShowPackageManager] = useState(false);
  const [showKeyboardShortcuts, setShowKeyboardShortcuts] = useState(false);
  const [customPackageName, setCustomPackageName] = useState("");
  const [installingPackage, setInstallingPackage] = useState(false);

  const [isPresentationMode, setIsPresentationMode] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [activeFocusedCellId, setActiveFocusedCellId] = useState<string | null>(null);

  const [notebookMode, setNotebookMode] = useState<"command" | "edit">("command");
  const [ctrlMChordActive, setCtrlMChordActive] = useState(false);
  const [copiedCell, setCopiedCell] = useState<Cell | null>(null);
  const lastKeyPressRef = useRef<{ key: string; time: number }>({ key: "", time: 0 });
  const ctrlMTimerRef = useRef<NodeJS.Timeout | null>(null);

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
    } catch (e) {
      console.warn("localStorage write failed:", e);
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
  const autosaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hasHydratedNotebooksRef = useRef(false);

  const saveNotebooksToLocalStorage = useCallback(() => {
    try {
      setIsAutosaving(true);
      const now = new Date();
      localStorage.setItem("vivexa_notebooks_autosave", JSON.stringify(notebooks));
      localStorage.setItem("vivexa_notebook_active_id", activeNbId);
      localStorage.setItem("vivexa_notebooks_saved_at", now.toISOString());
      setLastAutosavedAt(now);
    } catch (err) {
      console.warn("[Notebooks] Local storage write failed:", err);
    } finally {
      setIsAutosaving(false);
    }
  }, [notebooks, activeNbId]);

  useEffect(() => {
    try {
      const savedRaw = localStorage.getItem("vivexa_notebooks_autosave");
      const savedActiveId = localStorage.getItem("vivexa_notebook_active_id");
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (notebooks.length === 0 || !notebooks.some((n) => n.cells?.length > 0)) {
            setNotebooks(parsed);
            if (savedActiveId && parsed.some((n: Notebook) => n.id === savedActiveId)) {
              setActiveNbId(savedActiveId);
            }
          }
        }
      }
    } catch (err) {
      console.warn("[Notebooks] Failed to hydrate from localStorage:", err);
    }
    hasHydratedNotebooksRef.current = true;
  }, []);

  useEffect(() => {
    if (!hasHydratedNotebooksRef.current || notebooks.length === 0) return;
    if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current);

    setIsAutosaving(true);
    autosaveTimeoutRef.current = setTimeout(() => {
      saveNotebooksToLocalStorage();
    }, 500);

    return () => {
      if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current);
    };
  }, [notebooks, activeNbId, saveNotebooksToLocalStorage]);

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

  const [, setMarkdownEditModes] = useState<Record<string, boolean>>({});
  const [localDatasets, setLocalDatasets] = useState<any[]>([]);
  const [undoStack, setUndoStack] = useState<Notebook[][]>([]);
  const [redoStack, setRedoStack] = useState<Notebook[][]>([]);
  const [cellExecutionMeta, setCellExecutionMeta] = useState<
    Record<string, { durationMs: number; timestamp: string }>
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

  const activeNb = useMemo(
    () =>
      notebooks.find((n) => n.id === activeNbId) ||
      notebooks[0] || { id: "nb-1", name: "Default Notebook", cells: [], updatedAt: "Just now" },
    [notebooks, activeNbId]
  );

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

  useEffect(() => {
    async function loadDatasets() {
      try {
        const { data, error } = await supabase
          .from("datasets")
          .select("*")
          .order("created_at", { ascending: false });
        if (!error && data) {
          setLocalDatasets(data);
          if (data.length > 0 && !selectedDatasetId) {
            setSelectedDatasetId(data[0].id);
            setSelectedDataset(data[0]);
          }
        }
      } catch (err) {
        console.error("Failed to load workspace datasets", err);
      }
    }
    loadDatasets();
  }, [user]);

  const handleDatasetChange = (datasetId: string) => {
    setSelectedDatasetId(datasetId);
    const ds = localDatasets.find((d) => d.id === datasetId);
    if (ds) {
      setSelectedDataset(ds);
      toast.success(`Attached active dataset: ${ds.name}`);
    }
  };

  const updateNotebooksWithUndo = (newNotebooks: Notebook[]) => {
    setUndoStack((prev) => [...prev, notebooks]);
    setRedoStack([]);
    setNotebooks(newNotebooks);
  };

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
    const defaultCells: Cell[] = templateCells || [
      {
        id: `c-${Date.now()}-1`,
        type: "markdown",
        code: `# ${name}\n*Data Science notebook grounded in dataset variables.*`,
      },
      {
        id: `c-${Date.now()}-2`,
        type: "python",
        code: `# Start analysis\nif df is not None:\n    print(df.head())\nelse:\n    print("No dataset selected.")`,
      },
    ];

    const newNb: Notebook = {
      id: newId,
      name,
      updatedAt: "Just now",
      cells: defaultCells,
    };

    updateNotebooksWithUndo([...notebooks, newNb]);
    setActiveNbId(newId);
    setNewNotebookModal(false);
    setNewNbTitle("");
    toast.success(`Created new notebook: "${name}"`);
  };

  const handleRenameNotebook = (nbId: string) => {
    if (!renameTitle.trim()) return;
    updateNotebooksWithUndo(notebooks.map((nb) => (nb.id === nbId ? { ...nb, name: renameTitle.trim() } : nb)));
    setRenamingNbId(null);
    setRenameTitle("");
    toast.success("Notebook renamed!");
  };

  const handleDuplicateNotebook = (nbId: string) => {
    const target = notebooks.find((n) => n.id === nbId);
    if (!target) return;
    const dupId = `nb-${Date.now()}`;
    const dupName = `${target.name} (Copy)`;
    const dupCells = target.cells.map((c, i) => ({ ...c, id: `c-${Date.now()}-${i}` }));
    updateNotebooksWithUndo([...notebooks, { id: dupId, name: dupName, updatedAt: "Just now", cells: dupCells }]);
    setActiveNbId(dupId);
    toast.success(`Duplicated notebook: "${dupName}"`);
  };

  const handleDeleteNotebook = (nbId: string) => {
    if (notebooks.length <= 1) {
      toast.error("Cannot delete the last remaining notebook.");
      return;
    }
    const filtered = notebooks.filter((n) => n.id !== nbId);
    updateNotebooksWithUndo(filtered);
    if (activeNbId === nbId) setActiveNbId(filtered[0].id);
    toast.success("Deleted notebook.");
  };

  const handleAutoSave = () => {
    saveNotebooksToLocalStorage();
    toast.success("Autosave: Notebook changes synchronized and saved locally.");
  };

  const createSnapshot = () => {
    if (!snapshotName.trim()) {
      toast.error("Please enter a name for this notebook backup version.");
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
    toast.success(`Version snapshot "${newSnapshot.name}" backup saved!`);
  };

  const restoreSnapshot = (snap: NotebookSnapshot) => {
    updateNotebooksWithUndo(snap.data);
    toast.success(`Restored notebook back to version: "${snap.name}"`);
  };

  const updateCellCode = (cellId: string, code: string) => {
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id !== activeNbId
          ? nb
          : { ...nb, cells: nb.cells.map((c) => (c.id === cellId ? { ...c, code } : c)) }
      )
    );
  };

  const updateCellType = (cellId: string, type: "python" | "sql" | "markdown") => {
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id !== activeNbId
          ? nb
          : { ...nb, cells: nb.cells.map((c) => (c.id === cellId ? { ...c, type } : c)) }
      )
    );
  };

  const insertCellAt = (index: number, type: "python" | "sql" | "markdown", initialCode = "") => {
    const newCell: Cell = {
      id: `c-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type,
      code:
        initialCode ||
        (type === "markdown"
          ? "## Analysis Findings\n"
          : type === "sql"
            ? "SELECT * FROM dataset LIMIT 10;"
            : "# Write Python data analysis code\n"),
    };
    const updatedCells = [...activeNb.cells];
    updatedCells.splice(index, 0, newCell);
    updateNotebooksWithUndo(
      notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
    );
    toast.success(`Inserted new ${type.toUpperCase()} cell!`);
  };

  const executeCell = async (cellId: string) => {
    const controller = new AbortController();
    abortControllersRef.current[cellId] = controller;
    await runNotebookCell({
      cellId,
      activeNb,
      activeNbId,
      selectedDatasetId,
      selectedDataset,
      accessToken: session?.access_token,
      controller,
      setNotebooks,
      setMarkdownEditModes,
      setCellExecutionMeta,
      setKernelVariables,
      setKernelStatus,
      onToastError: (msg) => toast.error(msg),
      onCleanupController: () => {
        delete abortControllersRef.current[cellId];
      },
    });
  };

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
                  ? { ...c, isExecuting: false, output: { type: "text", text: "⚠️ Cell execution cancelled by user." } }
                  : c
              ),
            }
      )
    );
    toast.info("Cell execution cancelled.");
    if (!activeNb.cells.some((c) => c.id !== cellId && c.isExecuting)) {
      setKernelStatus("Idle");
    }
  };

  const focusCellInDOM = (cellId: string, enterEditMode = false) => {
    setActiveFocusedCellId(cellId);
    focusCell(cellId);

    if (enterEditMode) {
      setNotebookMode("edit");
      setTimeout(() => {
        const textarea = document.querySelector(`textarea[data-cell-id="${cellId}"]`) as HTMLTextAreaElement | null;
        if (textarea) {
          textarea.focus();
          const len = textarea.value.length;
          textarea.setSelectionRange(len, len);
        }
      }, 40);
    } else {
      setNotebookMode("command");
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && (activeEl.tagName === "TEXTAREA" || activeEl.tagName === "INPUT")) {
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
    const idx = activeNb.cells.findIndex((c) => c.id === cellId);
    if (idx !== -1) {
      if (idx < activeNb.cells.length - 1) {
        focusCellInDOM(activeNb.cells[idx + 1].id, true);
      } else {
        const newCellId = `c-${Date.now()}`;
        updateNotebooksWithUndo(
          notebooks.map((nb) =>
            nb.id === activeNbId ? { ...nb, cells: [...activeNb.cells, { id: newCellId, type: "python", code: "" }] } : nb
          )
        );
        focusCellInDOM(newCellId, true);
      }
    }
  };

  const runInPlaceCell = async (cellId: string) => {
    await executeCell(cellId);
  };

  const runAndInsertBelow = async (cellId: string) => {
    await executeCell(cellId);
    const idx = activeNb.cells.findIndex((c) => c.id === cellId);
    const insertIdx = idx !== -1 ? idx + 1 : activeNb.cells.length;
    const newCellId = `c-${Date.now()}`;
    const updatedCells = [...activeNb.cells];
    updatedCells.splice(insertIdx, 0, { id: newCellId, type: "python", code: "" });
    updateNotebooksWithUndo(
      notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
    );
    focusCellInDOM(newCellId, true);
  };

  const insertCellAbove = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId || activeNb.cells[0]?.id;
    const idx = targetId ? activeNb.cells.findIndex((c) => c.id === targetId) : 0;
    const insertIdx = idx !== -1 ? Math.max(0, idx) : 0;
    const newCellId = `c-${Date.now()}`;
    const updatedCells = [...activeNb.cells];
    updatedCells.splice(insertIdx, 0, { id: newCellId, type: "python", code: "" });
    updateNotebooksWithUndo(
      notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
    );
    toast.success("Inserted cell above (A / Ctrl+M A)");
    focusCellInDOM(newCellId, true);
  };

  const insertCellBelow = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId || activeNb.cells[activeNb.cells.length - 1]?.id;
    const idx = targetId ? activeNb.cells.findIndex((c) => c.id === targetId) : activeNb.cells.length - 1;
    const insertIdx = idx !== -1 ? idx + 1 : activeNb.cells.length;
    const newCellId = `c-${Date.now()}`;
    const updatedCells = [...activeNb.cells];
    updatedCells.splice(insertIdx, 0, { id: newCellId, type: "python", code: "" });
    updateNotebooksWithUndo(
      notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
    );
    toast.success("Inserted cell below (B / Ctrl+M B)");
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
    toast.info("Copied cell to buffer (Press V or Ctrl+M V to paste)");
  };

  const pasteActiveCell = (cellId?: string | null) => {
    if (!copiedCell) {
      toast.error("Clipboard buffer is empty. Press C or Ctrl+M C to copy first.");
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
    toast.success("Pasted cell below (V / Ctrl+M V)");
    focusCellInDOM(newCellId, false);
  };

  const cutActiveCell = (cellId?: string | null) => {
    const targetId = cellId || activeFocusedCellId;
    if (!targetId) return;
    const cell = activeNb.cells.find((c) => c.id === targetId);
    if (!cell) return;
    setCopiedCell({ ...cell });
    deleteActiveCell(targetId);
    toast.info("Cut cell to clipboard (X / Ctrl+M X)");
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

  const restartKernel = () => {
    setKernelVariables({
      df: { type: "DataFrame", summary: "Loaded Dataset Frame" },
      metadata: { type: "dict", summary: "Dataset Metadata" },
      schema: { type: "dict", summary: "Schema Definition" },
      summary: { type: "dict", summary: "Statistical Summary" },
      column_info: { type: "dict", summary: "Detailed Column Meta" },
    });
    setKernelStatus("Idle");
    toast.success("Kernel state re-initialized. Memory variables reloaded from current active dataset.");
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isCellTextarea = activeEl && activeEl.tagName === "TEXTAREA" && activeEl.hasAttribute("data-cell-id");
      const isOtherInput =
        activeEl && (activeEl.tagName === "INPUT" || (activeEl.tagName === "TEXTAREA" && !isCellTextarea));

      if (isOtherInput && e.key !== "Escape") return;
      const currentCellId =
        (isCellTextarea ? activeEl.getAttribute("data-cell-id") : null) ||
        activeFocusedCellId ||
        activeNb.cells[0]?.id;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setNotebookMode("command");
        if (activeEl instanceof HTMLElement) activeEl.blur();
        setCtrlMChordActive(true);
        if (ctrlMTimerRef.current) clearTimeout(ctrlMTimerRef.current);
        ctrlMTimerRef.current = setTimeout(() => setCtrlMChordActive(false), 2200);
        toast.info("Ctrl+M active: Press A, B, D, M, Y, Q, C, V, X, K, J, or H");
        return;
      }

      if (ctrlMChordActive) {
        const key = e.key.toLowerCase();
        let handled = true;
        if (key === "a") insertCellAbove(currentCellId);
        else if (key === "b") insertCellBelow(currentCellId);
        else if (key === "d") deleteActiveCell(currentCellId);
        else if (key === "m" && currentCellId) {
          updateCellType(currentCellId, "markdown");
          toast.success("Converted cell to Markdown");
        } else if (key === "y" && currentCellId) {
          updateCellType(currentCellId, "python");
          toast.success("Converted cell to Python");
        } else if (key === "q" && currentCellId) {
          updateCellType(currentCellId, "sql");
          toast.success("Converted cell to SQL");
        } else if (key === "c") copyActiveCell(currentCellId);
        else if (key === "v") pasteActiveCell(currentCellId);
        else if (key === "x") cutActiveCell(currentCellId);
        else if (key === "k" || key === "arrowup") {
          const idx = activeNb.cells.findIndex((c) => c.id === currentCellId);
          if (idx > 0) focusCellInDOM(activeNb.cells[idx - 1].id, false);
        } else if (key === "j" || key === "arrowdown") {
          const idx = activeNb.cells.findIndex((c) => c.id === currentCellId);
          if (idx !== -1 && idx < activeNb.cells.length - 1) focusCellInDOM(activeNb.cells[idx + 1].id, false);
        } else if (key === "h") setShowKeyboardShortcuts(true);
        else if (key === "i") restartKernel();
        else handled = false;

        if (handled) {
          e.preventDefault();
          setCtrlMChordActive(false);
          if (ctrlMTimerRef.current) clearTimeout(ctrlMTimerRef.current);
          return;
        }
      }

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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        createSnapshot();
        return;
      }

      if (isCellTextarea) {
        if (e.key === "Escape") {
          e.preventDefault();
          setNotebookMode("command");
          if (activeEl instanceof HTMLElement) activeEl.blur();
          if (currentCellId) focusCellInDOM(currentCellId, false);
        }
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
        toast.success("Converted cell to Python Code (Y)");
      } else if (key === "m" && !e.ctrlKey && !e.metaKey && currentCellId) {
        e.preventDefault();
        updateCellType(currentCellId, "markdown");
        toast.success("Converted cell to Markdown (M)");
      } else if (key === "q" && !e.ctrlKey && !e.metaKey && currentCellId) {
        e.preventDefault();
        updateCellType(currentCellId, "sql");
        toast.success("Converted cell to SQL (Q)");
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
        setShowKeyboardShortcuts(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [notebooks, activeNbId, selectedDatasetId, activeFocusedCellId, ctrlMChordActive, copiedCell, undoStack]);

  const installPackageByName = async (packageName: string) => {
    try {
      const response = await fetch("/api/v1/notebook/install", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ packageName }),
      });
      const result = await response.json();
      if (result.success) {
        toast.success(result.data.message || `Installed ${packageName}`);
      } else {
        toast.error(result.data?.message || `Failed to install package ${packageName}`);
      }
    } catch (err: any) {
      toast.error(`Package install failed: ${err.message}`);
    }
  };

  const handlePackageInstall = async () => {
    if (!customPackageName.trim()) return;
    setInstallingPackage(true);
    toast.info(`Installing Python library: ${customPackageName}...`);
    await installPackageByName(customPackageName);
    setCustomPackageName("");
    setInstallingPackage(false);
  };

  const handleAiAutoFix = async (cellId: string, errMessage: string) => {
    const quota = checkAndConsumeQuota(1, (session?.user as any)?.id);
    if (!quota.allowed) {
      triggerLimitModal();
      toast.error("Monthly AI API quota limit reached for your plan. Please upgrade.");
      return;
    }

    toast.info("AI Copilot Error Doctor analyzing trace & generating fix...");
    const cell = activeNb.cells.find((c) => c.id === cellId);
    if (!cell) return;

    try {
      const response = await fetch("/api/v1/notebook/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          mode: "fix_error",
          cellCode: cell.code,
          cellType: cell.type,
          cellError: cell.output?.error || { message: errMessage },
          allCells: activeNb.cells,
          datasetMeta: selectedDataset
            ? { name: selectedDataset.name, columns: selectedDataset.columns, rows: selectedDataset.rows }
            : null,
        }),
      });

      const resJson = await response.json();
      if (resJson.success && resJson.data) {
        const { repaired_code, root_cause, suggested_fix_summary, requires_package_install, package_name, target_type } =
          resJson.data;

        if (requires_package_install && package_name) {
          toast.info(`Auto-installing required Python library: ${package_name}...`);
          await installPackageByName(package_name);
        }

        if (repaired_code) {
          updateCellCode(cellId, extractCodeFromMarkdown(repaired_code));
          if (target_type && (target_type === "python" || target_type === "sql" || target_type === "markdown") && target_type !== cell.type) {
            updateCellType(cellId, target_type);
          }
          toast.success(`AI Fixed: ${suggested_fix_summary || "Repaired code cell!"}`);
          setTimeout(() => executeCell(cellId), 300);
        } else {
          toast.error(`Root Cause: ${root_cause || "Unable to generate code fix"}`);
        }
      } else {
        throw new Error(resJson.error || "Unable to parse repair suggestions.");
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
      handleAiAutoFix(cellId, cell.output?.error?.message || "unknown syntax or runtime error");
      return;
    }

    const quota = checkAndConsumeQuota(1, (session?.user as any)?.id);
    if (!quota.allowed) {
      triggerLimitModal();
      toast.error("Monthly AI API quota limit reached for your plan. Please upgrade.");
      return;
    }

    toast.info(`AI Copilot generating ${action} action...`);
    const promptMap: Record<string, string> = {
      explain: `Explain the following ${cell.type} code step-by-step with clear, concise bullet points for a data science executive report. Return clean markdown formatted text:\n\n${cell.code}`,
      optimize: `Optimize the following ${cell.type} code for high performance, vectorization (using pandas/numpy/duckdb), and clean structure. Return ONLY the code block:\n\n${cell.code}`,
      visualize: `Generate a matplotlib / seaborn visualization code block corresponding to this dataset or logic. Return clean Python code:\n\n${cell.code}`,
      docstring: `Generate an executive Markdown documentation header and purpose description for this code block:\n\n${cell.code}`,
    };

    try {
      const response = await fetch("/api/v1/gemini/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          message: promptMap[action],
          context: `Active dataset is: ${selectedDataset?.name || "None"}. User wants code to put in a notebook.`,
        }),
      });

      const result = await response.json();
      if (result.success && result.data) {
        const text = result.data.text || result.data.python_code || result.data.sql_code || "";
        const cellIdx = activeNb.cells.findIndex((c) => c.id === cellId);

        if (action === "explain" || action === "docstring") {
          insertCellAt(Math.max(0, cellIdx), "markdown", text);
          toast.success("Inserted AI Markdown documentation!");
        } else if (action === "optimize") {
          updateCellCode(cellId, extractCodeFromMarkdown(text));
          toast.success("Cell code optimized and vectorized!");
        } else if (action === "visualize") {
          insertCellAt(cellIdx + 1, "python", extractCodeFromMarkdown(text));
          toast.success("Added new AI visualization cell!");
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
      toast.error("Monthly AI API quota limit reached for your plan. Please upgrade.");
      return;
    }

    toast.info("AI Copilot generating interactive notebook logic...");
    try {
      const response = await fetch("/api/v1/gemini/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          message: aiPrompt,
          context: `Active dataset is: ${selectedDataset?.name || "None"}. User wants executable code in python_code or sql_code.`,
        }),
      });
      const result = await response.json();
      if (result.success && result.data) {
        const data = result.data;
        const cleanCode = extractCodeFromMarkdown(data.python_code || data.sql_code || data.text);
        if (targetCellId) {
          updateCellCode(targetCellId, cleanCode);
        } else {
          updateNotebooksWithUndo(
            notebooks.map((nb) =>
              nb.id !== activeNbId
                ? nb
                : { ...nb, cells: [...nb.cells, { id: `c-${Date.now()}`, type: data.sql_code ? "sql" : "python", code: cleanCode }] }
            )
          );
        }
        setAiModalOpen(false);
        setAiPrompt("");
        toast.success("AI code generated and injected!");
      }
    } catch {
      toast.error("Failed to generate AI code.");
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
    toast.success(`Exported notebook as .${format.toUpperCase()}`);
  };

  const filteredCells = useMemo(() => {
    if (!searchQuery.trim()) return activeNb.cells;
    return activeNb.cells.filter((c) => c.code.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [activeNb.cells, searchQuery]);

  return (
    <div
      onMouseMove={(e) => updateCursor(e.clientX, e.clientY)}
      className="flex flex-col lg:flex-row gap-6 relative z-10 w-full max-w-7xl mx-auto pb-12"
    >
      <CollaborativeCursorOverlay />

      <NotebookLeftSidebar
        notebooks={notebooks}
        activeNbId={activeNbId}
        activeNb={activeNb}
        renamingNbId={renamingNbId}
        renameTitle={renameTitle}
        localDatasets={localDatasets}
        selectedDatasetId={selectedDatasetId}
        selectedDataset={selectedDataset}
        kernelStatus={kernelStatus}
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
        setIsSandboxResetting={setIsSandboxResetting}
        setSnapshotName={setSnapshotName}
        createSnapshot={createSnapshot}
        restoreSnapshot={restoreSnapshot}
      />

      <div className="flex-1 space-y-6">
        <NotebookToolbar
          activeNb={activeNb}
          kernelStatus={kernelStatus}
          selectedDatasetName={selectedDataset?.name}
          isPresentationMode={isPresentationMode}
          setIsPresentationMode={setIsPresentationMode}
          setShowSnippetsDrawer={(val) => (val ? modalStore.openModal("showSnippetsDrawer") : modalStore.closeModal("showSnippetsDrawer"))}
          setShowVariableInspectorModal={(val) =>
            val ? modalStore.openModal("showVariableInspectorModal") : modalStore.closeModal("showVariableInspectorModal")
          }
          setCopilotOpen={setCopilotOpen}
          runAllCells={() => {
            toast.info("Running entire notebook sequence top-to-bottom...");
            activeNb.cells.forEach((c) => executeCell(c.id));
          }}
          restartKernel={restartKernel}
          clearAllOutputs={() => {
            setNotebooks((prev) =>
              prev.map((nb) => (nb.id !== activeNbId ? nb : { ...nb, cells: nb.cells.map((c) => ({ ...c, output: undefined })) }))
            );
            toast.success("Cleared all execution output panels.");
          }}
          setShowKeyboardShortcuts={setShowKeyboardShortcuts}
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
                      notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: updatedCells } : nb))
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
              insertCellAt={insertCellAt}
              executeCell={executeCell}
              runAndAdvanceCell={runAndAdvanceCell}
              runInPlaceCell={runInPlaceCell}
              runAndInsertBelow={runAndInsertBelow}
              setNotebookMode={setNotebookMode}
              setActiveFocusedCellId={setActiveFocusedCellId}
              cancelCellExecution={cancelCellExecution}
              runCellsAbove={(cellId) => {
                const idx = activeNb.cells.findIndex((c) => c.id === cellId);
                if (idx <= 0) return toast.info("No cells above to execute.");
                const above = activeNb.cells.slice(0, idx);
                toast.info(`Executing ${above.length} cells above...`);
                above.forEach((c) => executeCell(c.id));
              }}
              runCellsBelow={(cellId) => {
                const idx = activeNb.cells.findIndex((c) => c.id === cellId);
                if (idx === -1 || idx === activeNb.cells.length - 1) return toast.info("No cells below to execute.");
                const below = activeNb.cells.slice(idx + 1);
                toast.info(`Executing ${below.length} cells below...`);
                below.forEach((c) => executeCell(c.id));
              }}
              updateCellCode={updateCellCode}
              updateCellType={updateCellType}
              duplicateCell={(cellId) => {
                const cell = activeNb.cells.find((c) => c.id === cellId);
                if (!cell) return;
                const idx = activeNb.cells.findIndex((c) => c.id === cellId);
                const newCells = [...activeNb.cells];
                newCells.splice(idx + 1, 0, { ...cell, id: `c-${Date.now()}`, output: undefined });
                updateNotebooksWithUndo(notebooks.map((nb) => (nb.id === activeNbId ? { ...nb, cells: newCells } : nb)));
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
                    nb.id !== activeNbId ? nb : { ...nb, cells: nb.cells.map((c) => (c.id === cellId ? { ...c, output: undefined } : c)) }
                  )
                )
              }
              codeSnippets={CODE_SNIPPETS}
              injectSnippet={(cellId, snippetCode) => {
                const cell = activeNb.cells.find((c) => c.id === cellId);
                if (!cell) return;
                updateCellCode(cellId, cell.code ? `${cell.code}\n\n${snippetCode}` : snippetCode);
                toast.success("Injected code snippet!");
              }}
              addCell={(type, initialCode?: string) => {
                const code =
                  initialCode ||
                  (type === "markdown"
                    ? "## Analysis Commentary\nExplain your insights and correlation findings..."
                    : type === "python"
                      ? `# Write Python analysis\nimport pandas as pd\n\nif df is not None:\n    print(df.describe())\nelse:\n    print("No active dataframe found.")`
                      : "SELECT * FROM dataset LIMIT 5;");
                updateNotebooksWithUndo(
                  notebooks.map((nb) => (nb.id !== activeNbId ? nb : { ...nb, cells: [...nb.cells, { id: `c-${Date.now()}`, type, code }] }))
                );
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

      <NotebookRightSidebar
        showVariableExplorer={showVariableExplorer}
        setShowVariableExplorer={setShowVariableExplorer}
        kernelVariables={kernelVariables}
        showPackageManager={showPackageManager}
        setShowPackageManager={setShowPackageManager}
        customPackageName={customPackageName}
        setCustomPackageName={setCustomPackageName}
        installingPackage={installingPackage}
        handlePackageInstall={handlePackageInstall}
        setShowKeyboardShortcuts={setShowKeyboardShortcuts}
      />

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

      <NotebookShortcutsModal isOpen={showKeyboardShortcuts} onClose={() => setShowKeyboardShortcuts(false)} />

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
          updateNotebooksWithUndo(
            notebooks.map((nb) =>
              nb.id !== activeNbId ? nb : { ...nb, cells: [...nb.cells, { id: `c-${Date.now()}`, type, code: initialCode }] }
            )
          );
        }}
        onExecuteCell={executeCell}
        onInstallPackage={installPackageByName}
        sessionToken={session?.access_token}
      />

      <NotebookModalsProvider
        activeNbId={activeNb.id}
        cells={activeNb.cells}
        selectedDataset={selectedDataset}
        kernelVariables={kernelVariables}
        activeFocusedCellId={activeFocusedCellId}
        updateCellCode={updateCellCode}
        updateCellType={updateCellType}
        executeCell={executeCell}
      />
    </div>
  );
}
