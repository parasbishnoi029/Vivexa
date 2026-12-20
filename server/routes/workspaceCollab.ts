import express from "express";
import crypto from "crypto";
import { pgQuery, isPostgresConfigured } from "../db/postgresPool";
import {
  extractRequestedWorkspaceId,
  resolvePureWorkspaceAccess,
} from "../services/orgAccessGuard";
import { logger } from "../utils/logger";

export const workspaceCollabRouter = express.Router();

interface WidgetRecord {
  id: string;
  user_id: string;
  workspace_id: string | null;
  title: string;
  config_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

interface ReportCollabRecord {
  report_id: string;
  workspace_scope: string;
  executive_notes: string;
  action_statuses_json: Record<string, "Approved" | "In Review" | "Deferred">;
  updated_by: string;
  updated_at: string;
}

// Memory cache only used when DATABASE_URL is absent in local dev; STRICT_POSTGRES_ONLY disables fallback.
const memWidgets = new Map<string, WidgetRecord>();
const memReportState = new Map<string, ReportCollabRecord>();

function isStrictPostgresOnly(): boolean {
  return process.env.STRICT_POSTGRES_ONLY === "true";
}

function resolveScopeKey(workspaceId: string | null, userId: string): string {
  return workspaceId ? `ws:${workspaceId}` : `user:${userId}`;
}

function safeId(input: unknown, fallbackPrefix: string): string {
  if (typeof input === "string" && /^[a-zA-Z0-9._:-]{3,120}$/.test(input.trim())) {
    return input.trim();
  }
  return `${fallbackPrefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

// GET /api/v1/workspace-collab/widgets - List custom BI widgets scoped to active organization or personal workspace
workspaceCollabRouter.get("/widgets", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req));
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  try {
    if (isPostgresConfigured()) {
      const result = access.workspaceId
        ? await pgQuery<WidgetRecord>(
            `SELECT id, user_id, workspace_id, title, config_json, created_at, updated_at
             FROM vivexa_dashboard_widgets
             WHERE workspace_id = $1
             ORDER BY updated_at DESC
             LIMIT 100`,
            [access.workspaceId]
          )
        : await pgQuery<WidgetRecord>(
            `SELECT id, user_id, workspace_id, title, config_json, created_at, updated_at
             FROM vivexa_dashboard_widgets
             WHERE user_id = $1 AND workspace_id IS NULL
             ORDER BY updated_at DESC
             LIMIT 100`,
            [user.id]
          );

      if (result) {
        return res.json({
          success: true,
          data: {
            widgets: result.rows.map((r) => ({ ...r.config_json, id: r.id, title: r.title, updatedAt: r.updated_at })),
            storage: "postgresql",
          },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY enabled)." });
      }
    }

    const widgets = Array.from(memWidgets.values())
      .filter((w) =>
        access.workspaceId
          ? w.workspace_id === access.workspaceId
          : w.user_id === user.id && !w.workspace_id
      )
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r.config_json, id: r.id, title: r.title, updatedAt: r.updated_at }));

    return res.json({ success: true, data: { widgets, storage: "memory" } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load dashboard widgets";
    logger.error({ err: message, workspaceId: access.workspaceId }, "collab_widgets_list_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// PUT /api/v1/workspace-collab/widgets/:id - Upsert a shared BI widget (Viewer blocked with 403)
workspaceCollabRouter.put("/widgets/:id", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req), {
    requireWrite: true,
  });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const widgetId = safeId(req.params.id, "widget");
  const rawConfig = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const title = typeof rawConfig.title === "string" ? rawConfig.title.trim().slice(0, 140) : "Untitled Widget";
  const now = new Date().toISOString();

  const sanitizedConfig: Record<string, unknown> = {
    ...rawConfig,
    id: widgetId,
    title,
  };

  try {
    if (isPostgresConfigured()) {
      const result = await pgQuery<WidgetRecord>(
        `INSERT INTO vivexa_dashboard_widgets (id, user_id, workspace_id, title, config_json, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           config_json = EXCLUDED.config_json,
           updated_at = NOW()
         WHERE vivexa_dashboard_widgets.workspace_id IS NOT DISTINCT FROM EXCLUDED.workspace_id
           AND (EXCLUDED.workspace_id IS NOT NULL OR vivexa_dashboard_widgets.user_id = EXCLUDED.user_id)
         RETURNING id, user_id, workspace_id, title, config_json, created_at, updated_at`,
        [widgetId, user.id, access.workspaceId, title, JSON.stringify(sanitizedConfig)]
      );

      if (result) {
        if (result.rows.length === 0) {
          return res.status(403).json({ success: false, error: "Access Denied: Widget belongs to another workspace." });
        }
        const saved = result.rows[0];
        return res.json({
          success: true,
          data: { widget: { ...saved.config_json, id: saved.id, title: saved.title, updatedAt: saved.updated_at } },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY enabled)." });
      }
    }

    const existing = memWidgets.get(widgetId);
    if (existing) {
      if (existing.workspace_id !== access.workspaceId) {
        return res.status(403).json({ success: false, error: "Access Denied: Widget belongs to another workspace." });
      }
      if (!access.workspaceId && existing.user_id !== user.id) {
        return res.status(403).json({ success: false, error: "Access Denied: Widget belongs to another user." });
      }
    }

    const rec: WidgetRecord = {
      id: widgetId,
      user_id: existing?.user_id || user.id,
      workspace_id: access.workspaceId,
      title,
      config_json: sanitizedConfig,
      created_at: existing?.created_at || now,
      updated_at: now,
    };
    memWidgets.set(widgetId, rec);
    return res.json({ success: true, data: { widget: { ...sanitizedConfig, updatedAt: now } } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save widget";
    logger.error({ err: message, widgetId }, "collab_widget_save_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// DELETE /api/v1/workspace-collab/widgets/:id
workspaceCollabRouter.delete("/widgets/:id", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req), {
    requireWrite: true,
  });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const widgetId = safeId(req.params.id, "widget");

  try {
    if (isPostgresConfigured()) {
      const result = access.workspaceId
        ? await pgQuery(
            `DELETE FROM vivexa_dashboard_widgets WHERE id = $1 AND workspace_id = $2 RETURNING id`,
            [widgetId, access.workspaceId]
          )
        : await pgQuery(
            `DELETE FROM vivexa_dashboard_widgets WHERE id = $1 AND user_id = $2 AND workspace_id IS NULL RETURNING id`,
            [widgetId, user.id]
          );

      if (result) {
        if (result.rows.length === 0) {
          return res.status(404).json({ success: false, error: "Widget not found in active workspace." });
        }
        return res.json({ success: true, data: { deleted: true } });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY enabled)." });
      }
    }

    const existing = memWidgets.get(widgetId);
    if (
      !existing ||
      existing.workspace_id !== access.workspaceId ||
      (!access.workspaceId && existing.user_id !== user.id)
    ) {
      return res.status(404).json({ success: false, error: "Widget not found in active workspace." });
    }
    memWidgets.delete(widgetId);
    return res.json({ success: true, data: { deleted: true } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete widget";
    logger.error({ err: message, widgetId }, "collab_widget_delete_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// GET /api/v1/workspace-collab/reports/:reportId/state - Shared notes & action statuses for an executive report
workspaceCollabRouter.get("/reports/:reportId/state", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req));
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const reportId = safeId(req.params.reportId, "rep");
  const scopeKey = resolveScopeKey(access.workspaceId, user.id);

  try {
    if (isPostgresConfigured()) {
      const result = await pgQuery<ReportCollabRecord>(
        `SELECT report_id, workspace_scope, executive_notes, action_statuses_json, updated_by, updated_at
         FROM vivexa_report_collab_state
         WHERE report_id = $1 AND workspace_scope = $2`,
        [reportId, scopeKey]
      );
      if (result) {
        const row = result.rows[0];
        return res.json({
          success: true,
          data: {
            reportId,
            executiveNotes: row?.executive_notes || "",
            actionStatuses: row?.action_statuses_json || {},
            updatedAt: row?.updated_at || null,
            storage: "postgresql",
          },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY enabled)." });
      }
    }

    const row = memReportState.get(`${reportId}::${scopeKey}`);
    return res.json({
      success: true,
      data: {
        reportId,
        executiveNotes: row?.executive_notes || "",
        actionStatuses: row?.action_statuses_json || {},
        updatedAt: row?.updated_at || null,
        storage: "memory",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load report collaboration state";
    logger.error({ err: message, reportId }, "collab_report_state_get_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// PUT /api/v1/workspace-collab/reports/:reportId/state - Save shared notes & action statuses (Viewer blocked with 403)
workspaceCollabRouter.put("/reports/:reportId/state", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req), {
    requireWrite: true,
  });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const reportId = safeId(req.params.reportId, "rep");
  const scopeKey = resolveScopeKey(access.workspaceId, user.id);
  const executiveNotes = typeof req.body?.executiveNotes === "string"
    ? req.body.executiveNotes.slice(0, 10_000)
    : "";

  const allowedStatuses = new Set(["Approved", "In Review", "Deferred"]);
  const actionStatuses: Record<string, "Approved" | "In Review" | "Deferred"> = {};
  if (req.body?.actionStatuses && typeof req.body.actionStatuses === "object" && !Array.isArray(req.body.actionStatuses)) {
    for (const [key, val] of Object.entries(req.body.actionStatuses)) {
      if (/^\d{1,3}$/.test(key) && typeof val === "string" && allowedStatuses.has(val)) {
        actionStatuses[key] = val as "Approved" | "In Review" | "Deferred";
      }
    }
  }

  const now = new Date().toISOString();

  try {
    if (isPostgresConfigured()) {
      const result = await pgQuery<ReportCollabRecord>(
        `INSERT INTO vivexa_report_collab_state (report_id, workspace_scope, executive_notes, action_statuses_json, updated_by, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, NOW())
         ON CONFLICT (report_id, workspace_scope) DO UPDATE SET
           executive_notes = EXCLUDED.executive_notes,
           action_statuses_json = EXCLUDED.action_statuses_json,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
         RETURNING report_id, workspace_scope, executive_notes, action_statuses_json, updated_by, updated_at`,
        [reportId, scopeKey, executiveNotes, JSON.stringify(actionStatuses), user.id]
      );
      if (result) {
        const saved = result.rows[0];
        return res.json({
          success: true,
          data: {
            reportId: saved.report_id,
            executiveNotes: saved.executive_notes,
            actionStatuses: saved.action_statuses_json,
            updatedAt: saved.updated_at,
            storage: "postgresql",
          },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY enabled)." });
      }
    }

    memReportState.set(`${reportId}::${scopeKey}`, {
      report_id: reportId,
      workspace_scope: scopeKey,
      executive_notes: executiveNotes,
      action_statuses_json: actionStatuses,
      updated_by: user.id,
      updated_at: now,
    });
    return res.json({
      success: true,
      data: {
        reportId,
        executiveNotes,
        actionStatuses,
        updatedAt: now,
        storage: "memory",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save report collaboration state";
    logger.error({ err: message, reportId }, "collab_report_state_put_error");
    return res.status(500).json({ success: false, error: message });
  }
});
