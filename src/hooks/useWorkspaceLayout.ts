import React, { useState, useEffect, useRef, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  FolderKanban,
  Settings,
  Database,
  BarChart3,
  Bot,
  FileText,
  TerminalSquare,
  Plus,
  Compass,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { supabase } from "@/lib/supabase";
import { isAdminRole } from "@/lib/rbac";
import { useNotifications } from "@/hooks/useNotifications";
import { WORKSPACE_NAV_SECTIONS, type UnifiedCommandItem } from "@/config/workspaceNavigation";

const NAV_COLLAPSED_STORAGE_KEY = "vivexa_nav_collapsed_v4";

export function useWorkspaceLayout() {
  const { user, session } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [commandPaletteSearch, setCommandPaletteSearch] = useState("");
  const [commandPaletteCategory, setCommandPaletteCategory] = useState<string>("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [sidebarFilter, setSidebarFilter] = useState("");
  const [userRole, setUserRole] = useState<string>("User");
  const [, setUserPlan] = useState<string>("Free");
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [mobileDrawerSearch, setMobileDrawerSearch] = useState("");
  const [mobileActiveCategory, setMobileActiveCategory] = useState<string>("all");

  // Default Secondary Labs (ai_ml) to collapsed so 80% of sidebar focus stays on the 4-step auditable loop
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY);
      return saved ? JSON.parse(saved) : { ai_ml: true };
    } catch {
      return { ai_ml: true };
    }
  });

  const toggleSection = (sectionId: string) => {
    setCollapsedSections((prev) => {
      const next = { ...prev, [sectionId]: !prev[sectionId] };
      try {
        localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    const currentSection = WORKSPACE_NAV_SECTIONS.find((sec) =>
      sec.items.some(
        (item) => item.to === location.pathname || (item.to !== "/workspace" && location.pathname.startsWith(item.to + "/"))
      )
    );
    if (currentSection && collapsedSections[currentSection.id]) {
      setCollapsedSections((prev) => {
        const next = { ...prev, [currentSection.id]: false };
        try {
          localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
  }, [location.pathname]);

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

  const filteredNavSections = useMemo(() => {
    if (!sidebarFilter.trim()) return WORKSPACE_NAV_SECTIONS;
    const q = sidebarFilter.toLowerCase().trim();
    return WORKSPACE_NAV_SECTIONS.map((section) => {
      const matchingItems = section.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.description && item.description.toLowerCase().includes(q)) ||
          (item.badge && item.badge.toLowerCase().includes(q))
      );
      return { ...section, items: matchingItems };
    }).filter((section) => section.items.length > 0);
  }, [sidebarFilter]);

  const filteredMobileNavSections = useMemo(() => {
    let sections = WORKSPACE_NAV_SECTIONS;
    if (mobileActiveCategory !== "all") {
      sections = sections.filter((s) => s.id === mobileActiveCategory);
    }
    if (!mobileDrawerSearch.trim()) return sections;
    const q = mobileDrawerSearch.toLowerCase().trim();
    return sections
      .map((section) => {
        const matchingItems = section.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            (item.description && item.description.toLowerCase().includes(q)) ||
            (item.badge && item.badge.toLowerCase().includes(q))
        );
        return { ...section, items: matchingItems };
      })
      .filter((section) => section.items.length > 0);
  }, [mobileActiveCategory, mobileDrawerSearch]);

  const [searchProjects, setSearchProjects] = useState<any[]>([]);
  const [searchDatasets, setSearchDatasets] = useState<any[]>([]);

  useEffect(() => {
    async function loadIndexedData() {
      if (!user) return;
      try {
        const [projRes, dsRes] = await Promise.all([
          supabase.from("projects").select("id, name, description, industry").limit(25),
          supabase.from("datasets").select("id, name, row_count, column_count, format").limit(25),
        ]);
        if (projRes.data) setSearchProjects(projRes.data);
        if (dsRes.data) setSearchDatasets(dsRes.data);
      } catch {
        // non-fatal
      }
    }
    loadIndexedData();
  }, [user?.id]);

  const commandPaletteItems = useMemo<UnifiedCommandItem[]>(() => {
    const items: UnifiedCommandItem[] = [
      {
        id: "action-upload-dataset",
        type: "action",
        categoryLabel: "Actions",
        label: "1. Connect or Upload Dataset",
        description: "Ingest CSV, Parquet, Excel, or connect Postgres, Sheets, Snowflake & BigQuery",
        icon: Database,
        badge: "Step 1",
        badgeColor: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
        to: "/workspace/datasets",
      },
      {
        id: "action-clean-validate",
        type: "action",
        categoryLabel: "Actions",
        label: "2. Clean & Validate Data",
        description: "Deterministic deduplication, type coercion & Parquet snapshot staging",
        icon: Sparkles,
        badge: "Step 2",
        badgeColor: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
        to: "/workspace/data-studio",
      },
      {
        id: "action-ai-analyst",
        type: "action",
        categoryLabel: "Actions",
        label: "3. Run Auditable Stats & Code",
        description: "Deterministic Python verification with clickable code lineage",
        icon: Bot,
        badge: "Step 3",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: "/workspace/ai",
      },
      {
        id: "action-executive-report",
        type: "action",
        categoryLabel: "Actions",
        label: "4. Export Signed Board Memo",
        description: "Generate SHA-256 signed PDF / PPTX executive briefings",
        icon: FileText,
        badge: "Step 4",
        badgeColor: "bg-blue-500/20 text-blue-300 border-blue-500/30",
        to: "/workspace/reports",
      },
      {
        id: "action-tour",
        type: "action",
        categoryLabel: "Actions",
        label: "Start Guided Product Tour",
        description: "Interactive walkthrough of the 4-step auditable workflow",
        icon: Compass,
        badge: "60s Tour",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        onExecute: () => {
          window.dispatchEvent(new Event("vivexa_start_tour"));
          toast.success("Launching Guided Product Tour");
        },
      },
      {
        id: "action-new-project",
        type: "action",
        categoryLabel: "Actions",
        label: "New Project Wizard",
        description: "Create an analytical initiative with verified deliverables",
        icon: Plus,
        badge: "Initiative",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: "/workspace/projects",
      },
      {
        id: "action-notebooks",
        type: "action",
        categoryLabel: "Actions",
        label: "Open Python & SQL Studio",
        description: "Run interactive Python & DuckDB/Arrow SQL analysis",
        icon: TerminalSquare,
        badge: "Lab",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: "/workspace/notebooks",
      },
      {
        id: "action-forecasting",
        type: "action",
        categoryLabel: "Actions",
        label: "Forecast Time-Series Trajectories",
        description: "Walk-forward validated forecasting models",
        icon: BarChart3,
        badge: "Lab",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: "/workspace/forecasting",
      },
      {
        id: "action-settings",
        type: "action",
        categoryLabel: "Actions",
        label: "Workspace Settings, Billing & SSO",
        description: "Manage Stripe billing, Enterprise SSO, profile & API keys",
        icon: Settings,
        to: "/workspace/settings",
      },
    ];

    WORKSPACE_NAV_SECTIONS.forEach((section) => {
      section.items.forEach((item) => {
        items.push({
          id: `page-${item.to}`,
          type: "page",
          categoryLabel: section.title,
          label: item.label,
          description: item.description,
          icon: item.icon,
          badge: item.badge,
          badgeColor: item.badgeColor,
          to: item.to,
        });
      });
    });

    searchProjects.forEach((proj) => {
      items.push({
        id: `proj-${proj.id}`,
        type: "project",
        categoryLabel: "Projects",
        label: proj.name,
        description: proj.description || `Industry: ${proj.industry || "General Analytics"}`,
        icon: FolderKanban,
        badge: "Project",
        badgeColor: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
        to: `/workspace/projects/${proj.id}`,
      });
    });

    searchDatasets.forEach((ds) => {
      items.push({
        id: `ds-${ds.id}`,
        type: "dataset",
        categoryLabel: "Datasets",
        label: ds.name,
        description: `${(ds.row_count || 0).toLocaleString()} rows • ${ds.column_count || 0} features • ${ds.format || "CSV"}`,
        icon: Database,
        badge: "Dataset",
        badgeColor: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
        to: "/workspace/datasets",
      });
    });

    return items.filter((item) => {
      if (commandPaletteCategory !== "all") {
        if (commandPaletteCategory === "pages" && item.type !== "page") return false;
        if (commandPaletteCategory === "projects" && item.type !== "project") return false;
        if (commandPaletteCategory === "datasets" && item.type !== "dataset") return false;
        if (commandPaletteCategory === "actions" && item.type !== "action") return false;
        const matchingSection = WORKSPACE_NAV_SECTIONS.find((s) => s.id === commandPaletteCategory);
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
      try {
        navigationAbortControllerRef.current?.abort("navigation_cleanup");
      } catch {
        // ignore
      }
      navigationAbortControllerRef.current = new AbortController();
      window.dispatchEvent(
        new CustomEvent("workspace_route_cleanup", {
          detail: { from: prevPath, to: currentPath, wasDataHeavy: isDataHeavy(prevPath), isDataHeavy: isDataHeavy(currentPath) },
        })
      );
      prevPathnameRef.current = currentPath;
    }

    return () => {
      try {
        navigationAbortControllerRef.current?.abort("layout_unmount");
      } catch {
        // ignore
      }
    };
  }, [location.pathname]);

  const notificationsState = useNotifications(15000);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape" && isCommandPaletteOpen) {
        setIsCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCommandPaletteOpen]);

  const handleCommandKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % (commandPaletteItems.length || 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + (commandPaletteItems.length || 1)) % (commandPaletteItems.length || 1));
    } else if (e.key === "Enter" && commandPaletteItems.length > 0) {
      e.preventDefault();
      const target = commandPaletteItems[selectedIndex];
      if (target) {
        if (target.onExecute) target.onExecute();
        else if (target.to) navigate(target.to);
        setIsCommandPaletteOpen(false);
        setCommandPaletteSearch("");
      }
    }
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function loadWorkspaces() {
      if (!user) return;
      try {
        const sessionResult = await supabase.auth.getSession();
        const activeSession = sessionResult.data.session;
        if (!activeSession || !active) return;

        const res = await fetch("/api/v1/organization/workspaces", {
          headers: { Authorization: `Bearer ${activeSession.access_token}` },
          signal: controller.signal,
        });
        const json = await res.json();
        if (active && json.success && Array.isArray(json.data)) {
          setWorkspaces(json.data);
          const activeId = useWorkspaceStore.getState().selectedWorkspaceId;
          if (!json.data.find((w: any) => w.id === activeId) && json.data.length > 0) {
            setSelectedWorkspaceId(json.data[0].id);
          }
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") console.warn("Error fetching workspaces:", err);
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
      const activeSession = sessionResult.data.session;
      if (!activeSession) return;
      const res = await fetch("/api/v1/organization/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${activeSession.access_token}` },
        body: JSON.stringify({ name: newWorkspaceName.trim() }),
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
    } catch {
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
          const res = await fetch("/api/v1/user/settings", { headers: { Authorization: `Bearer ${token}` } });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json?.data) {
              const resolvedRole =
                json.data.isAdmin && !isAdminRole(json.data.role) ? "Super Admin" : json.data.role || "Member";
              const resolvedPlan = json.data.plan || "Free";
              setUserRole(resolvedRole);
              setUserPlan(resolvedPlan);
              const currentUser = useAuthStore.getState().user;
              if (
                currentUser &&
                (currentUser.app_metadata?.role !== resolvedRole || currentUser.app_metadata?.plan !== resolvedPlan)
              ) {
                useAuthStore.setState({
                  user: {
                    ...currentUser,
                    app_metadata: { ...(currentUser.app_metadata || {}), role: resolvedRole, plan: resolvedPlan },
                  },
                });
              }
              return;
            }
          }
        }
        const [{ data: uData }, { data: pData }] = await Promise.all([
          supabase.from("users").select("role, plan").eq("id", user.id).maybeSingle(),
          supabase.from("profiles").select("role, plan").eq("user_id", user.id).maybeSingle(),
        ]);
        setUserRole(pData?.role || uData?.role || user.user_metadata?.role || "User");
        setUserPlan(uData?.plan || pData?.plan || "Free");
      } catch {
        // non-fatal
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
        const sessionResult = await supabase.auth.getSession();
        const activeSession = sessionResult.data.session;
        if (!activeSession) return;
        const res = await fetch(`/api/v1/organization/invitations/${pendingInviteId}/accept`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${activeSession.access_token}` },
        });
        const data = await res.json();
        if (data.success) {
          toast.success("Successfully joined the workspace!");
          if (data.data?.workspace_id) setSelectedWorkspaceId(data.data.workspace_id);
          setTimeout(() => window.location.reload(), 1000);
        } else {
          toast.error(data.error || data.meta?.error || "Could not auto-join the workspace.");
        }
      } catch {
        // ignore
      } finally {
        localStorage.removeItem("pending_invite_id");
      }
    }
    checkPendingInvitation();
  }, [user]);

  const activeWorkspaceName = workspaces.find((w: any) => w.id === selectedWorkspaceId)?.name || "Enterprise Core";
  const hasAdminPermission = isAdminRole(userRole, user?.email);

  return {
    location,
    isMobileSidebarOpen,
    setIsMobileSidebarOpen,
    isNotificationDrawerOpen,
    setIsNotificationDrawerOpen,
    isCommandPaletteOpen,
    setIsCommandPaletteOpen,
    commandPaletteSearch,
    setCommandPaletteSearch,
    commandPaletteCategory,
    setCommandPaletteCategory,
    selectedIndex,
    setSelectedIndex,
    sidebarFilter,
    setSidebarFilter,
    isOnline,
    mobileDrawerSearch,
    setMobileDrawerSearch,
    mobileActiveCategory,
    setMobileActiveCategory,
    collapsedSections,
    toggleSection,
    activeNavInfo,
    filteredNavSections,
    filteredMobileNavSections,
    commandPaletteItems,
    handleCommandKeyDown,
    selectedWorkspaceId,
    setSelectedWorkspaceId,
    pinnedItems,
    unpinItem,
    workspaces,
    activeWorkspaceName,
    showNewWorkspaceModal,
    setShowNewWorkspaceModal,
    newWorkspaceName,
    setNewWorkspaceName,
    isCreatingWorkspace,
    handleCreateWorkspace,
    hasAdminPermission,
    notificationsState,
  };
}
