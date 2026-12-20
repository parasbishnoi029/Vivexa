import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  User,
  Users,
  UserPlus,
  Mail,
  Database,
  FolderKanban,
  Plus,
  RefreshCw,
  ArrowRight,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import {
  fetchOrganizationData,
  fetchIncomingInvitations,
  inviteOrganizationMember,
  resendOrganizationInvitation,
  updateOrganizationMemberRole,
  removeOrganizationMember,
  revokeOrganizationInvitation,
  updateOrganizationSettings,
  transferOrganizationOwnership,
  deleteOrganization,
  createOrganization,
  acceptOrganizationInvitation,
  declineOrganizationInvitation,
  type OrganizationDetailPayload,
  type OrganizationInvitationRecord,
  type OrganizationMemberRecord,
} from "@/lib/workspaceApi";
import { formatRoleLabel } from "@/components/workspace/org/orgHelpers";
import { OrgMembersTab } from "@/components/workspace/org/OrgMembersTab";
import { OrgPendingInvitesTab, OrgActivityTab } from "@/components/workspace/org/OrgInvitesAndActivityTabs";
import { OrgSettingsTab } from "@/components/workspace/org/OrgSettingsTab";
import { OrgInviteModal, OrgCreateModal, OrgConfirmModals } from "@/components/workspace/org/OrgModals";

