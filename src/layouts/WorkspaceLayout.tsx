import { Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { 
  LayoutDashboard, FolderKanban, Settings, Bell, Search, Database,
  BarChart3, Bot, FileText, LayoutTemplate, Bookmark, Activity, ScrollText,
  Shield, HelpCircle, MessageSquare, ChevronDown, ChevronRight, Moon, Sun, Command, Users, CreditCard, Key,
  Network, Cable, TerminalSquare, Workflow, Blocks, ActivitySquare, BookOpen, Menu, X,
  Boxes, Layers, Globe, Brain, Building2, User, Plus, Wifi, WifiOff, ShieldCheck,
  Sparkles, LineChart, Cpu, Zap, SlidersHorizontal, ArrowRight, CornerDownLeft, Filter, ArrowUpRight, Compass,
  Pin, PinOff
} from "lucide-react";
import { AppBackground } from "@/components/layout/AppBackground";
import { motion, AnimatePresence } from "motion/react";
import { useState, useEffect, useRef, useMemo } from "react";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { supabase } from "@/lib/supabase";
import { isAdminRole } from "@/lib/rbac";
import { toast } from "sonner";

import { ProfileDropdown } from "@/components/ui/profile-dropdown";
import NotificationDrawer from "@/components/workspace/NotificationDrawer";
import QuotaLimitModal from "@/components/workspace/QuotaLimitModal";
import { ProductTour } from "@/components/workspace/ProductTour";
import { Logo } from "@/components/ui/Logo";
import { useNotifications } from "@/hooks/useNotifications";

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
    title: "Core Workflow (60s)",
    accentColor: "text-zinc-300",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      { to: "/workspace/datasets", label: "1. Upload CSV / Excel", icon: Database, description: "Upload, profile, clean & validate tabular datasets" },
      { to: "/workspace/ai", label: "2. Verified Analysis", icon: Bot, description: "2-Step Python statistical verification + AI grounding" },
      { to: "/workspace/reports", label: "3. Executive Memo & Deck", icon: FileText, description: "Clickable-lineage briefings & board PPTX/PDF decks" },
    ]
  },
  {
    id: "ai_ml",
    title: "Modeling & Notebooks",
    accentColor: "text-zinc-300",
    badgeBg: "bg-zinc-800 text-zinc-300 border-zinc-700",
    items: [
      { to: "/workspace/forecasting", label: "Forecasting", icon: BarChart3, description: "Walk-forward validated time-series forecasts" },
      { to: "/workspace/predictions", label: "Predictions & ML", icon: Activity, description: "One-hot Ridge & classification models" },
      { to: "/workspace/notebooks", label: "Python & SQL Studio", icon: TerminalSquare, description: "Browser WASM Python + SQLite Arrow SQL sandbox" },
      { to: "/workspace/ai/chat", label: "Analyst Chat", icon: MessageSquare, description: "Grounded Q&A over verified Python stats" },
    ]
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
      { to: "/workspace/settings", label: "Settings", icon: Settings, description: "Profile, workspace & API keys" },
    ]
  }
];

const NavItem = ({ to, icon: Icon, children, disabled = false, onClick, isMobile = false }: any) => {
  const location = useLocation();
  const isActive = location.pathname === to || (to !== "/workspace" && location.pathname.startsWith(to + "/"));

  return (
    <Link
      to={disabled ? "#" : to}
      className={`group flex items-center gap-2.5 rounded-lg px-2.5 ${
        isMobile ? "py-2.5 min-h-[44px] text-sm" : "py-1.5 text-[13px]"
      } font-medium transition-colors duration-150 ${
        disabled ? "cursor-not-allowed opacity-50" : ""
      } ${
        isActive
          ? "bg-zinc-800/90 text-zinc-50"
          : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/80"
      }`}
      onClick={(e) => {
        if (disabled) {
          e.preventDefault();
        } else if (onClick) {
          onClick();
        }
      }}
    >
      <Icon
        className={`${isMobile ? "h-4 w-4" : "h-4 w-4"}shrink-0 transition-colors ${
          isActive ? "text-zinc-100" : "text-zinc-500 group-hover:text-zinc-300"
        }`}
      />
      <span className="truncate">{children}</span>
    </Link>
  );
};

