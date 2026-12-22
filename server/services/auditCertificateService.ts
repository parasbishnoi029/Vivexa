import crypto from "crypto";
import { ServerStateStore, StoredAuditCertificate } from "./ServerStateStore";
import { resolveRuntimeSecret } from "../utils/runtimeSecrets";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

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
  algorithm: "Ed25519" | "HMAC-SHA256-legacy";
  keyId?: string;
  reason?: string;
  certificate?: {
    id: string;
    datasetName: string;
    datasetHash: string;
    pythonVersion: string;
    sha256Hash: string;
    signaturePrefix: string;
    signatureAlgorithm: "Ed25519" | "HMAC-SHA256-legacy";
    keyId: string;
    createdAt: string;
    rowCount?: number;
    metricCount: number;
    formulaCount: number;
    sqlQueryCount: number;
  };
}

interface Ed25519KeyMaterial {
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicKeyPem: string;
  keyId: string;
  jwk: {
    kty: "OKP";
    crv: "Ed25519";
    x: string;
    kid: string;
    alg: "EdDSA";
    use: "sig";
  };
}

let cachedKeyMaterial: { fingerprint: string; material: Ed25519KeyMaterial } | null = null;

export function getAuditSigningKey(): Buffer {
  const secret = resolveRuntimeSecret(
    ["AUDIT_SIGNING_SECRET"],
    "dedicated permanent audit receipt signing"
  );
  return crypto.createHash("sha256").update(secret).digest();
}

export function getAuditEd25519KeyMaterial(): Ed25519KeyMaterial {
  const explicitPrivPem = (process.env.AUDIT_ED25519_PRIVATE_KEY_PEM || "").trim();
  const seed = getAuditSigningKey();
  const fingerprint = explicitPrivPem
    ? crypto.createHash("sha256").update(explicitPrivPem).digest("hex")
    : seed.toString("hex");

  if (cachedKeyMaterial && cachedKeyMaterial.fingerprint === fingerprint) {
    return cachedKeyMaterial.material;
  }

  let privateKey: crypto.KeyObject;
  if (explicitPrivPem) {
    privateKey = crypto.createPrivateKey({
      key: explicitPrivPem.replace(/\\n/g, "\n"),
      format: "pem",
    });
  } else {
    // Derive a deterministic RFC 8410 Ed25519 PKCS#8 private key from the 32-byte seed
    // so signatures remain cross-restart verifiable whenever AUDIT_SIGNING_SECRET is configured.
    const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, seed]);
    privateKey = crypto.createPrivateKey({
      key: pkcs8Der,
      format: "der",
      type: "pkcs8",
    });
  }

  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const exportedJwk = publicKey.export({ format: "jwk" }) as { x?: string };
  const x = exportedJwk.x || "";
  const keyId = `vx-ed25519-${crypto.createHash("sha256").update(publicKeyPem).digest("hex").slice(0, 12)}`;

  const material: Ed25519KeyMaterial = {
    privateKey,
    publicKey,
    publicKeyPem,
    keyId,
    jwk: {
      kty: "OKP",
      crv: "Ed25519",
      x,
      kid: keyId,
      alg: "EdDSA",
      use: "sig",
    },
  };

  cachedKeyMaterial = { fingerprint, material };
  return material;
}

function getRetiredEd25519PublicKeys(): Array<{ publicKey: crypto.KeyObject; keyId: string; jwk: Ed25519KeyMaterial["jwk"] }> {
  const raw = (process.env.AUDIT_ED25519_RETIRED_PUBLIC_KEYS_PEM || "").trim();
  if (!raw) return [];
  const pems = raw
    .replace(/\\n/g, "\n")
    .split(/\|\||(?<=-----END PUBLIC KEY-----)\s*(?=-----BEGIN PUBLIC KEY-----)/)
    .map((s) => s.trim())
    .filter((s) => s.includes("BEGIN PUBLIC KEY"));
  const out: Array<{ publicKey: crypto.KeyObject; keyId: string; jwk: Ed25519KeyMaterial["jwk"] }> = [];
  for (const pem of pems) {
    try {
      const publicKey = crypto.createPublicKey({ key: pem, format: "pem" });
      const exportedPem = publicKey.export({ format: "pem", type: "spki" }).toString();
      const exportedJwk = publicKey.export({ format: "jwk" }) as { x?: string; kty?: string; crv?: string };
      if (exportedJwk.kty !== "OKP" || exportedJwk.crv !== "Ed25519" || !exportedJwk.x) continue;
      const keyId = `vx-ed25519-${crypto.createHash("sha256").update(exportedPem).digest("hex").slice(0, 12)}`;
      out.push({
        publicKey,
        keyId,
        jwk: {
          kty: "OKP",
          crv: "Ed25519",
          x: exportedJwk.x,
          kid: keyId,
          alg: "EdDSA",
          use: "sig",
        },
      });
    } catch {
      // Skip malformed retired PEM entries without breaking active verification
    }
  }
  return out;
}

