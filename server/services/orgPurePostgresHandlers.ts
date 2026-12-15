import express from "express";
import { shouldUsePurePostgresMode, PurePostgresStore } from "./purePostgresStore";
import { PurePostgresExtendedStore, normalizeOrgRole } from "./purePostgresExtendedStore";
import { getPublicAppBaseUrl } from "./orgWorkspaceHelpers";
import { isUserAdmin } from "../utils/rbac";

const INVITABLE_ROLES = new Set(["admin", "analyst", "viewer"]);

function formatRoleLabel(role: string): string {
  const norm = normalizeOrgRole(role);
  if (norm === "owner") return "Owner";
  if (norm === "admin") return "Admin";
  if (norm === "viewer") return "Viewer";
  return "Analyst";
}

/**
 * Pure-Postgres / Zero-Supabase Express Router mounted at the front of `organizationRouter`.
 * Handles public invite validation for Pure-Postgres invite tokens AND full multi-organization,
 * RBAC, member management, and invitation workflows with strict server-side authorization.
 */
export function createOrgPurePostgresRouter(): express.Router {
  const router = express.Router();

  // Public invite validation MUST run before user-mode gate so unauthenticated invitees
  // opening `/accept-invite?invite_id=inv_...` can validate Pure-Postgres invites cleanly.
  router.get("/invitations/validate/:id", async (req, res, next) => {
    const id = String(req.params.id || "").trim();
    if (!id) {
      return res.status(400).json({ success: false, error: "Invitation token is required." });
    }
    const found = await PurePostgresExtendedStore.getInvitationById(id);
    if (!found) {
      // If Supabase is configured and token isn't in Pure-Postgres, let Supabase handler check it
      if (!shouldUsePurePostgresMode()) {
        return next("router");
      }
      return res.status(404).json({ success: false, error: "Invitation not found or has been revoked." });
    }
    const { invitation, workspace } = found;
    const isExpired = invitation.expires_at ? new Date(invitation.expires_at).getTime() < Date.now() : false;
    const isPending = invitation.status === "pending";
    const isAccepted = invitation.status === "accepted";
    return res.json({
      success: true,
      data: {
        id: invitation.id,
        email: invitation.email,
        role: formatRoleLabel(invitation.role),
        department: invitation.department || "Analytics",
        status: isPending ? "Pending" : invitation.status,
        workspace_id: invitation.workspace_id,
        workspace_name: workspace?.name || "Vivexa Team Organization",
        organization_id: invitation.workspace_id,
        expires_at: invitation.expires_at,
        is_valid: isPending && !isExpired,
        is_expired: isExpired,
        is_accepted: isAccepted,
      },
    });
  });

  // Gate remaining routes to Pure-Postgres / local / SSO sessions
  router.use((req, _res, next) => {
    const user = (req as any).user;
    if (!shouldUsePurePostgresMode(user?.id)) {
      return next("router");
    }
    return next();
  });

  // GET /api/v1/organization/workspaces — List all organizations/workspaces the user belongs to
  // Silently auto-provisions a Personal Workspace on first visit (zero onboarding friction)
  router.get("/workspaces", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    await PurePostgresExtendedStore.ensureDefaultWorkspace({
      id: user.id,
      email: user.email,
      full_name: user.full_name || user.user_metadata?.full_name,
    });
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    return res.json({
      success: true,
      data: workspaces,
      meta: { count: workspaces.length, persistenceMode: "pure_postgres" },
    });
  });

  // POST /api/v1/organization/workspaces — Create a new Team Organization
  router.post("/workspaces", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length < 2) {
      return res.status(400).json({ success: false, error: "Organization name must be at least 2 characters." });
    }

    const ws = await PurePostgresExtendedStore.createWorkspace({
      owner_id: user.id,
      owner_email: user.email || `${user.id}@local.vivexa`,
      owner_name: user.full_name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Owner",
      name,
      industry: typeof req.body?.industry === "string" && req.body.industry.trim()
        ? req.body.industry.trim().slice(0, 80)
        : "Enterprise Analytics",
      is_personal: false,
    });
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "ORGANIZATION_CREATED",
      resource_type: "workspace",
      resource_id: ws.id,
      metadata: { name: ws.name, industry: ws.industry },
    });
    return res.status(201).json({ success: true, data: ws });
  });

  // GET /api/v1/organization/data — Active organization details, members, invitations & real asset stats
  router.get("/data", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const defaultWs = await PurePostgresExtendedStore.ensureDefaultWorkspace({
      id: user.id,
      email: user.email,
      full_name: user.full_name || user.user_metadata?.full_name,
    });
    const rawRequested =
      (typeof req.query.workspace_id === "string" && req.query.workspace_id.trim()) ||
      (typeof req.query.workspaceId === "string" && req.query.workspaceId.trim()) ||
      (typeof req.headers["x-workspace-id"] === "string" && req.headers["x-workspace-id"].trim()) ||
      "";
    const requestedWsId =
      rawRequested && rawRequested !== "all" && rawRequested !== "default" && rawRequested !== "undefined"
        ? rawRequested
        : "";

    const allWs = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    let activeWs = allWs.find((w) => w.id === requestedWsId);

    // Strictly reject cross-organization IDOR when an explicit workspace_id is requested
    if (requestedWsId && !activeWs) {
      if (isUserAdmin(user)) {
        activeWs = (await PurePostgresExtendedStore.getWorkspaceById(requestedWsId)) || undefined;
      }
      if (!activeWs) {
        return res.status(403).json({
          success: false,
          error: "Forbidden: You are not an active member of the requested organization.",
        });
      }
    }

    if (!activeWs) {
      activeWs = defaultWs;
    }

    const [members, invitations, datasets, projects, reports, notebooks, forecasts, allAuditLogs] = await Promise.all([
      PurePostgresExtendedStore.listWorkspaceMembers(activeWs.id),
      PurePostgresExtendedStore.listWorkspaceInvitations(activeWs.id),
      PurePostgresStore.listDatasets(user.id, { workspaceId: activeWs.id, isPersonalWorkspace: activeWs.is_personal }),
      PurePostgresStore.listProjects(user.id, { workspaceId: activeWs.id, isPersonalWorkspace: activeWs.is_personal }),
      PurePostgresStore.listReports(user.id, { workspaceId: activeWs.id, isPersonalWorkspace: activeWs.is_personal }),
      PurePostgresExtendedStore.listNotebooks(user.id, { workspaceId: activeWs.id, isPersonalWorkspace: activeWs.is_personal }),
      PurePostgresExtendedStore.listForecasts(user.id, { workspaceId: activeWs.id, isPersonalWorkspace: activeWs.is_personal }),
      PurePostgresStore.listAuditLogs({ limit: 120 }),
    ]);

    const auditLogs = allAuditLogs
      .filter((log) => {
        const metaWsId = log.metadata?.workspaceId || log.metadata?.workspace_id || null;
        if (activeWs!.is_personal) {
          return log.user_id === user.id && (!metaWsId || metaWsId === activeWs!.id);
        }
        return log.resource_id === activeWs!.id || metaWsId === activeWs!.id;
      })
      .slice(0, 40);

    const callerMember = members.find((m) => m.user_id === user.id);
    const currentUserRole =
      activeWs.owner_id === user.id
        ? "owner"
        : normalizeOrgRole(callerMember?.role || (isUserAdmin(user) ? "admin" : "viewer"));

    const canManage = currentUserRole === "owner" || currentUserRole === "admin" || isUserAdmin(user);
    const isOwner = activeWs.owner_id === user.id;
    const appBaseUrl = getPublicAppBaseUrl(req);

    return res.json({
      success: true,
      data: {
        workspace: {
          ...activeWs,
          user_role: currentUserRole,
          member_count: Math.max(1, members.length),
        },
        workspaces: allWs,
        members: members.map((m) => ({
          ...m,
          role_label: formatRoleLabel(m.role),
          is_owner: activeWs!.owner_id === m.user_id,
        })),
        invitations: canManage
          ? invitations.map((inv) => ({
              ...inv,
              role_label: formatRoleLabel(inv.role),
              invite_url: `${appBaseUrl}/accept-invite?invite_id=${encodeURIComponent(inv.id)}&email=${encodeURIComponent(inv.email)}`,
            }))
          : [],
        auditLogs,
        currentUserRole,
        currentUserRoleLabel: formatRoleLabel(currentUserRole),
        permissions: {
          isOwner,
          canManageMembers: canManage,
          canEditSettings: canManage,
          canWriteAssets: currentUserRole !== "viewer",
          canDeleteOrg: isOwner && !activeWs.is_personal,
          canTransferOwnership: isOwner && !activeWs.is_personal,
        },
        stats: {
          memberCount: Math.max(1, members.length),
          pendingInviteCount: invitations.length,
          datasetCount: datasets.length,
          projectCount: projects.length,
          reportCount: reports.length,
          notebookCount: notebooks.length,
          forecastCount: forecasts.length,
        },
        persistenceMode: "pure_postgres",
      },
    });
  });

  // POST /api/v1/organization/invite — Invite a teammate (Owner or Admin only)
  router.post("/invite", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: "Valid email address is required." });
    }

    const requestedRole = normalizeOrgRole(req.body?.role || "analyst");
    if (!INVITABLE_ROLES.has(requestedRole)) {
      return res.status(400).json({ success: false, error: "Role must be Admin, Analyst, or Viewer." });
    }

    const rawWsId =
      (typeof req.body?.workspace_id === "string" && req.body.workspace_id.trim()) ||
      (typeof req.body?.workspaceId === "string" && req.body.workspaceId.trim()) ||
      (typeof req.headers["x-workspace-id"] === "string" && req.headers["x-workspace-id"].trim()) ||
      "";
    const targetWsId =
      rawWsId && rawWsId !== "all" && rawWsId !== "default" ? rawWsId : "";

    let activeWs = targetWsId
      ? await PurePostgresExtendedStore.getWorkspaceById(targetWsId)
      : await PurePostgresExtendedStore.ensureDefaultWorkspace({
          id: user.id,
          email: user.email,
          full_name: user.full_name || user.user_metadata?.full_name,
        });

    if (!activeWs) {
      return res.status(404).json({ success: false, error: "Organization not found." });
    }
    if (activeWs.is_personal) {
      return res.status(400).json({
        success: false,
        error: "Personal workspaces are private. Create a Team Organization first to invite teammates.",
      });
    }

    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(activeWs.id, user.id);
    const canManage = isUserAdmin(user) || Boolean(membership?.isAdmin);
    if (!canManage) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only organization Owners or Admins can invite members.",
      });
    }

    // Prevent inviting someone who is already an active member
    const existingMembers = await PurePostgresExtendedStore.listWorkspaceMembers(activeWs.id);
    if (existingMembers.some((m) => m.email.toLowerCase() === email && m.status === "active")) {
      return res.status(400).json({
        success: false,
        error: `${email} is already an active member of ${activeWs.name}.`,
      });
    }

    // Prevent duplicate pending invites
    const existingInvites = await PurePostgresExtendedStore.listWorkspaceInvitations(activeWs.id);
    const dupInvite = existingInvites.find((i) => i.email.toLowerCase() === email && i.status === "pending");
    if (dupInvite) {
      return res.status(400).json({
        success: false,
        error: `An active invitation is already pending for ${email}. Copy the invite link from Pending Invitations.`,
      });
    }

    const invitation = await PurePostgresExtendedStore.createInvitation({
      workspace_id: activeWs.id,
      email,
      role: requestedRole,
      department: typeof req.body?.department === "string" && req.body.department.trim()
        ? req.body.department.trim().slice(0, 80)
        : "Analytics",
      invited_by: user.id,
    });

    const appBaseUrl = getPublicAppBaseUrl(req);
    const inviteUrl = `${appBaseUrl}/accept-invite?invite_id=${encodeURIComponent(invitation.id)}&email=${encodeURIComponent(email)}`;

    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "MEMBER_INVITED",
      resource_type: "org_invitation",
      resource_id: invitation.id,
      metadata: { email, role: requestedRole, workspaceId: activeWs.id, workspaceName: activeWs.name },
    });

    return res.status(201).json({
      success: true,
      data: {
        invitation: { ...invitation, role_label: formatRoleLabel(invitation.role), invite_url: inviteUrl },
        inviteUrl,
      },
    });
  });

  // GET /api/v1/organization/invitations/incoming — Pending invites addressed to the logged-in user
  router.get("/invitations/incoming", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id || !user?.email) return res.status(401).json({ success: false, error: "Unauthorized" });
    const invitations = await PurePostgresExtendedStore.listIncomingInvitations(user.email);
    return res.json({
      success: true,
      data: invitations.map((inv) => ({ ...inv, role_label: formatRoleLabel(inv.role) })),
    });
  });

  // POST /api/v1/organization/invitations/:id/accept
  router.post("/invitations/:id/accept", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id || !user?.email) return res.status(401).json({ success: false, error: "Unauthorized" });
    const accepted = await PurePostgresExtendedStore.acceptInvitation(req.params.id, {
      id: user.id,
      email: user.email,
      full_name: user.full_name || user.user_metadata?.full_name,
    });
    if (!accepted) {
      return res.status(404).json({
        success: false,
        error: "Invitation not found, expired, or addressed to a different email address.",
      });
    }
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "MEMBER_JOINED",
      resource_type: "workspace",
      resource_id: accepted.member.workspace_id,
      metadata: { role: accepted.member.role, invitationId: req.params.id },
    });
    return res.json({
      success: true,
      data: {
        member: accepted.member,
        workspace_id: accepted.member.workspace_id,
        workspace_name: accepted.workspace?.name || "Team Organization",
        role: formatRoleLabel(accepted.member.role),
        message: `You have joined ${accepted.workspace?.name || "the organization"} as ${formatRoleLabel(accepted.member.role)}.`,
      },
    });
  });

  // POST /api/v1/organization/invitations/:id/decline
  router.post("/invitations/:id/decline", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id || !user?.email) return res.status(401).json({ success: false, error: "Unauthorized" });
    const declined = await PurePostgresExtendedStore.declineInvitation(req.params.id, user.email);
    if (!declined) {
      return res.status(404).json({ success: false, error: "Pending invitation not found for your account." });
    }
    return res.json({ success: true, data: { declined: true, id: req.params.id } });
  });

  // DELETE /api/v1/organization/invitations/:id — Revoke invitation (Owner or Admin only)
  router.delete("/invitations/:id", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const found = await PurePostgresExtendedStore.getInvitationById(req.params.id);
    if (!found) {
      return res.status(404).json({ success: false, error: "Invitation not found." });
    }
    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(found.invitation.workspace_id, user.id);
    if (!isUserAdmin(user) && !membership?.isAdmin) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only organization Owners or Admins can revoke invitations.",
      });
    }

    const revoked = await PurePostgresExtendedStore.revokeInvitation(found.invitation.workspace_id, req.params.id);
    if (!revoked) {
      return res.status(404).json({ success: false, error: "Invitation not found." });
    }
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "INVITATION_REVOKED",
      resource_type: "org_invitation",
      resource_id: req.params.id,
      metadata: { workspaceId: found.invitation.workspace_id, email: found.invitation.email },
    });
    return res.json({ success: true, data: { revoked: true, id: req.params.id } });
  });

  // PATCH /api/v1/organization/members/:id/role — Update role (Owner or Admin only, cannot demote Owner)
  router.patch("/members/:id/role", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const rawRole = String(req.body?.role || "").trim().toLowerCase();
    const nextRole = normalizeOrgRole(rawRole);
    if (!rawRole || !INVITABLE_ROLES.has(nextRole)) {
      return res.status(400).json({ success: false, error: "Role must be Admin, Analyst, or Viewer." });
    }

    const targetMember = await PurePostgresExtendedStore.getMemberById(req.params.id);
    if (!targetMember) {
      return res.status(404).json({ success: false, error: "Member not found." });
    }

    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(targetMember.workspace_id, user.id);
    if (!isUserAdmin(user) && !membership?.isAdmin) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only organization Owners or Admins can change member roles.",
      });
    }

    try {
      const updated = await PurePostgresExtendedStore.updateMemberRole(targetMember.workspace_id, req.params.id, nextRole);
      if (!updated) {
        return res.status(404).json({ success: false, error: "Member not found." });
      }
      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email,
        action: "MEMBER_ROLE_UPDATED",
        resource_type: "org_member",
        resource_id: req.params.id,
        metadata: { workspaceId: targetMember.workspace_id, nextRole },
      });
      return res.json({
        success: true,
        data: { member: { ...updated, role_label: formatRoleLabel(updated.role) } },
      });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || "Cannot update member role." });
    }
  });

  // DELETE /api/v1/organization/members/:id — Remove member (Owner/Admin, or member leaving themselves)
  router.delete("/members/:id", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const targetMember = await PurePostgresExtendedStore.getMemberById(req.params.id);
    if (!targetMember) {
      return res.status(404).json({ success: false, error: "Member not found." });
    }

    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(targetMember.workspace_id, user.id);
    const isSelfLeave = targetMember.user_id === user.id;
    if (!isSelfLeave && !isUserAdmin(user) && !membership?.isAdmin) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only organization Owners or Admins can remove members.",
      });
    }

    try {
      const removed = await PurePostgresExtendedStore.removeMember(targetMember.workspace_id, req.params.id);
      if (!removed) {
        return res.status(404).json({ success: false, error: "Member not found." });
      }
      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email,
        action: isSelfLeave ? "MEMBER_LEFT" : "MEMBER_REMOVED",
        resource_type: "org_member",
        resource_id: req.params.id,
        metadata: { workspaceId: targetMember.workspace_id, targetEmail: targetMember.email },
      });
      return res.json({ success: true, data: { removed: true, id: req.params.id } });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || "Cannot remove member." });
    }
  });

  // PATCH /api/v1/organization/settings — Update org name, industry, or metadata (Owner or Admin only)
  router.patch("/settings", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const rawWsId =
      (typeof req.body?.workspace_id === "string" && req.body.workspace_id.trim()) ||
      (typeof req.body?.workspaceId === "string" && req.body.workspaceId.trim()) ||
      (typeof req.headers["x-workspace-id"] === "string" && req.headers["x-workspace-id"].trim()) ||
      "";
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    const activeWs = rawWsId
      ? await PurePostgresExtendedStore.getWorkspaceById(rawWsId)
      : workspaces[0] || null;
    if (!activeWs) return res.status(404).json({ success: false, error: "Organization not found." });

    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(activeWs.id, user.id);
    if (!isUserAdmin(user) && !membership?.isAdmin) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only organization Owners or Admins can update settings.",
      });
    }

    const updated = await PurePostgresExtendedStore.updateWorkspaceSettings(activeWs.id, {
      name: typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim() : undefined,
      industry: typeof req.body?.industry === "string" && req.body.industry.trim() ? req.body.industry.trim() : undefined,
      metadata: req.body?.metadata && typeof req.body.metadata === "object" ? req.body.metadata : undefined,
    });
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "ORGANIZATION_SETTINGS_UPDATED",
      resource_type: "workspace",
      resource_id: activeWs.id,
      metadata: { workspaceId: activeWs.id, name: updated?.name, industry: updated?.industry },
    });
    return res.json({ success: true, data: { workspace: updated } });
  });

  // POST /api/v1/organization/invitations/:id/resend — Rotate token & extend expiry by 7 days (Owner/Admin only)
  router.post("/invitations/:id/resend", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const found = await PurePostgresExtendedStore.getInvitationById(req.params.id);
    if (!found || found.invitation.status !== "pending") {
      return res.status(404).json({ success: false, error: "Pending invitation not found." });
    }
    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(found.invitation.workspace_id, user.id);
    if (!isUserAdmin(user) && !membership?.isAdmin) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only organization Owners or Admins can resend invitations.",
      });
    }

    const rotated = await PurePostgresExtendedStore.resendInvitation(
      found.invitation.workspace_id,
      req.params.id,
      user.id
    );
    if (!rotated) {
      return res.status(404).json({ success: false, error: "Pending invitation not found." });
    }

    const appBaseUrl = getPublicAppBaseUrl(req);
    const inviteUrl = `${appBaseUrl}/accept-invite?invite_id=${encodeURIComponent(rotated.id)}&email=${encodeURIComponent(rotated.email)}`;

    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "INVITATION_RESENT",
      resource_type: "org_invitation",
      resource_id: rotated.id,
      metadata: {
        workspaceId: rotated.workspace_id,
        email: rotated.email,
        role: rotated.role,
        previousInviteId: req.params.id,
      },
    });

    return res.json({
      success: true,
      data: {
        invitation: { ...rotated, role_label: formatRoleLabel(rotated.role), invite_url: inviteUrl },
        inviteUrl,
      },
    });
  });

  // POST /api/v1/organization/transfer-ownership — Transfer organization ownership to an active member (Owner only)
  router.post("/transfer-ownership", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const workspaceId =
      (typeof req.body?.workspace_id === "string" && req.body.workspace_id.trim()) ||
      (typeof req.body?.workspaceId === "string" && req.body.workspaceId.trim()) ||
      (typeof req.headers["x-workspace-id"] === "string" && req.headers["x-workspace-id"].trim()) ||
      "";
    const targetMemberId = typeof req.body?.target_member_id === "string" ? req.body.target_member_id.trim() : "";
    if (!workspaceId || !targetMemberId) {
      return res.status(400).json({ success: false, error: "workspace_id and target_member_id are required." });
    }

    const ws = await PurePostgresExtendedStore.getWorkspaceById(workspaceId);
    if (!ws) return res.status(404).json({ success: false, error: "Organization not found." });
    if (ws.owner_id !== user.id) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only the current organization owner can transfer ownership.",
      });
    }

    try {
      const result = await PurePostgresExtendedStore.transferWorkspaceOwnership(workspaceId, user.id, targetMemberId);
      if (!result) return res.status(404).json({ success: false, error: "Organization not found." });

      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email,
        action: "OWNERSHIP_TRANSFERRED",
        resource_type: "workspace",
        resource_id: workspaceId,
        metadata: {
          workspaceId,
          newOwnerUserId: result.newOwner.user_id,
          newOwnerEmail: result.newOwner.email,
        },
      });
      return res.json({ success: true, data: result });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || "Ownership transfer failed." });
    }
  });

  // DELETE /api/v1/organization/workspaces/:id — Permanently delete a Team Organization (Owner only, Personal protected)
  router.delete("/workspaces/:id", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

    const ws = await PurePostgresExtendedStore.getWorkspaceById(req.params.id);
    if (!ws) return res.status(404).json({ success: false, error: "Organization not found." });
    if (ws.owner_id !== user.id) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Only the organization owner can delete this organization.",
      });
    }

    try {
      const deleted = await PurePostgresExtendedStore.deleteWorkspace(ws.id, user.id);
      if (!deleted) return res.status(404).json({ success: false, error: "Organization not found." });

      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email,
        action: "ORGANIZATION_DELETED",
        resource_type: "workspace",
        resource_id: ws.id,
        metadata: { workspaceId: ws.id, name: ws.name },
      });
      return res.json({ success: true, data: { deleted: true, id: ws.id } });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || "Could not delete organization." });
    }
  });

  return router;
}
