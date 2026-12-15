import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  User,
  Users,
  UserPlus,
  Mail,
  Shield,
  Copy,
  Check,
  Trash2,
  Plus,
  Settings,
  Database,
  FolderKanban,
  Clock,
  X,
  RefreshCw,
  ArrowRight,
  Eye,
  Lock,
  Search,
  History,
  ArrowRightLeft,
  AlertTriangle,
  RotateCw,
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

const ROLE_OPTIONS: Array<{
  value: "admin" | "analyst" | "viewer";
  label: string;
  summary: string;
}> = [
  {
    value: "admin",
    label: "Admin",
    summary: "Manage team members, roles, invites, settings, and all shared analytics assets.",
  },
  {
    value: "analyst",
    label: "Analyst",
    summary: "Upload datasets, create projects, run SQL/Python notebooks, forecasts, and publish reports.",
  },
  {
    value: "viewer",
    label: "Viewer",
    summary: "Read-only access to shared datasets, projects, notebooks, forecasts, and signed reports.",
  },
];

const TEAM_INDUSTRIES = [
  "Enterprise Analytics",
  "Finance & FP&A",
  "Product & Growth",
  "Operations & Supply Chain",
  "Sales & Revenue Ops",
  "Research & Data Science",
];

const ACTION_LABELS: Record<string, string> = {
  ORGANIZATION_CREATED: "Organization created",
  ORGANIZATION_SETTINGS_UPDATED: "Organization settings updated",
  ORGANIZATION_DELETED: "Organization deleted",
  OWNERSHIP_TRANSFERRED: "Ownership transferred",
  MEMBER_INVITED: "Teammate invited",
  INVITATION_RESENT: "Invitation refreshed",
  INVITATION_REVOKED: "Invitation revoked",
  MEMBER_JOINED: "Member joined",
  MEMBER_ROLE_UPDATED: "Member role changed",
  MEMBER_REMOVED: "Member removed",
  MEMBER_LEFT: "Member left organization",
  EXECUTIVE_REPORT_SAVED: "Executive report saved",
  EXECUTIVE_REPORT_DELETED: "Executive report deleted",
  FORECAST_GENERATED: "Forecast generated",
};

function formatRoleLabel(role?: string): string {
  const r = String(role || "").toLowerCase();
  if (r === "owner") return "Owner";
  if (r === "admin") return "Admin";
  if (r === "viewer") return "Viewer";
  return "Analyst";
}

