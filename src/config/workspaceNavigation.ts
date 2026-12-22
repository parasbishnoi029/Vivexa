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

const SHOW_ALL_MODULES =
  typeof import.meta !== "undefined" &&
  (import.meta as any).env?.VITE_SHOW_ALL_MODULES === "true";

export const ALL_WORKSPACE_NAV_SECTIONS: NavSection[] = [
  {
    id: "core",
    title: "Monthly Finance Review",
    accentColor: "text-zinc-200",
    badgeBg: "bg-zinc-800 text-zinc-200 border-zinc-700",
    items: [
      {
        to: "/workspace/datasets",
        label: "1. Upload P&L / Connect Ledger",
        icon: Database,
        description: "Upload monthly P&L, GL, or CSV/Excel exports, or connect read-only Postgres/Snowflake/BigQuery",
      },
      {
        to: "/workspace/data-studio",
        label: "2. Reconcile & Clean",
        icon: Sparkles,
        description: "Deterministic deduplication, type coercion & outlier checks before review",
      },
      {
        to: "/workspace/ai",
        label: "3. Traceable Finance Review",
        icon: Bot,
        description: "Python-verified variance & metric analysis with clickable formula/SQL lineage",
      },
      {
        to: "/workspace/reports",
        label: "4. Board Pack & Receipt",
        icon: FileText,
        description: "Export PDF/PPTX finance memos stamped with Ed25519 Signed Report Receipts",
      },
    ],
  },
  {
    id: "studio",
    title: "Workspace",
    accentColor: "text-zinc-300",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      { to: "/workspace", label: "Overview", icon: LayoutDashboard, description: "Monthly close summary & recent receipts" },
      { to: "/workspace/projects", label: "Review Cycles", icon: FolderKanban, description: "Organize monthly & quarterly finance reviews" },
      { to: "/workspace/organization", label: "Team & Reviewers", icon: Users, description: "Finance team roles, reviewers & approvals" },
      { to: "/workspace/settings", label: "Settings, Billing & SSO", icon: Settings, description: "Stripe billing, SAML/OIDC SSO, SCIM 2.0 & API keys" },
    ],
  },
  {
    id: "ai_ml",
    title: "More Tools (Advanced)",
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
        description: "In-browser WASM Pyodide Python + DuckDB/Arrow SQL sandbox",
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

// Only expose Monthly Finance Review + Workspace by default; secondary labs remain hidden
// unless VITE_SHOW_ALL_MODULES=true is explicitly enabled.
export const WORKSPACE_NAV_SECTIONS: NavSection[] = SHOW_ALL_MODULES
  ? ALL_WORKSPACE_NAV_SECTIONS
  : ALL_WORKSPACE_NAV_SECTIONS.filter((section) => section.id !== "ai_ml");
