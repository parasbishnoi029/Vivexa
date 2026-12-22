import express from "express";
import { verifyLocalSessionToken } from "./routes/localAuth";
import { createOrgPurePostgresRouter } from "./services/orgPurePostgresHandlers";
import {
  findInvitationAndWorkspace,
  getAdminSupabaseClient,
  getPublicAppBaseUrl,
  getUserSupabaseClient,
  orgBaseSupabaseClient,
  orgSuccessResponse,
  resolveUserWorkspace
} from "./services/orgWorkspaceHelpers";
import { createOrgInvitationsRouter } from "./routes/orgInvitationsRouter";
import { createOrgMembersAndSettingsRouter } from "./routes/orgMembersAndSettingsRouter";
import { logger } from "./utils/logger";

export { getPublicAppBaseUrl, findInvitationAndWorkspace };

export const organizationRouter = express.Router();

// Router-level authentication middleware (strictly verifies local HMAC sessions or Supabase JWTs)
organizationRouter.use(async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (
    req.path.startsWith("/invitations/validate") ||
    req.path.startsWith("/invitations/public-info") ||
    req.path.includes("/invitations/validate") ||
    req.path.includes("/invitations/public-info")
  ) {
    return next();
  }

  if ((req as any).user) {
    return next();
  }

  const authHeader = req.headers.authorization;
  const apiKeyHeader = req.headers["x-api-key"] as string;
  let token: string | null = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1]?.trim() || null;
  } else if (apiKeyHeader) {
    token = apiKeyHeader.trim();
  }

  if (!token || token === "null" || token === "undefined") {
    return res
      .status(401)
      .json({ success: false, data: null, error: "Unauthorized: Valid session token required." });
  }

  if (token.startsWith("vx_sess_")) {
    const localUser = verifyLocalSessionToken(token);
    if (localUser) {
      (req as any).user = localUser;
      return next();
    }
    return res
      .status(401)
      .json({ success: false, data: null, error: "Unauthorized: Session expired or invalid." });
  }

  try {
    const {
      data: { user },
      error
    } = await orgBaseSupabaseClient.auth.getUser(token);
    if (!error && user) {
      (req as any).user = user;
      return next();
    }
  } catch (err) {
    logger.warn({ err }, "OrganizationRouter auth verification warning");
  }

  return res
    .status(401)
    .json({ success: false, data: null, error: "Unauthorized: Invalid or expired credentials." });
});

// Pure-Postgres / Zero-Supabase organization handlers (activates for plain DATABASE_URL or local/SSO sessions)
organizationRouter.use(createOrgPurePostgresRouter());

