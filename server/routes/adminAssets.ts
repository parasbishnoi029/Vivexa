import express from "express";
import { AdminUserService } from "../services/AdminUserService";
import { isUserAdmin } from "../utils/rbac";
import { pgQuery, isPostgresConfigured } from "../db/postgresPool";
import { logger } from "../utils/logger";

export const adminAssetsRouter = express.Router();

function extractBearerToken(req: express.Request): string | undefined {
  const auth = req.headers.authorization;
  return auth && auth.startsWith("Bearer ") ? auth.slice(7).trim() : undefined;
}

async function safePgAdminSelect(sql: string): Promise<any[]> {
  if (!isPostgresConfigured()) return [];
  try {
    const res = await pgQuery(sql);
    return Array.isArray(res?.rows) ? res!.rows : [];
  } catch {
    return [];
  }
}

const supabase = new Proxy({} as ReturnType<typeof AdminUserService.getAdminClient>, {
  get(_target, prop) {
    const client = AdminUserService.getAdminClient() as any;
    const value = client[prop];
    return typeof value === "function" ? value.bind(client) : value;
  },
});

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

// GET /api/v1/admin/projects - Global Admin Projects Directory (PostgreSQL + Supabase)
adminAssetsRouter.get("/projects", async (req: express.Request, res: express.Response) => {
  try {
    const callerToken = extractBearerToken(req);
    const scoped = AdminUserService.getUserScopedClient(callerToken);
    const [sbRes, scRes, pgRows] = await Promise.all([
      Promise.resolve(supabase.from("projects").select("*").order("created_at", { ascending: false }))
        .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
        .catch(() => []),
      scoped
        ? Promise.resolve(scoped.from("projects").select("*").order("created_at", { ascending: false }))
            .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
            .catch(() => [])
        : Promise.resolve([]),
      safePgAdminSelect("SELECT * FROM public.projects ORDER BY created_at DESC LIMIT 1000"),
    ]);
    const byId = new Map<string, any>();
    for (const row of [...pgRows, ...scRes, ...sbRes]) {
      if (row?.id) byId.set(row.id, { ...(byId.get(row.id) || {}), ...row });
    }
    return res.json(successResponse(Array.from(byId.values())));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// GET /api/v1/admin/datasets - Global Admin Datasets Directory (PostgreSQL + Supabase)
adminAssetsRouter.get("/datasets", async (req: express.Request, res: express.Response) => {
  try {
    const callerToken = extractBearerToken(req);
    const scoped = AdminUserService.getUserScopedClient(callerToken);
    const [sbRes, scRes, pgRows] = await Promise.all([
      Promise.resolve(supabase.from("datasets").select("*").order("created_at", { ascending: false }))
        .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
        .catch(() => []),
      scoped
        ? Promise.resolve(scoped.from("datasets").select("*").order("created_at", { ascending: false }))
            .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
            .catch(() => [])
        : Promise.resolve([]),
      safePgAdminSelect("SELECT * FROM public.datasets ORDER BY created_at DESC LIMIT 1000"),
    ]);
    const byId = new Map<string, any>();
    for (const row of [...pgRows, ...scRes, ...sbRes]) {
      if (row?.id) byId.set(row.id, { ...(byId.get(row.id) || {}), ...row });
    }
    return res.json(successResponse(Array.from(byId.values())));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// GET /api/v1/admin/stats - Global Enterprise Command Center Statistics
adminAssetsRouter.get("/stats", async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser || !isUserAdmin(adminUser)) {
      return res
        .status(403)
        .json(successResponse(null, { error: "Forbidden: Requires Super Administrator privileges." }));
    }

    const callerToken = extractBearerToken(req);
    const safeQuery = async (queryPromise: any) => {
      try {
        const result = await queryPromise;
        return {
          data: result.data || null,
          count: result.count !== undefined ? result.count : null,
          error: result.error || null,
        };
      } catch (err) {
        return { data: null, count: null, error: err };
      }
    };

    const [
      allUsers,
      totalUsersRes,
      activeUsersRes,
      workspaceInvitationsRes,
      organizationsRes,
      workspacesRes,
      projectsRes,
      datasetsRes,
      datasetsSizeRes,
      aiConversationsRes,
      apiKeysRes,
      reportsRes,
      pgProjects,
      pgDatasets,
      pgWorkspaces,
      pgOrgs,
      pgReports,
    ] = await Promise.all([
      AdminUserService.loadAllUsers(adminUser, callerToken),
      safeQuery(supabase.from("profiles").select("*", { count: "exact", head: true })),
      safeQuery(supabase.from("profiles").select("status, updated_at, role")),
      safeQuery(supabase.from("workspace_invitations").select("id, status")),
      safeQuery(supabase.from("organizations").select("id")),
      safeQuery(supabase.from("workspaces").select("id")),
      safeQuery(supabase.from("projects").select("*", { count: "exact", head: true })),
      safeQuery(supabase.from("datasets").select("*", { count: "exact", head: true })),
      safeQuery(supabase.from("datasets").select("size_bytes")),
      safeQuery(supabase.from("ai_conversations").select("*", { count: "exact", head: true })),
      safeQuery(supabase.from("api_keys").select("*", { count: "exact", head: true })),
      safeQuery(supabase.from("reports").select("*", { count: "exact", head: true })),
      safePgAdminSelect("SELECT id FROM public.projects"),
      safePgAdminSelect("SELECT id, size_bytes FROM public.datasets"),
      safePgAdminSelect("SELECT id FROM public.workspaces"),
      safePgAdminSelect("SELECT id FROM public.organizations"),
      safePgAdminSelect("SELECT id FROM public.reports"),
    ]);

    const activeUsersData = activeUsersRes.data;
    const totalUsers = Math.max(allUsers.length, totalUsersRes.count || 0, activeUsersData?.length || 0);
    const activeUsers = Math.max(
      allUsers.filter((u) => u.status !== "suspended" && u.status !== "inactive").length,
      activeUsersData ? activeUsersData.filter((p: any) => p.status === "active").length : 0
    );
    const monthlyActiveUsers = Math.max(
      allUsers.filter((u) => {
        const limitDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        return new Date(u.last_activity || u.last_login || u.created_at) >= limitDate;
      }).length,
      activeUsersData
        ? activeUsersData.filter((p: any) => new Date(p.updated_at) >= new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))
            .length
        : 0
    );

    let pendingInvitations: any = 0;
    if (workspaceInvitationsRes.error) {
      const errCode = workspaceInvitationsRes.error.code;
      const errMsg = workspaceInvitationsRes.error.message || "";
      if (errCode === "PGRST205" || errMsg.includes("relation") || errMsg.includes("does not exist")) {
        pendingInvitations = "Invitation service not configured";
      } else {
        pendingInvitations = "Unavailable";
      }
    } else if (Array.isArray(workspaceInvitationsRes.data)) {
      pendingInvitations = workspaceInvitationsRes.data.filter((i: any) => i.status === "Pending").length;
    } else {
      pendingInvitations = "Invitation service not configured";
    }

    const organizations = Math.max(organizationsRes.data?.length || 0, pgOrgs.length);
    const workspaces = Math.max(workspacesRes.data?.length || 0, pgWorkspaces.length);
    const adminAccounts = Math.max(
      allUsers.filter((u) => ["super admin", "admin", "owner"].includes((u.role || "").toLowerCase())).length,
      activeUsersData
        ? activeUsersData.filter((p: any) => p.role === "Super Admin" || p.role === "Admin" || p.role === "CTO").length
        : 0
    );

    const sbDatasetBytes = (datasetsSizeRes.data || []).reduce(
      (acc: number, d: any) => acc + (Number(d.size_bytes) || 0),
      0
    );
    const pgDatasetBytes = pgDatasets.reduce((acc: number, d: any) => acc + (Number(d.size_bytes) || 0), 0);
    const totalStorageBytes = Math.max(sbDatasetBytes, pgDatasetBytes);
    const storageUsageGB = totalStorageBytes / (1024 * 1024 * 1024);

    return res.json(
      successResponse({
        totalUsers,
        activeUsers,
        monthlyActiveUsers,
        pendingInvitations,
        organizations,
        workspaces,
        adminAccounts,
        storageUsageGB,
        aiUsage: aiConversationsRes.count || 0,
        apiUsage: apiKeysRes.count || 0,
        reports: Math.max(reportsRes.count || 0, pgReports.length),
        projects: Math.max(projectsRes.count || 0, pgProjects.length),
        datasets: Math.max(datasetsRes.count || 0, pgDatasets.length),
      })
    );
  } catch (err: any) {
    logger.error({ err }, "Admin stats error");
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});
