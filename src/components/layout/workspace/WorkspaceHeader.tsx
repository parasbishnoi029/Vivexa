import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "motion/react";
import { Bell, Search, ChevronDown, Building2, User, Plus, Users, Eye, Check } from "lucide-react";
import { toast } from "sonner";
import { ProfileDropdown } from "@/components/ui/profile-dropdown";
import { Menu } from "@/components/layout/workspace/WorkspaceSidebar";
import type { OrganizationSummary } from "@/stores/workspaceStore";

interface WorkspaceHeaderProps {
  workspaces: OrganizationSummary[];
  selectedWorkspaceId: string | null;
  setSelectedWorkspaceId: (id: string) => void;
  activeWorkspace: OrganizationSummary | null;
  activeWorkspaceName: string;
  activeWorkspaceRole: string;
  incomingInvitesCount: number;
  activeNavInfo: { section: { title: string }; item: { label: string } } | null;
  unreadCount: number;
  onOpenMobileSidebar: () => void;
  onOpenNewWorkspaceModal: () => void;
  onOpenCommandPalette: () => void;
  onOpenNotificationDrawer: () => void;
}

function formatRoleLabel(role?: string): string {
  const r = String(role || "").toLowerCase();
  if (r === "owner") return "Owner";
  if (r === "admin") return "Admin";
  if (r === "viewer") return "Viewer";
  return "Analyst";
}