export default function Organization() {
  const { user, session } = useAuthStore();
  const queryClient = useQueryClient();
  const {
    selectedWorkspaceId,
    setSelectedWorkspaceId,
    setWorkspaces,
    setIncomingInvitesCount,
  } = useWorkspaceStore();

  const [orgData, setOrgData] = useState<OrganizationDetailPayload | null>(null);
  const [incomingInvites, setIncomingInvites] = useState<OrganizationInvitationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"members" | "invites" | "activity" | "settings">("members");

  const [memberSearch, setMemberSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "admins" | "analyst" | "viewer">("all");

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "analyst" | "viewer">("analyst");
  const [inviteDepartment, setInviteDepartment] = useState("Analytics");
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [generatedInviteLink, setGeneratedInviteLink] = useState<string | null>(null);

  const [showCreateOrgModal, setShowCreateOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgIndustry, setNewOrgIndustry] = useState("Enterprise Analytics");
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);

  const [editOrgName, setEditOrgName] = useState("");
  const [editOrgIndustry, setEditOrgIndustry] = useState("");
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const [memberToRemove, setMemberToRemove] = useState<OrganizationMemberRecord | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);
  const [memberForTransfer, setMemberForTransfer] = useState<OrganizationMemberRecord | null>(null);
  const [isTransferringOwner, setIsTransferringOwner] = useState(false);
  const [showDeleteOrgModal, setShowDeleteOrgModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isDeletingOrg, setIsDeletingOrg] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const loadData = useCallback(
    async (targetWsId?: string) => {
      if (!user || !session?.access_token) return;
      setLoading(true);
      try {
        const wsId = targetWsId ?? (selectedWorkspaceId !== "all" ? selectedWorkspaceId : undefined);
        const [detail, incoming] = await Promise.all([
          fetchOrganizationData(wsId),
          fetchIncomingInvitations().catch(() => []),
        ]);
        setOrgData(detail);
        setIncomingInvites(incoming);
        setIncomingInvitesCount(incoming.length);
        if (Array.isArray(detail.workspaces)) setWorkspaces(detail.workspaces);
        if (detail.workspace?.id && detail.workspace.id !== selectedWorkspaceId) {
          setSelectedWorkspaceId(detail.workspace.id);
        }
        setEditOrgName(detail.workspace?.name || "");
        setEditOrgIndustry(detail.workspace?.industry || "Enterprise Analytics");
      } catch (err: any) {
        toast.error(err?.message || "Failed to load organization details");
      } finally {
        setLoading(false);
      }
    },
    [user?.id, session?.access_token, selectedWorkspaceId, setWorkspaces, setIncomingInvitesCount, setSelectedWorkspaceId]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const workspace = orgData?.workspace;
  const isPersonal = Boolean(workspace?.is_personal);
  const members = orgData?.members || [];
  const invitations = orgData?.invitations || [];
  const auditLogs = orgData?.auditLogs || [];
  const allWorkspaces = orgData?.workspaces || [];
  const currentRole = String(orgData?.currentUserRole || "owner").toLowerCase();
  const isOwner = Boolean(orgData?.permissions?.isOwner ?? currentRole === "owner");
  const canManage = Boolean(orgData?.permissions?.canManageMembers ?? (currentRole === "owner" || currentRole === "admin"));
  const canInvite = canManage && !isPersonal;
  const isViewer = currentRole === "viewer";

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      const roleNorm = String(m.is_owner ? "owner" : m.role || "analyst").toLowerCase();
      if (roleFilter === "admins" && roleNorm !== "owner" && roleNorm !== "admin") return false;
      if (roleFilter === "analyst" && roleNorm !== "analyst") return false;
      if (roleFilter === "viewer" && roleNorm !== "viewer") return false;
      if (!q) return true;
      return (
        (m.full_name || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q) ||
        (m.department || "").toLowerCase().includes(q)
      );
    });
  }, [members, memberSearch, roleFilter]);

  const openInviteModal = () => {
    setInviteEmail("");
    setInviteRole("analyst");
    setInviteDepartment("Analytics");
    setGeneratedInviteLink(null);
    setShowInviteModal(true);
  };

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      toast.error("Could not copy automatically — select and copy the link manually.");
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgData?.workspace?.id || !inviteEmail.trim()) return;
    setIsSendingInvite(true);
    try {
      const result = await inviteOrganizationMember({
        workspace_id: orgData.workspace.id,
        email: inviteEmail.trim().toLowerCase(),
        role: inviteRole,
        department: inviteDepartment.trim() || "Analytics",
      });
      setGeneratedInviteLink(result.inviteUrl);
      toast.success(`Invitation created for ${inviteEmail.trim().toLowerCase()}`);
      await loadData(orgData.workspace.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create invitation");
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleResendInvite = async (inv: OrganizationInvitationRecord) => {
    if (!workspace?.id) return;
    setBusyActionId(inv.id);
    try {
      const result = await resendOrganizationInvitation(inv.id, workspace.id);
      await copyToClipboard(result.inviteUrl, result.invitation.id);
      toast.success(`Refreshed invite link for ${inv.email} (valid 7 days)`);
      await loadData(workspace.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to resend invitation");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRoleChange = async (member: OrganizationMemberRecord, nextRole: "admin" | "analyst" | "viewer") => {
    setBusyActionId(member.id);
    try {
      await updateOrganizationMemberRole(member.id, nextRole);
      toast.success(`Updated ${member.full_name || member.email} to ${formatRoleLabel(nextRole)}`);
      await loadData(orgData?.workspace?.id);
    } catch (err: any) {
      toast.error(err?.message || "Could not update role");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!memberToRemove) return;
    setIsRemovingMember(true);
    try {
      await removeOrganizationMember(memberToRemove.id);
      const isSelf = memberToRemove.user_id === user?.id;
      toast.success(isSelf ? "You have left the organization" : `Removed ${memberToRemove.full_name || memberToRemove.email}`);
      setMemberToRemove(null);
      if (isSelf) {
        const personal = allWorkspaces.find((w) => w.is_personal);
        setSelectedWorkspaceId(personal?.id || "all");
        queryClient.invalidateQueries();
        window.dispatchEvent(new CustomEvent("vivexa_orgs_updated"));
        await loadData(personal?.id);
      } else {
        await loadData(orgData?.workspace?.id);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove member");
    } finally {
      setIsRemovingMember(false);
    }
  };

  const handleConfirmTransferOwnership = async () => {
    if (!workspace?.id || !memberForTransfer) return;
    setIsTransferringOwner(true);
    try {
      await transferOrganizationOwnership({
        workspace_id: workspace.id,
        target_member_id: memberForTransfer.id,
      });
      toast.success(`Ownership transferred to ${memberForTransfer.full_name || memberForTransfer.email}`);
      setMemberForTransfer(null);
      window.dispatchEvent(new CustomEvent("vivexa_orgs_updated"));
      await loadData(workspace.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to transfer ownership");
    } finally {
      setIsTransferringOwner(false);
    }
  };

  const handleConfirmDeleteOrg = async () => {
    if (!workspace?.id || deleteConfirmText.trim() !== workspace.name) return;
    setIsDeletingOrg(true);
    try {
      await deleteOrganization(workspace.id);
      toast.success(`Deleted organization "${workspace.name}"`);
      setShowDeleteOrgModal(false);
      setDeleteConfirmText("");
      const fallbackWs =
        allWorkspaces.find((w) => w.id !== workspace.id && w.is_personal) ||
        allWorkspaces.find((w) => w.id !== workspace.id);
      setSelectedWorkspaceId(fallbackWs?.id || "all");
      queryClient.invalidateQueries();
      window.dispatchEvent(new CustomEvent("vivexa_orgs_updated"));
      await loadData(fallbackWs?.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete organization");
    } finally {
      setIsDeletingOrg(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setBusyActionId(inviteId);
    try {
      await revokeOrganizationInvitation(inviteId);
      toast.success("Invitation revoked");
      await loadData(orgData?.workspace?.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to revoke invitation");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgData?.workspace?.id || !editOrgName.trim()) return;
    setIsSavingSettings(true);
    try {
      await updateOrganizationSettings({
        workspace_id: orgData.workspace.id,
        name: editOrgName.trim(),
        industry: editOrgIndustry.trim() || "Enterprise Analytics",
      });
      toast.success("Organization settings updated");
      window.dispatchEvent(new CustomEvent("vivexa_orgs_updated"));
      await loadData(orgData.workspace.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save settings");
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newOrgName.trim().length < 2) return;
    setIsCreatingOrg(true);
    try {
      const created = await createOrganization({
        name: newOrgName.trim(),
        industry: newOrgIndustry,
      });
      toast.success(`Created organization: ${created.name}`);
      setShowCreateOrgModal(false);
      setNewOrgName("");
      setSelectedWorkspaceId(created.id);
      queryClient.invalidateQueries();
      window.dispatchEvent(new CustomEvent("vivexa_orgs_updated", { detail: { workspaceId: created.id } }));
      await loadData(created.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create organization");
    } finally {
      setIsCreatingOrg(false);
    }
  };

  const handleAcceptIncoming = async (inv: OrganizationInvitationRecord) => {
    setBusyActionId(inv.id);
    try {
      const res = await acceptOrganizationInvitation(inv.id);
      toast.success(res.message || `Joined ${inv.workspace_name || "organization"}`);
      const nextWsId = res.workspace_id || inv.workspace_id;
      if (nextWsId) {
        setSelectedWorkspaceId(nextWsId);
        queryClient.invalidateQueries();
        window.dispatchEvent(new CustomEvent("vivexa_orgs_updated", { detail: { workspaceId: nextWsId } }));
        await loadData(nextWsId);
      } else {
        await loadData();
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to accept invitation");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeclineIncoming = async (inv: OrganizationInvitationRecord) => {
    setBusyActionId(inv.id);
    try {
      await declineOrganizationInvitation(inv.id);
      toast.info("Invitation declined");
      await loadData(orgData?.workspace?.id);
    } catch (err: any) {
      toast.error(err?.message || "Failed to decline invitation");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSwitchOrg = async (wsId: string) => {
    if (wsId === orgData?.workspace?.id) return;
    setSelectedWorkspaceId(wsId);
    queryClient.invalidateQueries();
    window.dispatchEvent(new CustomEvent("vivexa_orgs_updated", { detail: { workspaceId: wsId } }));
    await loadData(wsId);
  };

  const sharedWorkCount =
    (orgData?.stats?.projectCount ?? 0) +
    (orgData?.stats?.notebookCount ?? 0) +
    (orgData?.stats?.forecastCount ?? 0) +
    (orgData?.stats?.reportCount ?? 0);

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-800/80">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-[#111114] border border-zinc-800 flex items-center justify-center text-zinc-200 shrink-0">
              {isPersonal ? <User className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-zinc-50 truncate">
                {workspace?.name || "Team & Organization"}
              </h1>
              <div className="flex items-center gap-2 text-xs text-zinc-400 flex-wrap">
                <span>{isPersonal ? "Personal Workspace" : "Team Organization"}</span>
                <span aria-hidden="true">·</span>
                <span className="text-zinc-200 font-medium">{formatRoleLabel(currentRole)}</span>
                {!isPersonal && workspace?.industry && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{workspace.industry}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCreateOrgModal(true)}
            className="h-9 px-3.5 rounded-lg border border-zinc-800 bg-[#111114] hover:bg-zinc-900 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Organization
          </button>
          {canInvite && (
            <button
              type="button"
              onClick={openInviteModal}
              className="h-9 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite Teammate
            </button>
          )}
        </div>
      </div>

      {isPersonal && (
        <div className="p-4 rounded-xl border border-zinc-800/90 bg-[#111114] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-zinc-100">Private Solo Workspace</p>
            <p className="text-xs text-zinc-400">
              Your personal datasets, notebooks, forecasts, and reports stay private here. Create a Team Organization whenever you want to invite teammates with Owner, Admin, Analyst, or Viewer access.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateOrgModal(true)}
            className="h-9 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Team Organization
          </button>
        </div>
      )}

      {isViewer && !isPersonal && (
        <div className="p-3.5 rounded-xl border border-zinc-800 bg-[#111114] flex items-center gap-3 text-xs text-zinc-300">
          <Eye className="h-4 w-4 text-zinc-400 shrink-0" />
          <span>
            You have <strong className="text-zinc-100">Viewer</strong> access in this organization. You can inspect shared datasets, projects, notebooks, forecasts, and reports, while edits and member management require Analyst or Admin permissions.
          </span>
        </div>
      )}

      {incomingInvites.length > 0 && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-200">
            <Mail className="h-4 w-4 text-blue-400" />
            <span>Pending Team Invitations ({incomingInvites.length})</span>
          </div>
          <div className="space-y-2">
            {incomingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-[#111114] border border-zinc-800"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-medium text-zinc-100 truncate">
                    {inv.workspace_name || "Team Organization"}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Invited as <span className="text-zinc-200 font-medium">{formatRoleLabel(inv.role)}</span>
                    {inv.department ? ` · ${inv.department}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyActionId === inv.id}
                    onClick={() => handleDeclineIncoming(inv)}
                    className="h-8 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    disabled={busyActionId === inv.id}
                    onClick={() => handleAcceptIncoming(inv)}
                    className="h-8 px-3 rounded-lg bg-zinc-100 hover:bg-white text-xs font-medium text-zinc-950 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    Accept & Join
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: "Active Members",
            icon: Users,
            value: loading ? "—" : orgData?.stats?.memberCount ?? members.length,
            sub: isPersonal ? "Private seat" : "Shared workspace seats",
          },
          {
            label: "Pending Invites",
            icon: Mail,
            value: loading ? "—" : orgData?.stats?.pendingInviteCount ?? invitations.length,
            sub: isPersonal ? "Team orgs only" : "7-day expiring links",
          },
          {
            label: "Shared Datasets",
            icon: Database,
            value: loading ? "—" : orgData?.stats?.datasetCount ?? 0,
            sub: "Isolated to this workspace",
          },
          {
            label: "Analytics Assets",
            icon: FolderKanban,
            value: loading ? "—" : sharedWorkCount,
            sub: `${orgData?.stats?.projectCount ?? 0} proj · ${orgData?.stats?.notebookCount ?? 0} nb · ${(orgData?.stats?.reportCount ?? 0) + (orgData?.stats?.forecastCount ?? 0)} out`,
          },
        ].map((stat) => (
          <div key={stat.label} className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
            <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
              <span>{stat.label}</span>
              <stat.icon className="h-3.5 w-3.5" />
            </div>
            <p className="text-2xl font-semibold text-zinc-50 tabular-nums">{stat.value}</p>
            <p className="text-[11px] text-zinc-500 truncate tabular-nums">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 overflow-x-auto scrollbar-hide">
        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              { id: "members", label: "Members", count: members.length, show: true },
              { id: "invites", label: "Pending Invites", count: invitations.length, show: canInvite },
              { id: "activity", label: "Activity", count: auditLogs.length, show: true },
              { id: "settings", label: "Settings & Directory", show: true },
            ] as const
          )
            .filter((t) => t.show)
            .map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? "border-zinc-100 text-zinc-50"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
                {"count" in tab && (
                  <span className="ml-1 font-mono text-[11px] text-zinc-500 tabular-nums">{tab.count}</span>
                )}
              </button>
            ))}
        </div>
        <button
          type="button"
          onClick={() => loadData(orgData?.workspace?.id)}
          disabled={loading}
          className="h-8 px-2.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {activeTab === "members" && (
        <OrgMembersTab
          loading={loading}
          members={members}
          filteredMembers={filteredMembers}
          memberSearch={memberSearch}
          onMemberSearchChange={setMemberSearch}
          roleFilter={roleFilter}
          onRoleFilterChange={setRoleFilter}
          currentUserId={user?.id}
          canManage={canManage}
          isOwner={isOwner}
          isPersonal={isPersonal}
          busyActionId={busyActionId}
          onRoleChange={handleRoleChange}
          onRequestTransfer={setMemberForTransfer}
          onRequestRemove={setMemberToRemove}
        />
      )}

      {activeTab === "invites" && canInvite && (
        <OrgPendingInvitesTab
          invitations={invitations}
          copiedId={copiedId}
          busyActionId={busyActionId}
          onOpenInviteModal={openInviteModal}
          onCopyLink={copyToClipboard}
          onResendInvite={handleResendInvite}
          onRevokeInvite={handleRevokeInvite}
        />
      )}

      {activeTab === "activity" && <OrgActivityTab auditLogs={auditLogs} />}

      {activeTab === "settings" && (
        <OrgSettingsTab
          workspace={workspace}
          allWorkspaces={allWorkspaces}
          editOrgName={editOrgName}
          editOrgIndustry={editOrgIndustry}
          canManage={canManage}
          isOwner={isOwner}
          isPersonal={isPersonal}
          isSavingSettings={isSavingSettings}
          copiedId={copiedId}
          onEditOrgNameChange={setEditOrgName}
          onEditOrgIndustryChange={setEditOrgIndustry}
          onSaveSettings={handleSaveSettings}
          onCopyId={copyToClipboard}
          onSwitchOrg={handleSwitchOrg}
          onRequestDeleteOrg={() => {
            setDeleteConfirmText("");
            setShowDeleteOrgModal(true);
          }}
        />
      )}

      <OrgInviteModal
        open={showInviteModal}
        workspaceName={workspace?.name}
        inviteEmail={inviteEmail}
        inviteRole={inviteRole}
        inviteDepartment={inviteDepartment}
        isSendingInvite={isSendingInvite}
        generatedInviteLink={generatedInviteLink}
        copiedId={copiedId}
        onClose={() => setShowInviteModal(false)}
        onEmailChange={setInviteEmail}
        onRoleChange={setInviteRole}
        onDepartmentChange={setInviteDepartment}
        onSubmit={handleSendInvite}
        onResetForAnother={() => {
          setInviteEmail("");
          setGeneratedInviteLink(null);
        }}
        onCopyLink={copyToClipboard}
      />

      <OrgCreateModal
        open={showCreateOrgModal}
        newOrgName={newOrgName}
        newOrgIndustry={newOrgIndustry}
        isCreatingOrg={isCreatingOrg}
        onClose={() => setShowCreateOrgModal(false)}
        onNameChange={setNewOrgName}
        onIndustryChange={setNewOrgIndustry}
        onSubmit={handleCreateOrg}
      />

      <OrgConfirmModals
        workspaceName={workspace?.name}
        currentUserId={user?.id}
        memberToRemove={memberToRemove}
        isRemovingMember={isRemovingMember}
        onCancelRemove={() => setMemberToRemove(null)}
        onConfirmRemove={handleConfirmRemoveMember}
        memberForTransfer={memberForTransfer}
        isTransferringOwner={isTransferringOwner}
        onCancelTransfer={() => setMemberForTransfer(null)}
        onConfirmTransfer={handleConfirmTransferOwnership}
        showDeleteOrgModal={showDeleteOrgModal}
        deleteConfirmText={deleteConfirmText}
        isDeletingOrg={isDeletingOrg}
        onDeleteConfirmTextChange={setDeleteConfirmText}
        onCancelDeleteOrg={() => setShowDeleteOrgModal(false)}
        onConfirmDeleteOrg={handleConfirmDeleteOrg}
      />
    </div>
  );
}
