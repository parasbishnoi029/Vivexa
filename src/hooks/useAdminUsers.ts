import React, { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";
import type { UserRecord, PendingInvite } from "@/components/admin/AdminUserTypes";

export type AdminUsersTab =
  | "users"
  | "workspace_members"
  | "invitations"
  | "audit"
  | "org"
  | "email_logs";

export function useAdminUsers() {
  const { session, user: currentUser } = useAuthStore();
  const token = session?.access_token;

  const [activeTab, setActiveTab] = useState<AdminUsersTab>("users");
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [workspaceMembers, setWorkspaceMembers] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<PendingInvite[]>([]);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<string>("newest");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<UserRecord | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteWorkspace, setInviteWorkspace] = useState("Main Workspace");
  const [inviteRole, setInviteRole] = useState<UserRecord["role"]>("Analyst");
  const [invitePlan, setInvitePlan] = useState<UserRecord["plan"]>("Pro");
  const [inviteMessage, setInviteMessage] = useState("");
  const [inviteExpiration] = useState("14");
  const [invitePermissions, setInvitePermissions] = useState<Record<string, boolean>>({
    read_datasets: true,
    execute_sql: true,
    train_ml: true,
    manage_billing: false,
    access_apikeys: true,
    export_reports: true,
  });
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);

  const [selectedUser, setSelectedUser] = useState<UserRecord | null>(null);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);

  const [editingRole, setEditingRole] = useState<UserRecord["role"]>("Analyst");
  const [editingPlan, setEditingPlan] = useState<UserRecord["plan"]>("Pro");

  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editDept, setEditDept] = useState("");
  const [editDesignation, setEditDesignation] = useState("");
  const [editOrg, setEditOrg] = useState("");
  const [editStatus, setEditStatus] = useState<UserRecord["status"]>("active");

  const [editPermissions, setEditPermissions] = useState<Record<string, string>>({
    datasets: "edit",
    projects: "admin",
    reports: "edit",
    notebooks: "create",
    forecasting: "view",
    api: "view",
  });
  const [isSyncing, setIsSyncing] = useState(false);

  const fetchClientSupabaseUsers = async (): Promise<UserRecord[]> => {
    try {
      const [{ data: profiles }, { data: usersList }] = await Promise.all([
        supabase.from("profiles").select("*"),
        supabase.from("users").select("*"),
      ]);
      const records: UserRecord[] = [];
      if ((profiles && profiles.length > 0) || (usersList && usersList.length > 0)) {
        const userMap = new Map<string, any>();
        (profiles || []).forEach((p) => {
          const uid = p.user_id || p.id;
          if (uid) userMap.set(uid, { ...p, id: uid });
        });
        (usersList || []).forEach((u) => {
          const uid = u.id;
          if (uid) userMap.set(uid, { ...(userMap.get(uid) || {}), ...u, id: uid });
        });
        userMap.forEach((u, uid) => {
          const resolvedRole = u.role || "Member";
          const isRoleAdmin = ["super admin", "superadmin", "admin", "owner"].includes(String(resolvedRole).toLowerCase());
          records.push({
            id: uid,
            user_id: uid,
            full_name: u.full_name || u.email?.split("@")[0] || "Workspace User",
            email: u.email || "unknown@user",
            username: u.username || u.email?.split("@")[0] || `user_${uid.slice(0, 4)}`,
            phone: u.phone || "Not provided",
            employee_id: u.employee_id || `VX-${uid.slice(0, 4).toUpperCase()}`,
            department: u.department || "Unassigned",
            designation: u.designation || (isRoleAdmin ? "Administrator" : "Member"),
            organization: u.organization || u.company || "Unassigned",
            workspace: u.workspace || "Main Workspace",
            role: resolvedRole,
            plan: u.plan || "Free",
            status: u.status || "active",
            created_at: u.created_at || new Date().toISOString(),
            last_login: u.last_login || u.updated_at || u.created_at || new Date().toISOString(),
            email_verified: Boolean(u.email_verified ?? true),
            two_factor_enabled: Boolean(u.two_factor_enabled ?? false),
            risk_score: Number(u.risk_score || 0),
            failed_login_attempts: Number(u.failed_login_attempts || 0),
            projects_count: Number(u.projects_count || 0),
            datasets_count: Number(u.datasets_count || 0),
            reports_count: Number(u.reports_count || 0),
            notebook_sessions: Number(u.notebook_sessions || 0),
            storage_mb: Number(u.storage_mb || 0),
            ai_requests: Number(u.ai_requests || 0),
            api_requests_today: Number(u.api_requests_today || 0),
            api_requests_month: Number(u.api_requests_month || 0),
            feature_flags: u.feature_flags || { ai_analyst: true, notebooks: true, forecasting: true },
            permissions: (u.permissions || { datasets: "edit", projects: "edit", reports: "edit" }) as any,
          });
        });
      }
      return records;
    } catch {
      return [];
    }
  };

  const loadUsersFromClientSupabase = async () => {
    const records = await fetchClientSupabaseUsers();
    if (records.length > 0) {
      setUsers(records);
      return;
    }
    setUsers(
      currentUser
        ? [
            {
              id: currentUser.id,
              user_id: currentUser.id,
              full_name: currentUser.user_metadata?.full_name || currentUser.email?.split("@")[0] || "Admin User",
              email: currentUser.email || "unknown@user",
              username: currentUser.email?.split("@")[0] || "admin",
              phone: "Not provided",
              employee_id: `VX-${currentUser.id.slice(0, 6).toUpperCase()}`,
              department: currentUser.user_metadata?.department || "Administration",
              designation: currentUser.user_metadata?.designation || "Administrator",
              organization: currentUser.user_metadata?.company || "Workspace",
              workspace: "Main Workspace",
              role: (currentUser.app_metadata?.role || currentUser.user_metadata?.role || "Super Admin") as any,
              plan: (currentUser.app_metadata?.plan || currentUser.user_metadata?.plan || "Enterprise") as any,
              status: "active",
              created_at: currentUser.created_at || new Date().toISOString(),
              last_login: currentUser.last_sign_in_at || new Date().toISOString(),
              email_verified: true,
              two_factor_enabled: false,
              risk_score: 0,
              failed_login_attempts: 0,
              projects_count: 0,
              datasets_count: 0,
              reports_count: 0,
              notebook_sessions: 0,
              storage_mb: 0,
              ai_requests: 0,
              api_requests_today: 0,
              api_requests_month: 0,
              feature_flags: { ai_analyst: true, notebooks: true, forecasting: true, api_access: true },
              permissions: { datasets: "admin", projects: "admin", reports: "admin" } as any,
            },
          ]
        : []
    );
  };

  const fetchUsers = async () => {
    setIsLoading(true);
    try {
      const [serverUsers, clientUsers] = await Promise.all([
        (async () => {
          const res = await fetch("/api/v1/admin/users", { headers: { Authorization: `Bearer ${token}` } });
          if (!res.ok) return [] as UserRecord[];
          const json = await res.json();
          return json.success && Array.isArray(json.data) ? (json.data as UserRecord[]) : [];
        })(),
        fetchClientSupabaseUsers(),
      ]);

      const mergedById = new Map<string, UserRecord>();
      for (const u of clientUsers) mergedById.set(u.id, u);
      for (const u of serverUsers) mergedById.set(u.id, { ...(mergedById.get(u.id) || {}), ...u });

      if (mergedById.size > 0) setUsers(Array.from(mergedById.values()));
      else await loadUsersFromClientSupabase();

      const [wmRes, elRes, invRes, auditRes] = await Promise.allSettled([
        fetch("/api/v1/admin/workspace-members", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/v1/admin/email-logs", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/v1/admin/invitations", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/v1/admin/audit-logs?limit=100", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (wmRes.status === "fulfilled" && wmRes.value.ok) {
        const j = await wmRes.value.json();
        if (j.success && j.data) setWorkspaceMembers(j.data);
      }
      if (elRes.status === "fulfilled" && elRes.value.ok) {
        const j = await elRes.value.json();
        if (j.success && j.data) setEmailLogs(j.data);
      }
      if (invRes.status === "fulfilled" && invRes.value.ok) {
        const j = await invRes.value.json();
        if (j.success && j.data) setInvitations(j.data);
      }
      if (auditRes.status === "fulfilled" && auditRes.value.ok) {
        const j = await auditRes.value.json();
        if (j.success && Array.isArray(j.data)) setAuditLogs(j.data);
      }
    } catch {
      await loadUsersFromClientSupabase();
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
    const channelId = `admin_users_${Math.random().toString(36).substring(2, 9)}`;
    const channel = supabase
      .channel(channelId)
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => fetchUsers())
      .on("postgres_changes", { event: "*", schema: "public", table: "users" }, () => fetchUsers())
      .subscribe();
    return () => {
      try {
        supabase.removeChannel(channel);
      } catch {
        // ignore
      }
    };
  }, [token]);

  const handleBulkRoleChange = async (newRole: UserRecord["role"]) => {
    const ids = [...selectedUserIds];
    if (!ids.length || !token) return;
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const res = await fetch(`/api/v1/admin/users/${id}/role`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ role: newRole }),
        });
        if (!res.ok) throw new Error("Failed");
        return id;
      })
    );
    const succeeded = results.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled").map((r) => r.value);
    const failed = results.length - succeeded.length;
    if (succeeded.length > 0) {
      setUsers((prev) => prev.map((u) => (succeeded.includes(u.id) ? { ...u, role: newRole } : u)));
      toast.success(`Role updated to ${newRole} for ${succeeded.length} user${succeeded.length === 1 ? "" : "s"}.`);
    }
    if (failed > 0) toast.error(`Failed to update role for ${failed} user${failed === 1 ? "" : "s"}.`);
    setSelectedUserIds([]);
  };

  const handleBulkStatusChange = async (newStatus: UserRecord["status"]) => {
    const ids = [...selectedUserIds];
    if (!ids.length || !token) return;
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const res = await fetch(`/api/v1/admin/users/${id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ status: newStatus }),
        });
        if (!res.ok) throw new Error("Failed");
        return id;
      })
    );
    const succeeded = results.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled").map((r) => r.value);
    const failed = results.length - succeeded.length;
    if (succeeded.length > 0) {
      setUsers((prev) => prev.map((u) => (succeeded.includes(u.id) ? { ...u, status: newStatus } : u)));
      toast.success(`Status updated to ${newStatus} for ${succeeded.length} user${succeeded.length === 1 ? "" : "s"}.`);
    }
    if (failed > 0) toast.error(`Failed to update status for ${failed} user${failed === 1 ? "" : "s"}.`);
    setSelectedUserIds([]);
  };

  const toggleUserSelection = (userId: string) => {
    setSelectedUserIds((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]));
  };

  const selectAllVisible = (visibleUsers: UserRecord[]) => {
    setSelectedUserIds(selectedUserIds.length === visibleUsers.length ? [] : visibleUsers.map((u) => u.id));
  };

  const handleOpenEditModal = (u: UserRecord) => {
    setSelectedUser(u);
    setEditName(u.full_name);
    setEditEmail(u.email);
    setEditPhone(u.phone || "");
    setEditDept(u.department || "");
    setEditDesignation(u.designation || "");
    setEditOrg(u.organization || "");
    setEditStatus(u.status);
    setShowEditModal(true);
  };

  const handleSaveIdentity = async () => {
    if (!selectedUser) return;
    try {
      const res = await fetch(`/api/v1/admin/users/${selectedUser.user_id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          full_name: editName,
          email: editEmail,
          phone: editPhone,
          department: editDept,
          designation: editDesignation,
          organization: editOrg,
          status: editStatus,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Identity updated for ${editName}`);
        setShowEditModal(false);
        fetchUsers();
      } else {
        toast.error(json.meta?.error || json.error || "Failed to update identity");
      }
    } catch (e: any) {
      toast.error("Error updating identity: " + e.message);
    }
  };

  const handleOpenPermissionsModal = (u: UserRecord) => {
    setSelectedUser(u);
    setEditPermissions(
      u.permissions || {
        datasets: "edit",
        projects: "admin",
        reports: "edit",
        notebooks: "create",
        forecasting: "view",
        api: "view",
      }
    );
    setShowPermissionsModal(true);
  };

  const handleSavePermissions = async () => {
    if (!selectedUser) return;
    try {
      const res = await fetch(`/api/v1/admin/users/${selectedUser.user_id}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ permissions: editPermissions }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Permissions updated for ${selectedUser.full_name}`);
        setShowPermissionsModal(false);
        fetchUsers();
      } else {
        toast.error(json.meta?.error || json.error || "Failed to update permissions");
      }
    } catch (e: any) {
      toast.error("Error updating permissions: " + e.message);
    }
  };

  const handleSyncDirectory = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch("/api/v1/admin/users/sync-directory", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (json.success && json.data) {
        const d = json.data;
        toast.success("Directory synchronized successfully!", {
          description: `Synced ${d.total_users} users (Repaired: ${d.repaired_users} users, ${d.repaired_profiles} profiles, ${d.repaired_workspaces} workspaces, ${d.repaired_memberships} memberships).`,
        });
        fetchUsers();
      } else {
        toast.error(json.error || "Failed to synchronize directory.");
      }
    } catch (err: any) {
      toast.error("Network error during synchronization: " + err.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail || !inviteEmail.includes("@")) {
      toast.error("Please enter a valid email address.");
      return;
    }
    setIsSubmittingInvite(true);
    try {
      const res = await fetch("/api/v1/admin/users/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          email: inviteEmail,
          full_name: inviteName,
          workspace: inviteWorkspace,
          role: inviteRole,
          plan: invitePlan,
          message: inviteMessage,
          expiration_days: parseInt(inviteExpiration, 10),
          permissions: invitePermissions,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Invitation dispatched to ${inviteEmail} successfully!`);
        setShowInviteModal(false);
        setInviteEmail("");
        setInviteName("");
        setInviteMessage("");
        fetchUsers();
      } else {
        toast.error(json.meta?.error || json.error || "Failed to send invitation.");
      }
    } catch (err: any) {
      toast.error("Error dispatching invitation: " + err.message);
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleUpdateRole = async () => {
    if (!selectedUser) return;
    try {
      const res = await fetch(`/api/v1/admin/users/${selectedUser.user_id}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ role: editingRole }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`User role updated to ${editingRole}`);
        setShowRoleModal(false);
        fetchUsers();
        if (selectedUser.user_id === currentUser?.id) supabase.auth.refreshSession();
      } else {
        toast.error("Failed to update role");
      }
    } catch {
      toast.error("Failed to update user role");
    }
  };

  const handleUpdatePlan = async () => {
    if (!selectedUser) return;
    try {
      const res = await fetch(`/api/v1/admin/users/${selectedUser.user_id}/plan`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ plan: editingPlan }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Subscription plan updated to ${editingPlan}`);
        setShowPlanModal(false);
        fetchUsers();
        if (selectedUser.user_id === currentUser?.id) supabase.auth.refreshSession();
      } else {
        toast.error("Failed to update subscription plan");
      }
    } catch {
      toast.error("Failed to update user plan");
    }
  };

  const handleToggleStatus = async (userRec: UserRecord) => {
    const newStatus = userRec.status === "active" ? "suspended" : "active";
    try {
      const res = await fetch(`/api/v1/admin/users/${userRec.user_id}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: newStatus }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`User status changed to ${newStatus}`);
        fetchUsers();
        if (userRec.user_id === currentUser?.id) supabase.auth.refreshSession();
      }
    } catch {
      toast.error("Failed to update user status");
    }
  };

  const handleResetPassword = async (userRec: UserRecord) => {
    try {
      await fetch(`/api/v1/admin/users/${userRec.user_id}/reset-password`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success(`Password reset email dispatched to ${userRec.email}`);
    } catch {
      toast.error("Failed to trigger password reset");
    }
  };

  const handleDeleteUser = (userRec: UserRecord) => {
    setPendingDeleteUser(userRec);
  };

  const confirmDeleteUser = async () => {
    if (!pendingDeleteUser || !token) return;
    setIsDeletingUser(true);
    try {
      const res = await fetch(`/api/v1/admin/users/${pendingDeleteUser.user_id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        toast.error(json?.meta?.error || json?.error || "Failed to delete user");
        return;
      }
      toast.success(`User ${pendingDeleteUser.full_name} removed from the system.`);
      setUsers((prev) => prev.filter((u) => u.id !== pendingDeleteUser.id));
      setSelectedUserIds((prev) => prev.filter((id) => id !== pendingDeleteUser.id));
      setPendingDeleteUser(null);
    } catch {
      toast.error("Failed to delete user");
    } finally {
      setIsDeletingUser(false);
    }
  };

  const handleCancelInvitation = async (inviteId: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/v1/admin/invitations/${inviteId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        toast.error(json?.meta?.error || json?.error || "Failed to cancel invitation");
        return;
      }
      setInvitations((prev) => prev.filter((inv) => inv.id !== inviteId));
      toast.success("Invitation cancelled.");
    } catch {
      toast.error("Failed to cancel invitation");
    }
  };

  const filteredUsers = useMemo(() => {
    return users
      .filter((u) => {
        const searchLower = search.toLowerCase();
        const matchesSearch =
          !search ||
          u.full_name.toLowerCase().includes(searchLower) ||
          u.email.toLowerCase().includes(searchLower) ||
          u.workspace.toLowerCase().includes(searchLower) ||
          u.organization.toLowerCase().includes(searchLower) ||
          u.role.toLowerCase().includes(searchLower) ||
          u.plan.toLowerCase().includes(searchLower);

        const matchesRole = roleFilter === "all" || u.role.toLowerCase() === roleFilter.toLowerCase();
        const matchesPlan = planFilter === "all" || u.plan.toLowerCase() === planFilter.toLowerCase();
        const matchesStatus = statusFilter === "all" || u.status.toLowerCase() === statusFilter.toLowerCase();
        return matchesSearch && matchesRole && matchesPlan && matchesStatus;
      })
      .sort((a, b) => {
        if (sortBy === "newest") return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        if (sortBy === "oldest") return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        if (sortBy === "most_active") return b.ai_requests - a.ai_requests;
        if (sortBy === "projects") return b.projects_count - a.projects_count;
        if (sortBy === "datasets") return b.datasets_count - a.datasets_count;
        if (sortBy === "storage") return b.storage_mb - a.storage_mb;
        if (sortBy === "alphabetical") return a.full_name.localeCompare(b.full_name);
        return 0;
      });
  }, [users, search, roleFilter, planFilter, statusFilter, sortBy]);

  const paginatedUsers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, page, pageSize]);

  const totalPages = Math.ceil(filteredUsers.length / pageSize) || 1;

  const stats = useMemo(
    () => ({
      total: users.length,
      active: users.filter((u) => u.status === "active").length,
      suspended: users.filter((u) => u.status === "suspended").length,
      pending: invitations.filter((i) => i.status === "Pending").length,
      admins: users.filter((u) => u.role === "Admin" || u.role === "Super Admin").length,
      superAdmins: users.filter((u) => u.role === "Super Admin").length,
      verifiedCount: users.filter((u) => u.email_verified).length,
      mfaCount: users.filter((u) => u.two_factor_enabled).length,
      storageUsed: users.reduce((acc, u) => acc + u.storage_mb, 0),
    }),
    [users, invitations]
  );

  const resetFilters = () => {
    setRoleFilter("all");
    setPlanFilter("all");
    setStatusFilter("all");
    setSortBy("newest");
    setSearch("");
    setPage(1);
  };

  return {
    activeTab,
    setActiveTab,
    users,
    workspaceMembers,
    invitations,
    emailLogs,
    auditLogs,
    isLoading,
    selectedUserIds,
    setSelectedUserIds,
    search,
    setSearch: (val: string) => {
      setSearch(val);
      setPage(1);
    },
    roleFilter,
    setRoleFilter: (val: string) => {
      setRoleFilter(val);
      setPage(1);
    },
    planFilter,
    setPlanFilter: (val: string) => {
      setPlanFilter(val);
      setPage(1);
    },
    statusFilter,
    setStatusFilter: (val: string) => {
      setStatusFilter(val);
      setPage(1);
    },
    sortBy,
    setSortBy: (val: string) => {
      setSortBy(val);
      setPage(1);
    },
    resetFilters,
    page,
    setPage,
    pageSize,
    setPageSize,
    filteredUsers,
    paginatedUsers,
    totalPages,
    stats,
    showInviteModal,
    setShowInviteModal,
    inviteEmail,
    setInviteEmail,
    inviteName,
    setInviteName,
    inviteWorkspace,
    setInviteWorkspace,
    inviteRole,
    setInviteRole,
    invitePlan,
    setInvitePlan,
    invitePermissions,
    setInvitePermissions,
    isSubmittingInvite,
    selectedUser,
    setSelectedUser,
    showProfileDrawer,
    setShowProfileDrawer,
    showRoleModal,
    setShowRoleModal,
    showPlanModal,
    setShowPlanModal,
    showEditModal,
    setShowEditModal,
    showPermissionsModal,
    setShowPermissionsModal,
    editingRole,
    setEditingRole,
    editingPlan,
    setEditingPlan,
    editName,
    setEditName,
    editEmail,
    setEditEmail,
    editPhone,
    setEditPhone,
    editDept,
    setEditDept,
    editDesignation,
    setEditDesignation,
    editOrg,
    setEditOrg,
    editStatus,
    setEditStatus,
    editPermissions,
    setEditPermissions,
    isSyncing,
    pendingDeleteUser,
    setPendingDeleteUser,
    isDeletingUser,
    fetchUsers,
    handleBulkRoleChange,
    handleBulkStatusChange,
    toggleUserSelection,
    selectAllVisible,
    handleOpenEditModal,
    handleSaveIdentity,
    handleOpenPermissionsModal,
    handleSavePermissions,
    handleSyncDirectory,
    handleSendInvite,
    handleUpdateRole,
    handleUpdatePlan,
    handleToggleStatus,
    handleResetPassword,
    handleDeleteUser,
    confirmDeleteUser,
    handleCancelInvitation,
  };
}
