import express from "express";
import { ServerStateStore } from "../services/ServerStateStore";
import {
  createAuditCertificate,
  getAuditEd25519KeyMaterial,
  getAuditPublicJwks,
  verifyAuditCertificateByIdAsync,
} from "../services/auditCertificateService";
import { runReproducibleVerificationBenchmarks } from "../services/reproducibleBenchmarks";

export const auditCertificatesRouter = express.Router();
export const publicAuditVerifyRouter = express.Router();

// Authenticated: Issue and persist an Ed25519 Signed Verification Certificate
auditCertificatesRouter.post("/", (req, res) => {
  const user = (req as { user?: { id?: string } }).user;
  const body = req.body || {};

  if (!body.datasetName || typeof body.datasetName !== "string") {
    return res.status(400).json({
      success: false,
      error: "datasetName is required to issue a Signed Verification Certificate.",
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

  const { keyId } = getAuditEd25519KeyMaterial();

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
        signatureAlgorithm: "Ed25519",
        keyId,
        createdAt: cert.created_at,
        verifyPath: `/api/v1/audit/certificates/${cert.id}/verify`,
        jwksPath: `/api/v1/audit/certificates/.well-known/jwks.json`,
      },
    },
  });
});

// Authenticated: List Signed Verification Certificates issued by the current user
auditCertificatesRouter.get("/", async (req, res) => {
  await ServerStateStore.ensureHydrated();
  const user = (req as { user?: { id?: string } }).user;
  const list = ServerStateStore.getAuditCertificatesForUser(user?.id || "").map((cert) => ({
    id: cert.id,
    datasetName: cert.dataset_name,
    datasetHash: cert.dataset_hash,
    pythonVersion: cert.python_version,
    sha256Hash: cert.sha256_hash,
    signaturePrefix: cert.signature.slice(0, 24),
    signatureAlgorithm: cert.signature.startsWith("ed25519:") ? "Ed25519" : "HMAC-SHA256-legacy",
    createdAt: cert.created_at,
    verifyPath: `/api/v1/audit/certificates/${cert.id}/verify`,
  }));

  return res.json({ success: true, data: { certificates: list } });
});

// Public: RFC 7517 Ed25519 JWKS endpoint for independent third-party offline verification
publicAuditVerifyRouter.get("/.well-known/jwks.json", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.json(getAuditPublicJwks());
});

// Public: PEM + JWK public key endpoint
publicAuditVerifyRouter.get("/public-key", (_req, res) => {
  const { publicKeyPem, keyId, jwk } = getAuditEd25519KeyMaterial();
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.json({
    success: true,
    data: {
      algorithm: "Ed25519",
      keyId,
      publicKeyPem,
      jwk,
      jwksPath: "/api/v1/audit/certificates/.well-known/jwks.json",
    },
  });
});

// Public: Live reproducible statistical & numeric-drift reconciliation benchmark suite
publicAuditVerifyRouter.get("/benchmarks", async (_req, res) => {
  try {
    const report = await runReproducibleVerificationBenchmarks();
    return res.json({
      success: true,
      data: report,
    });
  } catch (err: any) {
    return res.status(503).json({
      success: false,
      error: err?.message || "Python scientific worker unavailable for benchmark execution.",
    });
  }
});

let cachedPublicSampleCertId: string | null = null;

function ensurePublicSampleCertificate() {
  if (cachedPublicSampleCertId) {
    const existing = ServerStateStore.getAuditCertificate(cachedPublicSampleCertId);
    if (existing) return existing;
  }
  const cert = createAuditCertificate({
    userId: "public_demo_verifier",
    datasetName: "SaaS_Q4_Cohort_Audit_Sample.csv",
    rowCount: 1200,
    columnCount: 8,
    pythonVersion: "Python 3.11 (SciPy 1.13 / Statsmodels 0.14)",
    verifiedMetrics: [
      { label: "Total Verified Revenue", value: 4825140.5, unit: "USD" },
      { label: "Gross Margin Mean", value: 74.28, unit: "%" },
      { label: "Enterprise vs SMB Welch t-test p-value", value: 0.000412 },
      { label: "OLS Regression R²", value: 0.8942 },
    ],
    formulas: [
      { label: "Welch's two-sample t-test", formula: "scipy.stats.ttest_ind(equal_var=False)" },
      { label: "Ordinary Least Squares", formula: "statsmodels.api.OLS" },
      { label: "IQR Outlier Fence", formula: "Q1 - 1.5*IQR to Q3 + 1.5*IQR" },
    ],
    sqlQueries: [
      "SELECT segment, COUNT(*) AS accounts, SUM(mrr) AS total_mrr FROM saas_q4_sample GROUP BY segment",
    ],
    reportTitle: "Q4 Verified SaaS Cohort & Margin Audit (Public Sample)",
  });
  cachedPublicSampleCertId = cert.id;
  return cert;
}

// Public: Fetch a real server-signed sample Verification Certificate ID for instant verification
publicAuditVerifyRouter.get("/sample", (_req, res) => {
  const cert = ensurePublicSampleCertificate();
  return res.json({
    success: true,
    data: {
      certificateId: cert.id,
      datasetName: cert.dataset_name,
      datasetHash: cert.dataset_hash,
      pythonVersion: cert.python_version,
      sha256Hash: cert.sha256_hash,
      signatureAlgorithm: cert.signature.startsWith("ed25519:") ? "Ed25519" : "HMAC-SHA256-legacy",
      createdAt: cert.created_at,
      verifyPath: `/api/v1/audit/certificates/${cert.id}/verify`,
      jwksPath: "/api/v1/audit/certificates/.well-known/jwks.json",
    },
  });
});

// Public: Verify a Signed Verification Certificate ID (and optional ?sha256=... digest) embedded in an exported PDF/PPTX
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
