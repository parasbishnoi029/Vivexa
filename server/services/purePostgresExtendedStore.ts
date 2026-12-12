import crypto from "crypto";
import { isPostgresConfigured, pgQuery } from "../db/postgresPool";

export interface PureNotebookRecord {
  id: string;
  user_id: string;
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
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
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
}

export interface PureOrgInvitation {
  id: string;
  workspace_id: string;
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

export const PurePostgresExtendedStore = {
  // ── Notebooks ───────────────────────────────────────────────────────────────
  async listNotebooks(userId: string): Promise<PureNotebookRecord[]> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT * FROM vivexa_notebooks WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 200`,
        [userId]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          user_id: r.user_id,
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
      .filter((n) => n.user_id === userId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async saveNotebook(input: {
    id?: string;
    user_id: string;
    dataset_id?: string | null;
    title: string;
    cells_json: Array<Record<string, any>>;
    metadata?: Record<string, any>;
  }): Promise<PureNotebookRecord> {
    const now = new Date().toISOString();
    const id = input.id && input.id.trim() ? input.id.trim().slice(0, 96) : `nb_${crypto.randomUUID()}`;
    const existing = memNotebooks.get(id);
    if (existing && existing.user_id !== input.user_id) {
      throw new Error("Forbidden: You do not own this notebook.");
    }
    const record: PureNotebookRecord = {
      id,
      user_id: input.user_id,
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
        `INSERT INTO vivexa_notebooks (id, user_id, dataset_id, title, cells_json, metadata, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::timestamptz, $8::timestamptz)
         ON CONFLICT (id) DO UPDATE
           SET dataset_id = EXCLUDED.dataset_id,
               title = EXCLUDED.title,
               cells_json = EXCLUDED.cells_json,
               metadata = EXCLUDED.metadata,
               updated_at = EXCLUDED.updated_at
         WHERE vivexa_notebooks.user_id = EXCLUDED.user_id`,
        [
          record.id,
          record.user_id,
          record.dataset_id,
          record.title,
          JSON.stringify(record.cells_json),
          JSON.stringify(record.metadata),
          record.created_at,
          record.updated_at,
        ]
      ).catch(() => {});
    }
    return record;
  },

  async deleteNotebook(id: string, userId: string): Promise<boolean> {
    const existing = memNotebooks.get(id);
    if (existing && existing.user_id !== userId) return false;
    memNotebooks.delete(id);
    if (isPostgresConfigured()) {
      const res = await pgQuery(`DELETE FROM vivexa_notebooks WHERE id = $1 AND user_id = $2`, [id, userId]);
      if (res) return (res.rowCount || 0) > 0;
    }
    return Boolean(existing);
  },

  // ── Forecasts ───────────────────────────────────────────────────────────────
  async createForecast(input: Omit<PureForecastRecord, "id" | "created_at">): Promise<PureForecastRecord> {
    const record: PureForecastRecord = {
      ...input,
      id: `fc_${crypto.randomUUID()}`,
      created_at: new Date().toISOString(),
    };
    memForecasts.set(record.id, record);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_forecasts
         (id, user_id, dataset_id, dataset_name, target_column, date_column, horizon, frequency, model_name,
          confidence_interval, mape_error, rmse_error, mae_error, forecast_values, historical_values, notebook_code, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, $17::timestamptz)`,
        [
          record.id,
          record.user_id,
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
      ).catch(() => {});
    }
    return record;
  },

  async listForecasts(userId: string): Promise<PureForecastRecord[]> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT * FROM vivexa_forecasts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [userId]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          user_id: r.user_id,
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
      .filter((f) => f.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async deleteForecast(id: string, userId: string): Promise<boolean> {
    const existing = memForecasts.get(id);
    if (existing && existing.user_id !== userId) return false;
    memForecasts.delete(id);
    if (isPostgresConfigured()) {
      const res = await pgQuery(`DELETE FROM vivexa_forecasts WHERE id = $1 AND user_id = $2`, [id, userId]);
      if (res) return (res.rowCount || 0) > 0;
    }
    return Boolean(existing);
  },

  // ── Workspaces / Organizations ──────────────────────────────────────────────
  async ensureDefaultWorkspace(user: { id: string; email?: string; full_name?: string }): Promise<PureOrgWorkspace> {
    const existing = await this.listUserWorkspaces(user.id);
    if (existing.length > 0) return existing[0];
    return this.createWorkspace({
      owner_id: user.id,
      owner_email: user.email || `${user.id}@local.vivexa`,
      owner_name: user.full_name || user.email?.split("@")[0] || "Workspace Owner",
      name: "Enterprise Workspace",
    });
  },

  async listUserWorkspaces(userId: string): Promise<PureOrgWorkspace[]> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT DISTINCT w.*
         FROM vivexa_org_workspaces w
         LEFT JOIN vivexa_org_members m ON m.workspace_id = w.id AND m.user_id = $1 AND m.status = 'active'
         WHERE w.owner_id = $1 OR m.user_id = $1
         ORDER BY w.created_at ASC`,
        [userId]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          owner_id: r.owner_id,
          name: r.name,
          slug: r.slug,
          industry: r.industry || "Enterprise Analytics",
          metadata: r.metadata || {},
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at),
        }));
      }
    }
    const memberWsIds = new Set(
      Array.from(memMembers.values())
        .filter((m) => m.user_id === userId && m.status === "active")
        .map((m) => m.workspace_id)
    );
    return Array.from(memWorkspaces.values())
      .filter((w) => w.owner_id === userId || memberWsIds.has(w.id))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  },

  async createWorkspace(input: {
    owner_id: string;
    owner_email: string;
    owner_name: string;
    name: string;
    industry?: string;
  }): Promise<PureOrgWorkspace> {
    const now = new Date().toISOString();
    const id = `ws_${crypto.randomUUID()}`;
    const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${id.slice(3, 9)}`;
    const ws: PureOrgWorkspace = {
      id,
      owner_id: input.owner_id,
      name: input.name.trim().slice(0, 120) || "Enterprise Workspace",
      slug,
      industry: input.industry || "Enterprise Analytics",
      metadata: {},
      created_at: now,
      updated_at: now,
    };
    memWorkspaces.set(ws.id, ws);
    const ownerMember: PureOrgMember = {
      id: `mem_${crypto.randomUUID()}`,
      workspace_id: ws.id,
      user_id: input.owner_id,
      email: input.owner_email,
      full_name: input.owner_name,
      role: "owner",
      department: "Executive",
      status: "active",
      joined_at: now,
    };
    memMembers.set(ownerMember.id, ownerMember);

    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_org_workspaces (id, owner_id, name, slug, industry, metadata, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::timestamptz, $8::timestamptz)`,
        [ws.id, ws.owner_id, ws.name, ws.slug, ws.industry, JSON.stringify(ws.metadata), ws.created_at, ws.updated_at]
      ).catch(() => {});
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
      ).catch(() => {});
    }
    return ws;
  },

  async listWorkspaceMembers(workspaceId: string): Promise<PureOrgMember[]> {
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
          role: r.role || "analyst",
          department: r.department || "Analytics",
          status: r.status || "active",
          joined_at: toIso(r.joined_at),
        }));
      }
    }
    return Array.from(memMembers.values()).filter((m) => m.workspace_id === workspaceId);
  },

  async updateMemberRole(workspaceId: string, memberId: string, role: string): Promise<PureOrgMember | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `UPDATE vivexa_org_members SET role = $3 WHERE id = $1 AND workspace_id = $2 RETURNING *`,
        [memberId, workspaceId, role]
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
          role: r.role,
          department: r.department || "Analytics",
          status: r.status || "active",
          joined_at: toIso(r.joined_at),
        };
      }
    }
    const existing = memMembers.get(memberId);
    if (!existing || existing.workspace_id !== workspaceId) return null;
    existing.role = role;
    return existing;
  },

  async removeMember(workspaceId: string, memberId: string): Promise<boolean> {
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
    const inv: PureOrgInvitation = {
      id: `inv_${crypto.randomUUID()}`,
      workspace_id: input.workspace_id,
      email: input.email.trim().toLowerCase(),
      role: input.role || "analyst",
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
      ).catch(() => {});
    }
    return inv;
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
          role: r.role,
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
        `SELECT * FROM vivexa_org_invitations WHERE LOWER(email) = $1 AND status = 'pending' ORDER BY created_at DESC`,
        [norm]
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          workspace_id: r.workspace_id,
          email: r.email,
          role: r.role,
          department: r.department || "Analytics",
          invited_by: r.invited_by,
          status: r.status,
          expires_at: toIso(r.expires_at),
          created_at: toIso(r.created_at),
        }));
      }
    }
    return Array.from(memInvitations.values()).filter(
      (i) => i.email.toLowerCase() === norm && i.status === "pending"
    );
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

  async acceptInvitation(invitationId: string, user: { id: string; email: string; full_name?: string }): Promise<PureOrgMember | null> {
    let inv: PureOrgInvitation | null = memInvitations.get(invitationId) || null;
    if (!inv && isPostgresConfigured()) {
      const res = await pgQuery<any>(`SELECT * FROM vivexa_org_invitations WHERE id = $1 LIMIT 1`, [invitationId]);
      if (res && res.rows[0]) {
        const r = res.rows[0];
        inv = {
          id: r.id,
          workspace_id: r.workspace_id,
          email: r.email,
          role: r.role,
          department: r.department || "Analytics",
          invited_by: r.invited_by,
          status: r.status,
          expires_at: toIso(r.expires_at),
          created_at: toIso(r.created_at),
        };
      }
    }
    if (!inv || inv.status !== "pending") return null;
    if (inv.email.toLowerCase() !== user.email.trim().toLowerCase()) return null;

    const member: PureOrgMember = {
      id: `mem_${crypto.randomUUID()}`,
      workspace_id: inv.workspace_id,
      user_id: user.id,
      email: user.email.trim().toLowerCase(),
      full_name: user.full_name || user.email.split("@")[0] || "Team Member",
      role: inv.role,
      department: inv.department,
      status: "active",
      joined_at: new Date().toISOString(),
    };
    memMembers.set(member.id, member);
    inv.status = "accepted";

    if (isPostgresConfigured()) {
      await pgQuery(`UPDATE vivexa_org_invitations SET status = 'accepted' WHERE id = $1`, [inv.id]).catch(() => {});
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
      ).catch(() => {});
    }
    return member;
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
          patch.name || null,
          patch.industry || null,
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
};