// 1. GET /api/v1/organization/data - Load real workspace, members, and pending invitations
organizationRouter.get("/data", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

    const requestedWorkspaceId = req.query.workspace_id as string;
    const userClient = getUserSupabaseClient(req);
    const adminClient = getAdminSupabaseClient();

    let { workspace } = await resolveUserWorkspace(user, requestedWorkspaceId, userClient);
    if (!workspace) {
      return res
        .status(500)
        .json(orgSuccessResponse(null, { error: "Failed to find or create workspace" }));
    }

    if (!workspace.metadata) {
      const initialMetadata = {
        whitelisted_domains: [],
        sso_enabled: false,
        invitations: [],
        dept_distribution: [
          { name: "Organisational Development & Renewal", value: 30, color: "#6366f1" },
          { name: "Engineering & Architecture", value: 25, color: "#3b82f6" },
          { name: "Product & Strategy", value: 15, color: "#10b981" },
          { name: "Data & Analytics", value: 15, color: "#8b5cf6" },
          { name: "Executive & Leadership", value: 15, color: "#f59e0b" }
        ]
      };
      try {
        const { data: updatedWs } = await userClient
          .from("workspaces")
          .update({ metadata: initialMetadata })
          .eq("id", workspace.id)
          .select()
          .single();
        if (updatedWs) workspace = updatedWs;
      } catch (_) {
        workspace.metadata = initialMetadata;
      }
    }

    const { data: rawMembersList } = await adminClient
      .from("workspace_members")
      .select("*")
      .eq("workspace_id", workspace.id);

    const rawMembers: any[] = rawMembersList ? [...rawMembersList] : [];
    const memberUserIds = rawMembers.map((m) => m.user_id).concat(workspace.owner_id);

    const [{ data: profiles }, { data: settingsList }, { data: usersList }] = await Promise.all([
      adminClient.from("profiles").select("*").in("user_id", memberUserIds),
      adminClient.from("settings").select("user_id, preferences").in("user_id", memberUserIds),
      adminClient.from("users").select("id, email").in("id", memberUserIds)
    ]);

    let authUsers: any[] = [];
    try {
      const { data: authList } = await adminClient.auth.admin.listUsers();
      if (authList?.users) authUsers = authList.users;
    } catch (err: any) {
      logger.warn({ err: err?.message || err }, "org_auth_list_users_failed");
    }

    // Auto-heal accepted invitations into workspace_members if missing
    try {
      const { data: acceptedInvites } = await adminClient
        .from("workspace_invitations")
        .select("*")
        .eq("workspace_id", workspace.id)
        .eq("status", "Accepted");

      for (const inv of acceptedInvites || []) {
        if (!inv.email) continue;
        const matchingAuthUser = authUsers.find(
          (au: any) => au.email?.toLowerCase() === inv.email.toLowerCase()
        );
        if (matchingAuthUser && !rawMembers.some((m) => m.user_id === matchingAuthUser.id)) {
          const { data: insertedMem } = await adminClient
            .from("workspace_members")
            .insert({
              workspace_id: workspace.id,
              user_id: matchingAuthUser.id,
              role: inv.role || "Analyst",
              status: "active"
            })
            .select()
            .single();
          if (insertedMem) {
            rawMembers.push(insertedMem);
            if (!memberUserIds.includes(matchingAuthUser.id)) {
              memberUserIds.push(matchingAuthUser.id);
            }
          }
        }
      }
    } catch (err: any) {
      logger.warn({ err: err?.message || err, workspaceId: workspace.id }, "org_auto_heal_invitations_failed");
    }

    const profileMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));
    const settingsMap = new Map((settingsList || []).map((s: any) => [s.user_id, s.preferences || {}]));
    const userMap = new Map((usersList || []).map((u: any) => [u.id, u]));
    const authUserMap = new Map(authUsers.map((u: any) => [u.id, u]));

    for (const uid of memberUserIds) {
      if (uid && !userMap.has(uid) && !authUserMap.has(uid)) {
        try {
          const { data: singleAuth } = await adminClient.auth.admin.getUserById(uid);
          if (singleAuth?.user) authUserMap.set(uid, singleAuth.user);
        } catch (err: any) {
          logger.warn({ err: err?.message || err, userId: uid }, "org_auth_get_user_by_id_failed");
        }
      }
    }

    const ownerUser = userMap.get(workspace.owner_id) || authUserMap.get(workspace.owner_id);
    const ownerProfile = profileMap.get(workspace.owner_id);
    const ownerSettings = (settingsMap.get(workspace.owner_id) || {}) as any;
    const ownerMeta = ownerUser?.user_metadata || {};

    const ownerFullName =
      ownerProfile?.full_name ||
      ownerMeta?.full_name ||
      (ownerMeta?.first_name ? `${ownerMeta.first_name} ${ownerMeta.last_name || ""}`.trim() : null) ||
      ownerUser?.email?.split("@")[0] ||
      user.email?.split("@")[0] ||
      "Workspace Owner";

    const members = [
      {
        id: `owner-${workspace.owner_id}`,
        user_id: workspace.owner_id,
        email: ownerUser?.email || user.email,
        full_name: ownerFullName,
        avatar_url: ownerProfile?.avatar_url || ownerMeta?.avatar_url,
        role: "Owner",
        department:
          ownerSettings.department ||
          ownerProfile?.department ||
          ownerMeta?.department ||
          "Organisational Development & Renewal",
        company: ownerProfile?.company || ownerMeta?.company || workspace.name,
        status: "active",
        created_at: workspace.created_at,
        is_owner: true
      }
    ];

    for (const m of rawMembers) {
      if (m.user_id === workspace.owner_id) continue;
      let u = userMap.get(m.user_id) || authUserMap.get(m.user_id);
      if (!u) {
        try {
          const { data: singleAuth } = await adminClient.auth.admin.getUserById(m.user_id);
          if (singleAuth?.user) {
            u = singleAuth.user;
            authUserMap.set(m.user_id, u);
          }
        } catch (err: any) {
          logger.warn({ err: err?.message || err, userId: m.user_id }, "org_member_auth_lookup_failed");
        }
      }
      const p = profileMap.get(m.user_id);
      const s = (settingsMap.get(m.user_id) || {}) as any;
      const uMeta = u?.user_metadata || {};

      const memberEmail = u?.email || m.email || "team.member@domain.com";
      const memberName =
        p?.full_name ||
        uMeta?.full_name ||
        (uMeta?.first_name ? `${uMeta.first_name} ${uMeta.last_name || ""}`.trim() : null) ||
        memberEmail.split("@")[0];

      members.push({
        id: m.id,
        user_id: m.user_id,
        email: memberEmail,
        full_name: memberName || "Team Member",
        avatar_url: p?.avatar_url || uMeta?.avatar_url,
        role: m.role || p?.role || uMeta?.role || "Analyst",
        department: m.department || s.department || p?.department || uMeta?.department || "Engineering & Architecture",
        company: p?.company || uMeta?.company || workspace.name,
        status: m.status || "active",
        created_at: m.created_at,
        is_owner: false
      });
    }

    const wsMetadata = workspace.metadata || {};
    const metaInvitations: any[] = (wsMetadata.invitations || []).filter(
      (inv: any) => inv.status === "Pending"
    );

    let { data: effectiveDbInvitations } = await userClient
      .from("workspace_invitations")
      .select("*")
      .eq("workspace_id", workspace.id)
      .eq("status", "Pending");

    if (!effectiveDbInvitations || effectiveDbInvitations.length === 0) {
      const { data: adminDbInvitations } = await adminClient
        .from("workspace_invitations")
        .select("*")
        .eq("workspace_id", workspace.id)
        .eq("status", "Pending");
      if (adminDbInvitations?.length) effectiveDbInvitations = adminDbInvitations;
    }

    const invitationMap = new Map<string, any>();
    (effectiveDbInvitations || []).forEach((inv: any) => {
      invitationMap.set(inv.id, {
        id: inv.id,
        workspace_id: inv.workspace_id,
        email: inv.email,
        role: inv.role || "Analyst",
        department: inv.department || "Organisational Development & Renewal",
        status: inv.status || "Pending",
        created_at: inv.created_at,
        expires_at: inv.expires_at,
        invited_by: inv.invited_by
      });
    });

    metaInvitations.forEach((inv: any) => {
      if (!invitationMap.has(inv.id)) invitationMap.set(inv.id, inv);
    });

    let activity: any[] = [];
    try {
      const { data: dbActivity } = await adminClient
        .from("audit_logs")
        .select("*")
        .or(`workspace_id.eq.${workspace.id},user_id.eq.${user.id}`)
        .order("created_at", { ascending: false })
        .limit(25);
      if (dbActivity?.length) activity = dbActivity;
    } catch (err: any) {
      logger.warn({ err: err?.message || err, workspaceId: workspace.id }, "org_audit_activity_query_failed");
    }

    return res.json(
      orgSuccessResponse({
        workspace,
        members,
        invitations: Array.from(invitationMap.values()),
        activity
      })
    );
  } catch (err: any) {
    logger.error({ err }, "Organization data route error");
    return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
  }
});

