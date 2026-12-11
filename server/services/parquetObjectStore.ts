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

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/**
 * Builds AWS Signature Version 4 headers for PUT or GET against AWS S3,
 * Cloudflare R2, MinIO, or GCS S3-interop without heavy SDK dependencies.
 */
export function buildS3SigV4Request(params: {
  method: "PUT" | "GET";
  bucket: string;
  objectKey: string;
  region?: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
  now?: Date;
}): { url: string; headers: Record<string, string> } | null {
  const bucket = params.bucket.trim();
  const region = (params.region || "auto").trim();
  const cleanKey = params.objectKey.replace(/^\/+/, "");
  const rawEndpoint = (params.endpoint || "").trim().replace(/\/+$/, "");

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

  const now = params.now || new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = parsed.host;
  const canonicalUri = parsed.pathname
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  const headerPairs: Array<[string, string]> = [];
  if (params.contentType) headerPairs.push(["content-type", params.contentType]);
  headerPairs.push(["host", host]);
  headerPairs.push(["x-amz-content-sha256", params.payloadHash]);
  headerPairs.push(["x-amz-date", amzDate]);
  headerPairs.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v}\n`).join("");
  const signedHeaders = headerPairs.map(([k]) => k).join(";");

  const canonicalRequest = [
    params.method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    "x-amz-content-sha256": params.payloadHash,
    "x-amz-date": amzDate,
    Authorization: authorization,
  };
  if (params.contentType) {
    headers["Content-Type"] = params.contentType;
  }

  return { url: endpointUrl, headers };
}

async function uploadBufferToS3(
  objectKey: string,
  body: Buffer,
  contentType: string
): Promise<string | null> {
  if (!isS3Configured()) return null;

  const bucket = (process.env.S3_BUCKET || "").trim();
  const signed = buildS3SigV4Request({
    method: "PUT",
    bucket,
    objectKey,
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || "",
    accessKeyId: (process.env.S3_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || "").trim(),
    payloadHash: sha256Hex(body),
    contentType,
  });
  if (!signed) return null;

  try {
    const resp = await fetch(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(15_000),
    });

    if (resp.ok) {
      return `s3://${bucket}/${objectKey.replace(/^\/+/, "")}`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Downloads a dataset snapshot from the configured S3 / R2 bucket using AWS SigV4 GET.
 * Strictly validates that the URI bucket matches S3_BUCKET to prevent cross-bucket SSRF.
 */
export async function downloadBufferFromS3(s3Uri: string): Promise<Buffer | null> {
  if (!isS3Configured()) return null;
  if (!s3Uri.startsWith("s3://")) return null;

  const rest = s3Uri.slice("s3://".length);
  const slashIdx = rest.indexOf("/");
  if (slashIdx <= 0) return null;

  const uriBucket = rest.slice(0, slashIdx).trim();
  const objectKey = rest.slice(slashIdx + 1).trim();
  const configuredBucket = (process.env.S3_BUCKET || "").trim();
  if (!objectKey || uriBucket !== configuredBucket) {
    return null;
  }

  const signed = buildS3SigV4Request({
    method: "GET",
    bucket: configuredBucket,
    objectKey,
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || "",
    accessKeyId: (process.env.S3_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || "").trim(),
    payloadHash: EMPTY_SHA256,
  });
  if (!signed) return null;

  try {
    const resp = await fetch(signed.url, {
      method: "GET",
      headers: signed.headers,
      signal: AbortSignal.timeout(20_000),
    });
    if (!resp.ok) return null;
    const arr = await resp.arrayBuffer();
    return Buffer.from(arr);
  } catch {
    return null;
  }
}

/**
 * Hydrates a file:// or s3:// Parquet / NDJSON snapshot into the confined local lake directory
 * so stateless Cloud Run or multi-replica Docker workers can query any tenant table on demand.
 */
export async function hydrateParquetObjectToLocalLake(
  objectUri: string
): Promise<{ localPath: string; format: "parquet" | "ndjson.gz" } | null> {
  const uri = String(objectUri || "").trim();
  if (!uri) return null;

  if (uri.startsWith("file://")) {
    const rawPath = uri.slice("file://".length);
    const expectedPrefix = PARQUET_LAKE_DIR.endsWith(path.sep)
      ? PARQUET_LAKE_DIR
      : PARQUET_LAKE_DIR + path.sep;
    const resolved = path.resolve(rawPath);
    if (!resolved.startsWith(expectedPrefix) || !fs.existsSync(resolved)) {
      return null;
    }
    const format: "parquet" | "ndjson.gz" = resolved.endsWith(".parquet") ? "parquet" : "ndjson.gz";
    return { localPath: resolved, format };
  }

  if (uri.startsWith("s3://")) {
    const format: "parquet" | "ndjson.gz" = uri.endsWith(".parquet") ? "parquet" : "ndjson.gz";
    const cacheName = `s3cache__${sha256Hex(uri).slice(0, 24)}.${format}`;
    const localPath = resolveConfinedLakePath(cacheName);
    if (fs.existsSync(localPath)) {
      return { localPath, format };
    }
    const buf = await downloadBufferFromS3(uri);
    if (!buf || buf.length === 0) return null;
    fs.writeFileSync(localPath, buf, { mode: 0o600 });
    return { localPath, format };
  }

  return null;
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
