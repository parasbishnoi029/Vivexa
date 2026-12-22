import { pgQuery, isPostgresConfigured } from "../db/postgresPool";
import { isStrictPostgresOnly } from "../db/strictMode";
import { distributedRateLimiter } from "./distributedRateLimiter";
import { createAuditCertificate } from "./auditCertificateService";
import { logger } from "../utils/logger";

interface DueDecisionRow {
  id: string;
  user_id: string;
  workspace_id: string | null;
  title: string;
  decision_date: string;
  metric_name: string;
  expected_lift_pct: number;
  baseline_value: number | null;
  current_value: number | null;
  p_value: number | null;
  certificate_id: string | null;
  created_at: string;
}

const DEFAULT_SWEEP_MS = 60 * 60 * 1000; // Hourly sweep
let sweepTimer: ReturnType<typeof setInterval> | null = null;
let lastSweepAt: string | null = null;
let totalSweeps = 0;
let totalAlertsSigned = 0;

export async function runDecisionCheckpointSweep(): Promise<{
  skipped?: boolean;
  reason?: string;
  evaluated: number;
  signed: number;
}> {
  if (!isPostgresConfigured()) {
    return { skipped: true, reason: "postgres_not_configured", evaluated: 0, signed: 0 };
  }

  const lockKey = "decision_ledger:checkpoint_sweep";
  const lockToken = await distributedRateLimiter.acquireDistributedLock(lockKey, 120_000);
  if (!lockToken) {
    return { skipped: true, reason: "locked_by_another_replica", evaluated: 0, signed: 0 };
  }

  try {
    const res = await pgQuery<DueDecisionRow>(
      `SELECT id, user_id, workspace_id, title, decision_date, metric_name, expected_lift_pct, baseline_value, current_value, p_value, certificate_id, created_at
       FROM vivexa_decision_ledger
       WHERE certificate_id IS NULL
       ORDER BY created_at ASC
       LIMIT 100`
    );

    if (!res) {
      if (isStrictPostgresOnly()) {
        logger.warn("decision_checkpoint_sweep_db_unavailable");
      }
      return { skipped: true, reason: "db_query_null", evaluated: 0, signed: 0 };
    }

    const nowMs = Date.now();
    let signed = 0;

    for (const d of res.rows) {
      const startMs = Date.parse(d.decision_date || d.created_at);
      const ageDays = Number.isFinite(startMs)
        ? Math.max(0, Math.floor((nowMs - startMs) / 86_400_000))
        : 0;
      const reachedWindows = [30, 60, 90].filter((w) => ageDays >= w);
      const significant = d.p_value !== null && Number(d.p_value) < 0.05;

      if (reachedWindows.length === 0 && !significant) continue;

      const actualLiftPct =
        d.baseline_value !== null && d.current_value !== null && Number(d.baseline_value) !== 0
          ? Number((((Number(d.current_value) - Number(d.baseline_value)) / Math.abs(Number(d.baseline_value))) * 100).toFixed(2))
          : null;

      const cert = createAuditCertificate({
        userId: d.user_id,
        datasetName: "Decision Ledger Scheduled Alert",
        reportTitle: `Scheduled Decision Checkpoint: ${d.title}`,
        verifiedMetrics: [
          { label: "Metric", value: d.metric_name },
          { label: "Elapsed Days", value: `${ageDays}d (windows: ${reachedWindows.join("/") || "early-sig"})` },
          { label: "Actual vs Expected Lift", value: `${actualLiftPct ?? "pending"}% vs ${d.expected_lift_pct}%` },
          { label: "Welch p-value", value: d.p_value !== null ? String(d.p_value) : "n/a" },
        ],
      });

      await pgQuery(
        `UPDATE vivexa_decision_ledger SET certificate_id = $1, updated_at = NOW() WHERE id = $2`,
        [cert.id, d.id]
      );
      signed++;
      totalAlertsSigned++;
      logger.info(
        { decisionId: d.id, certificateId: cert.id, ageDays, reachedWindows, significant },
        "decision_checkpoint_alert_signed"
      );
    }

    lastSweepAt = new Date().toISOString();
    totalSweeps++;
    return { evaluated: res.rows.length, signed };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "unknown_error";
    logger.error({ err: message }, "decision_checkpoint_sweep_error");
    return { skipped: true, reason: message, evaluated: 0, signed: 0 };
  } finally {
    await distributedRateLimiter.releaseDistributedLock(lockKey, lockToken).catch((err) => {
      logger.warn({ err: err?.message || err, lockKey }, "decision_checkpoint_lock_release_failed");
    });
  }
}

export function startDecisionCheckpointScheduler(): void {
  if (sweepTimer) return;
  const intervalMs = Math.max(
    60_000,
    Number(process.env.DECISION_SWEEP_INTERVAL_MS || DEFAULT_SWEEP_MS)
  );
  // Defer initial sweep slightly so boot stays instantaneous
  const initialTimer = setTimeout(() => {
    runDecisionCheckpointSweep().catch((err) => {
      logger.error({ err: err?.message || err }, "decision_checkpoint_initial_sweep_failed");
    });
  }, 30_000);
  if (typeof initialTimer.unref === "function") initialTimer.unref();

  sweepTimer = setInterval(() => {
    runDecisionCheckpointSweep().catch((err) => {
      logger.error({ err: err?.message || err }, "decision_checkpoint_interval_sweep_failed");
    });
  }, intervalMs);
  if (typeof sweepTimer.unref === "function") sweepTimer.unref();

  logger.info({ intervalMs }, "decision_checkpoint_scheduler_started");
}

export function getDecisionSchedulerStatus() {
  return {
    running: Boolean(sweepTimer),
    lastSweepAt,
    totalSweeps,
    totalAlertsSigned,
  };
}
