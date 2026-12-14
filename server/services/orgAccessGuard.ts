import express from "express";
import { PurePostgresExtendedStore, type PureOrgWorkspace } from "./purePostgresExtendedStore";
import { isUserAdmin } from "../utils/rbac";

export interface ResolvedWorkspaceContext {
  allowed: boolean;
  status: number;
  error?: string;
  workspaceId: string | null;
  workspace: PureOrgWorkspace | null;
  isPersonalScope: boolean;
  role: "owner" | "admin" | "analyst" | "viewer";
  isOwner: boolean;
  isAdmin: boolean;
  canWrite: boolean;
}

/**
 * Extracts requested organization/workspace ID from header, query string, or body.
 * Ignores sentinel values like "all", "default", "undefined", or "null".
 */
export function extractRequestedWorkspaceId(req: express.Request): string | null {
  const candidates = [
    req.headers["x-workspace-id"],
    req.query?.workspace_id,
    req.query?.workspaceId,
    (req.body as any)?.workspace_id,
    (req.body as any)?.workspaceId,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "all" || trimmed === "default" || trimmed === "undefined" || trimmed === "null") {
      continue;
    }
    return trimmed.slice(0, 128);
  }
  return null;
}

/**
 * Strictly validates active membership and RBAC permissions for a requested organization/workspace
 * in Pure-Postgres mode. Prevents cross-tenant access (403) and enforces Viewer read-only boundaries.
 */
export async function resolvePureWorkspaceAccess(
  user: any,
  requestedWorkspaceId: string | null,
  options?: { requireWrite?: boolean; requireAdmin?: boolean }
): Promise<ResolvedWorkspaceContext> {
  if (!user?.id) {
    return {
      allowed: false,
      status: 401,
      error: "Unauthorized",
      workspaceId: null,
      workspace: null,
      isPersonalScope: true,
      role: "viewer",
      isOwner: false,
      isAdmin: false,
      canWrite: false,
    };
  }

  if (!requestedWorkspaceId) {
    return {
      allowed: true,
      status: 200,
      workspaceId: null,
      workspace: null,
      isPersonalScope: true,
      role: "owner",
      isOwner: true,
      isAdmin: true,
      canWrite: true,
    };
  }

  const membership = await PurePostgresExtendedStore.getWorkspaceMembership(requestedWorkspaceId, user.id);
  if (!membership) {
    if (isUserAdmin(user)) {
      const ws = await PurePostgresExtendedStore.getWorkspaceById(requestedWorkspaceId);
      if (ws) {
        return {
          allowed: true,
          status: 200,
          workspaceId: ws.id,
          workspace: ws,
          isPersonalScope: ws.is_personal,
          role: "admin",
          isOwner: ws.owner_id === user.id,
          isAdmin: true,
          canWrite: true,
        };
      }
    }
    return {
      allowed: false,
      status: 403,
      error: "Forbidden: You are not an active member of this organization.",
      workspaceId: requestedWorkspaceId,
      workspace: null,
      isPersonalScope: false,
      role: "viewer",
      isOwner: false,
      isAdmin: false,
      canWrite: false,
    };
  }

  if (options?.requireAdmin && !membership.isAdmin) {
    return {
      allowed: false,
      status: 403,
      error: "Forbidden: Only organization Owners or Admins can perform this action.",
      workspaceId: membership.workspace.id,
      workspace: membership.workspace,
      isPersonalScope: membership.workspace.is_personal,
      role: membership.role,
      isOwner: membership.isOwner,
      isAdmin: membership.isAdmin,
      canWrite: membership.canWrite,
    };
  }

  if (options?.requireWrite && !membership.canWrite) {
    return {
      allowed: false,
      status: 403,
      error: "Forbidden: Viewers have read-only access in this organization.",
      workspaceId: membership.workspace.id,
      workspace: membership.workspace,
      isPersonalScope: membership.workspace.is_personal,
      role: membership.role,
      isOwner: membership.isOwner,
      isAdmin: membership.isAdmin,
      canWrite: membership.canWrite,
    };
  }

  return {
    allowed: true,
    status: 200,
    workspaceId: membership.workspace.id,
    workspace: membership.workspace,
    isPersonalScope: membership.workspace.is_personal,
    role: membership.role,
    isOwner: membership.isOwner,
    isAdmin: membership.isAdmin,
    canWrite: membership.canWrite,
  };
}

/**
 * Verifies whether a user can read or mutate a specific asset (dataset, project, or report)
 * owned by `asset.user_id` and optionally attached to `asset.workspace_id`.
 */
export async function verifyPureAssetAccess(
  user: any,
  asset: { user_id: string; workspace_id?: string | null },
  options?: { requireWrite?: boolean; notMemberStatus?: 403 | 404 }
): Promise<{ allowed: boolean; status: number; error?: string }> {
  if (!user?.id) return { allowed: false, status: 401, error: "Unauthorized" };
  const deniedStatus = options?.notMemberStatus ?? 403;
  const deniedMessage =
    deniedStatus === 404
      ? "Resource not found."
      : "Forbidden: You do not have access to this resource.";

  // Asset in a shared organization workspace: enforce org RBAC strictly
  if (asset.workspace_id) {
    const membership = await PurePostgresExtendedStore.getWorkspaceMembership(asset.workspace_id, user.id);
    if (membership) {
      if (options?.requireWrite && !membership.canWrite) {
        return {
          allowed: false,
          status: 403,
          error: "Forbidden: Viewers have read-only access in this organization.",
        };
      }
      return { allowed: true, status: 200 };
    }
    if (isUserAdmin(user)) {
      return { allowed: true, status: 200 };
    }
    // Only allow creator fallback if the workspace was deleted or is their personal workspace
    const ws = await PurePostgresExtendedStore.getWorkspaceById(asset.workspace_id);
    if ((!ws || ws.is_personal) && asset.user_id === user.id) {
      return { allowed: true, status: 200 };
    }
    return { allowed: false, status: deniedStatus, error: deniedMessage };
  }

  // Personal asset (no workspace_id)
  if (asset.user_id === user.id || isUserAdmin(user)) {
    return { allowed: true, status: 200 };
  }
  return { allowed: false, status: deniedStatus, error: deniedMessage };
}
