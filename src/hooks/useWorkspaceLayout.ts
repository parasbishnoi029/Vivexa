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
import {
  fetchUserOrganizations,
  createOrganization,
  fetchIncomingInvitations,
  acceptOrganizationInvitation,
  fetchWorkspaceDatasets,
  fetchWorkspaceProjects,
} from "@/lib/workspaceApi";

const NAV_COLLAPSED_STORAGE_KEY = "vivexa_nav_collapsed_v5";

export function useWorkspaceLayout() {
  const { user, session } = useAuthStore();
  const {
    selectedWorkspaceId,
    setSelectedWorkspaceId,
    workspaces,
    setWorkspaces,
    incomingInvitesCount,
    setIncomingInvitesCount,
    pinnedItems = [],
    unpinItem,
  } = useWorkspaceStore();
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
      if (!user || !session?.access_token) return;
      try {
        const [projs, dss] = await Promise.all([
          fetchWorkspaceProjects().catch(() => []),
          fetchWorkspaceDatasets().catch(() => []),
        ]);
        setSearchProjects(projs.slice(0, 25));
        setSearchDatasets(dss.slice(0, 25));
      } catch {
        // non-fatal
      }
    }
    loadIndexedData();
  }, [user?.id, session?.access_token, selectedWorkspaceId]);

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

  const [showNewWorkspaceModal, setShowNewWorkspaceModal] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [newWorkspaceIndustry, setNewWorkspaceIndustry] = useState("Enterprise Analytics");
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

  const refreshWorkspaces = async (signal?: AbortSignal) => {
    if (!user || !session?.access_token) return;
    try {
      const [orgs, incoming] = await Promise.all([
        fetchUserOrganizations(signal),
        fetchIncomingInvitations().catch(() => []),
      ]);
      setWorkspaces(orgs);
      setIncomingInvitesCount(incoming.length);
      const activeId = useWorkspaceStore.getState().selectedWorkspaceId;
      if (orgs.length > 0 && (!activeId || activeId === "all" || !orgs.some((w) => w.id === activeId))) {
        setSelectedWorkspaceId(orgs[0].id);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") console.warn("Error fetching organizations:", err);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    refreshWorkspaces(controller.signal);
    const onRefresh = () => {
      refreshWorkspaces();
    };
    window.addEventListener("vivexa_orgs_updated", onRefresh);
    return () => {
      controller.abort();
      window.removeEventListener("vivexa_orgs_updated", onRefresh);
    };
  }, [user?.id, session?.access_token]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setIsCreatingWorkspace(true);
    try {
      const created = await createOrganization({
        name: newWorkspaceName.trim(),
        industry: newWorkspaceIndustry.trim() || "Enterprise Analytics",
      });
      toast.success(`Created organization: ${created.name}`);
      setShowNewWorkspaceModal(false);
      setNewWorkspaceName("");
      setNewWorkspaceIndustry("Enterprise Analytics");
      const updatedList = await fetchUserOrganizations().catch(() => [...workspaces, created]);
      setWorkspaces(updatedList);
      setSelectedWorkspaceId(created.id);
      window.dispatchEvent(new CustomEvent("vivexa_orgs_updated", { detail: { workspaceId: created.id } }));
    } catch (err: any) {
      toast.error(err?.message || "Failed to create organization");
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
      if (!user || !session?.access_token) return;
      const pendingInviteId = localStorage.getItem("pending_invite_id");
      if (!pendingInviteId) return;
      try {
        const result = await acceptOrganizationInvitation(pendingInviteId);
        toast.success(result.message || "Joined organization workspace");
        if (result.workspace_id) {
          setSelectedWorkspaceId(result.workspace_id);
        }
        await refreshWorkspaces();
      } catch (err: any) {
        toast.error(err?.message || "Could not auto-join the organization.");
      } finally {
        localStorage.removeItem("pending_invite_id");
        localStorage.removeItem("pending_invite_email");
      }
    }
    checkPendingInvitation();
  }, [user?.id, session?.access_token]);

  const activeWorkspace = workspaces.find((w) => w.id === selectedWorkspaceId) || workspaces[0] || null;
  const activeWorkspaceName = activeWorkspace?.name || "Personal Workspace";
  const activeWorkspaceRole = activeWorkspace?.user_role || "owner";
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
    activeWorkspace,
    activeWorkspaceName,
    activeWorkspaceRole,
    incomingInvitesCount,
    showNewWorkspaceModal,
    setShowNewWorkspaceModal,
    newWorkspaceName,
    setNewWorkspaceName,
    newWorkspaceIndustry,
    setNewWorkspaceIndustry,
    isCreatingWorkspace,
    handleCreateWorkspace,
    hasAdminPermission,
    notificationsState,
  };
}
