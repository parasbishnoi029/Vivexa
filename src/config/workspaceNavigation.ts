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
  Users,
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
    title: "Core Audit Spine",
    accentColor: "text-zinc-200",
    badgeBg: "bg-zinc-800 text-zinc-200 border-zinc-700",
    items: [
      {
        to: "/workspace/datasets",
        label: "1. Datasets & Connectors",
        icon: Database,
        description: "Upload CSV/Excel/Parquet or connect Postgres, Snowflake, BigQuery, Databricks, Redshift, MySQL, SQL Server & S3/GCS",
      },
      {
        to: "/workspace/data-studio",
        label: "2. Clean & Validate",
        icon: Sparkles,
        description: "Deterministic deduplication, type coercion, outlier handling & Parquet staging",
      },
      {
        to: "/workspace/ai",
        label: "3. AI Analyst",
        icon: Bot,
        description: "2-Step Python 3.11 statistical verification with clickable Python & SQL lineage",
      },
      {
        to: "/workspace/reports",
        label: "4. Executive Reports",
        icon: FileText,
        description: "Signed PDF/PPTX board memos, cron email briefings & Signed Report Receipts",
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
      { to: "/workspace/organization", label: "Team & Organization", icon: Users, description: "Organizations, members, roles & invitations" },
      { to: "/workspace/settings", label: "Settings, Billing & SSO", icon: Settings, description: "Stripe billing, SAML/OIDC SSO, SCIM 2.0 & API keys" },
    ],
  },
  {
    id: "ai_ml",
    title: "Optional Modules",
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
