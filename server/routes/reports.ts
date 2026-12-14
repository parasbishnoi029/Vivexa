import express from "express";
import { PurePostgresStore } from "../services/purePostgresStore";
import {
  extractRequestedWorkspaceId,
  resolvePureWorkspaceAccess,
  verifyPureAssetAccess,
} from "../services/orgAccessGuard";

export const reportsRouter = express.Router();

const MAX_REPORT_CONTENT_BYTES = 1_500_000; // 1.5 MB cap per report payload

// GET /api/v1/reports — List executive reports for personal or active team organization
reportsRouter.get("/", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

  const requestedWsId = extractRequestedWorkspaceId(req);
  const access = await resolvePureWorkspaceAccess(user, requestedWsId);
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const reports = await PurePostgresStore.listReports(user.id, {
    workspaceId: access.workspaceId,
    isPersonalWorkspace: access.isPersonalScope,
  });
  return res.json({ success: true, data: { reports, count: reports.length } });
});

// GET /api/v1/reports/:id — Fetch a single report (personal owner or active organization member)
reportsRouter.get("/:id", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

  const report = await PurePostgresStore.getReport(req.params.id);
  if (!report) {
    return res.status(404).json({ success: false, error: "Executive report not found." });
  }
  const access = await verifyPureAssetAccess(user, report, { requireWrite: false, notMemberStatus: 404 });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }
  return res.json({ success: true, data: { report } });
});

// POST /api/v1/reports — Save an executive report (blocked for Viewers in team organizations)
reportsRouter.post("/", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

  const requestedWsId = extractRequestedWorkspaceId(req);
  const access = await resolvePureWorkspaceAccess(user, requestedWsId, { requireWrite: true });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const body = req.body || {};
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return res.status(400).json({ success: false, error: "Report title is required." });
  }

  let contentObj: Record<string, any> = {};
  if (body.content_json && typeof body.content_json === "object" && !Array.isArray(body.content_json)) {
    contentObj = body.content_json;
  } else if (typeof body.content === "string") {
    if (Buffer.byteLength(body.content, "utf8") > MAX_REPORT_CONTENT_BYTES) {
      return res.status(413).json({ success: false, error: "Report content exceeds maximum size limit." });
    }
    try {
      const parsed = JSON.parse(body.content);
      contentObj = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : { executive_summary: body.content };
    } catch {
      contentObj = { executive_summary: body.content };
    }
  } else if (body.content && typeof body.content === "object" && !Array.isArray(body.content)) {
    contentObj = body.content;
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(contentObj), "utf8");
  if (serializedBytes > MAX_REPORT_CONTENT_BYTES) {
    return res.status(413).json({ success: false, error: "Report payload exceeds maximum size limit." });
  }

  const created = await PurePostgresStore.createReport({
    user_id: user.id,
    workspace_id: access.workspaceId,
    dataset_id: typeof body.datasetId === "string" && body.datasetId.trim() ? body.datasetId.trim().slice(0, 120) : null,
    title,
    format: typeof body.format === "string" ? body.format.trim() : undefined,
    report_type: typeof body.type === "string" ? body.type.trim() : typeof body.reportType === "string" ? body.reportType.trim() : undefined,
    content_json: contentObj,
    certificate_id:
      typeof body.certificateId === "string" && body.certificateId.trim()
        ? body.certificateId.trim().slice(0, 120)
        : null,
  });

  await PurePostgresStore.appendAuditLog({
    user_id: user.id,
    user_email: user.email || null,
    action: "EXECUTIVE_REPORT_SAVED",
    resource_type: "report",
    resource_id: created.id,
    metadata: { title: created.title, certificateId: created.certificate_id, workspaceId: access.workspaceId },
  });

  return res.status(201).json({ success: true, data: { report: created } });
});

// DELETE /api/v1/reports/:id — Delete a report (requires write permission in org or ownership)
reportsRouter.delete("/:id", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: "Unauthorized" });

  const existing = await PurePostgresStore.getReport(req.params.id);
  if (!existing) {
    return res.status(404).json({ success: false, error: "Executive report not found." });
  }
  const access = await verifyPureAssetAccess(user, existing, { requireWrite: true, notMemberStatus: 404 });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const deleted = await PurePostgresStore.deleteReport(req.params.id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: "Executive report not found." });
  }

  await PurePostgresStore.appendAuditLog({
    user_id: user.id,
    user_email: user.email || null,
    action: "EXECUTIVE_REPORT_DELETED",
    resource_type: "report",
    resource_id: req.params.id,
    metadata: { workspaceId: existing.workspace_id || null },
  });

  return res.json({ success: true, data: { deleted: true } });
});
