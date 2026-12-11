import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Bell, Search, ChevronDown, Building2, User, Plus } from "lucide-react";
import { toast } from "sonner";
import { ProfileDropdown } from "@/components/ui/profile-dropdown";
import { Menu } from "@/components/layout/workspace/WorkspaceSidebar";

interface WorkspaceHeaderProps {
  workspaces: any[];
  selectedWorkspaceId: string | null;
  setSelectedWorkspaceId: (id: string) => void;
  activeWorkspaceName: string;
  activeNavInfo: { section: { title: string }; item: { label: string } } | null;
  unreadCount: number;
  onOpenMobileSidebar: () => void;
  onOpenNewWorkspaceModal: () => void;
  onOpenCommandPalette: () => void;
  onOpenNotificationDrawer: () => void;
}

export function WorkspaceHeader({
  workspaces,
  selectedWorkspaceId,
  setSelectedWorkspaceId,
  activeWorkspaceName,
  activeNavInfo,
  unreadCount,
  onOpenMobileSidebar,
  onOpenNewWorkspaceModal,
  onOpenCommandPalette,
  onOpenNotificationDrawer,
}: WorkspaceHeaderProps) {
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
              {(activeWorkspaceName || "VX")
                .split(" ")
                .map((w: string) => w[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()}
            </span>
            <span className="text-xs font-medium text-zinc-100 truncate max-w-[140px]">{activeWorkspaceName}</span>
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
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{workspaces.length}</span>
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
                          setTimeout(() => window.location.reload(), 300);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors text-left cursor-pointer ${
                          isSelected ? "bg-zinc-800 text-zinc-50" : "hover:bg-zinc-900 text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="h-6 w-6 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400 shrink-0">
                            {ws.is_personal ? <User className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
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
                    <div className="text-center py-4 text-xs text-zinc-500">No workspaces found</div>
                  )}
                </div>
                <div className="p-2 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setIsWorkspaceMenuOpen(false);
                      onOpenNewWorkspaceModal();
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
