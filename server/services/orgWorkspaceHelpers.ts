import express from "express";
import {
  createConfiguredSupabaseClient,
  createScopedSupabaseClient,
  isStrictPostgresOnly,
} from "../utils/supabaseClientFactory";
import { logger } from "../utils/logger";

export const orgBaseSupabaseClient = createConfiguredSupabaseClient();

export const orgSuccessResponse = (data: any, meta?: any) => {
  if (meta && meta.error) {
    return { success: false, data, meta, error: meta.error };
  }
  return { success: true, data, meta: meta || null, error: null };
};

export const getAdminSupabaseClient = () =>
  createConfiguredSupabaseClient({ preferServiceRole: true });

export const getUserSupabaseClient = (req: express.Request) => {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    return createScopedSupabaseClient(undefined, undefined, {
      global: {
        headers: {
          Authorization: authHeader
        }
      }
    });
  }
  return orgBaseSupabaseClient;
};

// Helper to determine trusted public base URL (ignores arbitrary untrusted Origin/Referer headers)
export function getPublicAppBaseUrl(req: express.Request): string {
  const envUrl = process.env.PUBLIC_APP_URL || process.env.APP_URL || process.env.VITE_APP_URL;
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    try {
      const parsedEnv = new URL(envUrl);
      if (parsedEnv.hostname.startsWith("ais-dev-")) {
        parsedEnv.hostname = parsedEnv.hostname.replace("ais-dev-", "ais-pre-");
      }
      return parsedEnv.origin;
    } catch (err) {
      logger.warn({ err: (err as Error)?.message || String(err), envUrl }, "org_helpers_invalid_env_url");
    }
  }

  const rawFwdHost =
    typeof req.headers["x-forwarded-host"] === "string"
      ? req.headers["x-forwarded-host"].split(",")[0].trim()
      : "";
  const rawHost = rawFwdHost || (req.get("host") || "localhost:3000").trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : "localhost:3000";
  const rawProto =
    typeof req.headers["x-forwarded-proto"] === "string"
      ? req.headers["x-forwarded-proto"].split(",")[0].trim().toLowerCase()
      : req.protocol;
  const safeProto = rawProto === "https" ? "https" : "http";
  let origin = `${safeProto}://${safeHost}`;

  try {
    const parsed = new URL(origin);
    if (parsed.hostname.startsWith("ais-dev-")) {
      parsed.hostname = parsed.hostname.replace("ais-dev-", "ais-pre-");
      origin = parsed.origin;
    }
  } catch (err) {
    logger.warn({ err: (err as Error)?.message || String(err), origin }, "org_helpers_invalid_request_origin");
  }

  return origin;
}

