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

export const decisionLedgerRouter = express.Router();

interface DecisionRecord {
  id: string;
  user_id: string;
  workspace_id: string | null;
  title: string;
  decision_date: string;
  metric_name: string;
  expected_lift_pct: number;
  owner: string;
  status: string;
  notes: string;
  baseline_value: number | null;
  current_value: number | null;
  p_value: number | null;
  certificate_id: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_STATUSES = new Set(["tracking", "validated", "inconclusive", "reverted"]);
const memDecisions = new Map<string, DecisionRecord>();

function safeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function mapDecision(r: DecisionRecord) {
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    title: r.title,
    decisionDate: r.decision_date,
    metricName: r.metric_name,
    expectedLiftPct: Number(r.expected_lift_pct || 0),
    owner: r.owner,
    status: r.status,
    notes: r.notes,
    baselineValue: r.baseline_value !== null ? Number(r.baseline_value) : null,
    currentValue: r.current_value !== null ? Number(r.current_value) : null,
    pValue: r.p_value !== null ? Number(r.p_value) : null,
    certificateId: r.certificate_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// GET /api/v1/decisions - List Decision Ledger entries scoped to workspace/user
decisionLedgerRouter.get("/", async (req, res) => {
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
        ? await pgQuery<DecisionRecord>(
            `SELECT * FROM vivexa_decision_ledger WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 100`,
            [access.workspaceId]
          )
        : await pgQuery<DecisionRecord>(
            `SELECT * FROM vivexa_decision_ledger WHERE user_id = $1 AND workspace_id IS NULL ORDER BY created_at DESC LIMIT 100`,
            [user.id]
          );

      if (result) {
        return res.json({
          success: true,
          data: { decisions: result.rows.map(mapDecision), storage: "postgresql" },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY)." });
      }
    }

    const decisions = Array.from(memDecisions.values())
      .filter((d) =>
        access.workspaceId
          ? d.workspace_id === access.workspaceId
          : d.user_id === user.id && !d.workspace_id
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(mapDecision);

    return res.json({ success: true, data: { decisions, storage: "memory" } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load decisions";
    logger.error({ err: message }, "decision_ledger_list_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// POST /api/v1/decisions - Pin a business decision to track pre/post lift
decisionLedgerRouter.post("/", async (req, res) => {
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
  const title = String(body.title || "").trim().slice(0, 160);
  const metricName = String(body.metricName || body.metric_name || "").trim().slice(0, 100);
  if (!title || !metricName) {
    return res.status(400).json({ success: false, error: "Decision title and metric name are required." });
  }

  const id = safeId("dec");
  const decisionDate = String(body.decisionDate || body.decision_date || new Date().toISOString().slice(0, 10)).slice(0, 32);
  const expectedLiftPct = Number.isFinite(Number(body.expectedLiftPct)) ? Number(body.expectedLiftPct) : 0;
  const owner = String(body.owner || user.email || "Leadership").trim().slice(0, 120);
  const rawStatus = String(body.status || "tracking").trim().toLowerCase();
  const status = VALID_STATUSES.has(rawStatus) ? rawStatus : "tracking";
  const notes = String(body.notes || "").trim().slice(0, 1000);
  const baselineValue = body.baselineValue !== undefined && Number.isFinite(Number(body.baselineValue)) ? Number(body.baselineValue) : null;
  const currentValue = body.currentValue !== undefined && Number.isFinite(Number(body.currentValue)) ? Number(body.currentValue) : null;
  const pValue = body.pValue !== undefined && Number.isFinite(Number(body.pValue)) ? Number(body.pValue) : null;
  const now = new Date().toISOString();

  try {
    if (isPostgresConfigured()) {
      const inserted = await pgQuery<DecisionRecord>(
        `INSERT INTO vivexa_decision_ledger (
           id, user_id, workspace_id, title, decision_date, metric_name, expected_lift_pct, owner, status, notes, baseline_value, current_value, p_value, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW(),NOW())
         RETURNING *`,
        [id, user.id, access.workspaceId, title, decisionDate, metricName, expectedLiftPct, owner, status, notes, baselineValue, currentValue, pValue]
      );
      if (inserted && inserted.rows[0]) {
        return res.status(201).json({
          success: true,
          data: { decision: mapDecision(inserted.rows[0]), storage: "postgresql" },
        });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY)." });
      }
    }

    const rec: DecisionRecord = {
      id,
      user_id: user.id,
      workspace_id: access.workspaceId,
      title,
      decision_date: decisionDate,
      metric_name: metricName,
      expected_lift_pct: expectedLiftPct,
      owner,
      status,
      notes,
      baseline_value: baselineValue,
      current_value: currentValue,
      p_value: pValue,
      certificate_id: null,
      created_at: now,
      updated_at: now,
    };
    memDecisions.set(id, rec);
    return res.status(201).json({ success: true, data: { decision: mapDecision(rec), storage: "memory" } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save decision";
    logger.error({ err: message }, "decision_ledger_create_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// DELETE /api/v1/decisions/:id
decisionLedgerRouter.delete("/:id", async (req, res) => {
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
  try {
    if (isPostgresConfigured()) {
      const del = access.workspaceId
        ? await pgQuery(`DELETE FROM vivexa_decision_ledger WHERE id = $1 AND workspace_id = $2 RETURNING id`, [id, access.workspaceId])
        : await pgQuery(`DELETE FROM vivexa_decision_ledger WHERE id = $1 AND user_id = $2 AND workspace_id IS NULL RETURNING id`, [id, user.id]);
      if (del) {
        if (!del.rows.length) return res.status(404).json({ success: false, error: "Decision not found." });
        return res.json({ success: true, data: { deletedId: id, storage: "postgresql" } });
      }
      if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY)." });
      }
    }

    const existing = memDecisions.get(id);
    const sameTenant =
      existing &&
      (access.workspaceId
        ? existing.workspace_id === access.workspaceId
        : existing.user_id === user.id && !existing.workspace_id);
    if (!sameTenant) return res.status(404).json({ success: false, error: "Decision not found." });
    memDecisions.delete(id);
    return res.json({ success: true, data: { deletedId: id, storage: "memory" } });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete decision";
    logger.error({ err: message }, "decision_ledger_delete_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// POST /api/v1/decisions/anomaly-receipt - Mint a signed Slack/Email Anomaly Alert Receipt
decisionLedgerRouter.post("/anomaly-receipt", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req));
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const metricName = String(body.metricName || "Metric").trim().slice(0, 120);
  const datasetName = String(body.datasetName || "Workspace Dataset").trim().slice(0, 160);
  const deltaText = String(body.deltaText || "Shift detected").trim().slice(0, 120);
  const qualitySummary = String(body.qualitySummary || "Checked").trim().slice(0, 240);
  const topDrivers = Array.isArray(body.topDrivers)
    ? body.topDrivers.slice(0, 5).map((d) => String(d).slice(0, 140))
    : [];

  try {
    const cert = createAuditCertificate({
      userId: user.id,
      datasetName,
      reportTitle: `Verified Anomaly Alert Receipt: ${metricName}`,
      verifiedMetrics: [
        { label: metricName, value: deltaText },
        { label: "Data Quality Check", value: qualitySummary },
        ...topDrivers.map((drv, idx) => ({ label: `Top Driver #${idx + 1}`, value: drv })),
      ],
    });

    const verifyUrl = `/api/v1/audit/certificates/${encodeURIComponent(cert.id)}/verify`;
    const slackMarkdown = [
      `*Vivexa Verified Anomaly Receipt* — \`${metricName}\``,
      `• *Shift:* ${deltaText}`,
      `• *Quality Check:* ${qualitySummary}`,
      ...(topDrivers.length ? [`• *Top Drivers:*\n${topDrivers.map((d) => `  - ${d}`).join("\n")}`] : []),
      `• *Ed25519 Certificate:* \`${cert.id}\``,
      `• *SHA-256:* \`${cert.sha256_hash.slice(0, 24)}…\``,
      `• *Verify:* ${verifyUrl}`,
    ].join("\n");

    return res.status(201).json({
      success: true,
      data: {
        certificateId: cert.id,
        sha256Hash: cert.sha256_hash,
        signature: cert.signature,
        verifyUrl,
        slackMarkdown,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to sign anomaly receipt";
    logger.error({ err: message }, "anomaly_receipt_sign_error");
    return res.status(500).json({ success: false, error: message });
  }
});

// POST /api/v1/decisions/evaluate-checkpoints - Scheduled/on-demand 30/60/90-day Decision Ledger audit
decisionLedgerRouter.post("/evaluate-checkpoints", async (req, res) => {
  const user = (req as { user?: { id?: string; email?: string; role?: string } }).user;
  if (!user?.id) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const access = await resolvePureWorkspaceAccess(user, extractRequestedWorkspaceId(req));
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  try {
    let rows: DecisionRecord[] = [];
    if (isPostgresConfigured()) {
      const result = access.workspaceId
        ? await pgQuery<DecisionRecord>(
            `SELECT * FROM vivexa_decision_ledger WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 100`,
            [access.workspaceId]
          )
        : await pgQuery<DecisionRecord>(
            `SELECT * FROM vivexa_decision_ledger WHERE user_id = $1 AND workspace_id IS NULL ORDER BY created_at DESC LIMIT 100`,
            [user.id]
          );
      if (result) {
        rows = result.rows;
      } else if (isStrictPostgresOnly()) {
        return res.status(503).json({ success: false, error: "Database unavailable (STRICT_POSTGRES_ONLY)." });
      }
    }

    if (!rows.length && !isStrictPostgresOnly()) {
      rows = Array.from(memDecisions.values()).filter((d) =>
        access.workspaceId
          ? d.workspace_id === access.workspaceId
          : d.user_id === user.id && !d.workspace_id
      );
    }

    const nowMs = Date.now();
    const evaluations = rows.map((d) => {
      const startMs = Date.parse(d.decision_date || d.created_at);
      const ageDays = Number.isFinite(startMs) ? Math.max(0, Math.floor((nowMs - startMs) / 86_400_000)) : 0;
      const reachedWindows = [30, 60, 90].filter((w) => ageDays >= w);
      const actualLiftPct =
        d.baseline_value !== null && d.current_value !== null && Number(d.baseline_value) !== 0
          ? Number((((Number(d.current_value) - Number(d.baseline_value)) / Math.abs(Number(d.baseline_value))) * 100).toFixed(2))
          : null;
      const significant = d.p_value !== null && Number(d.p_value) < 0.05;
      const alertTriggered = reachedWindows.length > 0 || significant;
      return {
        id: d.id,
        title: d.title,
        metricName: d.metric_name,
        ageDays,
        reachedWindows,
        expectedLiftPct: Number(d.expected_lift_pct || 0),
        actualLiftPct,
        pValue: d.p_value !== null ? Number(d.p_value) : null,
        significant,
        alertTriggered,
      };
    });

    const triggered = evaluations.filter((e) => e.alertTriggered);
    let receiptCertificateId: string | null = null;
    if (triggered.length > 0) {
      const cert = createAuditCertificate({
        userId: user.id,
        datasetName: "Decision Ledger Checkpoint Audit",
        reportTitle: `30/60/90d Decision Ledger Evaluation (${triggered.length} alert${triggered.length === 1 ? "" : "s"})`,
        verifiedMetrics: triggered.slice(0, 6).map((e) => ({
          label: `${e.title} (${e.ageDays}d)`,
          value: `actual=${e.actualLiftPct ?? "pending"}% vs plan=${e.expectedLiftPct}% (p=${e.pValue ?? "n/a"})`,
        })),
      });
      receiptCertificateId = cert.id;
    }

    return res.json({
      success: true,
      data: {
        strictPostgresDefaultProd: isStrictPostgresOnly(),
        evaluatedCount: evaluations.length,
        triggeredCount: triggered.length,
        receiptCertificateId,
        evaluations,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to evaluate checkpoints";
    logger.error({ err: message }, "decision_checkpoint_eval_error");
    return res.status(500).json({ success: false, error: message });
  }
});
