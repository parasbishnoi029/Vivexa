import { Outlet, Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { useState, useEffect } from "react";
import { 
  Users, CreditCard, Activity, Database, ShieldAlert, FileWarning, Shield, Server, 
  HardDrive, Loader2, Mail, Bell, Menu, X, Search, Command, Cpu, Terminal, Zap,
  RefreshCw, Lock, Sparkles, CheckCircle2, Sliders, ChevronRight
} from "lucide-react";
import { AppBackground } from "@/components/layout/AppBackground";
import { useAuthStore } from "@/stores/authStore";
import { getUserRoleFromDb, isAdminRole } from "@/lib/rbac";
import { AccessDenied } from "@/components/auth/AccessDenied";
import { Logo } from "@/components/ui/Logo";
import NotificationDrawer from "@/components/workspace/NotificationDrawer";
import { ProfileDropdown } from "@/components/ui/profile-dropdown";
import { useNotifications } from "@/hooks/useNotifications";
import { toast } from "sonner";

export default function AdminLayout() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  const [checkingRole, setCheckingRole] = useState(true);
  const [hasAdminAccess, setHasAdminAccess] = useState(false);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [isAdminSidebarOpen, setIsAdminSidebarOpen] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandSearch, setCommandSearch] = useState("");

  const { session } = useAuthStore();
  const token = session?.access_token;

  // System Live Indicators
  const [sysHealth, setSysHealth] = useState<{
    dbLatency: string;
    status: string;
  }>({
    dbLatency: "—",
    status: "Checking"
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
    clearAllRead
  } = useNotifications(15000);

  useEffect(() => {
    async function checkRole() {
      if (!user) {
        setHasAdminAccess(false);
        setCheckingRole(false);
        return;
      }

      const role = await getUserRoleFromDb(user.id, user.email || undefined);
      setHasAdminAccess(isAdminRole(role, user.email));
      setCheckingRole(false);
    }

    checkRole();
  }, [user]);

  // Command Palette Keyboard Shortcut (Cmd+K or Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      }
      if (e.key === "Escape") {
        setShowCommandPalette(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Periodic Real System Health & Pending Requests Sync
  useEffect(() => {
    if (!hasAdminAccess || !token) return;

    const syncAdminHeader = async () => {
      try {
        const [metricsRes, reqRes] = await Promise.all([
          fetch("/api/v1/telemetry/metrics", {
            headers: { Authorization: `Bearer ${token}` }
          }),
          fetch("/api/v1/admin/upgrade-requests", {
            headers: { Authorization: `Bearer ${token}` }
          })
        ]);

        if (metricsRes.ok) {
          const mJson = await metricsRes.json();
          const d = mJson?.data;
          if (d?.database) {
            setSysHealth({
              dbLatency: d.database.latencyMs != null ? `${d.database.latencyMs}ms` : "N/A",
              status: d.database.status || "Operational"
            });
          }
        } else {
          setSysHealth({ dbLatency: "N/A", status: "Degraded" });
        }

        if (reqRes.ok) {
          const rJson = await reqRes.json();
          const list = Array.isArray(rJson?.data) ? rJson.data : [];
          setPendingUpgradeCount(list.filter((r: any) => r.status === "pending").length);
        }
      } catch {
        setSysHealth({ dbLatency: "N/A", status: "Degraded" });
      }
    };

    syncAdminHeader();
    const interval = setInterval(syncAdminHeader, 30000);
    return () => clearInterval(interval);
  }, [hasAdminAccess, token]);

  const adminNavGroups = [
    {
      title: "Overview & Metrics",
      items: [
        { path: "/admin", label: "Platform Overview", icon: Activity, exact: true },
        { path: "/admin/system", label: "System Health & Status", icon: Server },
        { path: "/admin/infrastructure", label: "Infrastructure Cluster", icon: Cpu }
      ]
    },
    {
      title: "Identity & Governance",
      items: [
        { path: "/admin/users", label: "User Management", icon: Users },
        {
          path: "/admin/requests",
          label: "Upgrade Requests",
          icon: CreditCard,
          badge: pendingUpgradeCount > 0 ? `${pendingUpgradeCount} Pending` : undefined
        },
        { path: "/admin/roles", label: "Role & RBAC Matrix", icon: Shield }
      ]
    },
    {
      title: "Resources & Assets",
      items: [
        { path: "/admin/projects", label: "Projects Directory", icon: HardDrive },
        { path: "/admin/datasets", label: "Dataset Management", icon: Database }
      ]
    },
    {
      title: "Security & Observability",
      items: [
        { path: "/admin/audit-logs", label: "Audit Logs", icon: FileWarning },
        { path: "/admin/security", label: "Security & SIEM Logs", icon: ShieldAlert },
        { path: "/admin/errors", label: "Error Center / Diagnostics", icon: Terminal },
        { path: "/admin/emails", label: "Email Delivery & Logs", icon: Mail }
      ]
    }
  ];

  const quickCommands = [
    { name: "Go to Platform Overview", route: "/admin", icon: Activity },
    { name: "Go to User Management", route: "/admin/users", icon: Users },
    { name: "Go to Security & SIEM Logs", route: "/admin/security", icon: ShieldAlert },
    { name: "Go to System Health", route: "/admin/system", icon: Server },
    { name: "Go to Infrastructure Cluster", route: "/admin/infrastructure", icon: Cpu },
    { name: "Go to Audit Trail Logs", route: "/admin/audit-logs", icon: FileWarning },
    { name: "Go to Error Diagnostics Console", route: "/admin/errors", icon: Terminal },
    { name: "Go to Role Management Policy", route: "/admin/roles", icon: Shield }
  ].filter(c => !commandSearch || c.name.toLowerCase().includes(commandSearch.toLowerCase()));

  if (checkingRole) {
    return (
      <AppBackground centered={true}>
        <div className="flex flex-col items-center justify-center gap-3 text-zinc-300 font-sans">
          <Loader2 className="h-8 w-8 animate-spin text-zinc-200" />
          <span className="text-xs font-semibold tracking-wide">Verifying Administrative Credentials...</span>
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
      <div className="flex h-screen w-full relative z-10 text-zinc-100 overflow-hidden font-sans bg-[#09090b]">
        {/* Admin Sidebar - Desktop */}
        <aside className="hidden lg:flex w-64 border-r border-zinc-800/80 bg-[#0c0c0f] flex-col shrink-0">
          <div className="flex h-16 items-center px-5 border-b border-zinc-800/80 justify-between">
            <Link to="/admin" className="flex items-center gap-2.5 rounded-md text-sm font-medium transition-colors text-zinc-200 hover:text-zinc-50">
              <Logo size="sm" />
            </Link>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/25 font-medium tracking-wider">
              ADMIN
            </span>
          </div>
          
          <div className="flex-1 overflow-y-auto py-4 px-3 space-y-6">
            {adminNavGroups.map((group, idx) => (
              <div key={idx} className="space-y-1">
                <div className="px-3 text-[11px] font-medium text-zinc-500">
                  {group.title}
                </div>
                {group.items.map((navItem) => {
                  const Icon = navItem.icon;
                  return (
                    <NavLink
                      key={navItem.path}
                      to={navItem.path}
                      end={navItem.exact}
                      className={({ isActive }) =>
                        `flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                          isActive
                            ? "text-zinc-50 bg-zinc-800/90"
                            : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                        }`
                      }
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-zinc-400" />
                        <span>{navItem.label}</span>
                      </div>
                      {navItem.badge && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          {navItem.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </div>
          
          <div className="border-t border-zinc-800/80 p-3">
            <Link 
              to="/workspace" 
              className="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 border border-zinc-800 transition-colors"
            >
              <ChevronRight className="h-3.5 w-3.5 rotate-180 text-zinc-400" />
              Return to Workspace
            </Link>
          </div>
        </aside>

        {/* Admin Sidebar - Mobile Slide-out */}
        <AnimatePresence>
          {isAdminSidebarOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsAdminSidebarOpen(false)}
                className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md lg:hidden"
              />

              <motion.aside
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", damping: 25, stiffness: 220 }}
                className="fixed inset-y-0 left-0 z-50 w-72 bg-[#09090b] border-r border-zinc-800 p-4 flex flex-col h-full shadow-2xl lg:hidden overflow-hidden text-zinc-100"
              >
                <div className="flex h-14 items-center px-2 justify-between border-b border-zinc-800/80">
                  <div className="flex items-center gap-2.5">
                    <Logo size="sm" />
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/30 font-bold">
                      ADMIN
                    </span>
                  </div>
                  <button
                    onClick={() => setIsAdminSidebarOpen(false)}
                    className="p-1.5 rounded-xl bg-[#111114] border border-zinc-800 text-zinc-400 hover:text-zinc-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto py-4 space-y-5">
                  {adminNavGroups.map((group, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="px-2 text-[10px] font-bold text-zinc-400 uppercase tracking-widest">
                        {group.title}
                      </div>
                      {group.items.map((navItem) => {
                        const Icon = navItem.icon;
                        return (
                          <NavLink
                            key={navItem.path}
                            to={navItem.path}
                            end={navItem.exact}
                            onClick={() => setIsAdminSidebarOpen(false)}
                            className={({ isActive }) =>
                              `flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-all ${
                                isActive
                                  ? "text-white bg-slate-800/80 border border-zinc-700/60"
                                  : "text-slate-400 hover:bg-[#111114]/60 hover:text-white"
                              }`
                            }
                          >
                            <div className="flex items-center gap-2.5">
                              <Icon className="h-4 w-4 text-zinc-200" />
                              <span>{navItem.label}</span>
                            </div>
                            {navItem.badge && (
                              <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                                {navItem.badge}
                              </span>
                            )}
                          </NavLink>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div className="border-t border-zinc-800 p-3 mt-auto">
                  <Link 
                    to="/workspace" 
                    onClick={() => setIsAdminSidebarOpen(false)} 
                    className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-zinc-300 hover:text-zinc-50 bg-[#111114] border border-zinc-800 transition-colors"
                  >
                    Return to Workspace
                  </Link>
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <div className="flex flex-1 flex-col overflow-hidden relative">
          <header className="flex h-16 items-center justify-between border-b border-zinc-800/80 bg-[#09090b]/60 backdrop-blur-xl px-4 md:px-6 z-20">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setIsAdminSidebarOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-[#111114] border border-zinc-800 text-zinc-400 hover:text-zinc-50 transition-colors"
                aria-label="Toggle admin sidebar"
              >
                <Menu className="h-4 w-4" />
              </button>
              
              {/* Command Palette Trigger Input */}
              <button
                onClick={() => setShowCommandPalette(true)}
                className="hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-xl bg-[#111114] border border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 text-xs transition-all w-64 md:w-80"
              >
                <Search className="h-3.5 w-3.5 text-zinc-200" />
                <span className="truncate">Search admin console, users, routes...</span>
                <kbd className="ml-auto pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded bg-zinc-800 px-1.5 font-mono text-[10px] font-medium text-zinc-400 border border-zinc-700">
                  <Command className="h-3 w-3" />K
                </kbd>
              </button>

              {/* Status Indicator Badge */}
              <div className="hidden lg:flex items-center gap-3 text-xs bg-[#111114] border border-zinc-800/60 px-3 py-1.5 rounded-xl font-mono text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${sysHealth.status === 'Operational' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                  <span className="text-zinc-400 font-sans">Status:</span>
                  <span className="text-emerald-400 font-semibold">{sysHealth.status}</span>
                </span>
                <span className="text-slate-700">|</span>
                <span className="text-zinc-400 font-sans">DB Latency: <span className="text-cyan-300">{sysHealth.dbLatency}</span></span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <motion.button 
                whileHover={{ scale: 1.05 }} 
                whileTap={{ scale: 0.95 }} 
                onClick={() => setIsNotificationDrawerOpen(true)}
                aria-label="Open notifications"
                className="relative rounded-xl p-2.5 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-50 transition-colors border border-transparent hover:border-zinc-700/50 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white border border-rose-400">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </motion.button>
              <div className="h-6 w-px bg-zinc-800 mx-1" />
              <ProfileDropdown />
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-4 md:p-6 relative z-10 scrollbar-thin scrollbar-thumb-slate-800">
            <AnimatePresence mode="wait">
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15, ease: "easeOut" }}
                className="h-full max-w-7xl mx-auto"
              >
                <Outlet />
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        {/* Command Palette Modal */}
        <AnimatePresence>
          {showCommandPalette && (
            <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/80 backdrop-blur-md">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: -10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: -10 }}
                className="w-full max-w-lg bg-[#111114] border border-zinc-700/80 rounded-2xl shadow-2xl overflow-hidden font-sans"
              >
                <div className="flex items-center px-4 border-b border-zinc-800 bg-[#09090b]">
                  <Search className="h-4 w-4 text-zinc-200 mr-2" />
                  <input
                    type="text"
                    autoFocus
                    placeholder="Search admin console commands & navigation..."
                    value={commandSearch}
                    onChange={(e) => setCommandSearch(e.target.value)}
                    className="w-full py-3.5 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button onClick={() => setShowCommandPalette(false)} className="text-zinc-500 hover:text-zinc-300">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto p-2 space-y-1">
                  {quickCommands.length === 0 ? (
                    <div className="p-4 text-center text-xs text-zinc-500">No matching commands found.</div>
                  ) : (
                    quickCommands.map((cmd, idx) => {
                      const CmdIcon = cmd.icon;
                      return (
                        <button
                          key={idx}
                          onClick={() => {
                            setShowCommandPalette(false);
                            navigate(cmd.route);
                          }}
                          className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-zinc-800 text-left transition-colors text-xs text-zinc-200 group"
                        >
                          <div className="flex items-center gap-3">
                            <CmdIcon className="h-4 w-4 text-zinc-200 group-hover:text-zinc-200" />
                            <span className="font-medium">{cmd.name}</span>
                          </div>
                          <span className="text-[10px] font-mono text-zinc-500 group-hover:text-zinc-400">{cmd.route}</span>
                        </button>
                      );
                    })
                  )}
                </div>
                <div className="p-2.5 bg-[#09090b] border-t border-zinc-800 text-[11px] text-zinc-500 flex items-center justify-between">
                  <span>Use <b>↑</b> <b>↓</b> to navigate, <b>Enter</b> to select</span>
                  <span>Esc to close</span>
                </div>
              </motion.div>
            </div>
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
