import express from "express";
import { shouldUsePurePostgresMode, PurePostgresStore } from "./purePostgresStore";
import { PurePostgresExtendedStore } from "./purePostgresExtendedStore";
import { isUserAdmin } from "../utils/rbac";

const ALLOWED_ORG_ROLES = new Set(["owner", "admin", "manager", "analyst", "viewer"]);

/**
 * Pure-Postgres / Zero-Supabase Express Router mounted at the front of `organizationRouter`.
 * When `shouldUsePurePostgresMode(user?.id)` is true (plain DATABASE_URL or local/SSO user),
 * handles organization, workspace, member, and invitation routes directly against PostgreSQL
 * with strict ownership and RBAC checks, then falls through to legacy Supabase handlers only
 * for Supabase-UUID users.
 */
export function createOrgPurePostgresRouter(): express.Router {
  const router = express.Router();

  router.use((req, _res, next) => {
    const user = (req as any).user;
    if (!shouldUsePurePostgresMode(user?.id)) {
      return next("router");
    }
    return next();
  });

  // GET /api/v1/organization/data
  router.get("/data", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const defaultWs = await PurePostgresExtendedStore.ensureDefaultWorkspace({
      id: user.id,
      email: user.email,
      full_name: user.full_name || user.user_metadata?.full_name,
    });
    const requestedWsId = typeof req.query.workspaceId === "string" ? req.query.workspaceId.trim() : "";
    const allWs = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    const activeWs = allWs.find((w) => w.id === requestedWsId) || defaultWs;
    const members = await PurePostgresExtendedStore.listWorkspaceMembers(activeWs.id);
    const invitations = await PurePostgresExtendedStore.listWorkspaceInvitations(activeWs.id);
    const auditLogs = await PurePostgresStore.listAuditLogs({ userId: user.id, limit: 50 });

    return res.json({
      success: true,
      data: {
        workspace: activeWs,
        workspaces: allWs,
        members,
        invitations,
        auditLogs,
        currentUserRole: members.find((m) => m.user_id === user.id)?.role || (activeWs.owner_id === user.id ? "owner" : "analyst"),
        persistenceMode: "pure_postgres",
      },
    });
  });

  // GET /api/v1/organization/workspaces
  router.get("/workspaces", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    await PurePostgresExtendedStore.ensureDefaultWorkspace({
      id: user.id,
      email: user.email,
      full_name: user.full_name,
    });
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    return res.json({ success: true, data: { workspaces } });
  });

  // POST /api/v1/organization/workspaces
  router.post("/workspaces", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name) return res.status(400).json({ success: false, error: "Workspace name is required." });

    const ws = await PurePostgresExtendedStore.createWorkspace({
      owner_id: user.id,
      owner_email: user.email || `${user.id}@local.vivexa`,
      owner_name: user.full_name || user.email?.split("@")[0] || "Owner",
      name,
      industry: typeof req.body?.industry === "string" ? req.body.industry.trim() : undefined,
    });
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "WORKSPACE_CREATED",
      resource_type: "workspace",
      resource_id: ws.id,
      metadata: { name: ws.name },
    });
    return res.status(201).json({ success: true, data: { workspace: ws } });
  });

  // POST /api/v1/organization/invite
  router.post("/invite", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: "Valid email is required." });
    }
    const requestedRole = String(req.body?.role || "analyst").toLowerCase();
    const role = ALLOWED_ORG_ROLES.has(requestedRole) && requestedRole !== "owner" ? requestedRole : "analyst";

    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    const activeWs =
      workspaces.find((w) => w.id === req.body?.workspaceId) ||
      (await PurePostgresExtendedStore.ensureDefaultWorkspace({ id: user.id, email: user.email }));

    const members = await PurePostgresExtendedStore.listWorkspaceMembers(activeWs.id);
    const actorMember = members.find((m) => m.user_id === user.id);
    const canManage = isUserAdmin(user) || activeWs.owner_id === user.id || actorMember?.role === "owner" || actorMember?.role === "admin";
    if (!canManage) {
      return res.status(403).json({ success: false, error: "Only workspace owners or admins can invite members." });
    }

    const invitation = await PurePostgresExtendedStore.createInvitation({
      workspace_id: activeWs.id,
      email,
      role,
      department: typeof req.body?.department === "string" ? req.body.department.trim().slice(0, 80) : "Analytics",
      invited_by: user.id,
    });
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "MEMBER_INVITED",
      resource_type: "org_invitation",
      resource_id: invitation.id,
      metadata: { email, role, workspaceId: activeWs.id },
    });
    return res.status(201).json({ success: true, data: { invitation } });
  });

  // GET /api/v1/organization/invitations/incoming
  router.get("/invitations/incoming", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id || !user?.email) return res.status(401).json({ success: false, error: "Unauthorized" });
    const invitations = await PurePostgresExtendedStore.listIncomingInvitations(user.email);
    return res.json({ success: true, data: { invitations } });
  });

  // POST /api/v1/organization/invitations/:id/accept
  router.post("/invitations/:id/accept", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id || !user?.email) return res.status(401).json({ success: false, error: "Unauthorized" });
    const member = await PurePostgresExtendedStore.acceptInvitation(req.params.id, {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
    });
    if (!member) {
      return res.status(404).json({ success: false, error: "Invitation not found, expired, or addressed to another email." });
    }
    return res.json({ success: true, data: { member } });
  });

  // DELETE /api/v1/organization/invitations/:id
  router.delete("/invitations/:id", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    for (const ws of workspaces) {
      const revoked = await PurePostgresExtendedStore.revokeInvitation(ws.id, req.params.id);
      if (revoked) return res.json({ success: true, data: { revoked: true } });
    }
    return res.status(404).json({ success: false, error: "Invitation not found." });
  });

  // PATCH /api/v1/organization/members/:id/role
  router.patch("/members/:id/role", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const nextRole = String(req.body?.role || "").toLowerCase();
    if (!ALLOWED_ORG_ROLES.has(nextRole) || nextRole === "owner") {
      return res.status(400).json({ success: false, error: "Invalid member role." });
    }
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    for (const ws of workspaces) {
      if (ws.owner_id !== user.id && !isUserAdmin(user)) continue;
      const updated = await PurePostgresExtendedStore.updateMemberRole(ws.id, req.params.id, nextRole);
      if (updated) return res.json({ success: true, data: { member: updated } });
    }
    return res.status(404).json({ success: false, error: "Member not found or insufficient permissions." });
  });

  // DELETE /api/v1/organization/members/:id
  router.delete("/members/:id", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    for (const ws of workspaces) {
      if (ws.owner_id !== user.id && !isUserAdmin(user)) continue;
      const removed = await PurePostgresExtendedStore.removeMember(ws.id, req.params.id);
      if (removed) return res.json({ success: true, data: { removed: true } });
    }
    return res.status(404).json({ success: false, error: "Member not found or insufficient permissions." });
  });

  // PATCH /api/v1/organization/settings
  router.patch("/settings", async (req, res) => {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
    const workspaces = await PurePostgresExtendedStore.listUserWorkspaces(user.id);
    const activeWs = workspaces.find((w) => w.id === req.body?.workspaceId) || workspaces[0];
    if (!activeWs) return res.status(404).json({ success: false, error: "Workspace not found." });
    if (activeWs.owner_id !== user.id && !isUserAdmin(user)) {
      return res.status(403).json({ success: false, error: "Only workspace owners or admins can update settings." });
    }
    const updated = await PurePostgresExtendedStore.updateWorkspaceSettings(activeWs.id, {
      name: typeof req.body?.name === "string" ? req.body.name : undefined,
      industry: typeof req.body?.industry === "string" ? req.body.industry : undefined,
      metadata: req.body?.metadata && typeof req.body.metadata === "object" ? req.body.metadata : undefined,
    });
    return res.json({ success: true, data: { workspace: updated } });
  });

  return router;
}
