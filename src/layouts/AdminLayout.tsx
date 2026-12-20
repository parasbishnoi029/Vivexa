import { Outlet, Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  Users,
  CreditCard,
  Activity,
  Database,
  FileWarning,
  Shield,
  Server,
  HardDrive,
  Loader2,
  Bell,
  Menu,
  X,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
} from "lucide-react";
import { AppBackground } from "@/components/layout/AppBackground";
import { useAuthStore } from "@/stores/authStore";
import { getUserRoleFromDb, isAdminRole } from "@/lib/rbac";
import { AccessDenied } from "@/components/auth/AccessDenied";
import { Logo } from "@/components/ui/Logo";
import NotificationDrawer from "@/components/workspace/NotificationDrawer";
import { ProfileDropdown } from "@/components/ui/profile-dropdown";
import { useNotifications } from "@/hooks/useNotifications";

interface AdminNavItem {
  path: string;
  label: string;
  shortLabel: string;
  icon: typeof Activity;
  exact?: boolean;
  count?: number;
}

export default function AdminLayout() {
  const { user, session, isLoading: authLoading } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  const [checkingRole, setCheckingRole] = useState(true);
  const [hasAdminAccess, setHasAdminAccess] = useState(false);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [isAdminSidebarOpen, setIsAdminSidebarOpen] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandSearch, setCommandSearch] = useState("");
  const [selectedCmdIndex, setSelectedCmdIndex] = useState(0);
  const cmdInputRef = useRef<HTMLInputElement>(null);

  const token = session?.access_token;

  const [sysHealth, setSysHealth] = useState<{
    dbLatency: string;
    status: string;
  }>({
    dbLatency: "—",
    status: "Checking",
  });
  const [pendingUpgradeCount, setPendingUpgradeCount] = useState<number>(0);

  const {
    notifications,
    unreadCount,
    isLoading: isNotifLoading,
    loadNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAllRead,
  } = useNotifications(15000);

  useEffect(() => {
    let cancelled = false;
    async function checkRole() {
      if (authLoading) return;
      if (!user) {
        if (!cancelled) {
          setHasAdminAccess(false);
          setCheckingRole(false);
        }
        return;
      }

      setCheckingRole(true);
      const role = await getUserRoleFromDb(user.id, user.email || undefined, token);
      if (!cancelled) {
        setHasAdminAccess(isAdminRole(role, user.email));
        setCheckingRole(false);
      }
    }

    checkRole();
    return () => {
      cancelled = true;
    };
  }, [user, token, authLoading]);

  // Periodic real system health & pending requests sync
  useEffect(() => {
    if (!hasAdminAccess || !token) return;

    const syncAdminHeader = async () => {
      try {
        const [metricsRes, reqRes] = await Promise.all([
          fetch("/api/v1/telemetry/metrics", {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch("/api/v1/admin/upgrade-requests", {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (metricsRes.ok) {
          const mJson = await metricsRes.json();
          const d = mJson?.data;
          if (d?.database) {
            setSysHealth({
              dbLatency: d.database.latencyMs != null ? `${d.database.latencyMs}ms` : "—",
              status: d.database.status || "Operational",
            });
          }
        } else {
          setSysHealth({ dbLatency: "—", status: "Degraded" });
        }

        if (reqRes.ok) {
          const rJson = await reqRes.json();
          const list = Array.isArray(rJson?.data) ? rJson.data : [];
          setPendingUpgradeCount(list.filter((r: any) => r.status === "pending").length);
        }
      } catch {
        setSysHealth({ dbLatency: "—", status: "Degraded" });
      }
    };

    syncAdminHeader();
    const interval = setInterval(syncAdminHeader, 30000);
    return () => clearInterval(interval);
  }, [hasAdminAccess, token]);

  const adminNavGroups: { title: string; items: AdminNavItem[] }[] = useMemo(
    () => [
      {
        title: "Operations",
        items: [
          { path: "/admin", label: "Platform Overview", shortLabel: "Overview", icon: Activity, exact: true },
          { path: "/admin/system", label: "System Health", shortLabel: "System Health", icon: Server },
        ],
      },
      {
        title: "Access & Billing",
        items: [
          { path: "/admin/users", label: "User Directory", shortLabel: "Users", icon: Users },
          {
            path: "/admin/requests",
            label: "Upgrade Requests",
            shortLabel: "Plans & Requests",
            icon: CreditCard,
            count: pendingUpgradeCount > 0 ? pendingUpgradeCount : undefined,
          },
          { path: "/admin/roles", label: "Role Permissions", shortLabel: "Roles & RBAC", icon: Shield },
        ],
      },
      {
        title: "Data & Governance",
        items: [
          { path: "/admin/projects", label: "Projects Directory", shortLabel: "Projects", icon: HardDrive },
          { path: "/admin/datasets", label: "Dataset Catalog", shortLabel: "Datasets", icon: Database },
          { path: "/admin/audit-logs", label: "Audit Logs", shortLabel: "Audit Logs", icon: FileWarning },
        ],
      },
    ],
    [pendingUpgradeCount]
  );

  const allNavItems = useMemo(() => adminNavGroups.flatMap((g) => g.items), [adminNavGroups]);

  const currentNavItem = useMemo(() => {
    const exact = allNavItems.find((i) => i.exact && location.pathname === i.path);
    if (exact) return exact;
    return allNavItems.find((i) => !i.exact && location.pathname.startsWith(i.path)) || allNavItems[0];
  }, [allNavItems, location.pathname]);

  const quickCommands = useMemo(() => {
    const base = [
      ...allNavItems.map((i) => ({
        name: i.label,
        hint: i.path,
        route: i.path,
        icon: i.icon,
      })),
      {
        name: "Return to Workspace",
        hint: "/workspace",
        route: "/workspace",
        icon: ArrowUpRight,
      },
    ];
    const q = commandSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((c) => c.name.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q));
  }, [allNavItems, commandSearch]);

  useEffect(() => {
    setSelectedCmdIndex(0);
  }, [commandSearch, showCommandPalette]);

  // Global Cmd/Ctrl+K shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((prev) => {
          const next = !prev;
          if (next) setCommandSearch("");
          return next;
        });
      }
      if (e.key === "Escape") {
        setShowCommandPalette(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleCommandInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedCmdIndex((prev) => (quickCommands.length > 0 ? (prev + 1) % quickCommands.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedCmdIndex((prev) =>
        quickCommands.length > 0 ? (prev - 1 + quickCommands.length) % quickCommands.length : 0
      );
    } else if (e.key === "Enter" && quickCommands[selectedCmdIndex]) {
      e.preventDefault();
      const target = quickCommands[selectedCmdIndex].route;
      setShowCommandPalette(false);
      navigate(target);
    }
  };

  const healthColor =
    sysHealth.status === "Operational"
      ? "text-emerald-400"
      : sysHealth.status === "Checking" || sysHealth.status === "Not Configured"
      ? "text-amber-400"
      : "text-rose-400";

  const renderNavLinks = (onItemClick?: () => void) => (
    <div className="flex-1 overflow-y-auto py-4 px-3 space-y-5">
      {adminNavGroups.map((group) => (
        <div key={group.title} className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-medium text-zinc-500">{group.title}</div>
          {group.items.map((navItem) => {
            const Icon = navItem.icon;
            return (
              <NavLink
                key={navItem.path}
                to={navItem.path}
                end={navItem.exact}
                onClick={onItemClick}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? "bg-zinc-800/90 text-zinc-50"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                  }`
                }
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">{navItem.label}</span>
                </span>
                {typeof navItem.count === "number" && navItem.count > 0 && (
                  <span className="font-mono text-[11px] font-medium tabular-nums text-amber-400">
                    {navItem.count}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </div>
  );

  if (checkingRole) {
    return (
      <AppBackground centered={true}>
        <div className="flex flex-col items-center justify-center gap-3 text-zinc-300">
          <Loader2 className="h-7 w-7 animate-spin text-zinc-200" />
          <span className="text-xs font-medium text-zinc-400">Verifying administrative access...</span>
        </div>
      </AppBackground>
    );
  }

  if (!hasAdminAccess) {
    return (
      <AppBackground centered={false}>
        <AccessDenied
          title="403 - Administrative Privilege Required"
          message="You are attempting to access the Vivexa System Admin Console. Your account lacks 'Admin' or 'Super Admin' privileges."
          requiredRole="Admin or Super Admin"
        />
      </AppBackground>
    );
  }

  return (
    <AppBackground centered={false}>
      <div className="flex h-screen w-full relative z-10 text-zinc-100 overflow-hidden bg-[#09090b]">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-60 border-r border-zinc-800/80 bg-[#0c0c0f] flex-col shrink-0">
          <div className="flex h-14 items-center px-5 border-b border-zinc-800/80 justify-between">
            <Link to="/admin" className="flex items-center gap-2 text-zinc-100 hover:text-white transition-colors">
              <Logo size="sm" />
            </Link>
            <span className="text-[11px] font-medium text-zinc-500">Admin</span>
          </div>

          {renderNavLinks()}

          <div className="border-t border-zinc-800/80 p-3">
            <Link
              to="/workspace"
              className="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 border border-zinc-800 transition-colors whitespace-nowrap"
            >
              <ChevronLeft className="h-3.5 w-3.5 text-zinc-400" />
              Return to Workspace
            </Link>
          </div>
        </aside>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {isAdminSidebarOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsAdminSidebarOpen(false)}
                className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm lg:hidden"
              />
              <motion.aside
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", damping: 28, stiffness: 260 }}
                className="fixed inset-y-0 left-0 z-50 w-64 bg-[#0c0c0f] border-r border-zinc-800 flex flex-col h-full shadow-2xl lg:hidden"
              >
                <div className="flex h-14 items-center px-4 justify-between border-b border-zinc-800/80">
                  <div className="flex items-center gap-2.5">
                    <Logo size="sm" />
                    <span className="text-[11px] font-medium text-zinc-500">Admin</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAdminSidebarOpen(false)}
                    aria-label="Close admin sidebar"
                    className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {renderNavLinks(() => setIsAdminSidebarOpen(false))}

                <div className="border-t border-zinc-800/80 p-3">
                  <Link
                    to="/workspace"
                    onClick={() => setIsAdminSidebarOpen(false)}
                    className="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 border border-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 text-zinc-400" />
                    Return to Workspace
                  </Link>
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Main Content */}
        <div className="flex flex-1 flex-col overflow-hidden relative min-w-0">
          <header className="flex h-14 items-center justify-between border-b border-zinc-800/80 bg-[#09090b]/90 backdrop-blur-md px-4 md:px-6 z-20 shrink-0 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsAdminSidebarOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-50 transition-colors shrink-0"
                aria-label="Toggle admin sidebar"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Contextual breadcrumb */}
              <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0">
                <Link to="/admin" className="text-zinc-500 hover:text-zinc-300 transition-colors">
                  Admin
                </Link>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-600" />
                <span className="font-medium text-zinc-100">{currentNavItem?.shortLabel || "Overview"}</span>
              </nav>

              <span className="hidden md:block h-4 w-px bg-zinc-800 mx-1 shrink-0" />

              {/* Compact Command Palette Trigger */}
              <button
                type="button"
                onClick={() => {
                  setCommandSearch("");
                  setShowCommandPalette(true);
                }}
                className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#111114] border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 text-xs transition-colors w-44 sm:w-56 md:w-64 shrink-0"
              >
                <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                <span className="truncate">Jump to page...</span>
                <kbd className="ml-auto hidden sm:inline-flex h-4 select-none items-center rounded bg-zinc-800 px-1.5 font-mono text-[10px] text-zinc-400">
                  ⌘K
                </kbd>
              </button>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {/* Honest unboxed health telemetry */}
              <Link
                to="/admin/system"
                className="hidden xl:flex items-center gap-3 text-xs text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap pr-2"
                title="View system health diagnostics"
              >
                <span>
                  DB: <span className={`font-medium ${healthColor}`}>{sysHealth.status}</span>
                </span>
                <span className="text-zinc-700">·</span>
                <span className="font-mono tabular-nums text-zinc-300">{sysHealth.dbLatency}</span>
              </Link>

              <button
                type="button"
                onClick={() => setIsNotificationDrawerOpen(true)}
                aria-label="Open notifications"
                className="relative rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-50 transition-colors"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold tabular-nums text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
              <div className="h-5 w-px bg-zinc-800" />
              <ProfileDropdown />
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-4 md:p-6 relative z-10">
            <div className="max-w-7xl mx-auto">
              <Outlet />
            </div>
          </main>
        </div>

        {/* Command Palette Modal */}
        <AnimatePresence>
          {showCommandPalette && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/75 backdrop-blur-sm"
              onClick={() => setShowCommandPalette(false)}
              role="dialog"
              aria-modal="true"
              aria-label="Admin quick jump"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -8 }}
                transition={{ duration: 0.14 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg bg-[#111114] border border-zinc-800 rounded-xl shadow-2xl overflow-hidden"
              >
                <div className="flex items-center px-4 border-b border-zinc-800 bg-[#09090b]">
                  <Search className="h-4 w-4 text-zinc-500 mr-2.5 shrink-0" />
                  <input
                    ref={cmdInputRef}
                    type="text"
                    autoFocus
                    placeholder="Jump to admin page or action..."
                    value={commandSearch}
                    onChange={(e) => setCommandSearch(e.target.value)}
                    onKeyDown={handleCommandInputKeyDown}
                    className="w-full py-3 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCommandPalette(false)}
                    aria-label="Close command palette"
                    className="text-zinc-500 hover:text-zinc-300 p-1 rounded"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
                  {quickCommands.length === 0 ? (
                    <div className="p-6 text-center text-xs text-zinc-500">No matching destinations found.</div>
                  ) : (
                    quickCommands.map((cmd, idx) => {
                      const CmdIcon = cmd.icon;
                      const isActive = idx === selectedCmdIndex;
                      return (
                        <button
                          key={cmd.route}
                          type="button"
                          onMouseEnter={() => setSelectedCmdIndex(idx)}
                          onClick={() => {
                            setShowCommandPalette(false);
                            navigate(cmd.route);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors text-xs ${
                            isActive ? "bg-zinc-800 text-zinc-50" : "text-zinc-300 hover:bg-zinc-800/60"
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <CmdIcon className="h-4 w-4 text-zinc-400" />
                            <span className="font-medium">{cmd.name}</span>
                          </span>
                          <span className="font-mono text-[11px] text-zinc-500">{cmd.hint}</span>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="px-3.5 py-2 bg-[#09090b] border-t border-zinc-800 text-[11px] text-zinc-500 flex items-center justify-between">
                  <span>Use ↑ ↓ to navigate, Enter to open</span>
                  <span>Esc to close</span>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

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
      </div>
    </AppBackground>
  );
}
