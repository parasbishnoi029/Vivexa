import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface Cell {
  id: string;
  type: "python" | "sql" | "markdown";
  code: string;
  output?: {
    type: "table" | "chart" | "text" | "markdown" | "error";
    data?: any;
    rows?: Record<string, any>[];
    columns?: string[];
    rowCount?: number;
    engine?: string;
    text?: string;
    images?: string[];
    explainPlan?: string;
    error?: {
      error_class: string;
      message: string;
      line_number: number | null;
      suggested_fix: string;
      traceback?: string;
    };
  };
  isExecuting?: boolean;
  collapsed?: boolean;
}

export interface NotebookParameter {
  id: string;
  name: string;
  type: "number" | "text" | "date";
  value: string;
}

export interface Notebook {
  id: string;
  name: string;
  cells: Cell[];
  parameters?: NotebookParameter[];
  updatedAt: string;
  savedId?: string;
}

export interface PinnedItem {
  id: string;
  title: string;
  type: "project" | "dataset" | "report" | "kpi";
  path: string;
  pinnedAt: string;
}

export interface VariableInfo {
  type: string;
  summary: string;
  value?: string;
  size?: any;
}

export type KernelStatus = "Idle" | "Busy" | "Restarting" | "Error";

export interface OrganizationSummary {
  id: string;
  owner_id?: string;
  name: string;
  slug?: string;
  industry?: string;
  is_personal?: boolean;
  user_role?: string;
  member_count?: number;
  created_at?: string;
  updated_at?: string;
}

export function createStarterNotebook(id = "nb-starter-1"): Notebook {
  return {
    id,
    name: "Quickstart Analysis",
    updatedAt: new Date().toISOString(),
    cells: [
      {
        id: `${id}-c1`,
        type: "markdown",
        code: "# Python & SQL Studio\nQuery the attached dataset with **SQL** (`dataset`, `df`, or `data`) and analyze or chart it in **Python** (`df` and `sql_df`).",
        output: {
          type: "markdown",
          text: "# Python & SQL Studio\nQuery the attached dataset with **SQL** (`dataset`, `df`, or `data`) and analyze or chart it in **Python** (`df` and `sql_df`).",
        },
      },
      {
        id: `${id}-c2`,
        type: "sql",
        code: "SELECT *\nFROM dataset\nLIMIT 15;",
      },
      {
        id: `${id}-c3`,
        type: "python",
        code: "# Inspect the active dataset (df) or latest SQL query output (sql_df)\nprint(f\"Dataset shape: {df.shape[0]:,} rows x {df.shape[1]} columns\")\nif len(sql_df) > 0:\n    print(f\"Latest SQL result (sql_df): {sql_df.shape[0]:,} rows x {sql_df.shape[1]} columns\")\ndf.head(10)",
      },
    ],
  };
}

interface WorkspaceState {
  selectedWorkspaceId: string;
  workspaces: OrganizationSummary[];
  incomingInvitesCount: number;
  selectedProjectId: string;
  selectedDatasetId: string;
  selectedDataset: any | null;
  datasetProfile: any | null;
  activeDatasetRows: any[];

  // Pinned Items
  pinnedItems: PinnedItem[];

  // Notebooks
  notebooks: Notebook[];
  activeNbId: string;
  kernelVariables: Record<string, VariableInfo>;
  kernelStatus: KernelStatus;

  // Actions
  setSelectedWorkspaceId: (id: string) => void;
  setWorkspaces: (workspaces: OrganizationSummary[]) => void;
  setIncomingInvitesCount: (count: number) => void;
  setSelectedProjectId: (id: string) => void;
  setSelectedDatasetId: (id: string) => void;
  setSelectedDataset: (dataset: any | null) => void;
  setDatasetProfile: (profile: any | null) => void;
  setActiveDatasetRows: (rows: any[]) => void;

  pinItem: (item: PinnedItem) => void;
  unpinItem: (id: string) => void;
  togglePinItem: (item: PinnedItem) => void;

  setNotebooks: (notebooks: Notebook[] | ((prev: Notebook[]) => Notebook[])) => void;
  setActiveNbId: (id: string) => void;
  setKernelVariables: (vars: Record<string, VariableInfo>) => void;
  setKernelStatus: (status: KernelStatus) => void;
}

const DEFAULT_NOTEBOOKS: Notebook[] = [createStarterNotebook()];

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      selectedWorkspaceId: "all",
      workspaces: [],
      incomingInvitesCount: 0,
      selectedProjectId: "all",
      selectedDatasetId: "",
      selectedDataset: null,
      datasetProfile: null,
      activeDatasetRows: [],
      pinnedItems: [],

      notebooks: DEFAULT_NOTEBOOKS,
      activeNbId: DEFAULT_NOTEBOOKS[0].id,
      kernelVariables: {
        df: { type: "DataFrame", summary: "Active dataset DataFrame" },
        sql_df: { type: "DataFrame", summary: "Latest SQL cell result" },
        metadata: { type: "dict", summary: "Dataset metadata" },
        schema: { type: "dict", summary: "Column types" },
      },
      kernelStatus: "Idle",

      setSelectedWorkspaceId: (id) => set({ selectedWorkspaceId: id }),
      setWorkspaces: (workspaces) => set({ workspaces }),
      setIncomingInvitesCount: (count) => set({ incomingInvitesCount: count }),
      setSelectedProjectId: (id) => set({ selectedProjectId: id }),
      setSelectedDatasetId: (id) => set({ selectedDatasetId: id }),
      setSelectedDataset: (dataset) => set({ selectedDataset: dataset }),
      setDatasetProfile: (profile) => set({ datasetProfile: profile }),
      setActiveDatasetRows: (rows) => set({ activeDatasetRows: rows }),

      pinItem: (item) =>
        set((state) => {
          if (state.pinnedItems.some((p) => p.id === item.id)) return state;
          return { pinnedItems: [item, ...state.pinnedItems] };
        }),
      unpinItem: (id) =>
        set((state) => ({
          pinnedItems: state.pinnedItems.filter((p) => p.id !== id),
        })),
      togglePinItem: (item) =>
        set((state) => {
          const exists = state.pinnedItems.some((p) => p.id === item.id);
          if (exists) {
            return { pinnedItems: state.pinnedItems.filter((p) => p.id !== item.id) };
          }
          return { pinnedItems: [item, ...state.pinnedItems] };
        }),

      setNotebooks: (notebooksUpdate) =>
        set((state) => {
          const updated =
            typeof notebooksUpdate === "function" ? notebooksUpdate(state.notebooks) : notebooksUpdate;
          return { notebooks: updated };
        }),
      setActiveNbId: (id) => set({ activeNbId: id }),
      setKernelVariables: (vars) => set({ kernelVariables: vars }),
      setKernelStatus: (status) => set({ kernelStatus: status }),
    }),
    {
      name: "vivexa-workspace-storage",
      partialize: (state) => ({
        selectedWorkspaceId: state.selectedWorkspaceId,
        selectedProjectId: state.selectedProjectId,
        selectedDatasetId: state.selectedDatasetId,
        pinnedItems: state.pinnedItems,
        notebooks: state.notebooks,
        activeNbId: state.activeNbId,
      }),
    }
  )
);
