import fs from "fs";
import path from "path";
import crypto from "crypto";
import zlib from "zlib";

export interface StagedDatasetSnapshot {
  tableName: string;
  tenantId: string;
  localPath: string;
  objectUri: string;
  format: "parquet" | "ndjson.gz";
  datasetHash: string;
  rowCount: number;
  byteSize: number;
  storageBackend: "s3" | "local_lake";
}

export const PARQUET_LAKE_DIR = path.resolve(process.cwd(), ".vivexa_data", "parquet_lake");

function ensureLakeDir(): void {
  if (!fs.existsSync(PARQUET_LAKE_DIR)) {
    fs.mkdirSync(PARQUET_LAKE_DIR, { recursive: true, mode: 0o700 });
  }
}

/**
 * Resolves a filename strictly inside PARQUET_LAKE_DIR to prevent path traversal.
 */
export function resolveConfinedLakePath(filename: string): string {
  ensureLakeDir();
  const safeBase = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!safeBase || safeBase.startsWith(".")) {
    throw new Error("Invalid lake object filename.");
  }
  const resolved = path.resolve(PARQUET_LAKE_DIR, safeBase);
  const expectedPrefix = PARQUET_LAKE_DIR.endsWith(path.sep)
    ? PARQUET_LAKE_DIR
    : PARQUET_LAKE_DIR + path.sep;
  if (!resolved.startsWith(expectedPrefix)) {
    throw new Error("Security Policy: Path escape outside confined Parquet lake directory blocked.");
  }
  return resolved;
}

export function isS3Configured(): boolean {
  return Boolean(
    (process.env.S3_BUCKET || "").trim() &&
      (process.env.S3_ACCESS_KEY_ID || "").trim() &&
      (process.env.S3_SECRET_ACCESS_KEY || "").trim()
  );
}

export function getObjectStoreStatus(): {
  backend: "s3" | "local_lake";
  s3Configured: boolean;
  bucket: string | null;
  endpoint: string | null;
  localLakeDir: string;
} {
  const configured = isS3Configured();
  return {
    backend: configured ? "s3" : "local_lake",
    s3Configured: configured,
    bucket: configured ? (process.env.S3_BUCKET || "").trim() : null,
    endpoint: (process.env.S3_ENDPOINT || "").trim() || null,
    localLakeDir: PARQUET_LAKE_DIR,
  };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

/**
 * Lightweight AWS Signature Version 4 PUT uploader compatible with AWS S3,
 * Cloudflare R2, MinIO, and GCS S3-interop without heavy external SDK bloat.
 */
async function uploadBufferToS3(
  objectKey: string,
  body: Buffer,
  contentType: string
): Promise<string | null> {
  if (!isS3Configured()) return null;

  const bucket = (process.env.S3_BUCKET || "").trim();
  const region = (process.env.S3_REGION || "auto").trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || "").trim();
  const rawEndpoint = (process.env.S3_ENDPOINT || "").trim().replace(/\/+$/, "");

  const cleanKey = objectKey.replace(/^\/+/, "");
  const endpointUrl = rawEndpoint
    ? `${rawEndpoint}/${bucket}/${cleanKey}`
    : `https://${bucket}.s3.${region}.amazonaws.com/${cleanKey}`;

  let parsed: URL;
  try {
    parsed = new URL(endpointUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const host = parsed.host;
  const canonicalUri = parsed.pathname
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const resp = await fetch(endpointUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
        Authorization: authorization,
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(15_000),
    });

    if (resp.ok) {
      return `s3://${bucket}/${cleanKey}`;
    }
    return null;
  } catch {
    return null;
  }
}

export function computeDatasetRowsHash(rows: Record<string, any>[]): string {
  const hash = crypto.createHash("sha256");
  hash.update(`rows:${rows.length}|`);
  for (let i = 0; i < rows.length; i++) {
    hash.update(JSON.stringify(rows[i]));
    hash.update("\n");
  }
  return hash.digest("hex");
}

/**
 * Stages a dataset snapshot inside the confined Parquet lake directory (and uploads to
 * S3 / Cloudflare R2 when configured). If a native DuckDB Parquet file has already been
 * emitted at `parquetLocalPath`, it uploads that Parquet file; otherwise it writes gzipped NDJSON.
 */
export async function stageDatasetSnapshot(params: {
  tenantId: string;
  tableName: string;
  rows: Record<string, any>[];
  parquetLocalPath?: string | null;
}): Promise<StagedDatasetSnapshot> {
  const safeTenant = String(params.tenantId || "default_tenant").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const safeTable = String(params.tableName || "dataset").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  const datasetHash = computeDatasetRowsHash(params.rows);
  const shortHash = datasetHash.slice(0, 12);

  let localPath: string;
  let format: "parquet" | "ndjson.gz";
  let buffer: Buffer;
  let contentType: string;

  if (params.parquetLocalPath && fs.existsSync(params.parquetLocalPath)) {
    const expectedPrefix = PARQUET_LAKE_DIR.endsWith(path.sep)
      ? PARQUET_LAKE_DIR
      : PARQUET_LAKE_DIR + path.sep;
    const resolvedParquet = path.resolve(params.parquetLocalPath);
    if (!resolvedParquet.startsWith(expectedPrefix)) {
      throw new Error("Security Policy: Parquet path outside confined lake directory.");
    }
    localPath = resolvedParquet;
    format = "parquet";
    buffer = fs.readFileSync(localPath);
    contentType = "application/vnd.apache.parquet";
  } else {
    const filename = `${safeTenant}__${safeTable}__${shortHash}.ndjson.gz`;
    localPath = resolveConfinedLakePath(filename);
    const ndjson = params.rows.map((r) => JSON.stringify(r)).join("\n");
    buffer = zlib.gzipSync(Buffer.from(ndjson, "utf8"));
    fs.writeFileSync(localPath, buffer, { mode: 0o600 });
    format = "ndjson.gz";
    contentType = "application/x-ndjson";
  }

  const objectKey = `lake/${safeTenant}/${safeTable}/${shortHash}.${format}`;
  const s3Uri = await uploadBufferToS3(objectKey, buffer, contentType);

  return {
    tableName: safeTable,
    tenantId: safeTenant,
    localPath,
    objectUri: s3Uri || `file://${localPath}`,
    format,
    datasetHash,
    rowCount: params.rows.length,
    byteSize: buffer.length,
    storageBackend: s3Uri ? "s3" : "local_lake",
  };
}

export function loadLocalStagedSnapshotRows(localPath: string): Record<string, any>[] | null {
  try {
    const resolved = path.resolve(localPath);
    const expectedPrefix = PARQUET_LAKE_DIR.endsWith(path.sep)
      ? PARQUET_LAKE_DIR
      : PARQUET_LAKE_DIR + path.sep;
    if (!resolved.startsWith(expectedPrefix) || !fs.existsSync(resolved)) {
      return null;
    }
    if (resolved.endsWith(".ndjson.gz")) {
      const raw = zlib.gunzipSync(fs.readFileSync(resolved)).toString("utf8");
      return raw
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line));
    }
    return null;
  } catch {
    return null;
  }
}