export async function resolveUserWorkspace(
  user: any,
  requestedWorkspaceId?: string,
  client?: any
): Promise<{ workspace: any; isOwner: boolean; isAuthorized: boolean }> {
  const dbClient = client || getAdminSupabaseClient();
  const adminClient = getAdminSupabaseClient();
  let workspace: any = null;

  if (
    requestedWorkspaceId &&
    requestedWorkspaceId !== "all" &&
    requestedWorkspaceId !== "undefined" &&
    requestedWorkspaceId !== "default"
  ) {
    const { data: ws } = await adminClient
      .from("workspaces")
      .select("*")
      .eq("id", requestedWorkspaceId)
      .maybeSingle();

    if (ws) {
      if (ws.owner_id === user.id) {
        return { workspace: ws, isOwner: true, isAuthorized: true };
      }
      const { data: isMember } = await adminClient
        .from("workspace_members")
        .select("role, status")
        .eq("workspace_id", requestedWorkspaceId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (isMember && isMember.status !== "inactive") {
        const role = isMember.role?.toLowerCase();
        const auth =
          role === "owner" ||
          role === "admin" ||
          role === "manager" ||
          role === "analyst" ||
          role === "member";
        return { workspace: ws, isOwner: false, isAuthorized: auth };
      }
    }
  }

  const metaWsId = user.user_metadata?.workspace_id;
  if (metaWsId && metaWsId !== "all" && metaWsId !== "undefined" && metaWsId !== "default") {
    const { data: metaWs } = await adminClient
      .from("workspaces")
      .select("*")
      .eq("id", metaWsId)
      .maybeSingle();

    if (metaWs) {
      if (metaWs.owner_id === user.id) {
        return { workspace: metaWs, isOwner: true, isAuthorized: true };
      }
      const { data: isMember } = await adminClient
        .from("workspace_members")
        .select("role, status")
        .eq("workspace_id", metaWsId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (isMember && isMember.status !== "inactive") {
        const role = isMember.role?.toLowerCase();
        const auth =
          role === "owner" ||
          role === "admin" ||
          role === "manager" ||
          role === "analyst" ||
          role === "member";
        return { workspace: metaWs, isOwner: false, isAuthorized: auth };
      }
    }
  }

  const { data: memberships } = await adminClient
    .from("workspace_members")
    .select("workspace_id, role, status")
    .eq("user_id", user.id)
    .neq("status", "inactive");

  if (memberships && memberships.length > 0) {
    const wsIds = memberships.map((m: any) => m.workspace_id);
    const { data: memberWsList } = await adminClient
      .from("workspaces")
      .select("*")
      .in("id", wsIds);

    if (memberWsList && memberWsList.length > 0) {
      const orgWs = memberWsList.find((w: any) => !w.is_personal || w.owner_id !== user.id);
      workspace = orgWs || memberWsList[0];
      const mem = memberships.find((m: any) => m.workspace_id === workspace.id);
      const role = mem?.role?.toLowerCase();
      const auth =
        role === "owner" ||
        role === "admin" ||
        role === "manager" ||
        role === "analyst" ||
        role === "member";
      return { workspace, isOwner: workspace.owner_id === user.id, isAuthorized: auth };
    }
  }

  const { data: ownedWsList } = await adminClient
    .from("workspaces")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true });

  if (ownedWsList && ownedWsList.length > 0) {
    return { workspace: ownedWsList[0], isOwner: true, isAuthorized: true };
  }

  const slug = `${user.email?.split("@")[0] || "workspace"}-${Date.now()}`;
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

  let newWs: any = null;
  const { data: createdWs, error: newWsErr } = await dbClient
    .from("workspaces")
    .insert({
      owner_id: user.id,
      name: `${user.email?.split("@")[0] || "My"}'s Workspace`,
      slug,
      is_personal: true,
      metadata: initialMetadata
    })
    .select()
    .single();

  if (createdWs) {
    newWs = createdWs;
  } else if (newWsErr && dbClient !== adminClient) {
    const { data: adminCreatedWs } = await adminClient
      .from("workspaces")
      .insert({
        owner_id: user.id,
        name: `${user.email?.split("@")[0] || "My"}'s Workspace`,
        slug,
        is_personal: true,
        metadata: initialMetadata
      })
      .select()
      .single();
    newWs = adminCreatedWs;
  }

  if (!newWs) {
    if (isStrictPostgresOnly()) {
      logger.error({ userId: user.id, requestedWorkspaceId }, "Workspace provisioning failed in STRICT_POSTGRES_ONLY mode");
      throw new Error("Database unavailable: workspace auto-provisioning failed (STRICT_POSTGRES_ONLY=true).");
    }
    logger.warn(
      { userId: user.id, requestedWorkspaceId },
      "Database auto-provisioning skipped or unavailable; using fallback context"
    );
    newWs = {
      id:
        requestedWorkspaceId &&
        requestedWorkspaceId !== "all" &&
        requestedWorkspaceId !== "undefined"
          ? requestedWorkspaceId
          : `ws-${user.id || "default"}`,
      owner_id: user.id,
      name: `${user.email?.split("@")[0] || "Vivexa"}'s Organization`,
      slug,
      is_personal: false,
      created_at: new Date().toISOString(),
      metadata: initialMetadata
    };
  }

  workspace = newWs;
  try {
    await dbClient.from("workspace_members").insert({
      workspace_id: workspace.id,
      user_id: user.id,
      role: "Owner",
      status: "active"
    });
  } catch (err) {
    logger.warn({ err: (err as Error)?.message || String(err) }, "org_helpers_owner_membership_upsert_failed");
  }

  return { workspace, isOwner: true, isAuthorized: true };
}