export default function WorkspaceLayout() {
  const { user, session } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [isSidebarOpen, setSidebarOpen] = useState(true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [commandPaletteSearch, setCommandPaletteSearch] = useState("");
  const [commandPaletteCategory, setCommandPaletteCategory] = useState<string>("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [sidebarFilter, setSidebarFilter] = useState("");
  const [userRole, setUserRole] = useState<string>('User');
  const [userPlan, setUserPlan] = useState<string>('Free');
  const [headerSearch, setHeaderSearch] = useState("");
  const [healthStatus, setHealthStatus] = useState<'online' | 'degraded' | 'offline'>('online');
  const [latency, setLatency] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [mobileDrawerSearch, setMobileDrawerSearch] = useState("");
  const [mobileActiveCategory, setMobileActiveCategory] = useState<string>("all");

  // Collapsible section state with persistence
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("vivexa_nav_collapsed_v3");
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  });

  const toggleSection = (sectionId: string) => {
    setCollapsedSections(prev => {
      const next = { ...prev, [sectionId]: !prev[sectionId] };
      try {
        localStorage.setItem("vivexa_nav_collapsed_v3", JSON.stringify(next));
      } catch (e) {
        // ignore
      }
      return next;
    });
  };

  // Auto-expand section containing current active path
  useEffect(() => {
    const currentSection = WORKSPACE_NAV_SECTIONS.find(sec =>
      sec.items.some(item => item.to === location.pathname || (item.to !== "/workspace" && location.pathname.startsWith(item.to + "/")))
    );
    if (currentSection && collapsedSections[currentSection.id]) {
      setCollapsedSections(prev => {
        const next = { ...prev, [currentSection.id]: false };
        try {
          localStorage.setItem("vivexa_nav_collapsed_v3", JSON.stringify(next));
        } catch (e) {
          // ignore
        }
        return next;
      });
    }
  }, [location.pathname]);

  // Determine current active breadcrumb info
  const activeNavInfo = useMemo(() => {
    for (const section of WORKSPACE_NAV_SECTIONS) {
      for (const item of section.items) {
        if (item.to === location.pathname || (item.to !== "/workspace" && location.pathname.startsWith(item.to + "/"))) {
          return { section, item };
        }
      }
    }
    if (location.pathname.startsWith("/workspace/settings")) {
      return { section: { title: "Settings" }, item: { label: "System Preferences", icon: Settings } };
    }
    return null;
  }, [location.pathname]);

  // Filtered nav items based on sidebarFilter
  const filteredNavSections = useMemo(() => {
    if (!sidebarFilter.trim()) return WORKSPACE_NAV_SECTIONS;
    const q = sidebarFilter.toLowerCase().trim();
    return WORKSPACE_NAV_SECTIONS.map(section => {
      const matchingItems = section.items.filter(item => 
        item.label.toLowerCase().includes(q) || 
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.badge && item.badge.toLowerCase().includes(q))
      );
      return { ...section, items: matchingItems };
    }).filter(section => section.items.length > 0);
  }, [sidebarFilter]);

  // Filtered nav items for touch-friendly mobile drawer
  const filteredMobileNavSections = useMemo(() => {
    let sections = WORKSPACE_NAV_SECTIONS;
    if (mobileActiveCategory !== "all") {
      sections = sections.filter(s => s.id === mobileActiveCategory);
    }
    if (!mobileDrawerSearch.trim()) return sections;
    const q = mobileDrawerSearch.toLowerCase().trim();
    return sections.map(section => {
      const matchingItems = section.items.filter(item =>
        item.label.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.badge && item.badge.toLowerCase().includes(q))
      );
      return { ...section, items: matchingItems };
    }).filter(section => section.items.length > 0);
  }, [mobileActiveCategory, mobileDrawerSearch]);

  // Search projects and datasets for global Command Palette (Cmd+K)
  const [searchProjects, setSearchProjects] = useState<any[]>([]);
  const [searchDatasets, setSearchDatasets] = useState<any[]>([]);

  useEffect(() => {
    async function loadIndexedData() {
      if (!user) return;
      try {
        const [projRes, dsRes] = await Promise.all([
          supabase.from('projects').select('id, name, description, industry').limit(25),
          supabase.from('datasets').select('id, name, row_count, column_count, format').limit(25)
        ]);
        if (projRes.data) setSearchProjects(projRes.data);
        if (dsRes.data) setSearchDatasets(dsRes.data);
      } catch (e) {
        console.warn("Error loading command palette search items:", e);
      }
    }
    loadIndexedData();
  }, [user?.id]);

  // Unified command palette flat items (Pages, Projects, Datasets, Actions)
  const commandPaletteItems = useMemo<UnifiedCommandItem[]>(() => {
    const items: UnifiedCommandItem[] = [];

    // 1. Common Workspace Actions
    items.push(
      {
        id: "action-tour",
        type: "action",
        categoryLabel: "Actions",
        label: "Start Guided Product Tour",
        description: "Interactive 5-step walkthrough of key Vivexa AI platforms",
        icon: Compass,
        badge: "60s Tour",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        onExecute: () => {
          window.dispatchEvent(new Event('vivexa_start_tour'));
          toast.success("Launching Guided Product Tour");
        }
      },
      {
        id: "action-new-project",
        type: "action",
        categoryLabel: "Actions",
        label: "New Project Wizard",
        description: "Create an analytical initiative with AI hypotheses",
        icon: Plus,
        badge: "Initiative",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: "/workspace/projects"
      },
      {
        id: "action-upload-dataset",
        type: "action",
        categoryLabel: "Actions",
        label: "Upload New Dataset",
        description: "Ingest CSV, Parquet, JSON, or Excel tables into the Lakehouse",
        icon: Database,
        badge: "Ingestion",
        badgeColor: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
        to: "/workspace/datasets"
      },
      {
        id: "action-ai-analyst",
        type: "action",
        categoryLabel: "Actions",
        label: "Ask AI Analyst",
        description: "Autonomous data scientist for statistical queries and insights",
        icon: Bot,
        badge: "AutoML",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: "/workspace/ai"
      },
      {
        id: "action-notebooks",
        type: "action",
        categoryLabel: "Actions",
        label: "Open Python Notebook",
        description: "Run interactive Python & SQL analysis in browser WebAssembly",
        icon: TerminalSquare,
        badge: "Python",
        badgeColor: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
        to: "/workspace/notebooks"
      },
      {
        id: "action-forecasting",
        type: "action",
        categoryLabel: "Actions",
        label: "Forecast Time-Series Trajectories",
        description: "Multi-horizon forecasting with Holt-Winters, Fourier & regression models",
        icon: BarChart3,
        badge: "Forecast",
        badgeColor: "bg-amber-500/20 text-amber-300 border-amber-500/30",
        to: "/workspace/forecasting"
      },
      {
        id: "action-executive-report",
        type: "action",
        categoryLabel: "Actions",
        label: "Generate Executive Report Deck",
        description: "Synthesize analytical slide decks (PPTX / PDF)",
        icon: FileText,
        badge: "Reports",
        badgeColor: "bg-blue-500/20 text-blue-300 border-blue-500/30",
        to: "/workspace/reports"
      },
      {
        id: "action-settings",
        type: "action",
        categoryLabel: "Actions",
        label: "Workspace Settings",
        description: "Manage account profile, workspace preferences & API tokens",
        icon: Settings,
        to: "/workspace/settings"
      }
    );

    // 2. All Workspace Pages & Navigation
    WORKSPACE_NAV_SECTIONS.forEach(section => {
      section.items.forEach(item => {
        items.push({
          id: `page-${item.to}`,
          type: "page",
          categoryLabel: section.title,
          label: item.label,
          description: item.description,
          icon: item.icon,
          badge: item.badge,
          badgeColor: item.badgeColor,
          to: item.to
        });
      });
    });

    // 3. User Projects
    searchProjects.forEach(proj => {
      items.push({
        id: `proj-${proj.id}`,
        type: "project",
        categoryLabel: "Projects",
        label: proj.name,
        description: proj.description || `Industry: ${proj.industry || 'General Analytics'}`,
        icon: FolderKanban,
        badge: "Project",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: `/workspace/projects/${proj.id}`
      });
    });

    // 4. User Datasets
    searchDatasets.forEach(ds => {
      items.push({
        id: `ds-${ds.id}`,
        type: "dataset",
        categoryLabel: "Datasets",
        label: ds.name,
        description: `${(ds.row_count || 0).toLocaleString()} rows • ${ds.column_count || 0} features • ${ds.format || 'CSV'}`,
        icon: Database,
        badge: "Dataset",
        badgeColor: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
        to: `/workspace/datasets`
      });
    });

    // Filtering by category & search query
    return items.filter((item) => {
      if (commandPaletteCategory !== "all") {
        if (commandPaletteCategory === "pages" && item.type !== "page") return false;
        if (commandPaletteCategory === "projects" && item.type !== "project") return false;
        if (commandPaletteCategory === "datasets" && item.type !== "dataset") return false;
        if (commandPaletteCategory === "actions" && item.type !== "action") return false;
        
        // Also support section id matching
        const matchingSection = WORKSPACE_NAV_SECTIONS.find(s => s.id === commandPaletteCategory);
        if (matchingSection && item.categoryLabel !== matchingSection.title) return false;
      }

      if (!commandPaletteSearch.trim()) return true;
      const q = commandPaletteSearch.toLowerCase().trim();
      return (
        item.label.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        (item.badge && item.badge.toLowerCase().includes(q))
      );
    });
  }, [commandPaletteSearch, commandPaletteCategory, searchProjects, searchDatasets]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [commandPaletteSearch, commandPaletteCategory]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      toast.success("Network connection restored. Back online!", { id: "network-status" });
    };
    const handleOffline = () => {
      setIsOnline(false);
      toast.error("Network connection lost. Some features might be offline.", { id: "network-status" });
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const { selectedWorkspaceId, setSelectedWorkspaceId, pinnedItems = [], unpinItem } = useWorkspaceStore();
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [showNewWorkspaceModal, setShowNewWorkspaceModal] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);

  // Navigation cleanup manager for aborting pending API requests and tearing down interval-based observers
  const navigationAbortControllerRef = useRef<AbortController | null>(null);
  const prevPathnameRef = useRef<string>(location.pathname);

  useEffect(() => {
    const currentPath = location.pathname;
    const prevPath = prevPathnameRef.current;

    const isDataHeavy = (path: string) =>
      path === "/workspace" ||
      path.startsWith("/workspace/dashboards") ||
      path.startsWith("/workspace/bi") ||
      path.startsWith("/workspace/predictions") ||
      path.startsWith("/workspace/forecasting") ||
      path.startsWith("/workspace/ai");

    if (prevPath !== currentPath) {
      // 1. Abort any in-flight requests managed by the navigation controller
      if (navigationAbortControllerRef.current) {
        try {
          navigationAbortControllerRef.current.abort("navigation_cleanup");
        } catch {
          // ignore abort error
        }
      }

      // 2. Initialize fresh abort controller for next route lifecycle
      navigationAbortControllerRef.current = new AbortController();

      // 3. Dispatch global cleanup event to notify all active dashboard & observer listeners
      window.dispatchEvent(
        new CustomEvent("workspace_route_cleanup", {
          detail: {
            from: prevPath,
            to: currentPath,
            wasDataHeavy: isDataHeavy(prevPath),
            isDataHeavy: isDataHeavy(currentPath)
          }
        })
      );

      prevPathnameRef.current = currentPath;
    }

    return () => {
      if (navigationAbortControllerRef.current) {
        try {
          navigationAbortControllerRef.current.abort("layout_unmount");
        } catch {
          // ignore
        }
      }
    };
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    const healthController = new AbortController();

    const checkHealth = async () => {
      const startTime = Date.now();
      try {
        const res = await fetch('/api/v1/health', { 
          cache: 'no-store',
          signal: healthController.signal 
        });
        const endTime = Date.now();
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          if (data.status === 'healthy') {
            setHealthStatus('online');
          } else {
            setHealthStatus('degraded');
          }
          setLatency(endTime - startTime);
        } else {
          setHealthStatus('offline');
          setLatency(null);
        }
      } catch (err: any) {
        if (!active || err?.name === 'AbortError') return;
        setHealthStatus('offline');
        setLatency(null);
      }
    };

    checkHealth();
    const interval = setInterval(checkHealth, 30000);

    return () => {
      active = false;
      healthController.abort();
      clearInterval(interval);
    };
  }, []);

  const {
    notifications,
    unreadCount,
    isLoading: isNotifLoading,
    loadNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAllRead
  } = useNotifications(15000);

  // Global hotkey for Command Palette (Cmd+K or Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
      } else if (e.key === "Escape" && isCommandPaletteOpen) {
        setIsCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCommandPaletteOpen]);

  // Command palette keyboard navigation (Up/Down/Enter)
  const handleCommandKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % (commandPaletteItems.length || 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + (commandPaletteItems.length || 1)) % (commandPaletteItems.length || 1));
    } else if (e.key === "Enter" && commandPaletteItems.length > 0) {
      e.preventDefault();
      const target = commandPaletteItems[selectedIndex];
      if (target) {
        if (target.onExecute) {
          target.onExecute();
        } else if (target.to) {
          navigate(target.to);
        }
        setIsCommandPaletteOpen(false);
        setCommandPaletteSearch("");
      }
    }
  };

  const handleHeaderSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (headerSearch.trim()) {
      setCommandPaletteSearch(headerSearch.trim());
    }
    setIsCommandPaletteOpen(true);
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadWorkspaces() {
      if (!user) return;
      try {
        const sessionResult = await supabase.auth.getSession();
        const session = sessionResult.data.session;
        if (!session || !active) return;

        const res = await fetch('/api/v1/organization/workspaces', {
          headers: {
            "Authorization": `Bearer ${session.access_token}`
          },
          signal: controller.signal
        });
        const json = await res.json();
        if (active && json.success && Array.isArray(json.data)) {
          setWorkspaces(json.data);
          
          const activeId = useWorkspaceStore.getState().selectedWorkspaceId;
          const found = json.data.find((w: any) => w.id === activeId);
          if (!found && json.data.length > 0) {
            setSelectedWorkspaceId(json.data[0].id);
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn("Error fetching workspaces in WorkspaceLayout:", err);
        }
      }
    }
    loadWorkspaces();

    return () => {
      active = false;
      controller.abort();
    };
  }, [user?.id]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setIsCreatingWorkspace(true);
    try {
      const sessionResult = await supabase.auth.getSession();
      const session = sessionResult.data.session;
      if (!session) return;

      const res = await fetch("/api/v1/organization/workspaces", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ name: newWorkspaceName.trim() })
      });
      const json = await res.json();
      if (json.success && json.data) {
        toast.success(`Created workspace: ${json.data.name}`);
        setShowNewWorkspaceModal(false);
        setNewWorkspaceName("");
        setSelectedWorkspaceId(json.data.id);
        setTimeout(() => window.location.reload(), 500);
      } else {
        toast.error(json.error || "Failed to create workspace");
      }
    } catch (err) {
      console.error(err);
      toast.error("An error occurred during workspace creation.");
    } finally {
      setIsCreatingWorkspace(false);
    }
  };

  useEffect(() => {
    async function fetchUserMeta() {
      if (!user) return;
      try {
        const token = session?.access_token;
        if (token) {
          const res = await fetch('/api/v1/user/settings', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json?.data) {
              const resolvedRole = json.data.isAdmin && !isAdminRole(json.data.role) ? 'Super Admin' : (json.data.role || 'Member');
              const resolvedPlan = json.data.plan || 'Free';
              setUserRole(resolvedRole);
              setUserPlan(resolvedPlan);
              const currentUser = useAuthStore.getState().user;
              if (
                currentUser &&
                (currentUser.app_metadata?.role !== resolvedRole ||
                  currentUser.app_metadata?.plan !== resolvedPlan)
              ) {
                useAuthStore.setState({
                  user: {
                    ...currentUser,
                    app_metadata: {
                      ...(currentUser.app_metadata || {}),
                      role: resolvedRole,
                      plan: resolvedPlan,
                    },
                  },
                });
              }
              return;
            }
          }
        }

        const { data: uData } = await supabase.from('users').select('role, plan').eq('id', user.id).maybeSingle();
        const { data: pData } = await supabase.from('profiles').select('role, plan').eq('user_id', user.id).maybeSingle();
        
        const role = pData?.role || uData?.role || user.user_metadata?.role || 'User';
        const plan = uData?.plan || pData?.plan || 'Free';
        
        setUserRole(role);
        setUserPlan(plan);
      } catch (err) {
        console.warn("Error fetching user meta in WorkspaceLayout:", err);
      }
    }
    fetchUserMeta();
  }, [user, session?.access_token]);

  useEffect(() => {
    async function checkPendingInvitation() {
      if (!user) return;
      const pendingInviteId = localStorage.getItem("pending_invite_id");
      if (!pendingInviteId) return;

      try {
        console.log(`[INVITE AUTO-ACCEPT] Attempting to auto-accept invitation: ${pendingInviteId}`);
        const sessionResult = await supabase.auth.getSession();
        const session = sessionResult.data.session;
        if (!session) return;

        const res = await fetch(`/api/v1/organization/invitations/${pendingInviteId}/accept`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${session.access_token}`
          }
        });

        const data = await res.json();
        if (data.success) {
          toast.success("Successfully joined the workspace!");
          if (data.data && data.data.workspace_id) {
            setSelectedWorkspaceId(data.data.workspace_id);
          }
          // Reload page/data so the member list/dashboard updates
          setTimeout(() => {
            window.location.reload();
          }, 1000);
        } else {
          console.error("Auto-accept invitation failed:", data.error || data.meta?.error);
          toast.error(data.error || data.meta?.error || "Could not auto-join the workspace.");
        }
      } catch (err: any) {
        console.error("Error during auto-accepting invitation:", err);
      } finally {
        localStorage.removeItem("pending_invite_id");
      }
    }
    checkPendingInvitation();
  }, [user]);

  const [isWorkspaceMenuOpen, setIsWorkspaceMenuOpen] = useState(false);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(event.target as Node)) {
        setIsWorkspaceMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeWorkspace = workspaces.find((w: any) => w.id === selectedWorkspaceId);
  const activeWorkspaceName = activeWorkspace?.name || "Enterprise Core";

  const hasAdminPermission = isAdminRole(userRole, user?.email);

  const handleGlobalSync = () => {
    toast.promise(
      new Promise((resolve) => setTimeout(resolve, 2000)),
      {
        loading: 'Orchestrating global MNC++ node synchronization...',
        success: 'Global workspace state synchronized across all regions.',
        error: 'Global synchronization failed.',
      }
    );
  };

  return (
    <AppBackground centered={false}>
      <div className="flex h-screen w-full relative z-10 text-zinc-200 overflow-hidden bg-[#09090b]">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex h-full w-60 shrink-0 border-r border-zinc-800/80 bg-[#0c0c0f] flex-col overflow-hidden">
          <div className="flex h-14 items-center px-4 border-b border-zinc-800/80 shrink-0">
            <Link to="/workspace" className="inline-flex items-center hover:opacity-90 transition-opacity">
              <Logo size="sm" />
            </Link>
          </div>

          {/* Sidebar Filter */}
          <div className="p-3 pb-2 shrink-0">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                placeholder="Filter navigation..."
                value={sidebarFilter}
                onChange={(e) => setSidebarFilter(e.target.value)}
                className="w-full h-8 pl-8 pr-8 text-xs bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
              />
              {sidebarFilter ? (
                <button
                  type="button"
                  onClick={() => setSidebarFilter("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 p-0.5 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCommandPaletteOpen(true)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-zinc-500 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800 hover:text-zinc-300 cursor-pointer"
                  title="Open Command Palette (⌘K)"
                >
                  ⌘K
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-2 scrollbar-hide space-y-5 px-3">
            {/* Pinned Shortcuts */}
            {pinnedItems.length > 0 && !sidebarFilter && (
              <div className="pb-3 border-b border-zinc-800/70">
                <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                  <span className="flex items-center gap-1.5">
                    <Pin className="h-3 w-3" /> Pinned
                  </span>
                  <span className="font-mono text-[10px] text-zinc-600 tabular-nums">{pinnedItems.length}</span>
                </div>
                <nav className="space-y-0.5 mt-1">
                  {pinnedItems.map((p) => (
                    <div key={p.id} className="group/pin relative flex items-center">
                      <Link
                        to={p.path}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 transition-colors"
                      >
                        <span className="truncate pr-6">{p.title}</span>
                      </Link>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          unpinItem(p.id);
                          toast.info(`Unpinned "${p.title}"`);
                        }}
                        className="absolute right-1.5 p-1 text-zinc-500 hover:text-zinc-200 rounded opacity-0 group-hover/pin:opacity-100 transition-opacity cursor-pointer"
                        title="Unpin"
                      >
                        <PinOff className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </nav>
              </div>
            )}

            {filteredNavSections.length === 0 ? (
              <div className="text-center py-8 px-3">
                <p className="text-xs font-medium text-zinc-400">No matching destinations</p>
                <button
                  type="button"
                  onClick={() => setSidebarFilter("")}
                  className="mt-2 text-xs text-zinc-300 hover:text-zinc-50 underline cursor-pointer"
                >
                  Clear filter
                </button>
              </div>
            ) : (
              filteredNavSections.map((section) => {
                const isCollapsed = !sidebarFilter && !!collapsedSections[section.id];
                const hasActiveItem = section.items.some(
                  (item) =>
                    item.to === location.pathname ||
                    (item.to !== "/workspace" && location.pathname.startsWith(item.to + "/"))
                );

                return (
                  <div key={section.id}>
                    <button
                      type="button"
                      onClick={() => toggleSection(section.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        hasActiveItem ? "text-zinc-300" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      <span>{section.title}</span>
                      <ChevronDown
                        className={`h-3 w-3 text-zinc-600 transition-transform duration-150 ${
                          isCollapsed ? "-rotate-90" : ""
                        }`}
                      />
                    </button>

                    {!isCollapsed && (
                      <nav className="space-y-0.5 mt-1">
                        {section.items.map((item) => (
                          <NavItem key={item.to} to={item.to} icon={item.icon}>
                            {item.label}
                          </NavItem>
                        ))}
                      </nav>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="p-3 border-t border-zinc-800/80 shrink-0">
            <nav className="space-y-0.5">
              {hasAdminPermission && (
                <NavItem to="/admin" icon={Shield}>Admin Console</NavItem>
              )}
              <NavItem to="/workspace/settings" icon={Settings}>Settings</NavItem>
            </nav>
          </div>
        </aside>

        {/* Mobile Touch-Friendly Slide-Over Drawer */}
        <AnimatePresence>
          {isMobileSidebarOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setIsMobileSidebarOpen(false)}
                className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm lg:hidden"
                aria-hidden="true"
              />

              <motion.aside
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", damping: 32, stiffness: 320 }}
                className="fixed inset-y-0 left-0 z-50 w-[86vw] max-w-xs bg-[#0c0c0f] border-r border-zinc-800 flex flex-col h-full lg:hidden overflow-hidden safe-area-inset"
              >
                <div className="flex h-14 items-center justify-between px-4 border-b border-zinc-800 shrink-0">
                  <Link
                    to="/workspace"
                    className="inline-flex items-center gap-2.5"
                    onClick={() => setIsMobileSidebarOpen(false)}
                  >
                    <Logo size="sm" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => setIsMobileSidebarOpen(false)}
                    aria-label="Close navigation drawer"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-zinc-50 transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Mobile Search & Category Filter */}
                <div className="p-3 border-b border-zinc-800/80 shrink-0 space-y-2.5">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                    <input
                      type="text"
                      placeholder="Search navigation..."
                      value={mobileDrawerSearch}
                      onChange={(e) => setMobileDrawerSearch(e.target.value)}
                      className="w-full h-10 pl-9 pr-9 text-sm bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
                    />
                    {mobileDrawerSearch ? (
                      <button
                        type="button"
                        onClick={() => setMobileDrawerSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-zinc-50"
                        aria-label="Clear search"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide text-xs">
                    {[
                      { id: "all", label: "All" },
                      { id: "core", label: "Data" },
                      { id: "ai_ml", label: "Analysis" },
                      { id: "studio", label: "Studio" },
                    ].map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setMobileActiveCategory(cat.id)}
                        className={`min-h-[32px] px-3 py-1 rounded-md font-medium whitespace-nowrap text-xs transition-colors cursor-pointer shrink-0 ${
                          mobileActiveCategory === cat.id
                            ? "bg-zinc-800 text-zinc-50"
                            : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Primary Thumb-Reach Quick Strip */}
                <div className="px-3 pt-2.5 pb-1 shrink-0">
                  <div className="grid grid-cols-4 gap-1 bg-[#09090b] p-1 rounded-lg border border-zinc-800/80">
                    {[
                      { to: "/workspace", label: "Home", icon: LayoutDashboard, active: location.pathname === "/workspace" },
                      { to: "/workspace/ai", label: "Analyst", icon: Bot, active: location.pathname.startsWith("/workspace/ai") },
                      { to: "/workspace/datasets", label: "Data", icon: Database, active: location.pathname.startsWith("/workspace/datasets") },
                      { to: "/workspace/dashboards", label: "BI", icon: BarChart3, active: location.pathname.startsWith("/workspace/dashboards") },
                    ].map((q) => {
                      const QIcon = q.icon;
                      return (
                        <Link
                          key={q.to}
                          to={q.to}
                          onClick={() => setIsMobileSidebarOpen(false)}
                          className={`flex flex-col items-center justify-center py-2 rounded-md transition-colors min-h-[48px] ${
                            q.active
                              ? "bg-zinc-800 text-zinc-50 font-medium"
                              : "text-zinc-400 hover:text-zinc-100"
                          }`}
                        >
                          <QIcon className="h-4 w-4 mb-1 shrink-0" />
                          <span className="text-[11px] truncate max-w-full">{q.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>

                {/* Scrollable Mobile Nav */}
                <div className="flex-1 overflow-y-auto py-3 scrollbar-hide space-y-4 px-3">
                  {filteredMobileNavSections.length === 0 ? (
                    <div className="text-center py-10 px-4">
                      <p className="text-sm font-medium text-zinc-300">
                        No destinations match &apos;{mobileDrawerSearch}&apos;
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDrawerSearch("");
                          setMobileActiveCategory("all");
                        }}
                        className="mt-3 px-3.5 py-2 bg-zinc-100 text-zinc-950 text-xs font-medium rounded-lg"
                      >
                        Reset filter
                      </button>
                    </div>
                  ) : (
                    filteredMobileNavSections.map((section) => {
                      const isCollapsed =
                        !mobileDrawerSearch &&
                        mobileActiveCategory === "all" &&
                        !!collapsedSections[section.id];

                      return (
                        <div key={section.id}>
                          <button
                            type="button"
                            onClick={() => toggleSection(section.id)}
                            className="w-full min-h-[36px] flex items-center justify-between px-2.5 py-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                          >
                            <span>{section.title}</span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 text-zinc-600 transition-transform duration-150 ${
                                isCollapsed ? "-rotate-90" : ""
                              }`}
                            />
                          </button>

                          {!isCollapsed && (
                            <nav className="space-y-0.5 mt-1">
                              {section.items.map((item) => (
                                <NavItem
                                  key={item.to}
                                  to={item.to}
                                  icon={item.icon}
                                  isMobile={true}
                                  onClick={() => setIsMobileSidebarOpen(false)}
                                >
                                  {item.label}
                                </NavItem>
                              ))}
                            </nav>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Mobile Drawer Footer */}
                <div className="p-3 border-t border-zinc-800 bg-[#09090b] shrink-0">
                  <div className="grid grid-cols-2 gap-2">
                    {hasAdminPermission ? (
                      <Link
                        to="/admin"
                        onClick={() => setIsMobileSidebarOpen(false)}
                        className="min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-200 hover:text-zinc-50"
                      >
                        <Shield className="h-4 w-4 text-zinc-400" />
                        <span>Admin</span>
                      </Link>
                    ) : null}

                    <Link
                      to="/workspace/settings"
                      onClick={() => setIsMobileSidebarOpen(false)}
                      className={`min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-200 hover:text-zinc-50 ${
                        !hasAdminPermission ? "col-span-2" : ""
                      }`}
                    >
                      <Settings className="h-4 w-4 text-zinc-400" />
                      <span>Settings</span>
                    </Link>
                  </div>
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Main Content Column */}
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <header className="flex h-14 items-center justify-between gap-4 px-4 md:px-6 border-b border-zinc-800/80 bg-[#09090b] shrink-0 relative z-20">
            <div className="flex items-center gap-3 min-w-0">
              {/* Mobile Menu Button */}
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-zinc-50 transition-colors cursor-pointer shrink-0"
                aria-label="Open mobile navigation drawer"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Compact Workspace Switcher */}
              <div className="relative" ref={workspaceMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsWorkspaceMenuOpen(!isWorkspaceMenuOpen)}
                  className="flex items-center gap-2 h-8 px-2.5 rounded-lg border border-zinc-800 bg-[#111114] hover:border-zinc-700 hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <span className="h-5 w-5 rounded bg-zinc-800 text-zinc-200 flex items-center justify-center text-[10px] font-semibold shrink-0">
                    {(activeWorkspaceName || "VX")
                      .split(" ")
                      .map((w: string) => w[0])
                      .join("")
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                  <span className="text-xs font-medium text-zinc-100 truncate max-w-[140px]">
                    {activeWorkspaceName}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                </button>

                <AnimatePresence>
                  {isWorkspaceMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      transition={{ duration: 0.14 }}
                      className="absolute top-full left-0 mt-2 w-72 rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden z-50 flex flex-col max-h-[380px]"
                    >
                      <div className="px-3.5 py-2.5 border-b border-zinc-800 flex justify-between items-center text-xs">
                        <span className="font-medium text-zinc-400">Workspaces</span>
                        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          {workspaces.length}
                        </span>
                      </div>

                      <div className="p-1.5 space-y-0.5 overflow-y-auto scrollbar-hide max-h-[240px]">
                        {workspaces.map((ws: any) => {
                          const isSelected = ws.id === selectedWorkspaceId;
                          return (
                            <button
                              type="button"
                              key={ws.id}
                              onClick={() => {
                                setIsWorkspaceMenuOpen(false);
                                setSelectedWorkspaceId(ws.id);
                                toast.success(`Switched to: ${ws.name}`);
                                setTimeout(() => {
                                  window.location.reload();
                                }, 300);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors text-left cursor-pointer ${
                                isSelected ? "bg-zinc-800 text-zinc-50" : "hover:bg-zinc-900 text-zinc-300"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="h-6 w-6 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400 shrink-0">
                                  {ws.is_personal ? (
                                    <User className="h-3.5 w-3.5" />
                                  ) : (
                                    <Building2 className="h-3.5 w-3.5" />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-zinc-100 truncate">{ws.name}</p>
                                  <p className="text-[11px] text-zinc-500 truncate">
                                    {ws.is_personal ? "Personal" : ws.user_role || "Member"}
                                  </p>
                                </div>
                              </div>
                              {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-zinc-200 shrink-0" />}
                            </button>
                          );
                        })}
                        {workspaces.length === 0 && (
                          <div className="text-center py-4 text-xs text-zinc-500">
                            No workspaces found
                          </div>
                        )}
                      </div>

                      <div className="p-2 border-t border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            setIsWorkspaceMenuOpen(false);
                            setShowNewWorkspaceModal(true);
                          }}
                          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-zinc-200 transition-colors text-xs font-medium cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" /> New workspace
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Quiet Breadcrumb */}
              {activeNavInfo && (
                <div className="hidden md:flex items-center gap-2 text-xs text-zinc-500 truncate">
                  <span>/</span>
                  <span>{activeNavInfo.section.title}</span>
                  <span>/</span>
                  <span className="text-zinc-200 font-medium truncate">{activeNavInfo.item.label}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {/* Compact Command Palette Trigger */}
              <button
                type="button"
                onClick={() => setIsCommandPaletteOpen(true)}
                className="hidden sm:flex items-center gap-2 h-8 w-56 px-2.5 rounded-lg border border-zinc-800 bg-[#111114] hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                <span className="text-xs flex-1 text-left truncate">Search...</span>
                <span className="text-[10px] font-mono text-zinc-500 border border-zinc-800 bg-[#09090b] px-1.5 py-0.5 rounded">
                  ⌘K
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsNotificationDrawerOpen(true)}
                aria-label="Open notifications"
                className="relative h-8 w-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 flex h-2 w-2 rounded-full bg-blue-500" />
                )}
              </button>

              <div className="h-5 w-px bg-zinc-800" />
              <ProfileDropdown />
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 relative z-10 scrollbar-hide smooth-scroll bg-[#09090b]">
            <AnimatePresence mode="wait">
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12, ease: "easeOut" }}
                className="h-full"
              >
                <Outlet />
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <NotificationDrawer
          isOpen={isNotificationDrawerOpen}
          onClose={() => setIsNotificationDrawerOpen(false)}
          notifications={notifications}
          unreadCount={unreadCount}
          isLoading={isNotifLoading}
          onRefresh={() => loadNotifications(false)}
          onMarkAsRead={markAsRead}
          onMarkAllAsRead={markAllAsRead}
          onDeleteNotification={deleteNotification}
          onClearAllRead={clearAllRead}
        />
        <QuotaLimitModal />

        {/* Network Offline Banner (only rendered when actually offline) */}
        <AnimatePresence>
          {!isOnline && (
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm px-4"
            >
              <div className="bg-[#111114] border border-red-900/60 rounded-xl shadow-2xl p-3.5 flex items-center gap-3">
                <WifiOff className="h-4 w-4 text-red-400 shrink-0" />
                <div className="min-w-0">
                  <h4 className="text-xs font-medium text-zinc-100">Connection offline</h4>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Live syncing is paused until network access returns.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* New Workspace Modal */}
        <AnimatePresence>
          {showNewWorkspaceModal && (
            <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-50">Create workspace</h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Add a new collaborative analytics environment
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewWorkspaceModal(false)}
                    className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <form onSubmit={handleCreateWorkspace} className="p-5 space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="workspace-name" className="block text-xs font-medium text-zinc-300">
                      Workspace name
                    </label>
                    <input
                      id="workspace-name"
                      type="text"
                      placeholder="e.g. Finance Analytics"
                      value={newWorkspaceName}
                      onChange={(e) => setNewWorkspaceName(e.target.value)}
                      required
                      disabled={isCreatingWorkspace}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500 transition-colors"
                      autoFocus
                    />
                  </div>

                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowNewWorkspaceModal(false)}
                      disabled={isCreatingWorkspace}
                      className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isCreatingWorkspace || !newWorkspaceName.trim()}
                      className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-medium text-zinc-950 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {isCreatingWorkspace ? "Creating..." : "Create workspace"}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Global Command Palette (⌘K) Modal */}
        <AnimatePresence>
          {isCommandPaletteOpen && (
            <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-start justify-center pt-20 px-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.97, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: -6 }}
                transition={{ duration: 0.14 }}
                className="w-full max-w-xl rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
              >
                <div className="flex items-center px-4 py-3 border-b border-zinc-800 gap-3">
                  <Search className="h-4 w-4 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    placeholder="Search pages, datasets, projects, or actions..."
                    value={commandPaletteSearch}
                    onChange={(e) => setCommandPaletteSearch(e.target.value)}
                    onKeyDown={handleCommandKeyDown}
                    className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setIsCommandPaletteOpen(false)}
                    className="text-[10px] font-mono text-zinc-500 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800 hover:text-zinc-300 cursor-pointer"
                  >
                    ESC
                  </button>
                </div>

                {/* Filter Tabs */}
                <div className="flex items-center gap-1 px-3 py-2 border-b border-zinc-800 bg-[#0d0d10] overflow-x-auto scrollbar-hide text-xs">
                  {[
                    { id: "all", label: "All" },
                    { id: "pages", label: "Pages" },
                    { id: "actions", label: "Actions" },
                    { id: "projects", label: "Projects" },
                    { id: "datasets", label: "Datasets" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCommandPaletteCategory(tab.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        commandPaletteCategory === tab.id
                          ? "bg-zinc-800 text-zinc-50"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Results List */}
                <div className="flex-1 overflow-y-auto p-2 space-y-0.5 max-h-[380px]">
                  {commandPaletteItems.length === 0 ? (
                    <div className="text-center py-10">
                      <p className="text-sm font-medium text-zinc-300">No results found</p>
                      <p className="text-xs text-zinc-500 mt-1">
                        Try searching for &apos;AI Analyst&apos;, &apos;Forecasting&apos;, or &apos;Datasets&apos;.
                      </p>
                    </div>
                  ) : (
                    commandPaletteItems.map((cmdItem, index) => {
                      const Icon = cmdItem.icon;
                      const isSelected = index === selectedIndex;
                      return (
                        <div
                          key={cmdItem.id}
                          onClick={() => {
                            if (cmdItem.onExecute) {
                              cmdItem.onExecute();
                            } else if (cmdItem.to) {
                              navigate(cmdItem.to);
                            }
                            setIsCommandPaletteOpen(false);
                            setCommandPaletteSearch("");
                          }}
                          onMouseEnter={() => setSelectedIndex(index)}
                          className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                            isSelected ? "bg-zinc-800 text-zinc-50" : "text-zinc-300 hover:bg-zinc-900"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isSelected ? "text-zinc-100" : "text-zinc-500"
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium truncate">{cmdItem.label}</div>
                              {cmdItem.description && (
                                <p className="text-xs text-zinc-500 truncate">{cmdItem.description}</p>
                              )}
                            </div>
                          </div>
                          <span className="text-[11px] text-zinc-500 shrink-0 ml-3">
                            {cmdItem.categoryLabel}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="px-4 py-2 border-t border-zinc-800 bg-[#0d0d10] flex items-center justify-between text-[11px] font-mono text-zinc-500">
                  <span>↑↓ navigate &middot; enter select</span>
                  <span className="tabular-nums">{commandPaletteItems.length} items</span>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <ProductTour />
      </div>
    </AppBackground>
  );
}
