import crypto from "crypto";
import { ServerStateStore, StoredAuditCertificate } from "./ServerStateStore";
import { resolveRuntimeSecret } from "../utils/runtimeSecrets";

export interface AuditCertificateInput {
  userId: string;
  datasetName: string;
  datasetHash?: string;
  rowCount?: number;
  columnCount?: number;
  pythonVersion?: string;
  verifiedMetrics?: Array<{ label: string; value: string | number; unit?: string }>;
  formulas?: Array<{ label: string; formula: string }>;
  pythonCode?: string;
  sqlQueries?: string[];
  reportTitle?: string;
}

export interface AuditCertificateVerificationResult {
  certificateId: string;
  valid: boolean;
  tampered: boolean;
  reason?: string;
  certificate?: {
    id: string;
    datasetName: string;
    datasetHash: string;
    pythonVersion: string;
    sha256Hash: string;
    signaturePrefix: string;
    createdAt: string;
    rowCount?: number;
    metricCount: number;
    formulaCount: number;
    sqlQueryCount: number;
  };
}

export function getAuditSigningKey(): Buffer {
  const secret = resolveRuntimeSecret(
    ["AUDIT_SIGNING_SECRET", "SESSION_SECRET"],
    "audit certificate signing"
  );
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Deterministic recursive key-sorted JSON serializer so SHA-256 verification
 * is invariant to JavaScript object property insertion order.
 */
export function canonicalJson(value: any): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return (
    "{" +
    keys
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(",") +
    "}"
  );
}

export function signHashHmac(sha256Hash: string): string {
  return crypto
    .createHmac("sha256", getAuditSigningKey())
    .update(`vivexa-audit-cert-v1:${sha256Hash}`)
    .digest("hex");
}

export function createAuditCertificate(input: AuditCertificateInput): StoredAuditCertificate {
  const id = `cert_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
  const createdAt = new Date().toISOString();
  const pythonVersion = String(input.pythonVersion || "Python 3.11 + SciPy/Statsmodels/DuckDB").slice(0, 120);
  const datasetName = String(input.datasetName || "Untitled Dataset").slice(0, 160);
  const datasetHash =
    input.datasetHash && /^[a-f0-9]{16,128}$/i.test(input.datasetHash)
      ? input.datasetHash.toLowerCase()
      : crypto
          .createHash("sha256")
          .update(`${datasetName}:${input.rowCount || 0}:${input.columnCount || 0}:${createdAt}`)
          .digest("hex");

  const canonicalPayload = {
    schemaVersion: "vivexa-audit-certificate/1.0",
    certificateId: id,
    datasetName,
    datasetHash,
    rowCount: Number(input.rowCount || 0),
    columnCount: Number(input.columnCount || 0),
    pythonVersion,
    reportTitle: String(input.reportTitle || datasetName).slice(0, 180),
    verifiedMetrics: (input.verifiedMetrics || []).slice(0, 100),
    formulas: (input.formulas || []).slice(0, 50),
    pythonCodeHash: input.pythonCode
      ? crypto.createHash("sha256").update(String(input.pythonCode)).digest("hex")
      : null,
    pythonCodePreview: input.pythonCode ? String(input.pythonCode).slice(0, 4000) : null,
    sqlQueries: (input.sqlQueries || []).slice(0, 25).map((q) => String(q).slice(0, 1500)),
    generatedAt: createdAt,
  };

  const sha256Hash = crypto.createHash("sha256").update(canonicalJson(canonicalPayload)).digest("hex");
  const signature = signHashHmac(sha256Hash);

  const cert: StoredAuditCertificate = {
    id,
    user_id: input.userId,
    dataset_name: datasetName,
    dataset_hash: datasetHash,
    python_version: pythonVersion,
    sha256_hash: sha256Hash,
    signature,
    payload: canonicalPayload,
    created_at: createdAt,
  };

  return ServerStateStore.saveAuditCertificate(cert);
}

export function verifyAuditCertificateRecord(
  cert: StoredAuditCertificate | null,
  expectedSha256?: string
): AuditCertificateVerificationResult {
  if (!cert) {
    return {
      certificateId: "unknown",
      valid: false,
      tampered: false,
      reason: "Audit certificate not found in ledger.",
    };
  }

  const recomputedHash = crypto.createHash("sha256").update(canonicalJson(cert.payload)).digest("hex");
  const expectedSig = signHashHmac(recomputedHash);

  const hashMatches =
    recomputedHash.length === cert.sha256_hash.length &&
    crypto.timingSafeEqual(Buffer.from(recomputedHash, "utf8"), Buffer.from(cert.sha256_hash, "utf8"));

  const sigMatches =
    expectedSig.length === cert.signature.length &&
    crypto.timingSafeEqual(Buffer.from(expectedSig, "utf8"), Buffer.from(cert.signature, "utf8"));

  const callerHashMatches =
    !expectedSha256 ||
    (expectedSha256.trim().toLowerCase().length === cert.sha256_hash.length &&
      crypto.timingSafeEqual(
        Buffer.from(expectedSha256.trim().toLowerCase(), "utf8"),
        Buffer.from(cert.sha256_hash, "utf8")
      ));

  const valid = hashMatches && sigMatches && callerHashMatches;
  const tampered = !hashMatches || !sigMatches || !callerHashMatches;

  return {
    certificateId: cert.id,
    valid,
    tampered,
    reason: valid
      ? "SHA-256 payload digest and HMAC-SHA256 signature verified."
      : !callerHashMatches
      ? "Provided SHA-256 digest does not match the signed audit certificate."
      : "Certificate digest or cryptographic signature mismatch detected.",
    certificate: {
      id: cert.id,
      datasetName: cert.dataset_name,
      datasetHash: cert.dataset_hash,
      pythonVersion: cert.python_version,
      sha256Hash: cert.sha256_hash,
      signaturePrefix: cert.signature.slice(0, 16),
      createdAt: cert.created_at,
      rowCount: Number(cert.payload?.rowCount || 0),
      metricCount: Array.isArray(cert.payload?.verifiedMetrics) ? cert.payload.verifiedMetrics.length : 0,
      formulaCount: Array.isArray(cert.payload?.formulas) ? cert.payload.formulas.length : 0,
      sqlQueryCount: Array.isArray(cert.payload?.sqlQueries) ? cert.payload.sqlQueries.length : 0,
    },
  };
}

export function verifyAuditCertificateById(
  certificateId: string,
  expectedSha256?: string
): AuditCertificateVerificationResult {
  const cert = ServerStateStore.getAuditCertificate(certificateId);
  const result = verifyAuditCertificateRecord(cert, expectedSha256);
  if (!cert) {
    result.certificateId = certificateId;
  }
  return result;
}

export async function verifyAuditCertificateByIdAsync(
  certificateId: string,
  expectedSha256?: string
): Promise<AuditCertificateVerificationResult> {
  const cert = await ServerStateStore.getAuditCertificateAsync(certificateId);
  const result = verifyAuditCertificateRecord(cert, expectedSha256);
  if (!cert) {
    result.certificateId = certificateId;
  }
  return result;
}