export function getAuditPublicJwks() {
  const { jwk, keyId } = getAuditEd25519KeyMaterial();
  const retired = getRetiredEd25519PublicKeys().filter((k) => k.keyId !== keyId);
  return {
    issuer: "vivexa-audit-ledger",
    activeKeyId: keyId,
    keys: [jwk, ...retired.map((k) => k.jwk)],
  };
}

/**
 * Deterministic recursive key-sorted JSON serializer so SHA-256 verification
 * is invariant to JavaScript object property insertion order.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return (
    "{" +
    keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",") +
    "}"
  );
}

export function signHashHmac(sha256Hash: string): string {
  return crypto
    .createHmac("sha256", getAuditSigningKey())
    .update(`vivexa-audit-cert-v1:${sha256Hash}`)
    .digest("hex");
}

export function signHashEd25519(sha256Hash: string): string {
  const { privateKey } = getAuditEd25519KeyMaterial();
  const message = Buffer.from(`vivexa-audit-cert-v2:${sha256Hash}`, "utf8");
  const sig = crypto.sign(null, message, privateKey);
  return `ed25519:${sig.toString("hex")}`;
}

export function verifyEd25519Signature(sha256Hash: string, signature: string, expectedKeyId?: string): boolean {
  if (!signature.startsWith("ed25519:")) return false;
  const rawHex = signature.slice("ed25519:".length);
  if (!/^[a-f0-9]{128}$/i.test(rawHex)) return false;
  try {
    const active = getAuditEd25519KeyMaterial();
    const message = Buffer.from(`vivexa-audit-cert-v2:${sha256Hash}`, "utf8");
    const sigBuf = Buffer.from(rawHex, "hex");
    const candidates = [
      { keyId: active.keyId, publicKey: active.publicKey },
      ...getRetiredEd25519PublicKeys(),
    ];
    // Prefer matching keyId when present, otherwise test active + retired keys
    const prioritized = expectedKeyId
      ? candidates.filter((c) => c.keyId === expectedKeyId).concat(candidates.filter((c) => c.keyId !== expectedKeyId))
      : candidates;
    for (const candidate of prioritized) {
      if (crypto.verify(null, message, candidate.publicKey, sigBuf)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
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

  const { keyId } = getAuditEd25519KeyMaterial();

  const canonicalPayload = {
    schemaVersion: "vivexa-audit-certificate/2.0",
    signatureAlgorithm: "Ed25519",
    keyId,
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
  const signature = signHashEd25519(sha256Hash);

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
      algorithm: "Ed25519",
      reason: "Audit certificate not found in ledger.",
    };
  }

  const recomputedHash = crypto.createHash("sha256").update(canonicalJson(cert.payload)).digest("hex");
  const isEd25519 = typeof cert.signature === "string" && cert.signature.startsWith("ed25519:");
  const algorithm: "Ed25519" | "HMAC-SHA256-legacy" = isEd25519 ? "Ed25519" : "HMAC-SHA256-legacy";
  const keyId = isEd25519
    ? String(cert.payload?.keyId || getAuditEd25519KeyMaterial().keyId)
    : "legacy-hmac-v1";

  const hashMatches =
    recomputedHash.length === cert.sha256_hash.length &&
    crypto.timingSafeEqual(Buffer.from(recomputedHash, "utf8"), Buffer.from(cert.sha256_hash, "utf8"));

  let sigMatches = false;
  if (isEd25519) {
    sigMatches = verifyEd25519Signature(recomputedHash, cert.signature, keyId);
  } else {
    const expectedHmac = signHashHmac(recomputedHash);
    sigMatches =
      expectedHmac.length === cert.signature.length &&
      crypto.timingSafeEqual(Buffer.from(expectedHmac, "utf8"), Buffer.from(cert.signature, "utf8"));
  }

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
    algorithm,
    keyId,
    reason: valid
      ? isEd25519
        ? "SHA-256 payload digest and asymmetric Ed25519 signature verified via public key."
        : "SHA-256 payload digest and legacy HMAC-SHA256 signature verified."
      : !callerHashMatches
      ? "Provided SHA-256 digest does not match the signed audit certificate."
      : "Certificate digest or cryptographic signature mismatch detected.",
    certificate: {
      id: cert.id,
      datasetName: cert.dataset_name,
      datasetHash: cert.dataset_hash,
      pythonVersion: cert.python_version,
      sha256Hash: cert.sha256_hash,
      signaturePrefix: cert.signature.slice(0, 24),
      signatureAlgorithm: algorithm,
      keyId,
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
