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

          <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 relative z-10 scrollbar-hide smooth-scroll bg-[#09090b]">
            <AnimatePresence mode="wait">
              <motion.div
                key={w.location.pathname}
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