// 2. GET /api/v1/organization/workspaces - Fetch all workspaces user owns or is a member of
organizationRouter.get("/workspaces", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

    const adminClient = getAdminSupabaseClient();
    const [{ data: ownedWorkspaces }, { data: memberships }] = await Promise.all([
      adminClient.from("workspaces").select("*").eq("owner_id", user.id),
      adminClient.from("workspace_members").select("workspace_id, role").eq("user_id", user.id)
    ]);

    let joinedWorkspaces: any[] = [];
    if (memberships && memberships.length > 0) {
      const wsIds = memberships.map((m: any) => m.workspace_id);
      const { data: wsList } = await adminClient.from("workspaces").select("*").in("id", wsIds);
      if (wsList) {
        const roleMap = new Map(memberships.map((m: any) => [m.workspace_id, m.role]));
        joinedWorkspaces = wsList.map((ws: any) => ({
          ...ws,
          user_role: roleMap.get(ws.id) || "Member"
        }));
      }
    }

    const allWorkspacesMap = new Map<string, any>();
    (ownedWorkspaces || []).forEach((ws: any) => {
      allWorkspacesMap.set(ws.id, { ...ws, user_role: "Owner", is_owner: true });
    });
    joinedWorkspaces.forEach((ws: any) => {
      if (!allWorkspacesMap.has(ws.id)) {
        allWorkspacesMap.set(ws.id, { ...ws, user_role: ws.user_role, is_owner: ws.owner_id === user.id });
      }
    });

    let workspaces = Array.from(allWorkspacesMap.values());
    if (workspaces.length === 0) {
      workspaces = [
        {
          id: `ws-${user.id || "enterprise-core"}`,
          name: `${user.email?.split("@")[0] || "Vivexa"}'s Workspace`,
          slug: "enterprise-core",
          owner_id: user.id,
          user_role: "Owner",
          is_owner: true,
          created_at: new Date().toISOString()
        }
      ];
    }

    return res.json(orgSuccessResponse(workspaces));
  } catch (err: any) {
    return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
  }
});