function getInitials(name?: string, email?: string): string {
  const src = (name && name.trim()) || (email && email.split("@")[0]) || "U";
  return src
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatAuditSummary(log: any): string {
  const meta = log?.metadata || {};
  switch (log?.action) {
    case "MEMBER_INVITED":
      return `Invited ${meta.email || "teammate"} as ${formatRoleLabel(meta.role)}`;
    case "INVITATION_RESENT":
      return `Rotated invite link for ${meta.email || "teammate"}`;
    case "INVITATION_REVOKED":
      return `Revoked pending invite for ${meta.email || "teammate"}`;
    case "MEMBER_JOINED":
      return `Joined organization as ${formatRoleLabel(meta.role)}`;
    case "MEMBER_ROLE_UPDATED":
      return `Updated member role to ${formatRoleLabel(meta.nextRole)}`;
    case "MEMBER_REMOVED":
      return `Removed ${meta.targetEmail || "member"} from organization`;
    case "MEMBER_LEFT":
      return `Left the organization`;
    case "OWNERSHIP_TRANSFERRED":
      return `Transferred ownership to ${meta.newOwnerEmail || "new owner"}`;
    case "ORGANIZATION_SETTINGS_UPDATED":
      return `Updated profile (${meta.name || "organization"}${meta.industry ? ` · ${meta.industry}` : ""})`;
    case "ORGANIZATION_CREATED":
      return `Created ${meta.name || "team organization"}`;
    case "EXECUTIVE_REPORT_SAVED":
      return `Saved report "${meta.title || "Executive Briefing"}"`;
    case "FORECAST_GENERATED":
      return `Generated ${meta.model_name || "time-series"} forecast on ${meta.dataset_name || "dataset"}`;
    default:
      return log?.resource_type ? `${log.action || "Activity"} · ${log.resource_type}` : String(log?.action || "Activity");
  }
}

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

  // Member search & role filter
  const [memberSearch, setMemberSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "admins" | "analyst" | "viewer">("all");

  // Invite modal state
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "analyst" | "viewer">("analyst");
  const [inviteDepartment, setInviteDepartment] = useState("Analytics");
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [generatedInviteLink, setGeneratedInviteLink] = useState<string | null>(null);

  // Create organization modal state
  const [showCreateOrgModal, setShowCreateOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgIndustry, setNewOrgIndustry] = useState("Enterprise Analytics");
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);

  // Settings form state
  const [editOrgName, setEditOrgName] = useState("");
  const [editOrgIndustry, setEditOrgIndustry] = useState("");
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Confirmation modals
  const [memberToRemove, setMemberToRemove] = useState<OrganizationMemberRecord | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);

  const [memberForTransfer, setMemberForTransfer] = useState<OrganizationMemberRecord | null>(null);
  const [isTransferringOwner, setIsTransferringOwner] = useState(false);

  const [showDeleteOrgModal, setShowDeleteOrgModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isDeletingOrg, setIsDeletingOrg] = useState(false);

  // Clipboard & action busy state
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
        if (Array.isArray(detail.workspaces)) {
          setWorkspaces(detail.workspaces);
        }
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
      const fallbackWs = allWorkspaces.find((w) => w.id !== workspace.id && w.is_personal) || allWorkspaces.find((w) => w.id !== workspace.id);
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
      {/* Header — Clean unboxed metadata discipline */}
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
              onClick={() => {
                setInviteEmail("");
                setInviteRole("analyst");
                setInviteDepartment("Analytics");
                setGeneratedInviteLink(null);
                setShowInviteModal(true);
              }}
              className="h-9 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite Teammate
            </button>
          )}
        </div>
      </div>

      {/* Personal Workspace Prompt */}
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

      {/* Viewer Notice */}
      {isViewer && !isPersonal && (
        <div className="p-3.5 rounded-xl border border-zinc-800 bg-[#111114] flex items-center gap-3 text-xs text-zinc-300">
          <Eye className="h-4 w-4 text-zinc-400 shrink-0" />
          <span>
            You have <strong className="text-zinc-100">Viewer</strong> access in this organization. You can inspect shared datasets, projects, notebooks, forecasts, and reports, while edits and member management require Analyst or Admin permissions.
          </span>
        </div>
      )}

      {/* Incoming Invitations for the Signed-in User */}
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

      {/* Real Organization Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Active Members</span>
            <Users className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">
            {loading ? "—" : orgData?.stats?.memberCount ?? members.length}
          </p>
          <p className="text-[11px] text-zinc-500">{isPersonal ? "Private seat" : "Shared workspace seats"}</p>
        </div>

        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Pending Invites</span>
            <Mail className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">
            {loading ? "—" : orgData?.stats?.pendingInviteCount ?? invitations.length}
          </p>
          <p className="text-[11px] text-zinc-500">{isPersonal ? "Team orgs only" : "7-day expiring links"}</p>
        </div>

        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Shared Datasets</span>
            <Database className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">
            {loading ? "—" : orgData?.stats?.datasetCount ?? 0}
          </p>
          <p className="text-[11px] text-zinc-500">Isolated to this workspace</p>
        </div>

        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Analytics Assets</span>
            <FolderKanban className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">{loading ? "—" : sharedWorkCount}</p>
          <p className="text-[11px] text-zinc-500 tabular-nums truncate">
            {orgData?.stats?.projectCount ?? 0} proj · {orgData?.stats?.notebookCount ?? 0} nb ·{" "}
            {(orgData?.stats?.reportCount ?? 0) + (orgData?.stats?.forecastCount ?? 0)} out
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 overflow-x-auto scrollbar-hide">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("members")}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === "members"
                ? "border-zinc-100 text-zinc-50"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Members <span className="ml-1 font-mono text-[11px] text-zinc-500 tabular-nums">{members.length}</span>
          </button>
          {canInvite && (
            <button
              type="button"
              onClick={() => setActiveTab("invites")}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === "invites"
                  ? "border-zinc-100 text-zinc-50"
                  : "border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Pending Invites{" "}
              <span className="ml-1 font-mono text-[11px] text-zinc-500 tabular-nums">{invitations.length}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("activity")}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === "activity"
                ? "border-zinc-100 text-zinc-50"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Activity <span className="ml-1 font-mono text-[11px] text-zinc-500 tabular-nums">{auditLogs.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === "settings"
                ? "border-zinc-100 text-zinc-50"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Settings & Directory
          </button>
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

      {/* Tab 1: Members */}
      {activeTab === "members" && (
        <div className="space-y-6">
          {/* Live Search & Role Filter Bar */}
          {members.length > 1 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search members by name, email, or department..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
                />
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111114] border border-zinc-800/80 self-start">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "admins", label: "Owner & Admin" },
                    { id: "analyst", label: "Analyst" },
                    { id: "viewer", label: "Viewer" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      roleFilter === tab.id
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800/80 text-[11px] font-medium text-zinc-500">
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Joined</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-zinc-500">
                        Loading organization members...
                      </td>
                    </tr>
                  ) : filteredMembers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-zinc-500">
                        {memberSearch || roleFilter !== "all"
                          ? "No members match the active search or role filter."
                          : "No members found in this workspace."}
                      </td>
                    </tr>
                  ) : (
                    filteredMembers.map((member) => {
                      const isOwnerRow = Boolean(member.is_owner || member.role?.toLowerCase() === "owner");
                      const isSelf = member.user_id === user?.id;
                      const normalizedRole = (member.role || "analyst").toLowerCase() as "admin" | "analyst" | "viewer";
                      return (
                        <tr key={member.id} className="hover:bg-zinc-900/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[11px] font-semibold text-zinc-200 shrink-0">
                                {getInitials(member.full_name, member.email)}
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-zinc-100 truncate">
                                  {member.full_name || member.email.split("@")[0]}
                                  {isSelf && <span className="ml-1.5 text-[11px] text-zinc-500 font-normal">· You</span>}
                                </p>
                                <p className="text-[11px] text-zinc-500 truncate">{member.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {isOwnerRow ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-100">
                                <Lock className="h-3 w-3 text-zinc-400" />
                                Owner
                              </span>
                            ) : canManage ? (
                              <select
                                value={
                                  normalizedRole === "admin" || normalizedRole === "viewer"
                                    ? normalizedRole
                                    : "analyst"
                                }
                                disabled={busyActionId === member.id}
                                onChange={(e) =>
                                  handleRoleChange(member, e.target.value as "admin" | "analyst" | "viewer")
                                }
                                className="h-8 px-2.5 rounded-lg border border-zinc-800 bg-[#09090b] text-xs text-zinc-200 outline-none focus:border-zinc-600 cursor-pointer"
                              >
                                <option value="admin">Admin</option>
                                <option value="analyst">Analyst</option>
                                <option value="viewer">Viewer</option>
                              </select>
                            ) : (
                              <span className="text-xs text-zinc-300">{formatRoleLabel(member.role)}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-zinc-400">{member.department || "Analytics"}</td>
                          <td className="py-3 px-4 text-zinc-500 font-mono text-[11px] tabular-nums">
                            {member.joined_at || member.created_at
                              ? new Date(member.joined_at || member.created_at || "").toLocaleDateString()
                              : "—"}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              {isOwner && !isPersonal && !isOwnerRow && !isSelf && (
                                <button
                                  type="button"
                                  onClick={() => setMemberForTransfer(member)}
                                  className="h-7 px-2.5 rounded-md border border-zinc-800 hover:bg-zinc-900 text-[11px] text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <ArrowRightLeft className="h-3 w-3" />
                                  Make Owner
                                </button>
                              )}
                              {!isOwnerRow && (canManage || isSelf) ? (
                                <button
                                  type="button"
                                  onClick={() => setMemberToRemove(member)}
                                  className="h-7 px-2.5 rounded-md border border-zinc-800 hover:border-red-500/40 hover:bg-red-500/10 text-[11px] text-zinc-400 hover:text-red-300 inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  {isSelf ? "Leave" : "Remove"}
                                </button>
                              ) : (
                                !(isOwner && !isPersonal && !isOwnerRow && !isSelf) && (
                                  <span className="text-[11px] text-zinc-600">—</span>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Role Permissions Matrix */}
          <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-zinc-300" />
              <h2 className="text-sm font-semibold text-zinc-100">Role Access Policy</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 border-t border-zinc-800/60">
              {ROLE_OPTIONS.map((opt) => (
                <div key={opt.value} className="space-y-1 pt-2">
                  <p className="text-xs font-semibold text-zinc-100">{opt.label}</p>
                  <p className="text-xs text-zinc-400 leading-relaxed">{opt.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Pending Invitations */}
      {activeTab === "invites" && canInvite && (
        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
          {invitations.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-3">
              <Mail className="h-7 w-7 text-zinc-600 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-zinc-200">No pending invitations</p>
                <p className="text-xs text-zinc-500">
                  Invite analysts or stakeholders to generate a secure, email-verified join link.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInviteEmail("");
                  setInviteRole("analyst");
                  setGeneratedInviteLink(null);
                  setShowInviteModal(true);
                }}
                className="h-8 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Invite Teammate
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {invitations.map((inv) => {
                const inviteUrl =
                  inv.invite_url ||
                  `${window.location.origin}/accept-invite?invite_id=${encodeURIComponent(inv.id)}&email=${encodeURIComponent(inv.email)}`;
                return (
                  <div
                    key={inv.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-900/30 transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-medium text-zinc-100 truncate">{inv.email}</p>
                      <p className="text-[11px] text-zinc-500 flex items-center gap-2 flex-wrap">
                        <span className="text-zinc-300 font-medium">{formatRoleLabel(inv.role)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{inv.department || "Analytics"}</span>
                        {inv.expires_at && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3 w-3" />
                              Expires {new Date(inv.expires_at).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() => copyToClipboard(inviteUrl, inv.id)}
                        className="h-8 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copiedId === inv.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-zinc-400" />
                            Copy Link
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busyActionId === inv.id}
                        onClick={() => handleResendInvite(inv)}
                        className="h-8 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs text-zinc-300 hover:text-zinc-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RotateCw className={`h-3 w-3 ${busyActionId === inv.id ? "animate-spin" : ""}`} />
                        Refresh Link
                      </button>
                      <button
                        type="button"
                        disabled={busyActionId === inv.id}
                        onClick={() => handleRevokeInvite(inv.id)}
                        className="h-8 px-2.5 rounded-lg border border-zinc-800 hover:border-red-500/40 hover:bg-red-500/10 text-xs text-zinc-400 hover:text-red-300 transition-colors cursor-pointer"
                      >
                        Revoke
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Organization Activity & Audit Trail */}
      {activeTab === "activity" && (
        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <History className="h-7 w-7 text-zinc-600 mx-auto" />
              <p className="text-sm font-medium text-zinc-200">No recorded activity yet</p>
              <p className="text-xs text-zinc-500">
                Membership changes, role updates, settings edits, and published analytics assets appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {auditLogs.map((log: any) => (
                <div key={log.id} className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-medium text-zinc-100 truncate">
                      {ACTION_LABELS[log.action] || log.action}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {formatAuditSummary(log)}
                      {log.user_email ? ` · by ${log.user_email}` : ""}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                    {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Organization Settings & Directory */}
      {activeTab === "settings" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveSettings} className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-zinc-300" />
                <h2 className="text-sm font-semibold text-zinc-100">Active Organization Profile</h2>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="org-edit-name" className="block text-xs font-medium text-zinc-300">
                  Organization Name
                </label>
                <input
                  id="org-edit-name"
                  type="text"
                  value={editOrgName}
                  onChange={(e) => setEditOrgName(e.target.value)}
                  disabled={!canManage || isSavingSettings}
                  required
                  minLength={2}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500 disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="org-edit-industry" className="block text-xs font-medium text-zinc-300">
                  Team Focus / Industry
                </label>
                <select
                  id="org-edit-industry"
                  value={editOrgIndustry}
                  onChange={(e) => setEditOrgIndustry(e.target.value)}
                  disabled={!canManage || isSavingSettings}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500 disabled:opacity-60"
                >
                  {TEAM_INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>
                      {ind}
                    </option>
                  ))}
                  {!TEAM_INDUSTRIES.includes(editOrgIndustry) && editOrgIndustry && (
                    <option value={editOrgIndustry}>{editOrgIndustry}</option>
                  )}
                </select>
              </div>

              {workspace?.id && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-zinc-400">Organization ID</span>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 rounded-lg bg-[#09090b] border border-zinc-800 text-[11px] font-mono text-zinc-400 truncate">
                      {workspace.id}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(workspace.id, "org_id")}
                      className="h-9 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs text-zinc-300 cursor-pointer"
                    >
                      {copiedId === "org_id" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              {canManage ? (
                <button
                  type="submit"
                  disabled={isSavingSettings || editOrgName.trim().length < 2}
                  className="h-9 px-4 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSavingSettings ? "Saving..." : "Save Organization Settings"}
                </button>
              ) : (
                <p className="text-[11px] text-zinc-500">
                  Only organization Owners and Admins can modify organization settings.
                </p>
              )}
            </form>

            {/* Directory of All Organizations You Belong To */}
            <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-zinc-300" />
                  <h2 className="text-sm font-semibold text-zinc-100">Your Workspaces & Organizations</h2>
                </div>
                <span className="text-[11px] font-mono text-zinc-500 tabular-nums">{allWorkspaces.length}</span>
              </div>
              <div className="space-y-2">
                {allWorkspaces.map((ws) => {
                  const isActive = ws.id === workspace?.id;
                  return (
                    <button
                      type="button"
                      key={ws.id}
                      onClick={() => handleSwitchOrg(ws.id)}
                      className={`w-full p-3 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer ${
                        isActive
                          ? "border-zinc-600 bg-zinc-900/80"
                          : "border-zinc-800/80 bg-[#09090b] hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 shrink-0">
                          {ws.is_personal ? <User className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-zinc-100 truncate">{ws.name}</p>
                          <p className="text-[11px] text-zinc-500 tabular-nums">
                            {ws.is_personal ? "Personal" : formatRoleLabel(ws.user_role)} · {ws.member_count || 1}{" "}
                            {(ws.member_count || 1) === 1 ? "member" : "members"}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-zinc-400 shrink-0">
                        {isActive ? "Active" : "Switch"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Danger Zone — Owner-only Team Organization Deletion */}
          {isOwner && !isPersonal && workspace && (
            <div className="rounded-xl border border-red-500/25 bg-[#111114] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <h3 className="text-sm font-semibold">Delete Team Organization</h3>
                </div>
                <p className="text-xs text-zinc-400">
                  Permanently remove <strong className="text-zinc-200">{workspace.name}</strong>, revoke all pending invitations, and disconnect all team seats. This action cannot be undone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmText("");
                  setShowDeleteOrgModal(true);
                }}
                className="h-9 px-4 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Delete Organization
              </button>
            </div>
          )}
        </div>
      )}

      {/* Invite Teammate Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-50">Invite to {workspace?.name}</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Generate a secure, email-verified invite link with scoped permissions
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {generatedInviteLink ? (
              <div className="p-5 space-y-4">
                <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300">
                  Invitation created for <strong className="text-emerald-100">{inviteEmail.trim().toLowerCase()}</strong> as{" "}
                  <strong className="text-emerald-100">{formatRoleLabel(inviteRole)}</strong>. Share the link below:
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-zinc-400">Direct Invite Link</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={generatedInviteLink}
                      className="flex-1 h-9 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-xs font-mono text-zinc-300 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => copyToClipboard(generatedInviteLink, "modal_invite")}
                      className="h-9 px-3 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copiedId === "modal_invite" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId === "modal_invite" ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setInviteEmail("");
                      setGeneratedInviteLink(null);
                    }}
                    className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                  >
                    Invite Another
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(false)}
                    className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSendInvite} className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="invite-email" className="block text-xs font-medium text-zinc-300">
                    Teammate Email
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    placeholder="teammate@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    disabled={isSendingInvite}
                    autoFocus
                    className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-zinc-300">Access Role</span>
                  <div className="space-y-2">
                    {ROLE_OPTIONS.map((opt) => (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => setInviteRole(opt.value)}
                        className={`w-full p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                          inviteRole === opt.value
                            ? "border-zinc-500 bg-zinc-900"
                            : "border-zinc-800 bg-[#09090b] hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-100">{opt.label}</span>
                          {inviteRole === opt.value && <Check className="h-3.5 w-3.5 text-zinc-100" />}
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">{opt.summary}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="invite-dept" className="block text-xs font-medium text-zinc-300">
                    Department (optional)
                  </label>
                  <input
                    id="invite-dept"
                    type="text"
                    placeholder="e.g. Finance, Data Science, Executive"
                    value={inviteDepartment}
                    onChange={(e) => setInviteDepartment(e.target.value)}
                    disabled={isSendingInvite}
                    className="w-full h-9 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
                  />
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(false)}
                    className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingInvite || !inviteEmail.trim()}
                    className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
                  >
                    {isSendingInvite ? "Creating..." : "Create Invite Link"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Create Team Organization Modal */}
      {showCreateOrgModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateOrg}
            className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-50">Create Team Organization</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Shared workspace for datasets, projects, notebooks, forecasts, and reports
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateOrgModal(false)}
                className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="create-org-name" className="block text-xs font-medium text-zinc-300">
                  Organization Name
                </label>
                <input
                  id="create-org-name"
                  type="text"
                  required
                  minLength={2}
                  placeholder="e.g. Acme Analytics, Finance FP&A"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  autoFocus
                  className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="create-org-industry" className="block text-xs font-medium text-zinc-300">
                  Team Focus
                </label>
                <select
                  id="create-org-industry"
                  value={newOrgIndustry}
                  onChange={(e) => setNewOrgIndustry(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500"
                >
                  {TEAM_INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>
                      {ind}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateOrgModal(false)}
                  className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingOrg || newOrgName.trim().length < 2}
                  className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
                >
                  {isCreatingOrg ? "Creating..." : "Create Organization"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Remove / Leave Member Modal */}
      {memberToRemove && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-zinc-50">
                {memberToRemove.user_id === user?.id ? "Leave organization?" : "Remove team member?"}
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {memberToRemove.user_id === user?.id
                  ? `You will lose access to shared datasets, projects, notebooks, and reports inside ${workspace?.name}.`
                  : `${memberToRemove.full_name || memberToRemove.email} will immediately lose access to ${workspace?.name}.`}
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setMemberToRemove(null)}
                disabled={isRemovingMember}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoveMember}
                disabled={isRemovingMember}
                className="flex-1 h-9 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {isRemovingMember
                  ? "Removing..."
                  : memberToRemove.user_id === user?.id
                    ? "Leave Organization"
                    : "Remove Member"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Ownership Transfer Modal */}
      {memberForTransfer && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-zinc-50">Transfer organization ownership?</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                <strong className="text-zinc-200">{memberForTransfer.full_name || memberForTransfer.email}</strong> will become the new Owner of <strong className="text-zinc-200">{workspace?.name}</strong>, and your role will change to Admin.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setMemberForTransfer(null)}
                disabled={isTransferringOwner}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmTransferOwnership}
                disabled={isTransferringOwner}
                className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {isTransferringOwner ? "Transferring..." : "Confirm Transfer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Organization Modal */}
      {showDeleteOrgModal && workspace && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-red-300">Delete {workspace.name}?</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This permanently deletes the organization, revokes all pending invites, and disconnects member access. Type <strong className="text-zinc-100">{workspace.name}</strong> below to confirm.
              </p>
            </div>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder={workspace.name}
              autoFocus
              className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-red-500/50"
            />
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowDeleteOrgModal(false)}
                disabled={isDeletingOrg}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteOrg}
                disabled={isDeletingOrg || deleteConfirmText.trim() !== workspace.name}
                className="flex-1 h-9 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                {isDeletingOrg ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
