import crypto from "crypto";
import { isPostgresConfigured, pgQuery } from "../db/postgresPool";
import { isStrictPostgresOnly } from "../db/strictMode";
import { logger } from "../utils/logger";

export interface PureProjectRecord {
  id: string;
  user_id: string;
  owner_id: string;
  workspace_id?: string | null;
  name: string;
  description: string;
  status: string;
  industry?: string;
  color?: string;
  is_favorite?: boolean;
  is_archived?: boolean;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface PureDatasetRecord {
  id: string;
  user_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  file_name: string;
  file_type: string;
  type: string;
  storage_path: string;
  rows: number;
  cols: number;
  row_count: number;
  column_count: number;
  size_bytes: number;
  file_size_bytes: number;
  quality: number;
  columns_json: string[];
  sample_rows_json: Record<string, any>[];
  parquet_uri?: string | null;
  dataset_hash?: string | null;
  status: string;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface AuditLogEntry {
  id: string;
  user_id: string;
  user_email?: string | null;
  action: string;
  resource_type: string;
  resource_id?: string | null;
  status: string;
  ip_address?: string | null;
  metadata: Record<string, any>;
  created_at: string;
}

export interface ScheduledBriefingRecord {
  id: string;
  user_id: string;
  connector_id?: string | null;
  name: string;
  schedule_cadence: "manual" | "daily" | "weekly";
  cron_expression?: string | null;
  timezone: string;
  dataset_table: string;
  prompt: string;
  webhook_url?: string | null;
  recipient_email?: string | null;
  last_run_at?: string | null;
  last_certificate_id?: string | null;
  last_summary?: string | null;
  last_status: string;
  last_payload?: Record<string, any> | null;
  created_at: string;
  updated_at: string;
}

export interface PureReportRecord {
  id: string;
  user_id: string;
  workspace_id?: string | null;
  dataset_id?: string | null;
  title: string;
  format: string;
  type: string;
  report_type: string;
  content: string;
  content_json: Record<string, any>;
  certificate_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ComplianceSettingsRecord {
  organization_id: string;
  retention_days: number;
  siem_webhook_url?: string | null;
  siem_provider?: string | null;
  siem_enabled: boolean;
  encrypted_siem_token?: string | null;
  scim_enabled: boolean;
  encrypted_scim_token?: string | null;
  updated_at: string;
}

export function isSupabaseConfigured(): boolean {
  if ((process.env.PURE_POSTGRES_MODE || "").trim().toLowerCase() === "true") {
    return false;
  }
  const url = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ""
  ).trim();
  // Server-side storage & table persistence requires a server service key (anon key cannot bypass RLS for SSO/local users)
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
  ).trim();
  return Boolean(
    url &&
      serviceKey &&
      !url.includes("placeholder.supabase.") &&
      serviceKey !== "placeholder" &&
      serviceKey !== "unconfigured"
  );
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function shouldUsePurePostgresMode(userId?: string): boolean {
  if (!isSupabaseConfigured()) return true;
  if (typeof userId === "string" && userId.trim().length > 0 && !UUID_REGEX.test(userId.trim())) {
    return true;
  }
  return false;
}

// Local dev fallback maps (only used when neither DATABASE_URL nor Supabase is configured)
const memProjects = new Map<string, PureProjectRecord>();
const memDatasets = new Map<string, PureDatasetRecord>();
const memAuditLogs: AuditLogEntry[] = [];
const memBriefings = new Map<string, ScheduledBriefingRecord>();
const memReports = new Map<string, PureReportRecord>();
const memCompliance = new Map<string, ComplianceSettingsRecord>();

function mapProjectRow(row: any): PureProjectRecord {
  const tags: string[] = Array.isArray(row.tags) ? row.tags : [];
  const industryTag = tags.find((t) => typeof t === "string" && t.startsWith("industry:"));
  const colorTag = tags.find((t) => typeof t === "string" && t.startsWith("color:"));
  const status = row.status || "Active";
  return {
    id: row.id,
    user_id: row.user_id,
    owner_id: row.user_id,
    workspace_id: row.workspace_id || null,
    name: row.name,
    description: row.description || "",
    status,
    industry: industryTag ? industryTag.slice("industry:".length) : tags.find((t) => !t.startsWith("__") && !t.includes(":")) || "finance",
    color: colorTag ? colorTag.slice("color:".length) : "indigo",
    is_favorite: tags.includes("__favorite__"),
    is_archived: status === "Archived",
    tags,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapDatasetRow(row: any): PureDatasetRecord {
  const rowCount = Number(row.row_count || 0);
  const colCount = Number(row.column_count || 0);
  const sizeBytes = Number(row.file_size_bytes || 0);
  return {
    id: row.id,
    user_id: row.user_id,
    workspace_id: row.workspace_id || null,
    project_id: row.project_id || null,
    name: row.name,
    file_name: row.file_name,
    file_type: row.file_type || "csv",
    type: row.file_type || "csv",
    storage_path: row.parquet_uri || "",
    rows: rowCount,
    cols: colCount,
    row_count: rowCount,
    column_count: colCount,
    size_bytes: sizeBytes,
    file_size_bytes: sizeBytes,
    quality: 100,
    columns_json: Array.isArray(row.columns_json) ? row.columns_json : [],
    sample_rows_json: Array.isArray(row.sample_rows_json) ? row.sample_rows_json : [],
    parquet_uri: row.parquet_uri || null,
    dataset_hash: row.dataset_hash || null,
    status: row.status || "ready",
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapBriefingRow(row: any): ScheduledBriefingRecord {
  return {
    id: row.id,
    user_id: row.user_id,
    connector_id: row.connector_id || null,
    name: row.name,
    schedule_cadence: (row.schedule_cadence || "weekly") as "manual" | "daily" | "weekly",
    cron_expression: row.cron_expression || null,
    timezone: row.timezone || "UTC",
    dataset_table: row.dataset_table,
    prompt: row.prompt || "",
    webhook_url: row.webhook_url || null,
    recipient_email: row.recipient_email || null,
    last_run_at: row.last_run_at ? new Date(row.last_run_at).toISOString() : null,
    last_certificate_id: row.last_certificate_id || null,
    last_summary: row.last_summary || null,
    last_status: row.last_status || "idle",
    last_payload: row.last_payload || null,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapReportRow(row: any): PureReportRecord {
  const contentObj =
    row.content_json && typeof row.content_json === "object"
      ? row.content_json
      : typeof row.content_json === "string"
        ? (() => {
            try {
              return JSON.parse(row.content_json);
            } catch {
              return { executive_summary: row.content_json };
            }
          })()
        : {};
  const reportType = row.report_type || "AI C-Suite Strategy Report";
  return {
    id: row.id,
    user_id: row.user_id,
    workspace_id: row.workspace_id || null,
    dataset_id: row.dataset_id || null,
    title: row.title,
    format: row.format || "Senior Data Scientist C-Suite Briefing",
    type: reportType,
    report_type: reportType,
    content: JSON.stringify(contentObj),
    content_json: contentObj,
    certificate_id: row.certificate_id || null,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export const PurePostgresStore = {
  // ── Projects ────────────────────────────────────────────────────────────────
  async listProjects(userId: string, options?: { workspaceId?: string | null; isPersonalWorkspace?: boolean }): Promise<PureProjectRecord[]> {
    const wsId = options?.workspaceId || null;
    if (isPostgresConfigured()) {
      const res = wsId && !options?.isPersonalWorkspace
        ? await pgQuery<any>(
            `SELECT id, user_id, workspace_id, name, description, status, tags, created_at, updated_at
             FROM vivexa_projects WHERE workspace_id = $1 ORDER BY updated_at DESC`,
            [wsId]
          )
        : wsId && options?.isPersonalWorkspace
          ? await pgQuery<any>(
              `SELECT id, user_id, workspace_id, name, description, status, tags, created_at, updated_at
               FROM vivexa_projects WHERE user_id = $1 AND (workspace_id IS NULL OR workspace_id = $2) ORDER BY updated_at DESC`,
              [userId, wsId]
            )
          : await pgQuery<any>(
              `SELECT id, user_id, workspace_id, name, description, status, tags, created_at, updated_at
               FROM vivexa_projects WHERE user_id = $1 ORDER BY updated_at DESC`,
              [userId]
            );
      if (res) return res.rows.map(mapProjectRow);
    }
    return Array.from(memProjects.values())
      .filter((p) => {
        if (wsId && !options?.isPersonalWorkspace) return p.workspace_id === wsId;
        if (wsId && options?.isPersonalWorkspace) return p.user_id === userId && (!p.workspace_id || p.workspace_id === wsId);
        return p.user_id === userId;
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async getProject(id: string): Promise<PureProjectRecord | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT id, user_id, workspace_id, name, description, status, tags, created_at, updated_at
         FROM vivexa_projects WHERE id = $1 LIMIT 1`,
        [id]
      );
      if (res) return res.rows[0] ? mapProjectRow(res.rows[0]) : null;
    }
    return memProjects.get(id) || null;
  },

  async createProject(input: {
    user_id: string;
    workspace_id?: string | null;
    name: string;
    description?: string;
    status?: string;
    tags?: string[];
  }): Promise<PureProjectRecord> {
    const now = new Date().toISOString();
    const record: PureProjectRecord = {
      id: `proj_${crypto.randomUUID()}`,
      user_id: input.user_id,
      owner_id: input.user_id,
      workspace_id: input.workspace_id || null,
      name: input.name.trim(),
      description: input.description || "",
      status: input.status || "Active",
      tags: input.tags || [],
      created_at: now,
      updated_at: now,
    };
    memProjects.set(record.id, record);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_projects (id, user_id, workspace_id, name, description, status, tags, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9::timestamptz)`,
        [
          record.id,
          record.user_id,
          record.workspace_id,
          record.name,
          record.description,
          record.status,
          JSON.stringify(record.tags),
          record.created_at,
          record.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "upsert_project" }, "pure_pg_write_failed");
      });
    }
    return record;
  },

  async updateProject(
    id: string,
    patch: Partial<Pick<PureProjectRecord, "name" | "description" | "status" | "tags" | "industry" | "color" | "is_favorite" | "is_archived">>
  ): Promise<PureProjectRecord | null> {
    const existing = await this.getProject(id);
    if (!existing) return null;
    let nextTags = Array.isArray(patch.tags) ? [...patch.tags] : [...(existing.tags || [])];
    if (patch.is_favorite !== undefined) {
      nextTags = nextTags.filter((t) => t !== "__favorite__");
      if (patch.is_favorite) nextTags.push("__favorite__");
    }
    if (patch.industry !== undefined) {
      nextTags = nextTags.filter((t) => !t.startsWith("industry:"));
      if (patch.industry) nextTags.push(`industry:${patch.industry}`);
    }
    if (patch.color !== undefined) {
      nextTags = nextTags.filter((t) => !t.startsWith("color:"));
      if (patch.color) nextTags.push(`color:${patch.color}`);
    }
    const nextStatus =
      patch.status !== undefined
        ? patch.status
        : patch.is_archived !== undefined
          ? patch.is_archived
            ? "Archived"
            : "Active"
          : existing.status;

    const updated: PureProjectRecord = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      status: nextStatus,
      industry: patch.industry !== undefined ? patch.industry : existing.industry,
      color: patch.color !== undefined ? patch.color : existing.color,
      is_favorite: patch.is_favorite !== undefined ? patch.is_favorite : nextTags.includes("__favorite__"),
      is_archived: nextStatus === "Archived",
      tags: nextTags,
      updated_at: new Date().toISOString(),
    };
    if (isPostgresConfigured()) {
      await pgQuery(
        `UPDATE vivexa_projects
         SET name = $2, description = $3, status = $4, tags = $5::jsonb, updated_at = $6::timestamptz
         WHERE id = $1`,
        [
          id,
          updated.name,
          updated.description,
          updated.status,
          JSON.stringify(updated.tags || []),
          updated.updated_at,
        ]
      );
    } else {
      memProjects.set(id, updated);
    }
    return updated;
  },

  async deleteProject(id: string): Promise<boolean> {
    const deletedMem = memProjects.delete(id);
    if (isPostgresConfigured()) {
      const res = await pgQuery(`DELETE FROM vivexa_projects WHERE id = $1`, [id]);
      if (res) return (res.rowCount || 0) > 0 || deletedMem;
    }
    return deletedMem;
  },

  // ── Datasets ────────────────────────────────────────────────────────────────
  async listDatasets(userId: string, options?: { workspaceId?: string | null; isPersonalWorkspace?: boolean }): Promise<PureDatasetRecord[]> {
    const wsId = options?.workspaceId || null;
    if (isPostgresConfigured()) {
      const res = wsId && !options?.isPersonalWorkspace
        ? await pgQuery<any>(
            `SELECT id, user_id, workspace_id, project_id, name, file_name, file_type, row_count, column_count,
                    file_size_bytes, columns_json, sample_rows_json, parquet_uri, dataset_hash, status, created_at, updated_at
             FROM vivexa_datasets WHERE workspace_id = $1 ORDER BY created_at DESC`,
            [wsId]
          )
        : wsId && options?.isPersonalWorkspace
          ? await pgQuery<any>(
              `SELECT id, user_id, workspace_id, project_id, name, file_name, file_type, row_count, column_count,
                      file_size_bytes, columns_json, sample_rows_json, parquet_uri, dataset_hash, status, created_at, updated_at
               FROM vivexa_datasets WHERE user_id = $1 AND (workspace_id IS NULL OR workspace_id = $2) ORDER BY created_at DESC`,
              [userId, wsId]
            )
          : await pgQuery<any>(
              `SELECT id, user_id, workspace_id, project_id, name, file_name, file_type, row_count, column_count,
                      file_size_bytes, columns_json, sample_rows_json, parquet_uri, dataset_hash, status, created_at, updated_at
               FROM vivexa_datasets WHERE user_id = $1 ORDER BY created_at DESC`,
              [userId]
            );
      if (res) return res.rows.map(mapDatasetRow);
    }
    return Array.from(memDatasets.values())
      .filter((d) => {
        if (wsId && !options?.isPersonalWorkspace) return d.workspace_id === wsId;
        if (wsId && options?.isPersonalWorkspace) return d.user_id === userId && (!d.workspace_id || d.workspace_id === wsId);
        return d.user_id === userId;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async getDataset(id: string, userId?: string): Promise<PureDatasetRecord | null> {
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery<any>(
            `SELECT id, user_id, workspace_id, project_id, name, file_name, file_type, row_count, column_count,
                    file_size_bytes, columns_json, sample_rows_json, parquet_uri, dataset_hash, status, created_at, updated_at
             FROM vivexa_datasets WHERE id = $1 AND user_id = $2 LIMIT 1`,
            [id, userId]
          )
        : await pgQuery<any>(
            `SELECT id, user_id, workspace_id, project_id, name, file_name, file_type, row_count, column_count,
                    file_size_bytes, columns_json, sample_rows_json, parquet_uri, dataset_hash, status, created_at, updated_at
             FROM vivexa_datasets WHERE id = $1 LIMIT 1`,
            [id]
          );
      if (res) return res.rows[0] ? mapDatasetRow(res.rows[0]) : null;
    }
    const found = memDatasets.get(id) || null;
    if (found && userId && found.user_id !== userId) return null;
    return found;
  },

  async createDataset(input: {
    user_id: string;
    workspace_id?: string | null;
    project_id?: string | null;
    name: string;
    file_name: string;
    file_type: string;
    row_count: number;
    column_count: number;
    file_size_bytes: number;
    quality?: number;
    columns_json: string[];
    sample_rows_json: Record<string, any>[];
    parquet_uri?: string | null;
    dataset_hash?: string | null;
  }): Promise<PureDatasetRecord> {
    const now = new Date().toISOString();
    const record: PureDatasetRecord = {
      id: `ds_${crypto.randomUUID()}`,
      user_id: input.user_id,
      workspace_id: input.workspace_id || null,
      project_id: input.project_id || null,
      name: input.name,
      file_name: input.file_name,
      file_type: input.file_type || "csv",
      type: input.file_type || "csv",
      storage_path: input.parquet_uri || "",
      rows: input.row_count,
      cols: input.column_count,
      row_count: input.row_count,
      column_count: input.column_count,
      size_bytes: input.file_size_bytes,
      file_size_bytes: input.file_size_bytes,
      quality: input.quality ?? 100,
      columns_json: input.columns_json,
      sample_rows_json: input.sample_rows_json.slice(0, 200),
      parquet_uri: input.parquet_uri || null,
      dataset_hash: input.dataset_hash || null,
      status: "ready",
      metadata: {
        row_count: input.row_count,
        column_count: input.column_count,
        file_size: input.file_size_bytes,
        data_quality_score: input.quality ?? 100,
        upload_time: now,
      },
      created_at: now,
      updated_at: now,
    };
    memDatasets.set(record.id, record);
    if (isPostgresConfigured()) {
      try {
        await pgQuery(
          `INSERT INTO vivexa_datasets
           (id, user_id, workspace_id, project_id, name, file_name, file_type, row_count, column_count, file_size_bytes,
            columns_json, sample_rows_json, parquet_uri, dataset_hash, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, $15, $16::timestamptz, $17::timestamptz)`,
          [
            record.id,
            record.user_id,
            record.workspace_id,
            record.project_id,
            record.name,
            record.file_name,
            record.file_type,
            record.row_count,
            record.column_count,
            record.file_size_bytes,
            JSON.stringify(record.columns_json),
            JSON.stringify(record.sample_rows_json),
            record.parquet_uri,
            record.dataset_hash,
            record.status,
            record.created_at,
            record.updated_at,
          ]
        );
      } catch (err: any) {
        logger.error({ err: err?.message || err, datasetId: record.id }, "Failed to persist dataset record to Postgres");
        if (isStrictPostgresOnly()) {
          memDatasets.delete(record.id);
          throw new Error(`Failed to save dataset metadata: ${err?.message || "Database write error"}`);
        }
      }
    }
    return record;
  },

  async updateDataset(
    id: string,
    patch: Partial<{
      name: string;
      row_count: number;
      column_count: number;
      file_size_bytes: number;
      quality: number;
      columns_json: string[];
      sample_rows_json: Record<string, any>[];
      parquet_uri: string | null;
      dataset_hash: string | null;
      status: string;
    }>
  ): Promise<PureDatasetRecord | null> {
    const existing = await this.getDataset(id);
    if (!existing) return null;
    const updated: PureDatasetRecord = {
      ...existing,
      name: patch.name !== undefined ? patch.name : existing.name,
      row_count: patch.row_count ?? existing.row_count,
      rows: patch.row_count ?? existing.row_count,
      column_count: patch.column_count ?? existing.column_count,
      cols: patch.column_count ?? existing.column_count,
      file_size_bytes: patch.file_size_bytes ?? existing.file_size_bytes,
      size_bytes: patch.file_size_bytes ?? existing.file_size_bytes,
      quality: patch.quality ?? existing.quality,
      columns_json: patch.columns_json ?? existing.columns_json,
      sample_rows_json: patch.sample_rows_json ? patch.sample_rows_json.slice(0, 200) : existing.sample_rows_json,
      parquet_uri: patch.parquet_uri !== undefined ? patch.parquet_uri : existing.parquet_uri,
      storage_path:
        patch.parquet_uri !== undefined ? patch.parquet_uri || "" : existing.storage_path,
      dataset_hash: patch.dataset_hash !== undefined ? patch.dataset_hash : existing.dataset_hash,
      status: patch.status ?? existing.status,
      updated_at: new Date().toISOString(),
    };
    if (isPostgresConfigured()) {
      await pgQuery(
        `UPDATE vivexa_datasets
         SET name = $2, row_count = $3, column_count = $4, file_size_bytes = $5, columns_json = $6::jsonb,
             sample_rows_json = $7::jsonb, parquet_uri = $8, dataset_hash = $9, status = $10, updated_at = $11::timestamptz
         WHERE id = $1`,
        [
          id,
          updated.name,
          updated.row_count,
          updated.column_count,
          updated.file_size_bytes,
          JSON.stringify(updated.columns_json),
          JSON.stringify(updated.sample_rows_json),
          updated.parquet_uri,
          updated.dataset_hash,
          updated.status,
          updated.updated_at,
        ]
      );
    } else {
      memDatasets.set(id, updated);
    }
    return updated;
  },

  async deleteDataset(id: string, userId?: string): Promise<boolean> {
    const existing = memDatasets.get(id);
    const deletedMem = Boolean(existing && (!userId || existing.user_id === userId) && memDatasets.delete(id));
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery(`DELETE FROM vivexa_datasets WHERE id = $1 AND user_id = $2`, [id, userId])
        : await pgQuery(`DELETE FROM vivexa_datasets WHERE id = $1`, [id]);
      if (res) return (res.rowCount || 0) > 0 || deletedMem;
    }
    return deletedMem;
  },

  // ── Immutable Audit Logs ────────────────────────────────────────────────────
  async appendAuditLog(input: {
    user_id: string;
    user_email?: string | null;
    action: string;
    resource_type: string;
    resource_id?: string | null;
    status?: string;
    ip_address?: string | null;
    metadata?: Record<string, any>;
  }): Promise<AuditLogEntry> {
    const entry: AuditLogEntry = {
      id: `aud_${crypto.randomUUID()}`,
      user_id: input.user_id || "system",
      user_email: input.user_email || null,
      action: input.action.slice(0, 120),
      resource_type: input.resource_type.slice(0, 80),
      resource_id: input.resource_id ? String(input.resource_id).slice(0, 160) : null,
      status: input.status || "success",
      ip_address: input.ip_address || null,
      metadata: input.metadata || {},
      created_at: new Date().toISOString(),
    };

    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_audit_logs
         (id, user_id, user_email, action, resource_type, resource_id, status, ip_address, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz)`,
        [
          entry.id,
          entry.user_id,
          entry.user_email,
          entry.action,
          entry.resource_type,
          entry.resource_id,
          entry.status,
          entry.ip_address,
          JSON.stringify(entry.metadata),
          entry.created_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "insert_audit_log" }, "pure_pg_write_failed");
      });
    }

    memAuditLogs.unshift(entry);
    if (memAuditLogs.length > 2000) memAuditLogs.length = 2000;
    return entry;
  },

  async listAuditLogs(options?: {
    limit?: number;
    action?: string;
    userId?: string;
    sinceIso?: string;
  }): Promise<AuditLogEntry[]> {
    const limit = Math.min(5000, Math.max(1, options?.limit || 200));
    if (isPostgresConfigured()) {
      const clauses: string[] = [];
      const params: any[] = [];
      if (options?.action) {
        params.push(options.action);
        clauses.push(`action = $${params.length}`);
      }
      if (options?.userId) {
        params.push(options.userId);
        clauses.push(`user_id = $${params.length}`);
      }
      if (options?.sinceIso) {
        params.push(options.sinceIso);
        clauses.push(`created_at >= $${params.length}::timestamptz`);
      }
      params.push(limit);
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const res = await pgQuery<any>(
        `SELECT id, user_id, user_email, action, resource_type, resource_id, status, ip_address, metadata, created_at
         FROM vivexa_audit_logs ${whereSql} ORDER BY created_at DESC LIMIT $${params.length}`,
        params
      );
      if (res) {
        return res.rows.map((r) => ({
          id: r.id,
          user_id: r.user_id,
          user_email: r.user_email || null,
          action: r.action,
          resource_type: r.resource_type,
          resource_id: r.resource_id || null,
          status: r.status || "success",
          ip_address: r.ip_address || null,
          metadata: r.metadata || {},
          created_at: new Date(r.created_at).toISOString(),
        }));
      }
    }

    return memAuditLogs
      .filter((row) => {
        if (options?.action && row.action !== options.action) return false;
        if (options?.userId && row.user_id !== options.userId) return false;
        if (options?.sinceIso && row.created_at < options.sinceIso) return false;
        return true;
      })
      .slice(0, limit);
  },

  async purgeAuditLogsOlderThan(days: number): Promise<number> {
    const safeDays = Math.max(1, Math.min(3650, Math.floor(days)));
    const cutoffIso = new Date(Date.now() - safeDays * 86_400_000).toISOString();
    let purged = 0;

    if (isPostgresConfigured()) {
      const res = await pgQuery(
        `DELETE FROM vivexa_audit_logs WHERE created_at < $1::timestamptz`,
        [cutoffIso]
      );
      purged += res?.rowCount || 0;
    }

    const beforeMem = memAuditLogs.length;
    for (let i = memAuditLogs.length - 1; i >= 0; i--) {
      if (memAuditLogs[i].created_at < cutoffIso) {
        memAuditLogs.splice(i, 1);
      }
    }
    if (!isPostgresConfigured()) {
      purged += beforeMem - memAuditLogs.length;
    }
    return purged;
  },

  // ── Compliance Settings ─────────────────────────────────────────────────────
  async getComplianceSettings(orgId: string = "default_org"): Promise<ComplianceSettingsRecord> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(
        `SELECT organization_id, retention_days, siem_webhook_url, siem_provider, siem_enabled,
                encrypted_siem_token, scim_enabled, encrypted_scim_token, updated_at
         FROM vivexa_compliance_settings WHERE organization_id = $1 LIMIT 1`,
        [orgId]
      );
      if (res?.rows?.[0]) {
        const r = res.rows[0];
        return {
          organization_id: r.organization_id,
          retention_days: Number(r.retention_days || 365),
          siem_webhook_url: r.siem_webhook_url || null,
          siem_provider: r.siem_provider || "generic_https",
          siem_enabled: Boolean(r.siem_enabled),
          encrypted_siem_token: r.encrypted_siem_token || null,
          scim_enabled: Boolean(r.scim_enabled),
          encrypted_scim_token: r.encrypted_scim_token || null,
          updated_at: new Date(r.updated_at).toISOString(),
        };
      }
    }

    return (
      memCompliance.get(orgId) || {
        organization_id: orgId,
        retention_days: 365,
        siem_webhook_url: null,
        siem_provider: "generic_https",
        siem_enabled: false,
        encrypted_siem_token: null,
        scim_enabled: false,
        encrypted_scim_token: null,
        updated_at: new Date().toISOString(),
      }
    );
  },

  async upsertComplianceSettings(
    orgId: string,
    patch: Partial<Omit<ComplianceSettingsRecord, "organization_id" | "updated_at">>
  ): Promise<ComplianceSettingsRecord> {
    const existing = await this.getComplianceSettings(orgId);
    const merged: ComplianceSettingsRecord = {
      ...existing,
      ...patch,
      organization_id: orgId,
      retention_days: Math.max(7, Math.min(3650, Number(patch.retention_days ?? existing.retention_days ?? 365))),
      updated_at: new Date().toISOString(),
    };
    memCompliance.set(orgId, merged);

    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_compliance_settings
         (organization_id, retention_days, siem_webhook_url, siem_provider, siem_enabled,
          encrypted_siem_token, scim_enabled, encrypted_scim_token, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
         ON CONFLICT (organization_id) DO UPDATE SET
           retention_days = EXCLUDED.retention_days,
           siem_webhook_url = EXCLUDED.siem_webhook_url,
           siem_provider = EXCLUDED.siem_provider,
           siem_enabled = EXCLUDED.siem_enabled,
           encrypted_siem_token = COALESCE(EXCLUDED.encrypted_siem_token, vivexa_compliance_settings.encrypted_siem_token),
           scim_enabled = EXCLUDED.scim_enabled,
           encrypted_scim_token = COALESCE(EXCLUDED.encrypted_scim_token, vivexa_compliance_settings.encrypted_scim_token),
           updated_at = EXCLUDED.updated_at`,
        [
          merged.organization_id,
          merged.retention_days,
          merged.siem_webhook_url || null,
          merged.siem_provider || "generic_https",
          merged.siem_enabled,
          merged.encrypted_siem_token || null,
          merged.scim_enabled,
          merged.encrypted_scim_token || null,
          merged.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "upsert_compliance_settings" }, "pure_pg_write_failed");
      });
    }
    return merged;
  },

  // ── Scheduled Board Briefings ───────────────────────────────────────────────
  async listScheduledBriefings(userId?: string): Promise<ScheduledBriefingRecord[]> {
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery<any>(
            `SELECT * FROM vivexa_scheduled_briefings WHERE user_id = $1 ORDER BY created_at DESC`,
            [userId]
          )
        : await pgQuery<any>(`SELECT * FROM vivexa_scheduled_briefings ORDER BY created_at DESC`);
      if (res) return res.rows.map(mapBriefingRow);
    }
    return Array.from(memBriefings.values())
      .filter((b) => (!userId ? true : b.user_id === userId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async getScheduledBriefing(id: string): Promise<ScheduledBriefingRecord | null> {
    if (isPostgresConfigured()) {
      const res = await pgQuery<any>(`SELECT * FROM vivexa_scheduled_briefings WHERE id = $1 LIMIT 1`, [id]);
      if (res) return res.rows[0] ? mapBriefingRow(res.rows[0]) : null;
    }
    return memBriefings.get(id) || null;
  },

  async createScheduledBriefing(input: {
    user_id: string;
    connector_id?: string | null;
    name: string;
    schedule_cadence: "manual" | "daily" | "weekly";
    cron_expression?: string | null;
    timezone?: string;
    dataset_table: string;
    prompt?: string;
    webhook_url?: string | null;
    recipient_email?: string | null;
  }): Promise<ScheduledBriefingRecord> {
    const now = new Date().toISOString();
    const record: ScheduledBriefingRecord = {
      id: `brf_${crypto.randomUUID()}`,
      user_id: input.user_id,
      connector_id: input.connector_id || null,
      name: input.name.trim().slice(0, 140),
      schedule_cadence: input.schedule_cadence,
      cron_expression: input.cron_expression ? input.cron_expression.trim().slice(0, 80) : null,
      timezone: (input.timezone || "UTC").trim().slice(0, 80),
      dataset_table: input.dataset_table.trim().slice(0, 120),
      prompt: (input.prompt || "").slice(0, 2000),
      webhook_url: input.webhook_url || null,
      recipient_email: input.recipient_email || null,
      last_run_at: null,
      last_certificate_id: null,
      last_summary: null,
      last_status: "idle",
      last_payload: null,
      created_at: now,
      updated_at: now,
    };
    memBriefings.set(record.id, record);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_scheduled_briefings
         (id, user_id, connector_id, name, schedule_cadence, cron_expression, timezone, dataset_table, prompt, webhook_url, recipient_email, last_status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz, $14::timestamptz)`,
        [
          record.id,
          record.user_id,
          record.connector_id,
          record.name,
          record.schedule_cadence,
          record.cron_expression,
          record.timezone,
          record.dataset_table,
          record.prompt,
          record.webhook_url,
          record.recipient_email,
          record.last_status,
          record.created_at,
          record.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "create_scheduled_briefing" }, "pure_pg_write_failed");
      });
    }
    return record;
  },

  async updateScheduledBriefing(
    id: string,
    patch: Partial<ScheduledBriefingRecord>
  ): Promise<ScheduledBriefingRecord | null> {
    const existing = await this.getScheduledBriefing(id);
    if (!existing) return null;
    const updated: ScheduledBriefingRecord = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    memBriefings.set(id, updated);
    if (isPostgresConfigured()) {
      await pgQuery(
        `UPDATE vivexa_scheduled_briefings
         SET name = $2, schedule_cadence = $3, cron_expression = $4, timezone = $5, dataset_table = $6, prompt = $7, webhook_url = $8,
             recipient_email = $9, last_run_at = $10::timestamptz, last_certificate_id = $11, last_summary = $12,
             last_status = $13, last_payload = $14::jsonb, updated_at = $15::timestamptz
         WHERE id = $1`,
        [
          id,
          updated.name,
          updated.schedule_cadence,
          updated.cron_expression || null,
          updated.timezone || "UTC",
          updated.dataset_table,
          updated.prompt,
          updated.webhook_url || null,
          updated.recipient_email || null,
          updated.last_run_at || null,
          updated.last_certificate_id || null,
          updated.last_summary || null,
          updated.last_status,
          updated.last_payload ? JSON.stringify(updated.last_payload) : null,
          updated.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "update_scheduled_briefing" }, "pure_pg_write_failed");
      });
    }
    return updated;
  },

  async deleteScheduledBriefing(id: string, userId: string): Promise<boolean> {
    const existing = await this.getScheduledBriefing(id);
    if (!existing || existing.user_id !== userId) return false;
    memBriefings.delete(id);
    if (isPostgresConfigured()) {
      await pgQuery(`DELETE FROM vivexa_scheduled_briefings WHERE id = $1 AND user_id = $2`, [id, userId]).catch(
        () => {}
      );
    }
    return true;
  },

  // ── Saved Executive Reports (Zero-Supabase Pure-Postgres Mode) ─────────────
  async listReports(userId: string, options?: { workspaceId?: string | null; isPersonalWorkspace?: boolean }): Promise<PureReportRecord[]> {
    const wsId = options?.workspaceId || null;
    if (isPostgresConfigured()) {
      const res = wsId && !options?.isPersonalWorkspace
        ? await pgQuery<any>(
            `SELECT id, user_id, workspace_id, dataset_id, title, format, report_type, content_json, certificate_id, created_at, updated_at
             FROM vivexa_reports WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200`,
            [wsId]
          )
        : wsId && options?.isPersonalWorkspace
          ? await pgQuery<any>(
              `SELECT id, user_id, workspace_id, dataset_id, title, format, report_type, content_json, certificate_id, created_at, updated_at
               FROM vivexa_reports WHERE user_id = $1 AND (workspace_id IS NULL OR workspace_id = $2) ORDER BY created_at DESC LIMIT 200`,
              [userId, wsId]
            )
          : await pgQuery<any>(
              `SELECT id, user_id, workspace_id, dataset_id, title, format, report_type, content_json, certificate_id, created_at, updated_at
               FROM vivexa_reports WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`,
              [userId]
            );
      if (res) return res.rows.map(mapReportRow);
    }
    return Array.from(memReports.values())
      .filter((r) => {
        if (wsId && !options?.isPersonalWorkspace) return r.workspace_id === wsId;
        if (wsId && options?.isPersonalWorkspace) return r.user_id === userId && (!r.workspace_id || r.workspace_id === wsId);
        return r.user_id === userId;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async getReport(id: string, userId?: string): Promise<PureReportRecord | null> {
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery<any>(
            `SELECT id, user_id, workspace_id, dataset_id, title, format, report_type, content_json, certificate_id, created_at, updated_at
             FROM vivexa_reports WHERE id = $1 AND user_id = $2 LIMIT 1`,
            [id, userId]
          )
        : await pgQuery<any>(
            `SELECT id, user_id, workspace_id, dataset_id, title, format, report_type, content_json, certificate_id, created_at, updated_at
             FROM vivexa_reports WHERE id = $1 LIMIT 1`,
            [id]
          );
      if (res) return res.rows[0] ? mapReportRow(res.rows[0]) : null;
    }
    const found = memReports.get(id) || null;
    if (!found) return null;
    if (userId && found.user_id !== userId) return null;
    return found;
  },

  async createReport(input: {
    user_id: string;
    workspace_id?: string | null;
    dataset_id?: string | null;
    title: string;
    format?: string;
    report_type?: string;
    content_json: Record<string, any>;
    certificate_id?: string | null;
  }): Promise<PureReportRecord> {
    const now = new Date().toISOString();
    const reportType = (input.report_type || "AI C-Suite Strategy Report").slice(0, 120);
    const record: PureReportRecord = {
      id: `rep_${crypto.randomUUID()}`,
      user_id: input.user_id,
      workspace_id: input.workspace_id || null,
      dataset_id: input.dataset_id || null,
      title: input.title.trim().slice(0, 220),
      format: (input.format || "Senior Data Scientist C-Suite Briefing").slice(0, 140),
      type: reportType,
      report_type: reportType,
      content: JSON.stringify(input.content_json || {}),
      content_json: input.content_json || {},
      certificate_id: input.certificate_id || null,
      created_at: now,
      updated_at: now,
    };
    memReports.set(record.id, record);
    if (isPostgresConfigured()) {
      await pgQuery(
        `INSERT INTO vivexa_reports
         (id, user_id, workspace_id, dataset_id, title, format, report_type, content_json, certificate_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10::timestamptz, $11::timestamptz)`,
        [
          record.id,
          record.user_id,
          record.workspace_id,
          record.dataset_id,
          record.title,
          record.format,
          record.report_type,
          JSON.stringify(record.content_json),
          record.certificate_id,
          record.created_at,
          record.updated_at,
        ]
      ).catch((err) => {
        logger.error({ err: (err as Error)?.message || String(err), op: "upsert_report" }, "pure_pg_write_failed");
      });
    }
    return record;
  },

  async deleteReport(id: string, userId?: string): Promise<boolean> {
    const existing = await this.getReport(id, userId);
    if (!existing) return false;
    const deletedMem = memReports.delete(id);
    if (isPostgresConfigured()) {
      const res = userId
        ? await pgQuery(`DELETE FROM vivexa_reports WHERE id = $1 AND user_id = $2`, [id, userId])
        : await pgQuery(`DELETE FROM vivexa_reports WHERE id = $1`, [id]);
      if (res) return (res.rowCount || 0) > 0 || deletedMem;
    }
    return deletedMem || Boolean(existing);
  },
};
