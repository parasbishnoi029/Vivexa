import { useState } from "react";
import {
  Users,
  Search,
  Send,
  UserPlus,
  RefreshCw,
  Mail,
  Building,
  ListFilter,
  Network,
  History,
  Download,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminUsers } from "@/hooks/useAdminUsers";
import { AdminUsersTable } from "@/components/admin/AdminUsersTable";
import { AdminUsersProfileDrawer } from "@/components/admin/AdminUsersProfileDrawer";
import { AdminUsersModals } from "@/components/admin/AdminUsersModals";
import { AdminUsersSecondaryTabs } from "@/components/admin/AdminUsersSecondaryTabs";
import { AdminConfirmDialog } from "@/components/admin/AdminConfirmDialog";
import { downloadCsvFile } from "@/lib/adminCsv";
import { toast } from "sonner";

const ADMIN_TABS = [
  { id: "users" as const, label: "Directory", icon: Users },
  { id: "workspace_members" as const, label: "Workspace Members", icon: Building },
  { id: "invitations" as const, label: "Invitations", icon: Mail },
  { id: "email_logs" as const, label: "Email Logs", icon: Send },
  { id: "org" as const, label: "Organization Map", icon: Network },
  { id: "audit" as const, label: "IAM Audit", icon: History },
];

export default function AdminUsers() {
  const a = useAdminUsers();
  const [showFilters, setShowFilters] = useState(false);

  const activeFilterCount = [
    a.roleFilter !== "all",
    a.planFilter !== "all",
    a.statusFilter !== "all",
    a.sortBy !== "newest",
  ].filter(Boolean).length;

  const handleExportUsersCsv = () => {
    if (a.filteredUsers.length === 0) {
      toast.error("No matching users to export.");
      return;
    }
    downloadCsvFile(
      `Vivexa_Users_${Date.now()}.csv`,
      ["User ID", "Full Name", "Email", "Role", "Plan", "Status", "Organization", "Storage (MB)", "Created At"],
      a.filteredUsers.map((u) => [
        u.user_id,
        u.full_name,
        u.email,
        u.role,
        u.plan,
        u.status,
        u.organization,
        u.storage_mb,
        u.created_at,
      ])
    );
    toast.success(`Exported ${a.filteredUsers.length} users to CSV.`);
  };

  return (
    <div className="space-y-6 pb-10 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">User Directory</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Manage accounts, roles, plans, invitations, and workspace memberships.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={a.handleSyncDirectory}
            disabled={a.isSyncing}
            className="h-8 bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${a.isSyncing ? "animate-spin" : ""}`} />
            Sync Directory
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportUsersCsv}
            className="h-8 bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 text-xs whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button
            size="sm"
            onClick={() => a.setShowInviteModal(true)}
            className="h-8 bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-medium text-xs whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5 mr-1.5" />
            Invite User
          </Button>
        </div>
      </div>

      {/* Honest KPI Strip — zero fake metrics, zero border-l-4 */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-px rounded-xl border border-zinc-800/80 bg-zinc-800/80 overflow-hidden">
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Total Users</span>
          <span className="mt-1.5 block text-xl font-semibold tabular-nums text-zinc-50">
            {a.stats.total.toLocaleString()}
          </span>
        </div>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Active</span>
          <span className="mt-1.5 block text-xl font-semibold tabular-nums text-emerald-400">
            {a.stats.active.toLocaleString()}
          </span>
          {a.stats.suspended > 0 && (
            <span className="text-[11px] tabular-nums text-rose-400">{a.stats.suspended} suspended</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => a.setActiveTab("invitations")}
          className="bg-[#111114] p-4 text-left hover:bg-zinc-900/70 transition-colors"
        >
          <span className="text-[11px] text-zinc-400 block">Pending Invites</span>
          <span className="mt-1.5 block text-xl font-semibold tabular-nums text-amber-400">
            {a.stats.pending.toLocaleString()}
          </span>
        </button>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Admins</span>
          <span className="mt-1.5 block text-xl font-semibold tabular-nums text-zinc-50">{a.stats.admins}</span>
          <span className="text-[11px] tabular-nums text-zinc-500">{a.stats.superAdmins} super admin</span>
        </div>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">MFA Enabled</span>
          <span className="mt-1.5 block text-xl font-semibold tabular-nums text-zinc-50">
            {a.stats.total > 0 ? `${Math.round((a.stats.mfaCount / a.stats.total) * 100)}%` : "—"}
          </span>
          <span className="text-[11px] tabular-nums text-zinc-500">
            {a.stats.mfaCount} / {a.stats.total} users
          </span>
        </div>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Storage Used</span>
          <span className="mt-1.5 block text-xl font-semibold tabular-nums text-zinc-50">
            {a.stats.storageUsed >= 1024
              ? `${(a.stats.storageUsed / 1024).toFixed(1)} GB`
              : `${a.stats.storageUsed.toFixed(0)} MB`}
          </span>
        </div>
      </div>

      {/* Main Container */}
      <div className="bg-[#111114] border border-zinc-800/80 rounded-xl overflow-hidden">
        {/* Tabs & Toolbar */}
        <div className="p-3.5 border-b border-zinc-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 lg:pb-0">
            {ADMIN_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = a.activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => a.setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {a.activeTab === "users" && (
            <div className="flex items-center gap-2 shrink-0">
              <div className="relative flex-1 sm:flex-none">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                <Input
                  placeholder="Search name, email, org..."
                  value={a.search}
                  onChange={(e) => a.setSearch(e.target.value)}
                  className="bg-[#09090b] border-zinc-800 pl-8 w-full sm:w-56 h-8 text-xs rounded-lg focus:border-zinc-700"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowFilters((v) => !v)}
                className={`h-8 px-2.5 text-xs whitespace-nowrap ${
                  showFilters || activeFilterCount > 0
                    ? "bg-zinc-800 border-zinc-700 text-zinc-100"
                    : "bg-[#09090b] border-zinc-800 text-zinc-300"
                }`}
              >
                <ListFilter className="h-3.5 w-3.5 mr-1.5" />
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </Button>
            </div>
          )}
        </div>

        {/* Collapsible Real Filter Bar */}
        {a.activeTab === "users" && showFilters && (
          <div className="px-4 py-3 bg-[#09090b]/70 border-b border-zinc-800/80 flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-zinc-400">
              Role
              <select
                value={a.roleFilter}
                onChange={(e) => a.setRoleFilter(e.target.value)}
                className="bg-[#111114] border border-zinc-800 rounded-md px-2 py-1 text-zinc-200 focus:outline-none focus:border-zinc-600"
              >
                <option value="all">All</option>
                <option value="Super Admin">Super Admin</option>
                <option value="Admin">Admin</option>
                <option value="Manager">Manager</option>
                <option value="Data Scientist">Data Scientist</option>
                <option value="Analyst">Analyst</option>
                <option value="Member">Member</option>
                <option value="Viewer">Viewer</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-zinc-400">
              Plan
              <select
                value={a.planFilter}
                onChange={(e) => a.setPlanFilter(e.target.value)}
                className="bg-[#111114] border border-zinc-800 rounded-md px-2 py-1 text-zinc-200 focus:outline-none focus:border-zinc-600"
              >
                <option value="all">All</option>
                <option value="Free">Free</option>
                <option value="Pro">Pro</option>
                <option value="Team">Team</option>
                <option value="Enterprise">Enterprise</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-zinc-400">
              Status
              <select
                value={a.statusFilter}
                onChange={(e) => a.setStatusFilter(e.target.value)}
                className="bg-[#111114] border border-zinc-800 rounded-md px-2 py-1 text-zinc-200 focus:outline-none focus:border-zinc-600"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-zinc-400">
              Sort
              <select
                value={a.sortBy}
                onChange={(e) => a.setSortBy(e.target.value)}
                className="bg-[#111114] border border-zinc-800 rounded-md px-2 py-1 text-zinc-200 focus:outline-none focus:border-zinc-600"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="alphabetical">Name (A–Z)</option>
                <option value="storage">Storage used</option>
                <option value="most_active">Most AI requests</option>
              </select>
            </label>

            {(activeFilterCount > 0 || a.search) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={a.resetFilters}
                className="h-7 px-2 text-xs text-zinc-400 hover:text-zinc-100 ml-auto"
              >
                <RotateCcw className="h-3 w-3 mr-1" />
                Reset
              </Button>
            )}
          </div>
        )}

        {a.activeTab === "users" && (
          <AdminUsersTable
            isLoading={a.isLoading}
            search={a.search}
            paginatedUsers={a.paginatedUsers}
            filteredCount={a.filteredUsers.length}
            selectedUserIds={a.selectedUserIds}
            setSelectedUserIds={a.setSelectedUserIds}
            toggleUserSelection={a.toggleUserSelection}
            selectAllVisible={a.selectAllVisible}
            handleBulkRoleChange={a.handleBulkRoleChange}
            handleBulkStatusChange={a.handleBulkStatusChange}
            onViewProfile={(u) => {
              a.setSelectedUser(u);
              a.setShowProfileDrawer(true);
            }}
            onEditIdentity={a.handleOpenEditModal}
            onOpenRoleModal={(u) => {
              a.setSelectedUser(u);
              a.setEditingRole(u.role);
              a.setShowRoleModal(true);
            }}
            onOpenPlanModal={(u) => {
              a.setSelectedUser(u);
              a.setEditingPlan(u.plan);
              a.setShowPlanModal(true);
            }}
            onOpenPermissionsModal={a.handleOpenPermissionsModal}
            onToggleStatus={a.handleToggleStatus}
            onDeleteUser={a.handleDeleteUser}
            page={a.page}
            setPage={a.setPage}
            pageSize={a.pageSize}
            setPageSize={a.setPageSize}
            totalPages={a.totalPages}
          />
        )}

        <AdminUsersSecondaryTabs
          activeTab={a.activeTab}
          isLoading={a.isLoading}
          users={a.users}
          workspaceMembers={a.workspaceMembers}
          emailLogs={a.emailLogs}
          invitations={a.invitations}
          auditLogs={a.auditLogs}
          onRefresh={a.fetchUsers}
          onOpenInviteModal={() => a.setShowInviteModal(true)}
          onCancelInvitation={a.handleCancelInvitation}
        />
      </div>

      <AdminUsersProfileDrawer
        isOpen={a.showProfileDrawer}
        selectedUser={a.selectedUser}
        onClose={() => a.setShowProfileDrawer(false)}
        onEditIdentity={a.handleOpenEditModal}
        onResetPassword={a.handleResetPassword}
        onDeleteUser={a.handleDeleteUser}
      />

      <AdminUsersModals
        selectedUser={a.selectedUser}
        showInviteModal={a.showInviteModal}
        setShowInviteModal={a.setShowInviteModal}
        inviteEmail={a.inviteEmail}
        setInviteEmail={a.setInviteEmail}
        inviteName={a.inviteName}
        setInviteName={a.setInviteName}
        inviteWorkspace={a.inviteWorkspace}
        setInviteWorkspace={a.setInviteWorkspace}
        inviteRole={a.inviteRole}
        setInviteRole={a.setInviteRole}
        invitePlan={a.invitePlan}
        setInvitePlan={a.setInvitePlan}
        invitePermissions={a.invitePermissions}
        setInvitePermissions={a.setInvitePermissions}
        isSubmittingInvite={a.isSubmittingInvite}
        handleSendInvite={a.handleSendInvite}
        showEditModal={a.showEditModal}
        setShowEditModal={a.setShowEditModal}
        editName={a.editName}
        setEditName={a.setEditName}
        editEmail={a.editEmail}
        setEditEmail={a.setEditEmail}
        editPhone={a.editPhone}
        setEditPhone={a.setEditPhone}
        editOrg={a.editOrg}
        setEditOrg={a.setEditOrg}
        editDept={a.editDept}
        setEditDept={a.setEditDept}
        editDesignation={a.editDesignation}
        setEditDesignation={a.setEditDesignation}
        editStatus={a.editStatus}
        setEditStatus={a.setEditStatus}
        handleSaveIdentity={a.handleSaveIdentity}
        showRoleModal={a.showRoleModal}
        setShowRoleModal={a.setShowRoleModal}
        editingRole={a.editingRole}
        setEditingRole={a.setEditingRole}
        handleUpdateRole={a.handleUpdateRole}
        showPlanModal={a.showPlanModal}
        setShowPlanModal={a.setShowPlanModal}
        editingPlan={a.editingPlan}
        setEditingPlan={a.setEditingPlan}
        handleUpdatePlan={a.handleUpdatePlan}
        showPermissionsModal={a.showPermissionsModal}
        setShowPermissionsModal={a.setShowPermissionsModal}
        editPermissions={a.editPermissions}
        setEditPermissions={a.setEditPermissions}
        handleSavePermissions={a.handleSavePermissions}
      />

      <AdminConfirmDialog
        open={Boolean(a.pendingDeleteUser)}
        title="Remove User Account"
        description={`This will permanently remove ${a.pendingDeleteUser?.full_name || "this user"} (${a.pendingDeleteUser?.email || ""}) from the system. This action cannot be undone.`}
        confirmLabel="Remove User"
        isProcessing={a.isDeletingUser}
        onConfirm={a.confirmDeleteUser}
        onCancel={() => a.setPendingDeleteUser(null)}
      />
    </div>
  );
}
