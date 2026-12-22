import crypto from "crypto";
import { isPostgresConfigured, pgQuery } from "../db/postgresPool";
import { logger } from "../utils/logger";

export interface PureNotebookRecord {
  id: string;
  user_id: string;
  workspace_id?: string | null;
  dataset_id?: string | null;
  title: string;
  cells_json: Array<Record<string, any>>;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface PureForecastRecord {
  id: string;
  user_id: string;
  workspace_id?: string | null;
  dataset_id: string;
  dataset_name: string;
  target_column: string;
  date_column: string;
  horizon: number;
  frequency: string;
  model_name: string;
  confidence_interval: number;
  mape_error: number;
  rmse_error: number;
  mae_error: number;
  forecast_values: any[];
  historical_values: any[];
  notebook_code?: string | null;
  created_at: string;
}

export interface PureOrgWorkspace {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  industry: string;
  is_personal: boolean;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
  user_role?: string;
  member_count?: number;
}

export interface PureOrgMember {
  id: string;
  workspace_id: string;
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  department: string;
  status: string;
  joined_at: string;
  is_owner?: boolean;
}

export interface PureOrgInvitation {
  id: string;
  workspace_id: string;
  workspace_name?: string;
  email: string;
  role: string;
  department: string;
  invited_by: string;
  status: "pending" | "accepted" | "declined" | "revoked";
  expires_at: string;
  created_at: string;
}

const memNotebooks = new Map<string, PureNotebookRecord>();
const memForecasts = new Map<string, PureForecastRecord>();
const memWorkspaces = new Map<string, PureOrgWorkspace>();
const memMembers = new Map<string, PureOrgMember>();
const memInvitations = new Map<string, PureOrgInvitation>();

function toIso(v: any): string {
  try {
    return v ? new Date(v).toISOString() : new Date().toISOString();
  } catch {
    return new Date().toISOString();
  }
}

export function normalizeOrgRole(role?: string | null): "owner" | "admin" | "analyst" | "viewer" {
  const r = String(role || "").trim().toLowerCase();
  if (r === "owner") return "owner";
  if (r === "admin" || r === "administrator" || r === "super admin") return "admin";
  if (r === "viewer" || r === "read_only" || r === "readonly" || r === "guest") return "viewer";
  return "analyst";
}

export const PurePostgresExtendedStore = {
  // ── Notebooks ───────────────────────────────────────────────────────────────
  async getNotebook(id: string): Promise<PureNotebookRecord | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(`SELECT * FROM vivexa_notebooks WHERE id = $1 LIMIT 1`, [id]);
      if (res) {
        const r = res.rows[0];
        if (!r) return null;
        return {
          id: r.id,
          user_id: r.user_id,
          workspace_id: r.workspace_id || null,
          dataset_id: r.dataset_id || null,
          title: r.title,
          cells_json: Array.isArray(r.cells_json) ? r.cells_json : [],
          metadata: r.metadata || {},
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at),
        };
      }
    }
    return memNotebooks.get(id) || null;
  },

  async listNotebooks(
    userId: string,
    options?: { workspaceId?: string | null; isPersonalWorkspace?: boolean }
  ): Promise<PureNotebookRecord[]> {
    const wsId = options?.workspaceId || null;
    if (isPostgresConfigured()) {
      const res =
        wsId && !options?.isPersonalWorkspace
          ? await pgQuery<any>(
              `SELECT * FROM vivexa_notebooks WHERE workspace_id = $1 ORDER BY updated_at DESC LIMIT 200`,
              [wsId]
            )
          : wsId && options?.isPersonalWorkspace
            ? await pgQuery<any>(
                `SELECT * FROM vivexa_notebooks WHERE user_id = $1 AND (workspace_id IS NULL OR workspace_id = $2) ORDER BY updated_at DESC LIMIT 200`,
                [userId, wsId]
              )
            : await pgQuery<any>(
                `SELECT * FROM vivexa_notebooks WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 200`,
                [userId]
              );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          user_id: r.user_id,
          workspace_id: r.workspace_id || null,
          dataset_id: r.dataset_id || null,
          title: r.title,
          cells_json: Array.isArray(r.cells_json) ? r.cells_json : [],
          metadata: r.metadata || {},
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at),
        }));
      }
    }
    return Array.from(memNotebooks.values())
      .filter((n) => {
        if (wsId && !options?.isPersonalWorkspace) return n.workspace_id === wsId;
        if (wsId && options?.isPersonalWorkspace) return n.user_id === userId && (!n.workspace_id || n.workspace_id === wsId);
        return n.user_id === userId;
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async saveNotebook(input: {
    id?: string;
    user_id: string;
    workspace_id?: string | null;
    dataset_id?: string | null;
    title: string;
    cells_json: Array<Record<string, any>>;
    metadata?: Record<string, any>;
    allowWorkspaceOverwrite?: boolean;
  }): Promise<PureNotebookRecord> {
    const now = new Date().toISOString();
    const id = input.id && input.id.trim() ? input.id.trim().slice(0, 96) : `nb_${crypto.randomUUID()}`;
    const existing = await this.getNotebook(id);
    if (existing && existing.user_id !== input.user_id && !input.allowWorkspaceOverwrite) {
      throw new Error("Forbidden: You do not own this notebook.");
    }
    const record: PureNotebookRecord = {
      id,
      user_id: existing?.user_id || input.user_id,
      workspace_id: existing?.workspace_id !== undefined ? existing.workspace_id : (input.workspace_id || null),
      dataset_id: input.dataset_id || null,
      title: input.title.trim().slice(0, 180) || "Untitled Notebook",
      cells_json: Array.isArray(input.cells_json) ? input.cells_json.slice(0, 200) : [],
      metadata: input.metadata || {},
      created_at: existing?.created_at || now,
      updated_at: now,
    };
    memNotebooks.set(record.id, record);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_notebooks (id, user_id, workspace_id, dataset_id, title, cells_json, metadata, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::timestamptz, $9::timestamptz)
         ON CONFLICT (id) DO UPDATE
           SET dataset_id = EXCLUDED.dataset_id,
               title = EXCLUDED.title,
               cells_json = EXCLUDED.cells_json,
               metadata = EXCLUDED.metadata,
               updated_at = EXCLUDED.updated_at`,
        [
          record.id,
          record.user_id,
          record.workspace_id,
          record.dataset_id,
          record.title,
          JSON.stringify(record.cells_json),
          JSON.stringify(record.metadata),
          record.created_at,
          record.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "upsert_notebook" }, "pure_pg_ext_write_failed");
      });
    }
    return record;
  },

  async deleteNotebook(id: string, userId?: string): Promise<boolean> {
    const existing = await this.getNotebook(id);
    if (!existing) return false;
    if (userId && existing.user_id !== userId) return false;
    const deletedMem = memNotebooks.delete(id);
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery(`DELETE FROM vivexa_notebooks WHERE id = $1 AND user_id = $2`, [id, userId])
        : await pgQuery(`DELETE FROM vivexa_notebooks WHERE id = $1`, [id]);
      if (res) return (res.rowCount || 0) > 0 || deletedMem;
    }
    return deletedMem || Boolean(existing);
  },

  // ── Forecasts ───────────────────────────────────────────────────────────────
  async getForecast(id: string): Promise<PureForecastRecord | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(`SELECT * FROM vivexa_forecasts WHERE id = $1 LIMIT 1`, [id]);
      if (res) {
        const r = res.rows[0];
        if (!r) return null;
        return {
          id: r.id,
          user_id: r.user_id,
          workspace_id: r.workspace_id || null,
          dataset_id: r.dataset_id,
          dataset_name: r.dataset_name,
          target_column: r.target_column,
          date_column: r.date_column,
          horizon: Number(r.horizon || 0),
          frequency: r.frequency,
          model_name: r.model_name,
          confidence_interval: Number(r.confidence_interval || 0.95),
          mape_error: Number(r.mape_error || 0),
          rmse_error: Number(r.rmse_error || 0),
          mae_error: Number(r.mae_error || 0),
          forecast_values: Array.isArray(r.forecast_values) ? r.forecast_values : [],
          historical_values: Array.isArray(r.historical_values) ? r.historical_values : [],
          notebook_code: r.notebook_code || null,
          created_at: toIso(r.created_at),
        };
      }
    }
    return memForecasts.get(id) || null;
  },

  async createForecast(input: Omit<PureForecastRecord, "id" | "created_at">): Promise<PureForecastRecord> {
    const record: PureForecastRecord = {
      ...input,
      workspace_id: input.workspace_id || null,
      id: `fc_${crypto.randomUUID()}`,
      created_at: new Date().toISOString(),
    };
    memForecasts.set(record.id, record);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_forecasts
         (id, user_id, workspace_id, dataset_id, dataset_name, target_column, date_column, horizon, frequency, model_name,
          confidence_interval, mape_error, rmse_error, mae_error, forecast_values, historical_values, notebook_code, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17, $18::timestamptz)`,
        [
          record.id,
          record.user_id,
          record.workspace_id,
          record.dataset_id,
          record.dataset_name,
          record.target_column,
          record.date_column,
          record.horizon,
          record.frequency,
          record.model_name,
          record.confidence_interval,
          record.mape_error,
          record.rmse_error,
          record.mae_error,
          JSON.stringify(record.forecast_values),
          JSON.stringify(record.historical_values),
          record.notebook_code || null,
          record.created_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "save_forecast" }, "pure_pg_ext_write_failed");
      });
    }
    return record;
  },

  async listForecasts(
    userId: string,
    options?: { workspaceId?: string | null; isPersonalWorkspace?: boolean }
  ): Promise<PureForecastRecord[]> {
    const wsId = options?.workspaceId || null;
    if (isPostgresConfigured()) {
      const res =
        wsId && !options?.isPersonalWorkspace
          ? await pgQuery<any>(
              `SELECT * FROM vivexa_forecasts WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200`,
              [wsId]
            )
          : wsId && options?.isPersonalWorkspace
            ? await pgQuery<any>(
                `SELECT * FROM vivexa_forecasts WHERE user_id = $1 AND (workspace_id IS NULL OR workspace_id = $2) ORDER BY created_at DESC LIMIT 200`,
                [userId, wsId]
              )
            : await pgQuery<any>(
                `SELECT * FROM vivexa_forecasts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`,
                [userId]
              );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          user_id: r.user_id,
          workspace_id: r.workspace_id || null,
          dataset_id: r.dataset_id,
          dataset_name: r.dataset_name,
          target_column: r.target_column,
          date_column: r.date_column,
          horizon: Number(r.horizon || 0),
          frequency: r.frequency,
          model_name: r.model_name,
          confidence_interval: Number(r.confidence_interval || 0.95),
          mape_error: Number(r.mape_error || 0),
          rmse_error: Number(r.rmse_error || 0),
          mae_error: Number(r.mae_error || 0),
          forecast_values: Array.isArray(r.forecast_values) ? r.forecast_values : [],
          historical_values: Array.isArray(r.historical_values) ? r.historical_values : [],
          notebook_code: r.notebook_code || null,
          created_at: toIso(r.created_at),
        }));
      }
    }
    return Array.from(memForecasts.values())
      .filter((f) => {
        if (wsId && !options?.isPersonalWorkspace) return f.workspace_id === wsId;
        if (wsId && options?.isPersonalWorkspace) return f.user_id === userId && (!f.workspace_id || f.workspace_id === wsId);
        return f.user_id === userId;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async deleteForecast(id: string, userId?: string): Promise<boolean> {
    const existing = await this.getForecast(id);
    if (!existing) return false;
    if (userId && existing.user_id !== userId) return false;
    const deletedMem = memForecasts.delete(id);
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery(`DELETE FROM vivexa_forecasts WHERE id = $1 AND user_id = $2`, [id, userId])
        : await pgQuery(`DELETE FROM vivexa_forecasts WHERE id = $1`, [id]);
      if (res) return (res.rowCount || 0) > 0 || deletedMem;
    }
    return deletedMem || Boolean(existing);
  },

  // ── Workspaces / Organizations ──────────────────────────────────────────────
  async ensureDefaultWorkspace(user: { id: string; email?: string; full_name?: string }): Promise<PureOrgWorkspace> {
    const existing = await this.listUserWorkspaces(user.id);
    const personal = existing.find((w) => w.is_personal && w.owner_id === user.id);
    if (personal) return personal;
    if (existing.length > 0) return existing[0];
    const displayPrefix = (user.full_name?.trim().split(/\s+/)[0] || user.email?.split("@")[0] || "Personal").slice(0, 32);
    return this.createWorkspace({
      owner_id: user.id,
      owner_email: user.email || `${user.id}@local.vivexa`,
      owner_name: user.full_name || user.email?.split("@")[0] || "Workspace Owner",
      name: `${displayPrefix}'s Workspace`,
      industry: "Personal Analytics",
      is_personal: true,
    });
  },

  async getWorkspaceById(workspaceId: string): Promise<PureOrgWorkspace | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT * FROM vivexa_org_workspaces WHERE id = $1 LIMIT 1`,
        [workspaceId]
      );
      if (res) {
        const r = res.rows[0];
        if (!r) return null;
        return {
          id: r.id,
          owner_id: r.owner_id,
          name: r.name,
          slug: r.slug,
          industry: r.industry || "Enterprise Analytics",
          is_personal: Boolean(r.is_personal || r.metadata?.is_personal),
          metadata: r.metadata || {},
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at),
        };
      }
    }
    return memWorkspaces.get(workspaceId) || null;
  },

  async getWorkspaceMembership(
    workspaceId: string,
    userId: string
  ): Promise<{ workspace: PureOrgWorkspace; role: "owner" | "admin" | "analyst" | "viewer"; isOwner: boolean; isAdmin: boolean; canWrite: boolean } | null> {
    const ws = await this.getWorkspaceById(workspaceId);
    if (!ws) return null;
    if (ws.owner_id === userId) {
      return { workspace: ws, role: "owner", isOwner: true, isAdmin: true, canWrite: true };
    }
    const members = await this.listWorkspaceMembers(workspaceId);
    const match = members.find((m) => m.user_id === userId && m.status === "active");
    if (!match) return null;
    const role = normalizeOrgRole(match.role);
    return {
      workspace: ws,
      role,
      isOwner: role === "owner",
      isAdmin: role === "owner" || role === "admin",
      canWrite: role !== "viewer",
    };
  },

  async listUserWorkspaces(userId: string): Promise<PureOrgWorkspace[]> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT DISTINCT w.*,
                COALESCE(m.role, CASE WHEN w.owner_id = $1 THEN 'owner' ELSE 'analyst' END) AS caller_role,
                (SELECT COUNT(*)::int FROM vivexa_org_members mc WHERE mc.workspace_id = w.id AND mc.status = 'active') AS member_count
         FROM vivexa_org_workspaces w
         LEFT JOIN vivexa_org_members m ON m.workspace_id = w.id AND m.user_id = $1 AND m.status = 'active'
         WHERE w.owner_id = $1 OR m.user_id = $1
         ORDER BY w.is_personal DESC, w.created_at ASC`,
        [userId]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          owner_id: r.owner_id,
          name: r.name,
          slug: r.slug,
          industry: r.industry || "Enterprise Analytics",
          is_personal: Boolean(r.is_personal || r.metadata?.is_personal),
          metadata: r.metadata || {},
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at),
          user_role: r.owner_id === userId ? "owner" : normalizeOrgRole(r.caller_role),
          member_count: Math.max(1, Number(r.member_count || 1)),
        }));
      }
    }
    const memberMap = new Map<string, PureOrgMember>();
    const counts = new Map<string, number>();
    for (const m of memMembers.values()) {
      if (m.status !== "active") continue;
      counts.set(m.workspace_id, (counts.get(m.workspace_id) || 0) + 1);
      if (m.user_id === userId) {
        memberMap.set(m.workspace_id, m);
      }
    }
    return Array.from(memWorkspaces.values())
      .filter((w) => w.owner_id === userId || memberMap.has(w.id))
      .map((w) => ({
        ...w,
        user_role: w.owner_id === userId ? "owner" : normalizeOrgRole(memberMap.get(w.id)?.role),
        member_count: Math.max(1, counts.get(w.id) || 1),
      }))
      .sort((a, b) => {
        if (a.is_personal !== b.is_personal) return a.is_personal ? -1 : 1;
        return a.created_at.localeCompare(b.created_at);
      });
  },

  async createWorkspace(input: {
    owner_id: string;
    owner_email: string;
    owner_name: string;
    name: string;
    industry?: string;
    is_personal?: boolean;
  }): Promise<PureOrgWorkspace> {
    const now = new Date().toISOString();
    const id = `ws_${crypto.randomUUID()}`;
    const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${id.slice(3, 9)}`;
    const isPersonal = Boolean(input.is_personal);
    const ws: PureOrgWorkspace = {
      id,
      owner_id: input.owner_id,
      name: input.name.trim().slice(0, 120) || "Team Organization",
      slug,
      industry: input.industry || (isPersonal ? "Personal Analytics" : "Enterprise Analytics"),
      is_personal: isPersonal,
      metadata: { is_personal: isPersonal },
      created_at: now,
      updated_at: now,
      user_role: "owner",
      member_count: 1,
    };
    memWorkspaces.set(ws.id, ws);
    const ownerMember: PureOrgMember = {
      id: `mem_${crypto.randomUUID()}`,
      workspace_id: ws.id,
      user_id: input.owner_id,
      email: input.owner_email,
      full_name: input.owner_name,
      role: "owner",
      department: isPersonal ? "Personal" : "Leadership",
      status: "active",
      joined_at: now,
      is_owner: true,
    };
    memMembers.set(ownerMember.id, ownerMember);

    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_org_workspaces (id, owner_id, name, slug, industry, is_personal, metadata, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9::timestamptz)`,
        [
          ws.id,
          ws.owner_id,
          ws.name,
          ws.slug,
          ws.industry,
          ws.is_personal,
          JSON.stringify(ws.metadata),
          ws.created_at,
          ws.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "create_org_workspace" }, "pure_pg_ext_write_failed");
      });
      await pgQuery(
        `INSERT INTO vivexa_org_members (id, workspace_id, user_id, email, full_name, role, department, status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
         ON CONFLICT (workspace_id, user_id) DO NOTHING`,
        [
          ownerMember.id,
          ownerMember.workspace_id,
          ownerMember.user_id,
          ownerMember.email,
          ownerMember.full_name,
          ownerMember.role,
          ownerMember.department,
          ownerMember.status,
          ownerMember.joined_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "create_org_owner_member" }, "pure_pg_ext_write_failed");
      });
    }
    return ws;
  },

  async listWorkspaceMembers(workspaceId: string): Promise<PureOrgMember[]> {
    const ws = await this.getWorkspaceById(workspaceId);
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT * FROM vivexa_org_members WHERE workspace_id = $1 ORDER BY joined_at ASC`,
        [workspaceId]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          workspace_id: r.workspace_id,
          user_id: r.user_id,
          email: r.email,
          full_name: r.full_name || "",
          role: ws?.owner_id === r.user_id ? "owner" : normalizeOrgRole(r.role),
          department: r.department || "Analytics",
          status: r.status || "active",
          joined_at: toIso(r.joined_at),
          is_owner: ws?.owner_id === r.user_id,
        }));
      }
    }
    return Array.from(memMembers.values())
      .filter((m) => m.workspace_id === workspaceId)
      .map((m) => ({
        ...m,
        role: ws?.owner_id === m.user_id ? "owner" : normalizeOrgRole(m.role),
        is_owner: ws?.owner_id === m.user_id,
      }));
  },

  async getMemberById(memberId: string): Promise<PureOrgMember | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(`SELECT * FROM vivexa_org_members WHERE id = $1 LIMIT 1`, [memberId]);
      if (res) {
        const r = res.rows[0];
        if (!r) return null;
        return {
          id: r.id,
          workspace_id: r.workspace_id,
          user_id: r.user_id,
          email: r.email,
          full_name: r.full_name || "",
          role: normalizeOrgRole(r.role),
          department: r.department || "Analytics",
          status: r.status || "active",
          joined_at: toIso(r.joined_at),
        };
      }
    }
    return memMembers.get(memberId) || null;
  },

  async updateMemberRole(workspaceId: string, memberId: string, role: string): Promise<PureOrgMember | null> {
    const ws = await this.getWorkspaceById(workspaceId);
    const target = await this.getMemberById(memberId);
    if (!target || target.workspace_id !== workspaceId) return null;
    if (ws && target.user_id === ws.owner_id) {
      throw new Error("Cannot change the role of the organization owner.");
    }
    const normalized = normalizeOrgRole(role);
    if (normalized === "owner") {
      throw new Error("Cannot assign Owner role directly.");
    }
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `UPDATE vivexa_org_members SET role = $3 WHERE id = $1 AND workspace_id = $2 RETURNING *`,
        [memberId, workspaceId, normalized]
      );
      if (res) {
        const r = res.rows[0];
        if (!r) return null;
        return {
          id: r.id,
          workspace_id: r.workspace_id,
          user_id: r.user_id,
          email: r.email,
          full_name: r.full_name || "",
          role: normalized,
          department: r.department || "Analytics",
          status: r.status || "active",
          joined_at: toIso(r.joined_at),
          is_owner: false,
        };
      }
    }
    const existing = memMembers.get(memberId);
    if (!existing || existing.workspace_id !== workspaceId) return null;
    existing.role = normalized;
    return existing;
  },

  async removeMember(workspaceId: string, memberId: string): Promise<boolean> {
    const ws = await this.getWorkspaceById(workspaceId);
    const target = await this.getMemberById(memberId);
    if (!target || target.workspace_id !== workspaceId) return false;
    if (ws && target.user_id === ws.owner_id) {
      throw new Error("Cannot remove the organization owner.");
    }
    if (isPostgresConfigured()) {
      const res = await pgQuery(`DELETE FROM vivexa_org_members WHERE id = $1 AND workspace_id = $2`, [
        memberId,
        workspaceId,
      ]);
      if (res) return (res.rowCount || 0) > 0;
    }
    const existing = memMembers.get(memberId);
    if (!existing || existing.workspace_id !== workspaceId) return false;
    memMembers.delete(memberId);
    return true;
  },

  async createInvitation(input: {
    workspace_id: string;
    email: string;
    role: string;
    department?: string;
    invited_by: string;
  }): Promise<PureOrgInvitation> {
    const now = new Date();
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const normalizedRole = normalizeOrgRole(input.role);
    const role = normalizedRole === "owner" ? "admin" : normalizedRole;
    const inv: PureOrgInvitation = {
      id: `inv_${crypto.randomBytes(18).toString("hex")}`,
      workspace_id: input.workspace_id,
      email: input.email.trim().toLowerCase(),
      role,
      department: input.department || "Analytics",
      invited_by: input.invited_by,
      status: "pending",
      expires_at: expires.toISOString(),
      created_at: now.toISOString(),
    };
    memInvitations.set(inv.id, inv);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_org_invitations
         (id, workspace_id, email, role, department, invited_by, status, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz)`,
        [
          inv.id,
          inv.workspace_id,
          inv.email,
          inv.role,
          inv.department,
          inv.invited_by,
          inv.status,
          inv.expires_at,
          inv.created_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "create_org_invitation" }, "pure_pg_ext_write_failed");
      });
    }
    return inv;
  },

  async getInvitationById(invitationId: string): Promise<{ invitation: PureOrgInvitation; workspace: PureOrgWorkspace | null } | null> {
    let inv: PureOrgInvitation | null = memInvitations.get(invitationId) || null;
    if (!inv && isPostgresConfigured()) {
      const res = await pgQuery<any>(`SELECT * FROM vivexa_org_invitations WHERE id = $1 LIMIT 1`, [invitationId]);
      if (res && res.rows[0]) {
        const r = res.rows[0];
        inv = {
          id: r.id,
          workspace_id: r.workspace_id,
          email: r.email,
          role: normalizeOrgRole(r.role),
          department: r.department || "Analytics",
          invited_by: r.invited_by,
          status: r.status,
          expires_at: toIso(r.expires_at),
          created_at: toIso(r.created_at),
        };
      }
    }
    if (!inv) return null;
    const workspace = await this.getWorkspaceById(inv.workspace_id);
    return {
      invitation: { ...inv, workspace_name: workspace?.name || "Vivexa Organization" },
      workspace,
    };
  },

  async listWorkspaceInvitations(workspaceId: string): Promise<PureOrgInvitation[]> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT * FROM vivexa_org_invitations WHERE workspace_id = $1 AND status = 'pending' ORDER BY created_at DESC`,
        [workspaceId]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          workspace_id: r.workspace_id,
          email: r.email,
          role: normalizeOrgRole(r.role),
          department: r.department || "Analytics",
          invited_by: r.invited_by,
          status: r.status,
          expires_at: toIso(r.expires_at),
          created_at: toIso(r.created_at),
        }));
      }
    }
    return Array.from(memInvitations.values()).filter(
      (i) => i.workspace_id === workspaceId && i.status === "pending"
    );
  },

  async listIncomingInvitations(email: string): Promise<PureOrgInvitation[]> {
    const norm = email.trim().toLowerCase();
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT i.*, w.name AS workspace_name
         FROM vivexa_org_invitations i
         LEFT JOIN vivexa_org_workspaces w ON w.id = i.workspace_id
         WHERE LOWER(i.email) = $1 AND i.status = 'pending' AND i.expires_at > NOW()
         ORDER BY i.created_at DESC`,
        [norm]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          workspace_id: r.workspace_id,
          workspace_name: r.workspace_name || "Team Organization",
          email: r.email,
          role: normalizeOrgRole(r.role),
          department: r.department || "Analytics",
          invited_by: r.invited_by,
          status: r.status,
          expires_at: toIso(r.expires_at),
          created_at: toIso(r.created_at),
        }));
      }
    }
    const nowMs = Date.now();
    return Array.from(memInvitations.values())
      .filter((i) => i.email.toLowerCase() === norm && i.status === "pending" && new Date(i.expires_at).getTime() > nowMs)
      .map((i) => ({
        ...i,
        workspace_name: memWorkspaces.get(i.workspace_id)?.name || "Team Organization",
      }));
  },

  async revokeInvitation(workspaceId: string, invitationId: string): Promise<boolean> {
    if (isPostgresConfigured()) {
      const res = await pgQuery(
        `UPDATE vivexa_org_invitations SET status = 'revoked' WHERE id = $1 AND workspace_id = $2`,
        [invitationId, workspaceId]
      );
      if (res) return (res.rowCount || 0) > 0;
    }
    const inv = memInvitations.get(invitationId);
    if (!inv || inv.workspace_id !== workspaceId) return false;
    inv.status = "revoked";
    return true;
  },

  async declineInvitation(invitationId: string, userEmail: string): Promise<boolean> {
    const norm = userEmail.trim().toLowerCase();
    if (isPostgresConfigured()) {
      const res = await pgQuery(
        `UPDATE vivexa_org_invitations SET status = 'declined' WHERE id = $1 AND LOWER(email) = $2 AND status = 'pending'`,
        [invitationId, norm]
      );
      if (res) return (res.rowCount || 0) > 0;
    }
    const inv = memInvitations.get(invitationId);
    if (!inv || inv.email.toLowerCase() !== norm || inv.status !== "pending") return false;
    inv.status = "declined";
    return true;
  },

  async acceptInvitation(
    invitationId: string,
    user: { id: string; email: string; full_name?: string }
  ): Promise<{ member: PureOrgMember; workspace: PureOrgWorkspace | null } | null> {
    const found = await this.getInvitationById(invitationId);
    if (!found) return null;
    const { invitation: inv, workspace } = found;
    if (inv.status !== "pending") return null;
    if (new Date(inv.expires_at).getTime() < Date.now()) return null;
    if (inv.email.toLowerCase() !== user.email.trim().toLowerCase()) return null;

    const existingMembers = await this.listWorkspaceMembers(inv.workspace_id);
    const alreadyMember = existingMembers.find((m) => m.user_id === user.id);

    const assignedRole = normalizeOrgRole(inv.role) === "owner" ? "admin" : normalizeOrgRole(inv.role);
    const member: PureOrgMember = alreadyMember
      ? { ...alreadyMember, role: assignedRole, status: "active" }
      : {
          id: `mem_${crypto.randomUUID()}`,
          workspace_id: inv.workspace_id,
          user_id: user.id,
          email: user.email.trim().toLowerCase(),
          full_name: user.full_name || user.email.split("@")[0] || "Team Member",
          role: assignedRole,
          department: inv.department,
          status: "active",
          joined_at: new Date().toISOString(),
          is_owner: false,
        };
    memMembers.set(member.id, member);
    const memInv = memInvitations.get(inv.id);
    if (memInv) memInv.status = "accepted";

    if (isPostgresConfigured()) {
      await pgQuery(`UPDATE vivexa_org_invitations SET status = 'accepted' WHERE id = $1`, [inv.id]).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "accept_org_invitation_status" }, "pure_pg_ext_write_failed");
      });
      await pgQuery(
        `INSERT INTO vivexa_org_members (id, workspace_id, user_id, email, full_name, role, department, status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
         ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role, status = 'active'`,
        [
          member.id,
          member.workspace_id,
          member.user_id,
          member.email,
          member.full_name,
          member.role,
          member.department,
          member.status,
          member.joined_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "accept_org_invitation_member" }, "pure_pg_ext_write_failed");
      });
    }
    return { member, workspace };
  },

  async updateWorkspaceSettings(
    workspaceId: string,
    patch: { name?: string; industry?: string; metadata?: Record<string, any> }
  ): Promise<PureOrgWorkspace | null> {
    const existing = memWorkspaces.get(workspaceId);
    const now = new Date().toISOString();
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `UPDATE vivexa_org_workspaces
         SET name = COALESCE($2, name),
             industry = COALESCE($3, industry),
             metadata = COALESCE($4::jsonb, metadata),
             updated_at = $5::timestamptz
         WHERE id = $1 RETURNING *`,
        [
          workspaceId,
          patch.name ? patch.name.trim().slice(0, 120) : null,
          patch.industry ? patch.industry.trim().slice(0, 80) : null,
          patch.metadata ? JSON.stringify(patch.metadata) : null,
          now,
        ]
      );
      if (res && res.rows[0]) {
        const r = res.rows[0];
        return {
          id: r.id,
          owner_id: r.owner_id,
          name: r.name,
          slug: r.slug,
          industry: r.industry || "Enterprise Analytics",
          is_personal: Boolean(r.is_personal || r.metadata?.is_personal),
          metadata: r.metadata || {},
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at),
        };
      }
    }
    if (!existing) return null;
    if (patch.name) existing.name = patch.name.trim().slice(0, 120);
    if (patch.industry) existing.industry = patch.industry.trim().slice(0, 80);
    if (patch.metadata) existing.metadata = { ...existing.metadata, ...patch.metadata };
    existing.updated_at = now;
    return existing;
  },

  async resendInvitation(
    workspaceId: string,
    invitationId: string,
    actorUserId: string
  ): Promise<PureOrgInvitation | null> {
    const found = await this.getInvitationById(invitationId);
    if (!found || found.invitation.workspace_id !== workspaceId || found.invitation.status !== "pending") {
      return null;
    }
    const prev = found.invitation;
    await this.revokeInvitation(workspaceId, invitationId);
    return this.createInvitation({
      workspace_id: workspaceId,
      email: prev.email,
      role: prev.role,
      department: prev.department,
      invited_by: actorUserId,
    });
  },

  async transferWorkspaceOwnership(
    workspaceId: string,
    currentOwnerId: string,
    targetMemberId: string
  ): Promise<{ workspace: PureOrgWorkspace; newOwner: PureOrgMember } | null> {
    const ws = await this.getWorkspaceById(workspaceId);
    if (!ws) return null;
    if (ws.is_personal) {
      throw new Error("Personal workspaces cannot be transferred.");
    }
    if (ws.owner_id !== currentOwnerId) {
      throw new Error("Only the current organization owner can transfer ownership.");
    }
    const targetMember = await this.getMemberById(targetMemberId);
    if (!targetMember || targetMember.workspace_id !== workspaceId || targetMember.status !== "active") {
      throw new Error("Target member must be an active member of this organization.");
    }
    if (targetMember.user_id === currentOwnerId) {
      throw new Error("You are already the owner of this organization.");
    }

    const now = new Date().toISOString();
    const memWs = memWorkspaces.get(workspaceId);
    if (memWs) {
      memWs.owner_id = targetMember.user_id;
      memWs.updated_at = now;
    }
    for (const m of memMembers.values()) {
      if (m.workspace_id !== workspaceId) continue;
      if (m.user_id === currentOwnerId) {
        m.role = "admin";
        m.is_owner = false;
      } else if (m.id === targetMember.id || m.user_id === targetMember.user_id) {
        m.role = "owner";
        m.is_owner = true;
      }
    }

    if (isPostgresConfigured()) {
      await pgQuery(
        `UPDATE vivexa_org_workspaces SET owner_id = $2, updated_at = $3::timestamptz WHERE id = $1`,
        [workspaceId, targetMember.user_id, now]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "transfer_owner_workspace" }, "pure_pg_ext_write_failed");
      });
      await pgQuery(
        `UPDATE vivexa_org_members SET role = 'admin' WHERE workspace_id = $1 AND user_id = $2`,
        [workspaceId, currentOwnerId]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "transfer_owner_demote_prev" }, "pure_pg_ext_write_failed");
      });
      await pgQuery(
        `UPDATE vivexa_org_members SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2`,
        [workspaceId, targetMember.user_id]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "transfer_owner_promote_new" }, "pure_pg_ext_write_failed");
      });
    }

    const updatedWs = (await this.getWorkspaceById(workspaceId)) || { ...ws, owner_id: targetMember.user_id, updated_at: now };
    return {
      workspace: updatedWs,
      newOwner: { ...targetMember, role: "owner", is_owner: true },
    };
  },

  async deleteWorkspace(workspaceId: string, ownerUserId: string): Promise<boolean> {
    const ws = await this.getWorkspaceById(workspaceId);
    if (!ws) return false;
    if (ws.is_personal) {
      throw new Error("Your personal workspace cannot be deleted.");
    }
    if (ws.owner_id !== ownerUserId) {
      throw new Error("Only the organization owner can delete this organization.");
    }
    memWorkspaces.delete(workspaceId);
    for (const [k, m] of memMembers.entries()) {
      if (m.workspace_id === workspaceId) memMembers.delete(k);
    }
    for (const [k, inv] of memInvitations.entries()) {
      if (inv.workspace_id === workspaceId) memInvitations.delete(k);
    }
    if (isPostgresConfigured()) {
      await pgQuery(`DELETE FROM vivexa_org_invitations WHERE workspace_id = $1`, [workspaceId]).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "delete_ws_invitations" }, "pure_pg_ext_write_failed");
      });
      await pgQuery(`DELETE FROM vivexa_org_members WHERE workspace_id = $1`, [workspaceId]).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "delete_ws_members" }, "pure_pg_ext_write_failed");
      });
      await pgQuery(`DELETE FROM vivexa_org_workspaces WHERE id = $1`, [workspaceId]).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "delete_ws_record" }, "pure_pg_ext_write_failed");
      });
    }
    return true;
  },
};
