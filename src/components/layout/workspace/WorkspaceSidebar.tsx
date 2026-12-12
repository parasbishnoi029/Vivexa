import { Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  Database,
  BarChart3,
  Bot,
  Settings,
  Search,
  Shield,
  ChevronDown,
  Menu,
  X,
  Pin,
  PinOff,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { Logo } from "@/components/ui/Logo";
import type { NavSection } from "@/config/workspaceNavigation";
import type { PinnedItem } from "@/stores/workspaceStore";

export const NavItem = ({ to, icon: Icon, children, disabled = false, onClick, isMobile = false }: any) => {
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
        className={`h-4 w-4 shrink-0 transition-colors ${
          isActive ? "text-zinc-100" : "text-zinc-500 group-hover:text-zinc-300"
        }`}
      />
      <span className="truncate">{children}</span>
    </Link>
  );
};

interface WorkspaceDesktopSidebarProps {
  sidebarFilter: string;
  setSidebarFilter: (val: string) => void;
  setIsCommandPaletteOpen: (open: boolean) => void;
  pinnedItems: PinnedItem[];
  unpinItem: (id: string) => void;
  filteredNavSections: NavSection[];
  collapsedSections: Record<string, boolean>;
  toggleSection: (sectionId: string) => void;
  hasAdminPermission: boolean;
}

export function WorkspaceDesktopSidebar({
  sidebarFilter,
  setSidebarFilter,
  setIsCommandPaletteOpen,
  pinnedItems,
  unpinItem,
  filteredNavSections,
  collapsedSections,
  toggleSection,
  hasAdminPermission,
}: WorkspaceDesktopSidebarProps) {
  const location = useLocation();

  return (
    <aside className="hidden lg:flex h-full w-60 shrink-0 border-r border-zinc-800/80 bg-[#0c0c0f] flex-col overflow-hidden">
      <div className="flex h-14 items-center px-4 border-b border-zinc-800/80 shrink-0">
        <Link to="/workspace" className="inline-flex items-center hover:opacity-90 transition-opacity">
          <Logo size="sm" />
        </Link>
      </div>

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
            const isCoreSpine = section.id === "core";
            const isCollapsed = !isCoreSpine && !sidebarFilter && !!collapsedSections[section.id];
            const hasActiveItem = section.items.some(
              (item) =>
                item.to === location.pathname ||
                (item.to !== "/workspace" && location.pathname.startsWith(item.to + "/"))
            );

            return (
              <div
                key={section.id}
                className={
                  isCoreSpine
                    ? "rounded-xl border border-zinc-800/80 bg-[#09090b]/80 p-1.5"
                    : ""
                }
              >
                {isCoreSpine ? (
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-zinc-300">
                    <span>{section.title}</span>
                    <span className="font-mono text-[10px] text-emerald-400/90">4 Steps</span>
                  </div>
                ) : (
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
                )}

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
  );
}

interface WorkspaceMobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  mobileDrawerSearch: string;
  setMobileDrawerSearch: (val: string) => void;
  mobileActiveCategory: string;
  setMobileActiveCategory: (val: string) => void;
  filteredMobileNavSections: NavSection[];
  collapsedSections: Record<string, boolean>;
  toggleSection: (sectionId: string) => void;
  hasAdminPermission: boolean;
}

export function WorkspaceMobileDrawer({
  isOpen,
  onClose,
  mobileDrawerSearch,
  setMobileDrawerSearch,
  mobileActiveCategory,
  setMobileActiveCategory,
  filteredMobileNavSections,
  collapsedSections,
  toggleSection,
  hasAdminPermission,
}: WorkspaceMobileDrawerProps) {
  const location = useLocation();

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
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
                onClick={onClose}
              >
                <Logo size="sm" />
              </Link>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close navigation drawer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-zinc-50 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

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
                      onClick={onClose}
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
                              onClick={onClose}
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

            <div className="p-3 border-t border-zinc-800 bg-[#09090b] shrink-0">
              <div className="grid grid-cols-2 gap-2">
                {hasAdminPermission ? (
                  <Link
                    to="/admin"
                    onClick={onClose}
                    className="min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-200 hover:text-zinc-50"
                  >
                    <Shield className="h-4 w-4 text-zinc-400" />
                    <span>Admin</span>
                  </Link>
                ) : null}

                <Link
                  to="/workspace/settings"
                  onClick={onClose}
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
  );
}

export { Menu };
