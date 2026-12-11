import express from "express";
import { ServerStateStore } from "../services/ServerStateStore";
import {
  createAuditCertificate,
  verifyAuditCertificateByIdAsync,
} from "../services/auditCertificateService";

export const auditCertificatesRouter = express.Router();
export const publicAuditVerifyRouter = express.Router();

// Authenticated: Issue and persist a Signed Audit Certificate for an analysis / exported memo
auditCertificatesRouter.post("/", (req, res) => {
  const user = (req as any).user;
  const body = req.body || {};

  if (!body.datasetName || typeof body.datasetName !== "string") {
    return res.status(400).json({
      success: false,
      error: "datasetName is required to issue a Signed Audit Certificate.",
    });
  }

  const cert = createAuditCertificate({
    userId: user?.id || "anonymous",
    datasetName: body.datasetName,
    datasetHash: typeof body.datasetHash === "string" ? body.datasetHash : undefined,
    rowCount: Number(body.rowCount || 0),
    columnCount: Number(body.columnCount || 0),
    pythonVersion: typeof body.pythonVersion === "string" ? body.pythonVersion : undefined,
    verifiedMetrics: Array.isArray(body.verifiedMetrics) ? body.verifiedMetrics : [],
    formulas: Array.isArray(body.formulas) ? body.formulas : [],
    pythonCode: typeof body.pythonCode === "string" ? body.pythonCode : undefined,
    sqlQueries: Array.isArray(body.sqlQueries) ? body.sqlQueries : [],
    reportTitle: typeof body.reportTitle === "string" ? body.reportTitle : body.datasetName,
  });

  return res.status(201).json({
    success: true,
    data: {
      certificate: {
        id: cert.id,
        datasetName: cert.dataset_name,
        datasetHash: cert.dataset_hash,
        pythonVersion: cert.python_version,
        sha256Hash: cert.sha256_hash,
        signature: cert.signature,
        createdAt: cert.created_at,
        verifyPath: `/api/v1/audit/certificates/${cert.id}/verify`,
      },
    },
  });
});

// Authenticated: List Signed Audit Certificates issued by the current user
auditCertificatesRouter.get("/", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const user = (req as any).user;
  const list = ServerStateStore.getAuditCertificatesForUser(user?.id || "").map((cert) => ({
    id: cert.id,
    datasetName: cert.dataset_name,
    datasetHash: cert.dataset_hash,
    pythonVersion: cert.python_version,
    sha256Hash: cert.sha256_hash,
    signaturePrefix: cert.signature.slice(0, 16),
    createdAt: cert.created_at,
    verifyPath: `/api/v1/audit/certificates/${cert.id}/verify`,
  }));

  return res.json({ success: true, data: { certificates: list } });
});

// Public: Verify a Signed Audit Certificate ID (and optional ?sha256=... digest) embedded in an exported PDF/PPTX
publicAuditVerifyRouter.get("/:id/verify", async (req, res) => {
  const expectedSha = typeof req.query.sha256 === "string" ? req.query.sha256 : undefined;
  const verification = await verifyAuditCertificateByIdAsync(req.params.id, expectedSha);
  if (!verification.certificate) {
    return res.status(404).json({ success: false, data: verification });
  }
  return res.status(verification.valid ? 200 : 409).json({
    success: verification.valid,
    data: verification,
  });
});