export async function getWorkspaceSeatUsage(
  adminClient: any,
  workspace: any
): Promise<{
  activeCount: number;
  pendingCount: number;
  totalOccupied: number;
  seatCapacity: number;
  hasCapacity: boolean;
}> {
  const targetWorkspaceId = workspace.id;
  const metadata = workspace.metadata || {};

  const plan = (workspace.plan || metadata.plan || "standard").toLowerCase();
  let defaultCapacity = 5;
  if (plan === "pro" || plan === "growth" || plan === "business") {
    defaultCapacity = 25;
  } else if (plan === "enterprise" || plan === "unlimited") {
    defaultCapacity = 500;
  }

  const seatCapacity = Number(
    workspace.max_members || metadata.max_members || metadata.seat_capacity || defaultCapacity
  );

  const { count: memberCount, error: memberCountErr } = await adminClient
    .from("workspace_members")
    .select("*", { count: "exact", head: true })
    .eq("workspace_id", targetWorkspaceId);

  if (memberCountErr) {
    logger.warn(
      { workspaceId: targetWorkspaceId, err: memberCountErr.message },
      "Error counting workspace members for seat capacity check"
    );
  }

  const activeCount = Math.max(1, memberCount || 1);

  let pendingCount = 0;
  const { count: pendingDbCount, error: pendingDbErr } = await adminClient
    .from("workspace_invitations")
    .select("*", { count: "exact", head: true })
    .eq("workspace_id", targetWorkspaceId)
    .eq("status", "Pending");

  if (!pendingDbErr && typeof pendingDbCount === "number") {
    pendingCount = pendingDbCount;
  } else if (Array.isArray(metadata.invitations)) {
    pendingCount = metadata.invitations.filter((i: any) => i.status === "Pending").length;
  }

  const totalOccupied = activeCount + pendingCount;
  const hasCapacity = totalOccupied < seatCapacity;

  return {
    activeCount,
    pendingCount,
    totalOccupied,
    seatCapacity,
    hasCapacity
  };
}

export async function findInvitationAndWorkspace(
  adminClient: any,
  targetIdOrToken: string
): Promise<{ invite: any; workspace: any } | null> {
  if (!targetIdOrToken) return null;
  const cleanId = String(targetIdOrToken).trim();

  try {
    const { data: dbInvite, error } = await adminClient
      .from("workspace_invitations")
      .select("*")
      .eq("id", cleanId)
      .maybeSingle();

    if (dbInvite && !error) {
      let workspaceData: any = null;
      if (dbInvite.workspace_id) {
        const { data: ws } = await adminClient
          .from("workspaces")
          .select("id, name, owner_id, organization_id, metadata")
          .eq("id", dbInvite.workspace_id)
          .maybeSingle();
        workspaceData = ws;
      }
      return { invite: dbInvite, workspace: workspaceData };
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, "Invitation direct table lookup failed");
  }

  if (cleanId.includes("@")) {
    try {
      const { data: dbEmailInvite } = await adminClient
        .from("workspace_invitations")
        .select("*")
        .eq("email", cleanId.toLowerCase())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dbEmailInvite) {
        let workspaceData: any = null;
        if (dbEmailInvite.workspace_id) {
          const { data: ws } = await adminClient
            .from("workspaces")
            .select("id, name, owner_id, organization_id, metadata")
            .eq("id", dbEmailInvite.workspace_id)
            .maybeSingle();
          workspaceData = ws;
        }
        return { invite: dbEmailInvite, workspace: workspaceData };
      }
    } catch (err) {
      logger.warn({ err: (err as Error)?.message || String(err) }, "org_helpers_email_invite_lookup_failed");
    }
  }

  try {
    const { data: allWorkspaces } = await adminClient
      .from("workspaces")
      .select("id, name, owner_id, organization_id, metadata");

    for (const ws of allWorkspaces || []) {
      const metadata = ws.metadata || {};
      const invitations = Array.isArray(metadata.invitations) ? metadata.invitations : [];
      const found = invitations.find(
        (inv: any) =>
          inv.id === cleanId ||
          inv.id?.trim() === cleanId ||
          inv.token === cleanId ||
          (cleanId.includes("@") && inv.email?.toLowerCase().trim() === cleanId.toLowerCase())
      );
      if (found) {
        return { invite: found, workspace: ws };
      }
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, "Invitation metadata lookup failed");
  }

  return null;
}
