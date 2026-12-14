import React, { useState, useEffect, useCallback } from "react";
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
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import {
  fetchOrganizationData,
  fetchIncomingInvitations,
  inviteOrganizationMember,
  updateOrganizationMemberRole,
  removeOrganizationMember,
  revokeOrganizationInvitation,
  updateOrganizationSettings,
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
    summary: "Upload datasets, create projects, run SQL/Python notebooks, and publish reports.",
  },
  {
    value: "viewer",
    label: "Viewer",
    summary: "Read-only access to shared datasets, projects, dashboards, and signed reports.",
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
  const [activeTab, setActiveTab] = useState<"members" | "invites" | "settings">("members");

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

  // Member removal confirmation modal
  const [memberToRemove, setMemberToRemove] = useState<OrganizationMemberRecord | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);

  // Clipboard feedback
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
        setSelectedWorkspaceId("all");
        window.dispatchEvent(new CustomEvent("vivexa_orgs_updated"));
        await loadData(undefined);
      } else {
        await loadData(orgData?.workspace?.id);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove member");
    } finally {
      setIsRemovingMember(false);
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

  const workspace = orgData?.workspace;
  const members = orgData?.members || [];
  const invitations = orgData?.invitations || [];
  const allWorkspaces = orgData?.workspaces || [];
  const currentRole = String(orgData?.currentUserRole || "owner").toLowerCase();
  const canManage = Boolean(orgData?.permissions?.canManageMembers ?? (currentRole === "owner" || currentRole === "admin"));
  const isViewer = currentRole === "viewer";

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-800/80">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="h-9 w-9 rounded-lg bg-[#111114] border border-zinc-800 flex items-center justify-center text-zinc-200 shrink-0">
              {workspace?.is_personal ? <User className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-50 truncate">
              {workspace?.name || "Team & Organization"}
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border border-zinc-800 bg-[#111114] text-zinc-300">
              {workspace?.is_personal ? "Personal Workspace" : "Team Organization"}
            </span>
            <span className="px-2 py-0.5 text-[11px] font-mono rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300">
              {formatRoleLabel(currentRole)}
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            {workspace?.is_personal
              ? "Your private solo workspace. Create a Team Organization anytime to collaborate with role-based access."
              : `${workspace?.industry || "Enterprise Analytics"} — shared datasets, projects, and signed briefings isolated to active team members.`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCreateOrgModal(true)}
            className="h-9 px-3 rounded-lg border border-zinc-800 bg-[#111114] hover:bg-zinc-900 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Organization
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setInviteEmail("");
                setInviteRole("analyst");
                setInviteDepartment("Analytics");
                setGeneratedInviteLink(null);
                setShowInviteModal(true);
              }}
              className="h-9 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite Teammate
            </button>
          )}
        </div>
      </div>

      {/* Viewer Notice */}
      {isViewer && (
        <div className="p-3.5 rounded-xl border border-zinc-800 bg-[#111114] flex items-center gap-3 text-xs text-zinc-300">
          <Eye className="h-4 w-4 text-zinc-400 shrink-0" />
          <span>
            You have <strong className="text-zinc-100">Viewer</strong> access in this organization. You can inspect shared datasets, projects, and reports, while edits and member management require Analyst or Admin permissions.
          </span>
        </div>
      )}

      {/* Incoming Invitations for the Signed-in User */}
      {incomingInvites.length > 0 && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-200">
              <Mail className="h-4 w-4 text-blue-400" />
              <span>Pending Team Invitations ({incomingInvites.length})</span>
            </div>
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
                    {inv.department ? ` • ${inv.department}` : ""}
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
                    className="h-8 px-3 rounded-lg bg-zinc-100 hover:bg-white text-xs font-medium text-zinc-950 flex items-center gap-1.5 transition-colors cursor-pointer"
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
        </div>

        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Pending Invites</span>
            <Mail className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">
            {loading ? "—" : orgData?.stats?.pendingInviteCount ?? invitations.length}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Shared Datasets</span>
            <Database className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">
            {loading ? "—" : orgData?.stats?.datasetCount ?? 0}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800/80 space-y-1">
          <div className="flex items-center justify-between text-zinc-500 text-[11px] font-medium">
            <span>Projects & Briefings</span>
            <FolderKanban className="h-3.5 w-3.5" />
          </div>
          <p className="text-2xl font-semibold text-zinc-50 tabular-nums">
            {loading
              ? "—"
              : (orgData?.stats?.projectCount ?? 0) + (orgData?.stats?.reportCount ?? 0)}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-zinc-800/80">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("members")}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === "members"
                ? "border-zinc-100 text-zinc-50"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Members <span className="ml-1 font-mono text-[11px] text-zinc-500 tabular-nums">{members.length}</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setActiveTab("invites")}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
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
            onClick={() => setActiveTab("settings")}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === "settings"
                ? "border-zinc-100 text-zinc-50"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Organization & Switcher
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadData(orgData?.workspace?.id)}
          disabled={loading}
          className="h-8 px-2.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Tab 1: Members */}
      {activeTab === "members" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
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
                  ) : members.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-zinc-500">
                        No members found in this workspace.
                      </td>
                    </tr>
                  ) : (
                    members.map((member) => {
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
                                  {isSelf && <span className="ml-1.5 text-[10px] font-mono text-zinc-500">(you)</span>}
                                </p>
                                <p className="text-[11px] text-zinc-500 truncate">{member.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {isOwnerRow ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-[11px] font-medium text-zinc-100">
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
                              <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-[11px] font-medium text-zinc-300">
                                {formatRoleLabel(member.role)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-zinc-400">{member.department || "Analytics"}</td>
                          <td className="py-3 px-4 text-zinc-500 font-mono text-[11px] tabular-nums">
                            {member.joined_at || member.created_at
                              ? new Date(member.joined_at || member.created_at || "").toLocaleDateString()
                              : "—"}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {!isOwnerRow && (canManage || isSelf) ? (
                              <button
                                type="button"
                                onClick={() => setMemberToRemove(member)}
                                className="h-7 px-2.5 rounded-md border border-zinc-800 hover:border-red-500/40 hover:bg-red-500/10 text-[11px] text-zinc-400 hover:text-red-300 inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                                {isSelf ? "Leave" : "Remove"}
                              </button>
                            ) : (
                              <span className="text-[11px] text-zinc-600">—</span>
                            )}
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
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Role Access Policy
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {ROLE_OPTIONS.map((opt) => (
                <div key={opt.value} className="p-3.5 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                  <p className="text-xs font-semibold text-zinc-100">{opt.label}</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">{opt.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Pending Invitations */}
      {activeTab === "invites" && canManage && (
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
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-xs font-medium text-zinc-100 truncate">{inv.email}</p>
                        <span className="px-2 py-0.5 rounded border border-zinc-800 bg-zinc-900 text-[10px] font-mono text-zinc-300">
                          {formatRoleLabel(inv.role)}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500 flex items-center gap-2">
                        <span>{inv.department || "Analytics"}</span>
                        {inv.expires_at && (
                          <>
                            <span>•</span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3 w-3" />
                              Expires {new Date(inv.expires_at).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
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

      {/* Tab 3: Organization Settings & Directory */}
      {activeTab === "settings" && (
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
                          {ws.is_personal ? "Personal" : formatRoleLabel(ws.user_role)} • {ws.member_count || 1}{" "}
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
      )}

      {/* Invite Teammate Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-50">Invite to {workspace?.name}</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Send a secure, email-verified invite link with scoped permissions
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
                    disabled={isSendingInvite}
                    className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingInvite || !inviteEmail.trim()}
                    className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
                  >
                    {isSendingInvite ? "Creating Invite..." : "Generate Invite Link"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Create Organization Modal */}
      {showCreateOrgModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-50">Create Team Organization</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Separate team data cleanly from your personal workspace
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
            <form onSubmit={handleCreateOrg} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="create-org-name" className="block text-xs font-medium text-zinc-300">
                  Organization Name
                </label>
                <input
                  id="create-org-name"
                  type="text"
                  required
                  minLength={2}
                  autoFocus
                  placeholder="e.g. Revenue Analytics Team"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  disabled={isCreatingOrg}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="create-org-ind" className="block text-xs font-medium text-zinc-300">
                  Team Focus
                </label>
                <select
                  id="create-org-ind"
                  value={newOrgIndustry}
                  onChange={(e) => setNewOrgIndustry(e.target.value)}
                  disabled={isCreatingOrg}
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
                  disabled={isCreatingOrg}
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
            </form>
          </div>
        </div>
      )}

      {/* Confirm Member Removal Modal */}
      {memberToRemove && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-50">
                {memberToRemove.user_id === user?.id ? "Leave organization?" : "Remove team member?"}
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {memberToRemove.user_id === user?.id
                  ? `You will immediately lose access to shared datasets, projects, and reports in ${workspace?.name}.`
                  : `${memberToRemove.full_name || memberToRemove.email} will immediately lose access to ${workspace?.name}.`}
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={isRemovingMember}
                onClick={() => setMemberToRemove(null)}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRemovingMember}
                onClick={handleConfirmRemoveMember}
                className="flex-1 h-9 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {isRemovingMember
                  ? "Processing..."
                  : memberToRemove.user_id === user?.id
                    ? "Leave Organization"
                    : "Remove Member"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
