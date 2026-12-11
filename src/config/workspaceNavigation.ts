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
    title: "60s Auditable Loop",
    accentColor: "text-zinc-300",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      {
        to: "/workspace/datasets",
        label: "1. Upload / Connect Data",
        icon: Database,
        description: "Upload CSV/Excel or connect Postgres, Sheets, Snowflake & BigQuery",
      },
      {
        to: "/workspace/ai",
        label: "2. Verified Audit",
        icon: Bot,
        description: "2-Step Python statistical verification with clickable Python & SQL lineage",
      },
      {
        to: "/workspace/reports",
        label: "3. Signed Board Memo",
        icon: FileText,
        description: "Export SHA-256 signed PDF/PPTX executive memos with audit certificates",
      },
    ],
  },
  {
    id: "ai_ml",
    title: "Modeling & Notebooks",
    accentColor: "text-zinc-300",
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
        to: "/workspace/ai/chat",
        label: "Analyst Chat",
        icon: MessageSquare,
        description: "Grounded Q&A over verified Python stats",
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
      { to: "/workspace/dashboards", label: "BI Dashboards", icon: BarChart3, description: "Interactive metric views" },
      { to: "/workspace/settings", label: "Settings, Billing & SSO", icon: Settings, description: "Stripe billing, Enterprise SSO, profile & API keys" },
    ],
  },
];
