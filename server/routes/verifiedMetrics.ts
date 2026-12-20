import express from "express";
import crypto from "crypto";
import { pgQuery, isPostgresConfigured } from "../db/postgresPool";
import { isStrictPostgresOnly } from "../db/strictMode";
import {
  extractRequestedWorkspaceId,
  resolvePureWorkspaceAccess,
} from "../services/orgAccessGuard";
import { createAuditCertificate } from "../services/auditCertificateService";
import { logger } from "../utils/logger";

export const verifiedMetricsRouter = express.Router();

export interface MetricDefinitionRecord {
  id: string;
  user_id: string;
  workspace_id: string | null;
  name: string;
  label: string;
  description: string;
  sql_expression: string;
  yaml_spec: string;
  unit: string;
  owner: string;
  assertion_rule: string;
  status: string;
  created_at: string;
  updated_at: string;
}

const VALID_ASSERTION_RULES = new Set([
  "non_negative",
  "non_null",
  "positive",
  "percentage_0_100",
  "finite",
]);

const memMetrics = new Map<string, MetricDefinitionRecord>();

function safeId(input: unknown, prefix: string): string {
  if (typeof input === "string" && /^[a-zA-Z0-9._:-]{3,120}$/.test(input.trim())) {
    return input.trim();
  }
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function sanitizeMetricName(input: unknown): string {
  const cleaned = String(input || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return cleaned || `metric_${crypto.randomBytes(3).toString("hex")}`;
}

function buildYamlSpec(m: {
  name: string;
  label: string;
  description: string;
  sql_expression: string;
  unit: string;
  owner: string;
  assertion_rule: string;
}): string {
  return [
    `version: 1`,
    `metric:`,
    `  name: ${m.name}`,
    `  label: "${m.label.replace(/"/g, '\\"')}"`,
    `  description: "${m.description.replace(/"/g, '\\"')}"`,
    `  owner: "${m.owner.replace(/"/g, '\\"')}"`,
    `  unit: "${m.unit.replace(/"/g, '\\"')}"`,
    `  sql: "${m.sql_expression.replace(/"/g, '\\"').replace(/\n/g, " ")}"`,
    `  assertions:`,
    `    - rule: ${m.assertion_rule}`,
    `      severity: error`,
  ].join("\n");
}

function mapMetricRow(r: MetricDefinitionRecord) {
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    name: r.name,
    label: r.label,
    description: r.description,
    sqlExpression: r.sql_expression,
    yamlSpec: r.yaml_spec,
    unit: r.unit,
    owner: r.owner,
    assertionRule: r.assertion_rule,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// GET /api/v1/metrics - List verified metric definitions scoped to workspace or user
verifiedMetricsRouter.get("/", async (req, res) => {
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
        ? await pgQuery<MetricDefinitionRecord>(
            `SELECT id, user_id, workspace_id, name, label, description, sql_expression, yaml_spec, unit, owner, assertion_rule, status, created_at, updated_at
             FROM vivexa_metric_definitions
             WHERE workspace_id = $1
             ORDER BY updated_at DESC
             LIMIT 200`,
            [access.workspaceId]
          )
        : await pgQuery<MetricDefinitionRecord>(
            `SELECT id, user_id, workspace_id, name, label, description, sql_expression, yaml_spec, unit, owner, assertion_rule, status, created_at, updated_at
             FROM vivexa_metric_definitions
             WHERE user_id = $1 AND workspace_id IS NULL
             ORDER BY updated_at DESC
             LIMIT 200`,
            [user.id]
          );

      if (result) {
        return res.json({
          success: true,
          data: {
            metrics: result.rows.map(mapMetricRow),
            storage: "postgresql",
          },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({
          success: false,
          error: "Database unavailable (STRICT_POSTGRES_ONLY enabled).",
        });
      }
    }

    const metrics = Array.from(memMetrics.values())
      .filter((m) =>
        access.workspaceId
          ? m.workspace_id === access.workspaceId
          : m.user_id === user.id && !m.workspace_id
      )
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(mapMetricRow);

    return res.json({ success: true, data: { metrics, storage: "memory" } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load metric definitions";
    logger.error({ err: message, workspaceId: access.workspaceId }, "verified_metrics_list_error");
    return res.status(500).json({ success: false, error: message });
  }
});

async function upsertMetric(req: express.Request, res: express.Response, explicitId?: string) {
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

  const body = (req.body || {}) as Record<string, unknown>;
  const label = String(body.label || body.name || "").trim().slice(0, 120);
  const sqlExpression = String(body.sqlExpression || body.sql_expression || "").trim().slice(0, 2000);

  if (!label || !sqlExpression) {
    return res.status(400).json({
      success: false,
      error: "Both metric label and SQL expression are required.",
    });
  }

  const id = safeId(explicitId || body.id, "met");
  const name = sanitizeMetricName(body.name || label);
  const description = String(body.description || "").trim().slice(0, 500);
  const unit = String(body.unit || "").trim().slice(0, 24);
  const owner = String(body.owner || user.email || "Analytics Team").trim().slice(0, 120);
  const requestedRule = String(body.assertionRule || body.assertion_rule || "finite").trim();
  const assertionRule = VALID_ASSERTION_RULES.has(requestedRule) ? requestedRule : "finite";
  const yamlSpec =
    typeof body.yamlSpec === "string" && body.yamlSpec.trim().length > 0
      ? body.yamlSpec.trim().slice(0, 4000)
      : buildYamlSpec({
          name,
          label,
          description,
          sql_expression: sqlExpression,
          unit,
          owner,
          assertion_rule: assertionRule,
        });
  const now = new Date().toISOString();

  try {
    if (isPostgresConfigured()) {
      const existing = await pgQuery<{ user_id: string; workspace_id: string | null }>(
        `SELECT user_id, workspace_id FROM vivexa_metric_definitions WHERE id = $1 LIMIT 1`,
        [id]
      );

      if (existing && existing.rows.length > 0) {
        const row = existing.rows[0];
        const sameTenant = access.workspaceId
          ? row.workspace_id === access.workspaceId
          : row.user_id === user.id && !row.workspace_id;
        if (!sameTenant) {
          return res.status(404).json({ success: false, error: "Metric definition not found." });
        }
      }

      const upserted = await pgQuery<MetricDefinitionRecord>(
        `INSERT INTO vivexa_metric_definitions (
           id, user_id, workspace_id, name, label, description, sql_expression, yaml_spec, unit, owner, assertion_rule, status, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'verified', NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           label = EXCLUDED.label,
           description = EXCLUDED.description,
           sql_expression = EXCLUDED.sql_expression,
           yaml_spec = EXCLUDED.yaml_spec,
           unit = EXCLUDED.unit,
           owner = EXCLUDED.owner,
           assertion_rule = EXCLUDED.assertion_rule,
           updated_at = NOW()
         RETURNING id, user_id, workspace_id, name, label, description, sql_expression, yaml_spec, unit, owner, assertion_rule, status, created_at, updated_at`,
        [
          id,
          user.id,
          access.workspaceId,
          name,
          label,
          description,
          sqlExpression,
          yamlSpec,
          unit,
          owner,
          assertionRule,
        ]
      );

      if (upserted && upserted.rows[0]) {
        return res.status(explicitId ? 200 : 201).json({
          success: true,
          data: {
            metric: mapMetricRow(upserted.rows[0]),
            storage: "postgresql",
          },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({
          success: false,
          error: "Database unavailable (STRICT_POSTGRES_ONLY enabled).",
        });
      }
    }

    const existingMem = memMetrics.get(id);
    if (existingMem) {
      const sameTenant = access.workspaceId
        ? existingMem.workspace_id === access.workspaceId
        : existingMem.user_id === user.id && !existingMem.workspace_id;
      if (!sameTenant) {
        return res.status(404).json({ success: false, error: "Metric definition not found." });
      }
    }

    const record: MetricDefinitionRecord = {
      id,
      user_id: user.id,
      workspace_id: access.workspaceId,
      name,
      label,
      description,
      sql_expression: sqlExpression,
      yaml_spec: yamlSpec,
      unit,
      owner,
      assertion_rule: assertionRule,
      status: "verified",
      created_at: existingMem?.created_at || now,
      updated_at: now,
    };
    memMetrics.set(id, record);

    return res.status(explicitId ? 200 : 201).json({
      success: true,
      data: { metric: mapMetricRow(record), storage: "memory" },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save metric definition";
    logger.error({ err: message, workspaceId: access.workspaceId, metricId: id }, "verified_metrics_upsert_error");
    return res.status(500).json({ success: false, error: message });
  }
}

verifiedMetricsRouter.post("/", (req, res) => {
  void upsertMetric(req, res);
});

verifiedMetricsRouter.put("/:id", (req, res) => {
  void upsertMetric(req, res, req.params.id);
});

// DELETE /api/v1/metrics/:id
verifiedMetricsRouter.delete("/:id", async (req, res) => {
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

  const id = String(req.params.id || "").trim();
  if (!id) {
    return res.status(400).json({ success: false, error: "Metric id is required." });
  }

  try {
    if (isPostgresConfigured()) {
      const deleted = access.workspaceId
        ? await pgQuery(
            `DELETE FROM vivexa_metric_definitions WHERE id = $1 AND workspace_id = $2 RETURNING id`,
            [id, access.workspaceId]
          )
        : await pgQuery(
            `DELETE FROM vivexa_metric_definitions WHERE id = $1 AND user_id = $2 AND workspace_id IS NULL RETURNING id`,
            [id, user.id]
          );

      if (deleted) {
        if (deleted.rows.length === 0) {
          return res.status(404).json({ success: false, error: "Metric definition not found." });
        }
        return res.json({ success: true, data: { deletedId: id, storage: "postgresql" } });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({
          success: false,
          error: "Database unavailable (STRICT_POSTGRES_ONLY enabled).",
        });
      }
    }

    const existing = memMetrics.get(id);
    const sameTenant =
      existing &&
      (access.workspaceId
        ? existing.workspace_id === access.workspaceId
        : existing.user_id === user.id && !existing.workspace_id);
    if (!sameTenant) {
      return res.status(404).json({ success: false, error: "Metric definition not found." });
    }
    memMetrics.delete(id);
    return res.json({ success: true, data: { deletedId: id, storage: "memory" } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete metric definition";
    logger.error({ err: message, workspaceId: access.workspaceId, metricId: id }, "verified_metrics_delete_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// POST /api/v1/metrics/sign-point - Mint a real Ed25519 audit certificate for a clicked chart data point
verifiedMetricsRouter.post("/sign-point", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req));
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const datasetName = String(body.datasetName || "Untitled Dataset").trim().slice(0, 160);
  const label = String(body.label || "Data Point").trim().slice(0, 120);
  const metric = String(body.metric || "value").trim().slice(0, 120);
  const value = body.value !== undefined && body.value !== null ? String(body.value).slice(0, 64) : "0";
  const sqlQuery = String(body.sqlQuery || "").trim().slice(0, 1500);
  const pythonFormula = String(body.pythonFormula || "").trim().slice(0, 2000);
  const rowCount = Number.isFinite(Number(body.rowCount)) ? Math.max(0, Math.floor(Number(body.rowCount))) : 0;
  const excludedNulls = Number.isFinite(Number(body.excludedNulls))
    ? Math.max(0, Math.floor(Number(body.excludedNulls)))
    : 0;

  try {
    const cert = createAuditCertificate({
      userId: user.id,
      datasetName,
      rowCount,
      reportTitle: `Point Lineage Receipt: ${label} (${metric})`,
      verifiedMetrics: [
        { label: `${label} — ${metric}`, value },
        { label: "Included Rows", value: rowCount },
        { label: "Excluded Null Rows", value: excludedNulls },
      ],
      formulas: pythonFormula ? [{ label: metric, formula: pythonFormula }] : [],
      pythonCode: pythonFormula || undefined,
      sqlQueries: sqlQuery ? [sqlQuery] : [],
    });

    return res.status(201).json({
      success: true,
      data: {
        certificateId: cert.id,
        sha256Hash: cert.sha256_hash,
        signature: cert.signature,
        signatureAlgorithm: "Ed25519",
        keyId: String(cert.payload?.keyId || ""),
        verifyUrl: `/api/v1/audit/certificates/${encodeURIComponent(cert.id)}/verify`,
        jwksUrl: `/api/v1/audit/certificates/.well-known/jwks.json`,
        createdAt: cert.created_at,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to sign point lineage certificate";
    logger.error({ err: message }, "sign_point_lineage_error");
    return res.status(500).json({ success: false, error: message });
  }
});