// 3. POST /api/v1/organization/workspaces - Create new workspace
organizationRouter.post("/workspaces", async (req: express.Request, res: express.Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

    const { name } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json(orgSuccessResponse(null, { error: "Workspace name is required" }));
    }

    const adminClient = getAdminSupabaseClient();
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;

    const { data: newWs, error: wsErr } = await adminClient
      .from("workspaces")
      .insert({
        owner_id: user.id,
        name: name.trim(),
        slug,
        is_personal: false,
        metadata: {
          whitelisted_domains: [],
          sso_enabled: false,
          dept_distribution: [
            { name: "Organisational Development & Renewal", value: 30, color: "#6366f1" },
            { name: "Engineering & Architecture", value: 25, color: "#3b82f6" },
            { name: "Product & Strategy", value: 15, color: "#10b981" },
            { name: "Data & Analytics", value: 15, color: "#8b5cf6" },
            { name: "Executive & Leadership", value: 15, color: "#f59e0b" }
          ]
        }
      })
      .select()
      .single();

    if (wsErr) return res.status(500).json(orgSuccessResponse(null, { error: wsErr.message }));

    await adminClient.from("workspace_members").insert({
      workspace_id: newWs.id,
      user_id: user.id,
      role: "Owner",
      status: "active"
    });

    await adminClient.from("audit_logs").insert({
      user_id: user.id,
      action: "WORKSPACE_CREATED",
      resource_type: "WORKSPACE",
      resource_id: newWs.id,
      payload: { name: name.trim() }
    });

    return res.status(201).json(orgSuccessResponse(newWs));
  } catch (err: any) {
    return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
  }
});

// Mount extracted domain sub-routers
organizationRouter.use(createOrgInvitationsRouter());
organizationRouter.use(createOrgMembersAndSettingsRouter());
