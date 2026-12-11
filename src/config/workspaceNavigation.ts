import {
  LayoutDashboard,
  FolderKanban,
  Settings,
  Database,
  BarChart3,
  Bot,
  FileText,
  Activity,
  MessageSquare,
  TerminalSquare,
  Sparkles,
} from "lucide-react";

export interface UnifiedCommandItem {
  id: string;
  type: "page" | "project" | "dataset" | "action";
  categoryLabel: string;
  label: string;
  description?: string;
  icon: any;
  badge?: string;
  badgeColor?: string;
  to?: string;
  onExecute?: () => void;
}

export interface NavSectionItem {
  to: string;
  label: string;
  icon: any;
  badge?: string;
  badgeColor?: string;
  description?: string;
  disabled?: boolean;
}

export interface NavSection {
  id: string;
  title: string;
  accentColor: string;
  badgeBg: string;
  items: NavSectionItem[];
}

export const WORKSPACE_NAV_SECTIONS: NavSection[] = [
  {
    id: "core",
    title: "Auditable Analyst Loop",
    accentColor: "text-zinc-300",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      {
        to: "/workspace/datasets",
        label: "1. Connect & Upload",
        icon: Database,
        description: "Upload CSV/Excel/Parquet or connect Postgres, Sheets, Snowflake & BigQuery",
      },
      {
        to: "/workspace/data-studio",
        label: "2. Clean & Validate",
        icon: Sparkles,
        description: "Deterministic deduplication, type coercion, outlier handling & Parquet staging",
      },
      {
        to: "/workspace/ai",
        label: "3. Auditable Stats & Code",
        icon: Bot,
        description: "2-Step Python statistical verification with clickable Python & SQL lineage",
      },
      {
        to: "/workspace/reports",
        label: "4. Signed Board Memo",
        icon: FileText,
        description: "Export SHA-256 signed PDF/PPTX executive memos with audit certificates",
      },
    ],
  },
  {
    id: "studio",
    title: "Workspace",
    accentColor: "text-zinc-300",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      { to: "/workspace", label: "Overview", icon: LayoutDashboard, description: "Workspace summary & recent briefings" },
      { to: "/workspace/projects", label: "Projects", icon: FolderKanban, description: "Organize datasets & deliverables" },
      { to: "/workspace/settings", label: "Settings, Billing & SSO", icon: Settings, description: "Stripe billing, Enterprise SSO, profile & API keys" },
    ],
  },
  {
    id: "ai_ml",
    title: "Secondary Labs",
    accentColor: "text-zinc-400",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      {
        to: "/workspace/forecasting",
        label: "Forecasting",
        icon: BarChart3,
        description: "Walk-forward validated time-series forecasts",
      },
      {
        to: "/workspace/predictions",
        label: "Predictions & ML",
        icon: Activity,
        description: "One-hot Ridge & classification models",
      },
      {
        to: "/workspace/notebooks",
        label: "Python & SQL Studio",
        icon: TerminalSquare,
        description: "Browser WASM Pyodide Python + DuckDB/Arrow SQL sandbox",
      },
      {
        to: "/workspace/dashboards",
        label: "BI Dashboards",
        icon: BarChart3,
        description: "Interactive metric views",
      },
      {
        to: "/workspace/ai/chat",
        label: "Analyst Chat",
        icon: MessageSquare,
        description: "Grounded Q&A over verified Python stats",
      },
    ],
  },
];
