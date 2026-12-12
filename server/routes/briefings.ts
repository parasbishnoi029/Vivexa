import express from "express";
import { PurePostgresStore } from "../services/purePostgresStore";
import { executeScheduledBriefing } from "../services/scheduledBriefingService";
import { validateExternalHttpsUrl } from "./sso";
import { isValidCronExpression, isValidIanaTimezone } from "../services/cronSchedule";

export const briefingsRouter = express.Router();

// GET /api/v1/briefings — List scheduled board briefings for current user
briefingsRouter.get("/", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
  const briefings = await PurePostgresStore.listScheduledBriefings(user.id);
  return res.json({ success: true, data: { briefings } });
});

// POST /api/v1/briefings — Create a re-runnable scheduled board briefing
briefingsRouter.post("/", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

  const body = req.body || {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const datasetTable = typeof body.datasetTable === "string" ? body.datasetTable.trim() : "";
  if (!name || !datasetTable) {
    return res.status(400).json({
      success: false,
      error: "name and datasetTable are required to create a scheduled board briefing.",
    });
  }

  const cadence = body.scheduleCadence === "daily" ? "daily" : body.scheduleCadence === "manual" ? "manual" : "weekly";

  let cronExpression: string | null = null;
  if (typeof body.cronExpression === "string" && body.cronExpression.trim()) {
    const rawCron = body.cronExpression.trim();
    if (!isValidCronExpression(rawCron)) {
      return res.status(400).json({
        success: false,
        error: "cronExpression must be a valid 5-field cron expression (e.g. '0 8 * * 1').",
      });
    }
    cronExpression = rawCron;
  }

  let timezone = "UTC";
  if (typeof body.timezone === "string" && body.timezone.trim()) {
    const rawTz = body.timezone.trim();
    if (!isValidIanaTimezone(rawTz)) {
      return res.status(400).json({
        success: false,
        error: "timezone must be a valid IANA timezone (e.g. 'America/New_York', 'UTC').",
      });
    }
    timezone = rawTz;
  }

  let webhookUrl: string | null = null;
  if (typeof body.webhookUrl === "string" && body.webhookUrl.trim()) {
    const check = validateExternalHttpsUrl(body.webhookUrl.trim());
    if (!check.valid || !check.normalized) {
      return res.status(400).json({
        success: false,
        error: check.reason || "Briefing webhookUrl must be a valid public HTTPS endpoint.",
      });
    }
    webhookUrl = check.normalized;
  }

  let recipientEmail: string | null = null;
  if (typeof body.recipientEmail === "string" && body.recipientEmail.trim()) {
    const rawEmail = body.recipientEmail.trim().toLowerCase();
    if (/[\r\n]/.test(rawEmail) || rawEmail.length > 254 || !/^[^\s@<>()[\]\\,;:\s@"]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(rawEmail)) {
      return res.status(400).json({
        success: false,
        error: "recipientEmail must be a valid corporate email address.",
      });
    }
    recipientEmail = rawEmail;
  }

  const created = await PurePostgresStore.createScheduledBriefing({
    user_id: user.id,
    connector_id: typeof body.connectorId === "string" ? body.connectorId.trim() : null,
    name,
    schedule_cadence: cadence,
    cron_expression: cronExpression,
    timezone,
    dataset_table: datasetTable.replace(/[^a-zA-Z0-9_]/g, ""),
    prompt: typeof body.prompt === "string" ? body.prompt.trim() : "",
    webhook_url: webhookUrl,
    recipient_email: recipientEmail,
  });

  return res.status(201).json({ success: true, data: { briefing: created } });
});

// POST /api/v1/briefings/:id/run — Execute a scheduled board briefing immediately & issue Signed Audit Certificate
briefingsRouter.post("/:id/run", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

  const existing = await PurePostgresStore.getScheduledBriefing(req.params.id);
  if (!existing || existing.user_id !== user.id) {
    return res.status(404).json({ success: false, error: "Scheduled briefing not found." });
  }

  try {
    const result = await executeScheduledBriefing(existing.id, { id: user.id, email: user.email });
    return res.json({ success: true, data: result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || "Failed to run scheduled briefing." });
  }
});

// DELETE /api/v1/briefings/:id — Delete a scheduled briefing
briefingsRouter.delete("/:id", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });
  const deleted = await PurePostgresStore.deleteScheduledBriefing(req.params.id, user.id);
  if (!deleted) return res.status(404).json({ success: false, error: "Scheduled briefing not found." });
  return res.json({ success: true, data: { deleted: true } });
});
