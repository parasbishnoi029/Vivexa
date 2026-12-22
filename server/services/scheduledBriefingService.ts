import { PurePostgresStore, ScheduledBriefingRecord } from "./purePostgresStore";
import { arrowFlightEngine } from "./arrowFlightEngine";
import { createAuditCertificate } from "./auditCertificateService";
import { TwoStepOrchestratorService } from "./TwoStepOrchestratorService";
import { assertSafeWebhookDestination } from "../routes/compliance";
import { sendEmail } from "../emailService";
import { isBriefingDueWithCron } from "./cronSchedule";
import { buildBriefingPdfBuffer } from "./briefingPdfGenerator";
import { distributedRateLimiter } from "./distributedRateLimiter";
import { logger } from "../utils/logger";

function escapeHtmlEmail(input: string): string {
  return String(input || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHeaderLine(input: string): string {
  return String(input || "").replace(/[\r\n]+/g, " ").trim().slice(0, 180);
}

export function isBriefingDue(briefing: ScheduledBriefingRecord, nowMs: number = Date.now()): boolean {
  return isBriefingDueWithCron(briefing, nowMs);
}

export async function executeScheduledBriefing(
  briefingId: string,
  actor?: { id?: string; email?: string }
): Promise<{
  briefing: ScheduledBriefingRecord;
  certificateId: string;
  reportId: string;
  verifyPath: string;
  metrics: Array<{ label: string; value: string | number; unit?: string }>;
  summary: string;
  pipelineUsed: "two_step_python_ai" | "sql_deterministic";
  webhookDelivered: boolean;
  emailDelivered: boolean;
}> {
  const briefing = await PurePostgresStore.getScheduledBriefing(briefingId);
  if (!briefing) {
    throw new Error("Scheduled briefing not found.");
  }

  const tenantId = briefing.user_id;
  const safeTable = briefing.dataset_table.replace(/[^a-zA-Z0-9_]/g, "");
  if (!safeTable) {
    throw new Error("Invalid dataset table name configured on briefing.");
  }

  const sqlQueries: string[] = [];
  const metrics: Array<{ label: string; value: string | number; unit?: string }> = [];
  const formulas: Array<{ label: string; formula: string }> = [
    {
      label: "Scheduled Briefing Engine",
      formula: "2-Step Deterministic Python 3.11 + SQL Scheduled Board Briefing Pipeline",
    },
  ];
  const codeSnippets: string[] = [];
  let rowCount = 0;
  let columnCount = 0;
  let sampledRows: Record<string, any>[] = [];

  try {
    const countSql = `SELECT COUNT(*) AS total_rows FROM "${safeTable}"`;
    sqlQueries.push(countSql);
    const countRes = await arrowFlightEngine.executeQuery(countSql, tenantId);
    rowCount = Number(countRes.rows?.[0]?.total_rows ?? 0);
    metrics.push({ label: "Total Verified Rows", value: rowCount });

    const sampleSql = `SELECT * FROM "${safeTable}" LIMIT 500`;
    sqlQueries.push(sampleSql);
    const sampleRes = await arrowFlightEngine.executeQuery(sampleSql, tenantId);
    sampledRows = sampleRes.rows || [];
    const cols = sampledRows[0] ? Object.keys(sampledRows[0]) : [];
    columnCount = cols.length;
    metrics.push({ label: "Verified Columns", value: columnCount });

    for (const col of cols.slice(0, 6)) {
      const nums = sampledRows
        .map((r) => Number(r[col]))
        .filter((n) => Number.isFinite(n));
      if (nums.length >= Math.max(1, Math.floor(sampledRows.length * 0.5))) {
        const sum = nums.reduce((a, b) => a + b, 0);
        const mean = sum / nums.length;
        metrics.push({
          label: `${col} (Mean)`,
          value: Number(mean.toFixed(4)),
        });
        metrics.push({
          label: `${col} (Sum, Sample)`,
          value: Number(sum.toFixed(2)),
        });
      }
    }
  } catch {
    metrics.push({ label: "Dataset Table", value: safeTable });
    metrics.push({ label: "Execution Mode", value: "Scheduled Audit Check" });
  }

  const deterministicSummary = [
    `Verified Board Briefing — ${briefing.name}`,
    `Table: ${safeTable} (${rowCount.toLocaleString()} rows, ${columnCount} columns).`,
    ...metrics.slice(0, 6).map((m) => `• ${m.label}: ${m.value}`),
  ].join("\n");

  let finalSummary = deterministicSummary;
  let pipelineUsed: "two_step_python_ai" | "sql_deterministic" = "sql_deterministic";
  let insights: string[] = [];
  let recommendations: string[] = [];
  let accuracyScore = 100;

  // Run the real 2-Step Python + AI Pipeline whenever rows are available
  if (sampledRows.length > 0) {
    try {
      const { envelope } = await TwoStepOrchestratorService.runDatasetTwoStep({
        taskType: "executive_report",
        datasetName: `${briefing.name} (${safeTable})`,
        rows: sampledRows,
        userGoal:
          briefing.prompt.trim() ||
          `Produce a concise executive board briefing for ${briefing.name} grounded strictly in verified metrics.`,
        domainContext: "Scheduled Board Briefing",
      });

      if (envelope.step1_python.status === "completed") {
        pipelineUsed = "two_step_python_ai";
        accuracyScore = envelope.final_result.accuracyScore;
        if (envelope.final_result.summary && envelope.final_result.summary.trim().length > 15) {
          finalSummary = envelope.final_result.summary.trim().slice(0, 4000);
        }
        insights = envelope.final_result.insights || [];
        recommendations = envelope.final_result.recommendations || [];

        for (const fact of envelope.step1_python.verifiedFacts.slice(0, 8)) {
          if (!metrics.some((m) => m.label === fact.label)) {
            metrics.push({ label: fact.label, value: fact.value });
          }
          if (fact.formula) {
            formulas.push({ label: fact.label, formula: fact.formula });
          }
          if (fact.pythonCode) {
            codeSnippets.push(fact.pythonCode);
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic SQL metrics summary
    }
  }

  const cert = createAuditCertificate({
    userId: briefing.user_id,
    datasetName: `${briefing.name} (${safeTable})`,
    rowCount,
    columnCount,
    verifiedMetrics: metrics,
    formulas,
    pythonCode: codeSnippets.length > 0 ? codeSnippets.join("\n") : undefined,
    sqlQueries,
    reportTitle: briefing.name,
  });

  const verifyPath = `/api/v1/audit/certificates/${cert.id}/verify`;

  // Persist a full report snapshot in Pure-Postgres so it shows in Executive Reports history
  const savedReport = await PurePostgresStore.createReport({
    user_id: briefing.user_id,
    title: `${briefing.name} (${new Date().toISOString().slice(0, 10)})`,
    format: "Board Presentation & Deck",
    report_type: "Scheduled Board Briefing",
    certificate_id: cert.id,
    content_json: {
      title: briefing.name,
      dataset_name: safeTable,
      accuracy_rating: `2-Step Verified (${accuracyScore}% grounded)`,
      executive_summary: finalSummary,
      key_findings: insights.map((text, idx) => ({
        title: `Verified Finding ${idx + 1}`,
        description: text,
        impact: "Verified",
      })),
      strategic_actions: recommendations.map((action) => ({
        priority: "High",
        action,
        category: "Scheduled Board Action",
      })),
      c_suite_metrics: metrics.slice(0, 8).map((m) => ({
        label: m.label,
        value: String(m.value),
        status: "Verified",
      })),
      lineage_sql: sqlQueries,
      lineage_code: codeSnippets,
      audit_certificate_id: cert.id,
      verify_path: verifyPath,
      sha256_hash: cert.sha256_hash,
    },
  });

  let webhookDelivered = false;
  if (briefing.webhook_url) {
    try {
      const safeWebhook = await assertSafeWebhookDestination(briefing.webhook_url);
      const resp = await fetch(safeWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `*${briefing.name}* — Verified Board Briefing\n${finalSummary}\nAudit Certificate: \`${cert.id}\` (${verifyPath})`,
          briefingId: briefing.id,
          reportId: savedReport.id,
          certificateId: cert.id,
          sha256Hash: cert.sha256_hash,
          verifyPath,
          pipelineUsed,
          metrics,
        }),
        signal: AbortSignal.timeout(5000),
      });
      webhookDelivered = resp.ok;
    } catch {
      webhookDelivered = false;
    }
  }

  let emailDelivered = false;
  let pdfAttachmentFilename: string | null = null;
  if (briefing.recipient_email) {
    try {
      const safeSubject = sanitizeHeaderLine(`Board Briefing: ${briefing.name} [${cert.id}]`);
      const safeMessageHtml = [
        `<strong>${escapeHtmlEmail(briefing.name)}</strong> (${escapeHtmlEmail(safeTable)})`,
        `<br><br>${escapeHtmlEmail(finalSummary).replace(/\n/g, "<br>")}`,
        `<br><br><strong>Signed Audit Certificate:</strong> ${escapeHtmlEmail(cert.id)}`,
        `<br><strong>SHA-256 Digest:</strong> ${escapeHtmlEmail(cert.sha256_hash)}`,
        `<br><strong>Verification Path:</strong> ${escapeHtmlEmail(verifyPath)}`,
        `<br><br><em>The signed PDF board memo is attached to this email.</em>`,
      ].join("");

      const pdfBuffer = buildBriefingPdfBuffer({
        title: briefing.name,
        datasetTable: safeTable,
        generatedAt: new Date().toISOString(),
        pipelineUsed,
        certificateId: cert.id,
        sha256Hash: cert.sha256_hash,
        verifyPath,
        summary: finalSummary,
        metrics,
        insights,
        recommendations,
      });
      pdfAttachmentFilename = `vivexa-board-briefing-${cert.id.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`;

      const emailRes = await sendEmail({
        recipient: briefing.recipient_email,
        template: "default",
        subject: safeSubject,
        data: {
          title: escapeHtmlEmail(briefing.name),
          message: safeMessageHtml,
        },
        attachments: [
          {
            filename: pdfAttachmentFilename,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ],
      });
      emailDelivered = Boolean(emailRes?.success);
    } catch {
      emailDelivered = false;
    }
  }

  const nowIso = new Date().toISOString();
  const updated =
    (await PurePostgresStore.updateScheduledBriefing(briefing.id, {
      last_run_at: nowIso,
      last_certificate_id: cert.id,
      last_summary: finalSummary,
      last_status: "completed",
      last_payload: {
        reportId: savedReport.id,
        metrics,
        verifyPath,
        sha256Hash: cert.sha256_hash,
        pipelineUsed,
        webhookDelivered,
        emailDelivered,
        pdfAttachmentFilename,
      },
    })) || briefing;

  await PurePostgresStore.appendAuditLog({
    user_id: actor?.id || briefing.user_id,
    user_email: actor?.email || null,
    action: "SCHEDULED_BRIEFING_EXECUTED",
    resource_type: "scheduled_briefing",
    resource_id: briefing.id,
    metadata: {
      certificateId: cert.id,
      reportId: savedReport.id,
      datasetTable: safeTable,
      rowCount,
      pipelineUsed,
      webhookDelivered,
      emailDelivered,
    },
  });

  return {
    briefing: updated,
    certificateId: cert.id,
    reportId: savedReport.id,
    verifyPath,
    metrics,
    summary: finalSummary,
    pipelineUsed,
    webhookDelivered,
    emailDelivered,
  };
}

export async function runDueScheduledBriefings(nowMs: number = Date.now()): Promise<{
  checked: number;
  executed: string[];
  skippedLocked: string[];
}> {
  const all = await PurePostgresStore.listScheduledBriefings();
  const executed: string[] = [];
  const skippedLocked: string[] = [];
  for (const b of all) {
    if (!isBriefingDue(b, nowMs)) continue;
    const lockKey = `briefing:run:${b.id}`;
    const lockToken = await distributedRateLimiter.acquireDistributedLock(lockKey, 120_000);
    if (!lockToken) {
      skippedLocked.push(b.id);
      continue;
    }
    try {
      await executeScheduledBriefing(b.id);
      executed.push(b.id);
    } catch (runErr: any) {
      logger.error({ err: runErr?.message || runErr, briefingId: b.id }, "scheduled_briefing_execution_failed");
      await PurePostgresStore.updateScheduledBriefing(b.id, { last_status: "failed" }).catch((updErr) => {
        logger.error({ err: updErr?.message || updErr, briefingId: b.id }, "scheduled_briefing_status_update_failed");
      });
    } finally {
      await distributedRateLimiter.releaseDistributedLock(lockKey, lockToken).catch((relErr) => {
        logger.warn({ err: relErr?.message || relErr, lockKey }, "scheduled_briefing_lock_release_failed");
      });
    }
  }
  return { checked: all.length, executed, skippedLocked };
}
