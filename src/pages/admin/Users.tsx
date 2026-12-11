import {
  Users,
  Search,
  Send,
  Shield,
  UserPlus,
  RefreshCw,
  Mail,
  Building,
  ListFilter,
  Network,
  History,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminUsers } from "@/hooks/useAdminUsers";
import { AdminUsersTable } from "@/components/admin/AdminUsersTable";
import { AdminUsersProfileDrawer } from "@/components/admin/AdminUsersProfileDrawer";
import { AdminUsersModals } from "@/components/admin/AdminUsersModals";
import { AdminUsersSecondaryTabs } from "@/components/admin/AdminUsersSecondaryTabs";

const ADMIN_TABS = [
  { id: "users" as const, label: "Enterprise Directory", icon: Users },
  { id: "workspace_members" as const, label: "Workspace Members", icon: Building },
  { id: "invitations" as const, label: "External Invites", icon: Mail },
  { id: "email_logs" as const, label: "Email Logs Tracker", icon: Send },
  { id: "org" as const, label: "Organization Map", icon: Network },
  { id: "audit" as const, label: "IAM Audit Logs", icon: History },
];

export default function AdminUsers() {
  const a = useAdminUsers();

  return (
    <div className="space-y-6 pb-12 w-full max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50 flex items-center gap-2.5">
            <Shield className="h-6 w-6 text-zinc-200" />
            Enterprise User &amp; Access Administration V3.0
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Centralized Identity Management, RBAC Roles, Subscriptions, and Security Controls.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            onClick={a.fetchUsers}
            className="bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Sync Directory
          </Button>
          <Button onClick={() => a.setShowInviteModal(true)} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs">
            <UserPlus className="h-4 w-4 mr-1.5" /> Invite User
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <Card className="bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all border-l-4 border-l-indigo-500">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Total Workforce</span>
          <div className="flex items-end justify-between mt-1">
            <span className="text-2xl font-black text-zinc-50">{a.stats.total.toLocaleString()}</span>
            <span className="text-[10px] text-emerald-400 font-bold">+{Math.floor(a.stats.total * 0.05)} new</span>
          </div>
        </Card>
        <Card className="bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all border-l-4 border-l-emerald-500">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Active Identities</span>
          <div className="flex items-end justify-between mt-1">
            <span className="text-2xl font-black text-emerald-400">{a.stats.active.toLocaleString()}</span>
            <span className="text-[10px] text-zinc-400 font-mono">{a.stats.mau} MAU</span>
          </div>
        </Card>
        <Card className="bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all border-l-4 border-l-amber-500">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Pending Invites</span>
          <div className="flex items-end justify-between mt-1">
            <span className="text-2xl font-black text-amber-400">{a.stats.pending.toLocaleString()}</span>
            <span className="text-[10px] text-zinc-400 font-bold underline cursor-pointer" onClick={() => a.setActiveTab("invitations")}>
              View List
            </span>
          </div>
        </Card>
        <Card className="bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all border-l-4 border-l-rose-500">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Administrative Accounts</span>
          <div className="flex items-end justify-between mt-1">
            <span className="text-2xl font-black text-rose-400">{a.stats.admins}</span>
            <span className="text-[10px] text-rose-500/80 font-bold">{a.stats.superAdmins} Global Admins</span>
          </div>
        </Card>
        <Card className="bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all hidden lg:block">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Login Health</span>
          <div className="flex items-end justify-between mt-1">
            <span className="text-2xl font-black text-sky-400">{a.stats.loginSuccess}%</span>
            <span className="text-[10px] text-zinc-400">Success Rate</span>
          </div>
        </Card>
        <Card className="bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all hidden lg:block">
          <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Resource Usage</span>
          <div className="flex items-end justify-between mt-1">
            <span className="text-2xl font-black text-zinc-200">{(a.stats.storageUsed / 1024).toFixed(1)} GB</span>
            <span className="text-[10px] text-zinc-400">Total Storage</span>
          </div>
        </Card>
      </div>

      <div className="bg-[#111114] border border-zinc-800/60 rounded-2xl overflow-hidden shadow-2xl backdrop-blur-md">
        <div className="p-4 border-b border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex bg-[#09090b] p-1 rounded-xl border border-zinc-800 w-fit overflow-x-auto">
            {ADMIN_TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => a.setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  a.activeTab === tab.id ? "bg-zinc-100 text-zinc-950 shadow-lg" : "text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800"
                }`}
              >
                <tab.icon className="h-4 w-4" /> {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <Input
                placeholder="Search by identity, email, or org..."
                value={a.search}
                onChange={(e) => a.setSearch(e.target.value)}
                className="bg-[#09090b] border-zinc-800 pl-9 w-full md:w-64 h-10 text-xs rounded-xl focus:border-zinc-700 transition-all"
              />
            </div>
            <Button
              variant="outline"
              onClick={a.handleSyncDirectory}
              disabled={a.isSyncing}
              className="bg-[#09090b] border-zinc-800 h-10 px-3 rounded-xl text-xs font-bold text-zinc-200 hover:text-zinc-200 hover:bg-[#111114]"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${a.isSyncing ? "animate-spin" : ""}`} /> Sync Directory
            </Button>
            <Button variant="outline" className="bg-[#09090b] border-zinc-800 h-10 px-3 rounded-xl">
              <ListFilter className="h-4 w-4 mr-2" /> Filters
            </Button>
          </div>
        </div>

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
    </div>
  );
}