export function WorkspaceHeader({
  workspaces,
  selectedWorkspaceId,
  setSelectedWorkspaceId,
  activeWorkspace,
  activeWorkspaceName,
  activeWorkspaceRole,
  incomingInvitesCount,
  activeNavInfo,
  unreadCount,
  onOpenMobileSidebar,
  onOpenNewWorkspaceModal,
  onOpenCommandPalette,
  onOpenNotificationDrawer,
}: WorkspaceHeaderProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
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

  const personalWorkspaces = workspaces.filter((w) => w.is_personal);
  const teamWorkspaces = workspaces.filter((w) => !w.is_personal);
  const isViewerRole = String(activeWorkspaceRole || "").toLowerCase() === "viewer";

  const handleSelectWorkspace = (ws: OrganizationSummary) => {
    setIsWorkspaceMenuOpen(false);
    if (ws.id === selectedWorkspaceId) return;
    setSelectedWorkspaceId(ws.id);
    queryClient.invalidateQueries();
    window.dispatchEvent(new CustomEvent("vivexa_orgs_updated", { detail: { workspaceId: ws.id } }));
    toast.success(`Switched to ${ws.name}`);
  };

  return (
    <header className="flex h-14 items-center justify-between gap-4 px-4 md:px-6 border-b border-zinc-800/80 bg-[#09090b] shrink-0 relative z-20">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-zinc-50 transition-colors cursor-pointer shrink-0"
          aria-label="Open mobile navigation drawer"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="relative" ref={workspaceMenuRef}>
          <button
            type="button"
            onClick={() => setIsWorkspaceMenuOpen(!isWorkspaceMenuOpen)}
            className="flex items-center gap-2 h-8 px-2.5 rounded-lg border border-zinc-800 bg-[#111114] hover:border-zinc-700 hover:bg-zinc-900 transition-colors cursor-pointer"
          >
            <span className="h-5 w-5 rounded bg-zinc-800 text-zinc-200 flex items-center justify-center text-[10px] font-semibold shrink-0">
              {activeWorkspace?.is_personal ? (
                <User className="h-3 w-3 text-zinc-300" />
              ) : (
                (activeWorkspaceName || "VX")
                  .split(" ")
                  .map((w: string) => w[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()
              )}
            </span>
            <span className="text-xs font-medium text-zinc-100 truncate max-w-[150px]">{activeWorkspaceName}</span>
            {!activeWorkspace?.is_personal && (
              <span className="hidden sm:inline text-[10px] font-mono text-zinc-500 border-l border-zinc-800 pl-2">
                {formatRoleLabel(activeWorkspaceRole)}
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          </button>

          <AnimatePresence>
            {isWorkspaceMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.14 }}
                className="absolute top-full left-0 mt-2 w-80 rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden z-50 flex flex-col max-h-[440px]"
              >
                <div className="px-3.5 py-2.5 border-b border-zinc-800 flex justify-between items-center text-xs">
                  <span className="font-medium text-zinc-400">Workspaces & Organizations</span>
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{workspaces.length}</span>
                </div>

                <div className="p-1.5 space-y-2 overflow-y-auto scrollbar-hide max-h-[280px]">
                  {personalWorkspaces.length > 0 && (
                    <div className="space-y-0.5">
                      <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Personal
                      </div>
                      {personalWorkspaces.map((ws) => {
                        const isSelected = ws.id === (activeWorkspace?.id || selectedWorkspaceId);
                        return (
                          <button
                            type="button"
                            key={ws.id}
                            onClick={() => handleSelectWorkspace(ws)}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors text-left cursor-pointer ${
                              isSelected ? "bg-zinc-800 text-zinc-50" : "hover:bg-zinc-900 text-zinc-300"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="h-6 w-6 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400 shrink-0">
                                <User className="h-3.5 w-3.5" />
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-zinc-100 truncate">{ws.name}</p>
                                <p className="text-[11px] text-zinc-500 truncate">Solo workspace</p>
                              </div>
                            </div>
                            {isSelected && <Check className="h-3.5 w-3.5 text-zinc-200 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-0.5">
                    <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Team Organizations
                    </div>
                    {teamWorkspaces.map((ws) => {
                      const isSelected = ws.id === (activeWorkspace?.id || selectedWorkspaceId);
                      return (
                        <button
                          type="button"
                          key={ws.id}
                          onClick={() => handleSelectWorkspace(ws)}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors text-left cursor-pointer ${
                            isSelected ? "bg-zinc-800 text-zinc-50" : "hover:bg-zinc-900 text-zinc-300"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="h-6 w-6 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 shrink-0">
                              <Building2 className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-zinc-100 truncate">{ws.name}</p>
                              <p className="text-[11px] text-zinc-500 truncate tabular-nums">
                                {formatRoleLabel(ws.user_role)} • {ws.member_count || 1}{" "}
                                {(ws.member_count || 1) === 1 ? "member" : "members"}
                              </p>
                            </div>
                          </div>
                          {isSelected && <Check className="h-3.5 w-3.5 text-zinc-200 shrink-0" />}
                        </button>
                      );
                    })}
                    {teamWorkspaces.length === 0 && (
                      <div className="px-2.5 py-2 text-[11px] text-zinc-500">
                        No team organizations yet. Create one to collaborate.
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-2 border-t border-zinc-800 space-y-1.5 bg-[#09090b]/40">
                  <button
                    type="button"
                    onClick={() => {
                      setIsWorkspaceMenuOpen(false);
                      navigate("/workspace/organization");
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 transition-colors text-xs font-medium cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-zinc-400" />
                      Manage Team & Invites
                    </span>
                    {incomingInvitesCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-blue-500/20 text-blue-300 tabular-nums">
                        {incomingInvitesCount} invite{incomingInvitesCount > 1 ? "s" : ""}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsWorkspaceMenuOpen(false);
                      onOpenNewWorkspaceModal();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-zinc-100 transition-colors text-xs font-medium cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create team organization
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {isViewerRole && (
          <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-md border border-zinc-800 bg-zinc-900/70 text-[11px] text-zinc-400">
            <Eye className="h-3 w-3 text-zinc-400" />
            <span>View-only</span>
          </div>
        )}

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
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden sm:flex items-center gap-2 h-8 w-56 px-2.5 rounded-lg border border-zinc-800 bg-[#111114] hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
        >
          <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          <span className="text-xs flex-1 text-left truncate">Search...</span>
          <span className="text-[10px] font-mono text-zinc-500 border border-zinc-800 bg-[#09090b] px-1.5 py-0.5 rounded">⌘K</span>
        </button>

        <button
          type="button"
          onClick={onOpenNotificationDrawer}
          aria-label="Open notifications"
          className="relative h-8 w-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors cursor-pointer"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && <span className="absolute top-1 right-1 flex h-2 w-2 rounded-full bg-blue-500" />}
        </button>

        <div className="h-5 w-px bg-zinc-800" />
        <ProfileDropdown />
      </div>
    </header>
  );
}
