import { Outlet } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { AppBackground } from "@/components/layout/AppBackground";
import NotificationDrawer from "@/components/workspace/NotificationDrawer";
import QuotaLimitModal from "@/components/workspace/QuotaLimitModal";
import { ProductTour } from "@/components/workspace/ProductTour";
import {
  WorkspaceDesktopSidebar,
  WorkspaceMobileDrawer,
} from "@/components/layout/workspace/WorkspaceSidebar";
import { WorkspaceHeader } from "@/components/layout/workspace/WorkspaceHeader";
import { WorkspaceCommandPalette } from "@/components/layout/workspace/WorkspaceCommandPalette";
import { WorkspaceModals } from "@/components/layout/workspace/WorkspaceModals";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import {
  WORKSPACE_NAV_SECTIONS,
  type UnifiedCommandItem,
  type NavSectionItem,
  type NavSection,
} from "@/config/workspaceNavigation";

export { WORKSPACE_NAV_SECTIONS, type UnifiedCommandItem, type NavSectionItem, type NavSection };

export default function WorkspaceLayout() {
  const w = useWorkspaceLayout();
  const n = w.notificationsState;

  return (
    <AppBackground centered={false}>
      <div className="flex h-screen w-full relative z-10 text-zinc-200 overflow-hidden bg-[#09090b]">
        <WorkspaceDesktopSidebar
          sidebarFilter={w.sidebarFilter}
          setSidebarFilter={w.setSidebarFilter}
          setIsCommandPaletteOpen={w.setIsCommandPaletteOpen}
          pinnedItems={w.pinnedItems}
          unpinItem={w.unpinItem}
          filteredNavSections={w.filteredNavSections}
          collapsedSections={w.collapsedSections}
          toggleSection={w.toggleSection}
          hasAdminPermission={w.hasAdminPermission}
        />

        <WorkspaceMobileDrawer
          isOpen={w.isMobileSidebarOpen}
          onClose={() => w.setIsMobileSidebarOpen(false)}
          mobileDrawerSearch={w.mobileDrawerSearch}
          setMobileDrawerSearch={w.setMobileDrawerSearch}
          mobileActiveCategory={w.mobileActiveCategory}
          setMobileActiveCategory={w.setMobileActiveCategory}
          filteredMobileNavSections={w.filteredMobileNavSections}
          collapsedSections={w.collapsedSections}
          toggleSection={w.toggleSection}
          hasAdminPermission={w.hasAdminPermission}
        />

        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <WorkspaceHeader
            workspaces={w.workspaces}
            selectedWorkspaceId={w.selectedWorkspaceId}
            setSelectedWorkspaceId={w.setSelectedWorkspaceId}
            activeWorkspace={w.activeWorkspace}
            activeWorkspaceName={w.activeWorkspaceName}
            activeWorkspaceRole={w.activeWorkspaceRole}
            incomingInvitesCount={w.incomingInvitesCount}
            activeNavInfo={w.activeNavInfo}
            unreadCount={n.unreadCount}
            onOpenMobileSidebar={() => w.setIsMobileSidebarOpen(true)}
            onOpenNewWorkspaceModal={() => w.setShowNewWorkspaceModal(true)}
            onOpenCommandPalette={() => w.setIsCommandPaletteOpen(true)}
            onOpenNotificationDrawer={() => w.setIsNotificationDrawerOpen(true)}
          />

          {String(w.activeWorkspaceRole || "").toLowerCase() === "viewer" && w.activeWorkspace && !w.activeWorkspace.is_personal && (
            <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-2 border-b border-zinc-800/80 bg-[#111114] text-xs text-zinc-400 shrink-0">
              <span className="truncate">
                Viewing <strong className="text-zinc-200 font-medium">{w.activeWorkspaceName}</strong> in read-only mode — edits, uploads, and member changes require Analyst or Admin access.
              </span>
              {w.workspaces.find((ws) => ws.is_personal) && (
                <button
                  type="button"
                  onClick={() => {
                    const personal = w.workspaces.find((ws) => ws.is_personal);
                    if (personal) {
                      w.setSelectedWorkspaceId(personal.id);
                      window.dispatchEvent(new CustomEvent("vivexa_orgs_updated", { detail: { workspaceId: personal.id } }));
                    }
                  }}
                  className="text-zinc-200 hover:text-white underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Switch to Personal
                </button>
              )}
            </div>
          )}

          <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 relative z-10 scrollbar-hide smooth-scroll bg-[#09090b]">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${w.location.pathname}::${w.selectedWorkspaceId || "personal"}`}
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
          isOpen={w.isNotificationDrawerOpen}
          onClose={() => w.setIsNotificationDrawerOpen(false)}
          notifications={n.notifications}
          unreadCount={n.unreadCount}
          isLoading={n.isLoading}
          onRefresh={() => n.loadNotifications(false)}
          onMarkAsRead={n.markAsRead}
          onMarkAllAsRead={n.markAllAsRead}
          onDeleteNotification={n.deleteNotification}
          onClearAllRead={n.clearAllRead}
        />
        <QuotaLimitModal />

        <WorkspaceModals
          isOnline={w.isOnline}
          showNewWorkspaceModal={w.showNewWorkspaceModal}
          setShowNewWorkspaceModal={w.setShowNewWorkspaceModal}
          newWorkspaceName={w.newWorkspaceName}
          setNewWorkspaceName={w.setNewWorkspaceName}
          newWorkspaceIndustry={w.newWorkspaceIndustry}
          setNewWorkspaceIndustry={w.setNewWorkspaceIndustry}
          isCreatingWorkspace={w.isCreatingWorkspace}
          handleCreateWorkspace={w.handleCreateWorkspace}
        />

        <WorkspaceCommandPalette
          isOpen={w.isCommandPaletteOpen}
          onClose={() => w.setIsCommandPaletteOpen(false)}
          search={w.commandPaletteSearch}
          setSearch={w.setCommandPaletteSearch}
          category={w.commandPaletteCategory}
          setCategory={w.setCommandPaletteCategory}
          items={w.commandPaletteItems}
          selectedIndex={w.selectedIndex}
          setSelectedIndex={w.setSelectedIndex}
          onKeyDown={w.handleCommandKeyDown}
        />

        <ProductTour />
      </div>
    </AppBackground>
  );
}
