import crypto from "crypto";
import { Client as PgClient } from "pg";
import mysql from "mysql2/promise";
import mssql from "mssql";
import {
  ConnectorHttpError,
  MAX_CONNECTOR_ROWS,
  assertConnectorHostPublic,
  validateReadOnlySql,
} from "./connectorSecurity";

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface ConnectorQueryResult {
  columns: string[];
  rows: Record<string, any>[];
  sql: string;
  executionMs: number;
  connectorMeta: Record<string, any>;
}

/**
 * 1. Databricks SQL Warehouse (Statement Execution API v2) — Read-Only SELECT/WITH
 */
export async function runDatabricksReadOnlyQuery(params: {
  host: string;
  warehouseId: string;
  accessToken: string;
  catalog?: string;
  schema?: string;
  sql: string;
}): Promise<ConnectorQueryResult> {
  const sqlCheck = validateReadOnlySql(params.sql);
  if (!sqlCheck.valid) {
    throw new ConnectorHttpError(400, sqlCheck.reason || "Invalid SQL.");
  }

  const rawHost = String(params.host || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const warehouseId = String(params.warehouseId || "").trim();
  const accessToken = String(params.accessToken || "").trim();

  if (!rawHost || !/^[a-zA-Z0-9.-]+$/.test(rawHost)) {
    throw new ConnectorHttpError(400, "Valid Databricks workspace hostname is required (e.g. adb-123456.azuredatabricks.net).");
  }
  if (!warehouseId || !/^[a-zA-Z0-9_-]{4,64}$/.test(warehouseId)) {
    throw new ConnectorHttpError(400, "Valid Databricks SQL Warehouse ID is required.");
  }
  if (accessToken.length < 10) {
    throw new ConnectorHttpError(400, "Databricks Personal Access Token or OAuth Bearer token is required.");
  }

  await assertConnectorHostPublic(rawHost);

  const start = performance.now();
  const endpoint = `https://${rawHost}/api/2.0/sql/statements`;

  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        warehouse_id: warehouseId,
        statement: sqlCheck.sql,
        catalog: params.catalog ? String(params.catalog).trim() : undefined,
        schema: params.schema ? String(params.schema).trim() : undefined,
        wait_timeout: "25s",
        on_wait_timeout: "CONTINUE",
        disposition: "INLINE",
        format: "JSON_ARRAY",
        row_limit: MAX_CONNECTOR_ROWS,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    let payload: any = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new ConnectorHttpError(
        resp.status >= 400 && resp.status < 500 ? resp.status : 400,
        payload?.message || `Databricks SQL API returned HTTP ${resp.status}.`
      );
    }

    // Poll briefly if warehouse was cold-starting
    const statementId = payload?.statement_id;
    let pollCount = 0;
    while (
      statementId &&
      (payload?.status?.state === "PENDING" || payload?.status?.state === "RUNNING") &&
      pollCount < 5
    ) {
      pollCount++;
      await new Promise((r) => setTimeout(r, 1500));
      const pollResp = await fetch(`${endpoint}/${encodeURIComponent(statementId)}`, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!pollResp.ok) break;
      payload = await pollResp.json().catch(() => payload);
    }

    const state = payload?.status?.state;
    if (state === "FAILED" || state === "CANCELED" || state === "CLOSED") {
      throw new ConnectorHttpError(
        400,
        payload?.status?.error?.message || `Databricks statement ended with state: ${state}`
      );
    }

    const columns: string[] = (payload?.manifest?.schema?.columns || []).map(
      (c: any, idx: number) => String(c?.name || `col_${idx}`)
    );
    const dataArray: any[][] = payload?.result?.data_array || [];
    const rows = dataArray.slice(0, MAX_CONNECTOR_ROWS).map((arr) => {
      const obj: Record<string, any> = {};
      columns.forEach((col, i) => {
        obj[col] = arr[i] ?? null;
      });
      return obj;
    });

    return {
      columns,
      rows,
      sql: sqlCheck.sql,
      executionMs: Number((performance.now() - start).toFixed(2)),
      connectorMeta: {
        host: rawHost,
        warehouseId,
        catalog: params.catalog || null,
        schema: params.schema || null,
      },
    };
  } catch (err: any) {
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `Databricks read-only query failed: ${err?.message || "Connection error"}`);
  }
}

/**
 * 2. Amazon Redshift (PostgreSQL Wire Protocol on port 5439) — Read-Only Transaction
 */
export async function runRedshiftReadOnlyQuery(params: {
  connectionString?: string;
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  ssl?: boolean;
  sslRejectUnauthorized?: boolean;
  sslCaCert?: string;
  sql: string;
}): Promise<ConnectorQueryResult> {
  const sqlCheck = validateReadOnlySql(params.sql);
  if (!sqlCheck.valid) {
    throw new ConnectorHttpError(400, sqlCheck.reason || "Invalid SQL.");
  }

  let targetHost = "";
  let targetDb = "";
  let clientConfig: any;

  const sslEnabled = params.ssl !== false;
  const sslConfig = sslEnabled
    ? {
        rejectUnauthorized: params.sslRejectUnauthorized !== false,
        ...(typeof params.sslCaCert === "string" && params.sslCaCert.includes("BEGIN CERTIFICATE")
          ? { ca: params.sslCaCert.trim() }
          : {}),
      }
    : undefined;

  if (typeof params.connectionString === "string" && params.connectionString.trim()) {
    let parsed: URL;
    try {
      const normalized = params.connectionString.trim().replace(/^redshift:\/\//i, "postgresql://");
      parsed = new URL(normalized);
    } catch {
      throw new ConnectorHttpError(400, "Invalid Amazon Redshift connection URL.");
    }
    if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
      throw new ConnectorHttpError(400, "Redshift connection string must use redshift:// or postgresql://.");
    }
    targetHost = parsed.hostname;
    targetDb = parsed.pathname.replace(/^\//, "");
    await assertConnectorHostPublic(targetHost);
    clientConfig = {
      connectionString: parsed.toString(),
      ssl: sslConfig,
      connectionTimeoutMillis: 8000,
      query_timeout: 15000,
    };
  } else {
    if (!params.host || !params.database || !params.username) {
      throw new ConnectorHttpError(
        400,
        "Provide either a Redshift connectionString or host, database, and username."
      );
    }
    targetHost = String(params.host).trim();
    targetDb = String(params.database).trim();
    await assertConnectorHostPublic(targetHost);
    clientConfig = {
      host: targetHost,
      port: Math.max(1, Math.min(65535, Number(params.port) || 5439)),
      database: targetDb,
      user: String(params.username).trim(),
      password: typeof params.password === "string" ? params.password : "",
      ssl: sslConfig,
      connectionTimeoutMillis: 8000,
      query_timeout: 15000,
    };
  }

  const client = new PgClient(clientConfig);
  const start = performance.now();

  try {
    await client.connect();
    await client.query("BEGIN TRANSACTION READ ONLY");
    await client.query("SET statement_timeout TO 15000");
    const wrappedSql = `SELECT * FROM (${sqlCheck.sql}) AS _vivexa_ro LIMIT ${MAX_CONNECTOR_ROWS}`;
    const result = await client.query(wrappedSql);
    await client.query("COMMIT");

    const rows = result.rows || [];
    const columns = (result.fields || []).map((f) => f.name);
    return {
      columns,
      rows,
      sql: sqlCheck.sql,
      executionMs: Number((performance.now() - start).toFixed(2)),
      connectorMeta: {
        host: targetHost,
        database: targetDb,
        port: Number(params.port) || 5439,
        ssl: sslEnabled,
      },
    };
  } catch (err: any) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `Amazon Redshift read-only query failed: ${err?.message || "Connection error"}`);
  } finally {
    try {
      await client.end();
    } catch {
      // ignore close error
    }
  }
}

/**
 * 3. MySQL / MariaDB / Aurora MySQL — Read-Only Session & Transaction
 */
export async function runMySqlReadOnlyQuery(params: {
  host: string;
  port?: number;
  database: string;
  username: string;
  password?: string;
  ssl?: boolean;
  sslRejectUnauthorized?: boolean;
  sql: string;
}): Promise<ConnectorQueryResult> {
  const sqlCheck = validateReadOnlySql(params.sql);
  if (!sqlCheck.valid) {
    throw new ConnectorHttpError(400, sqlCheck.reason || "Invalid SQL.");
  }

  const targetHost = String(params.host || "").trim();
  const targetDb = String(params.database || "").trim();
  const targetUser = String(params.username || "").trim();
  if (!targetHost || !targetDb || !targetUser) {
    throw new ConnectorHttpError(400, "MySQL host, database, and username are required.");
  }

  await assertConnectorHostPublic(targetHost);

  const sslEnabled = params.ssl !== false;
  const start = performance.now();
  let conn: mysql.Connection | null = null;

  try {
    conn = await mysql.createConnection({
      host: targetHost,
      port: Math.max(1, Math.min(65535, Number(params.port) || 3306)),
      database: targetDb,
      user: targetUser,
      password: typeof params.password === "string" ? params.password : "",
      ssl: sslEnabled ? { rejectUnauthorized: params.sslRejectUnauthorized !== false } : undefined,
      connectTimeout: 8000,
      multipleStatements: false,
    });

    await conn.query("SET SESSION TRANSACTION READ ONLY");
    await conn.query("START TRANSACTION READ ONLY");
    const wrappedSql = `SELECT * FROM (${sqlCheck.sql}) AS _vivexa_ro LIMIT ${MAX_CONNECTOR_ROWS}`;
    const [rawRows, fields] = await conn.query({ sql: wrappedSql, timeout: 12000 });
    await conn.query("COMMIT");

    const rows = Array.isArray(rawRows) ? (rawRows as Record<string, any>[]) : [];
    const columns = Array.isArray(fields)
      ? fields.map((f: any) => String(f.name))
      : rows.length > 0
        ? Object.keys(rows[0])
        : [];

    return {
      columns,
      rows,
      sql: sqlCheck.sql,
      executionMs: Number((performance.now() - start).toFixed(2)),
      connectorMeta: {
        host: targetHost,
        database: targetDb,
        port: Number(params.port) || 3306,
        ssl: sslEnabled,
      },
    };
  } catch (err: any) {
    if (conn) {
      try {
        await conn.query("ROLLBACK");
      } catch {
        // ignore
      }
    }
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `MySQL read-only query failed: ${err?.message || "Connection error"}`);
  } finally {
    if (conn) {
      try {
        await conn.end();
      } catch {
        // ignore
      }
    }
  }
}

/**
 * 4. Microsoft SQL Server / Azure SQL (TDS) — ApplicationIntent=ReadOnly
 */
export async function runMssqlReadOnlyQuery(params: {
  server: string;
  port?: number;
  database: string;
  username: string;
  password?: string;
  encrypt?: boolean;
  trustServerCertificate?: boolean;
  sql: string;
}): Promise<ConnectorQueryResult> {
  const sqlCheck = validateReadOnlySql(params.sql);
  if (!sqlCheck.valid) {
    throw new ConnectorHttpError(400, sqlCheck.reason || "Invalid SQL.");
  }

  const targetServer = String(params.server || "").trim();
  const targetDb = String(params.database || "").trim();
  const targetUser = String(params.username || "").trim();
  if (!targetServer || !targetDb || !targetUser) {
    throw new ConnectorHttpError(400, "SQL Server host, database, and username are required.");
  }

  await assertConnectorHostPublic(targetServer);

  const start = performance.now();
  const pool = new mssql.ConnectionPool({
    server: targetServer,
    port: Math.max(1, Math.min(65535, Number(params.port) || 1433)),
    database: targetDb,
    user: targetUser,
    password: typeof params.password === "string" ? params.password : "",
    connectionTimeout: 8000,
    requestTimeout: 12000,
    options: {
      encrypt: params.encrypt !== false,
      trustServerCertificate: Boolean(params.trustServerCertificate),
      readOnlyIntent: true,
    },
  });

  try {
    await pool.connect();
    const wrappedSql = `SELECT TOP (${MAX_CONNECTOR_ROWS}) * FROM (${sqlCheck.sql}) AS _vivexa_ro`;
    const result = await pool.request().query(wrappedSql);
    const rows = Array.isArray(result.recordset) ? (result.recordset as Record<string, any>[]) : [];
    const columns =
      result.recordset?.columns && Object.keys(result.recordset.columns).length > 0
        ? Object.keys(result.recordset.columns)
        : rows.length > 0
          ? Object.keys(rows[0])
          : [];

    return {
      columns,
      rows,
      sql: sqlCheck.sql,
      executionMs: Number((performance.now() - start).toFixed(2)),
      connectorMeta: {
        server: targetServer,
        database: targetDb,
        port: Number(params.port) || 1433,
        encrypt: params.encrypt !== false,
      },
    };
  } catch (err: any) {
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `SQL Server read-only query failed: ${err?.message || "Connection error"}`);
  } finally {
    try {
      await pool.close();
    } catch {
      // ignore
    }
  }
}

export interface ObjectStorageFileItem {
  key: string;
  uri: string;
  sizeBytes: number;
  lastModified: string | null;
  format: "parquet" | "csv" | "json" | "other";
}

function classifyObjectFormat(key: string): "parquet" | "csv" | "json" | "other" {
  const lower = key.toLowerCase();
  if (lower.endsWith(".parquet") || lower.endsWith(".pq")) return "parquet";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv")) return "csv";
  if (lower.endsWith(".json") || lower.endsWith(".ndjson") || lower.endsWith(".jsonl")) return "json";
  return "other";
}

function parseS3ListXml(xml: string, bucket: string): ObjectStorageFileItem[] {
  const items: ObjectStorageFileItem[] = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/gi;
  let match: RegExpExecArray | null;
  while ((match = contentsRegex.exec(xml)) !== null) {
    const block = match[1];
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/i.exec(block);
    const sizeMatch = /<Size>(\d+)<\/Size>/i.exec(block);
    const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/i.exec(block);
    if (!keyMatch) continue;
    const key = keyMatch[1]
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
    if (!key || key.endsWith("/")) continue;
    items.push({
      key,
      uri: `s3://${bucket}/${key}`,
      sizeBytes: sizeMatch ? Number(sizeMatch[1]) : 0,
      lastModified: modMatch ? modMatch[1].trim() : null,
      format: classifyObjectFormat(key),
    });
  }
  return items;
}

/**
 * 5. Read-Only S3 / Cloudflare R2 / Google Cloud Storage Parquet Folder Browser
 */
export async function listObjectStorageParquetFiles(params: {
  provider: "s3" | "gcs";
  bucket: string;
  prefix?: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  gcsAccessToken?: string;
  maxKeys?: number;
}): Promise<{
  provider: "s3" | "gcs";
  bucket: string;
  prefix: string;
  totalObjects: number;
  parquetCount: number;
  objects: ObjectStorageFileItem[];
  executionMs: number;
}> {
  const provider = params.provider === "gcs" ? "gcs" : "s3";
  const bucket = String(params.bucket || "").trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/i.test(bucket)) {
    throw new ConnectorHttpError(400, "Valid bucket name is required (3-63 lowercase alphanumeric characters, dots, or hyphens).");
  }

  const prefix = String(params.prefix || "").trim().replace(/^\/+/, "");
  if (prefix.includes("..")) {
    throw new ConnectorHttpError(400, "Bucket prefix cannot contain directory traversal sequences.");
  }

  const maxKeys = Math.max(1, Math.min(200, Number(params.maxKeys) || 100));
  const start = performance.now();

  if (provider === "s3") {
    const region = String(params.region || "us-east-1").trim();
    const rawEndpoint = String(params.endpoint || "").trim().replace(/\/+$/, "");

    let baseUrl: URL;
    if (rawEndpoint) {
      try {
        baseUrl = new URL(`${rawEndpoint}/${encodeURIComponent(bucket)}`);
      } catch {
        throw new ConnectorHttpError(400, "Invalid custom S3 / R2 endpoint URL.");
      }
      if (baseUrl.protocol !== "https:") {
        throw new ConnectorHttpError(400, "Custom S3 / R2 endpoint must use HTTPS.");
      }
      await assertConnectorHostPublic(baseUrl.hostname);
    } else {
      const s3Host = `${bucket}.s3.${region}.amazonaws.com`;
      await assertConnectorHostPublic(s3Host);
      baseUrl = new URL(`https://${s3Host}/`);
    }

    const queryPairs: Array<[string, string]> = [
      ["list-type", "2"],
      ["max-keys", String(maxKeys)],
    ];
    if (prefix) queryPairs.push(["prefix", prefix]);
    queryPairs.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalQuery = queryPairs
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join("&");

    const requestUrl = `${baseUrl.origin}${baseUrl.pathname}?${canonicalQuery}`;
    const headers: Record<string, string> = {};

    const accessKeyId = String(params.accessKeyId || "").trim();
    const secretAccessKey = String(params.secretAccessKey || "").trim();
    if (accessKeyId && secretAccessKey) {
      const now = new Date();
      const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
      const dateStamp = amzDate.slice(0, 8);
      const canonicalUri = baseUrl.pathname
        .split("/")
        .map((seg) => encodeRfc3986(seg))
        .join("/") || "/";

      const headerPairs: Array<[string, string]> = [
        ["host", baseUrl.host],
        ["x-amz-content-sha256", EMPTY_SHA256],
        ["x-amz-date", amzDate],
      ];
      headerPairs.sort((a, b) => a[0].localeCompare(b[0]));
      const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v}\n`).join("");
      const signedHeaders = headerPairs.map(([k]) => k).join(";");

      const canonicalRequest = [
        "GET",
        canonicalUri,
        canonicalQuery,
        canonicalHeaders,
        signedHeaders,
        EMPTY_SHA256,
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

      headers["x-amz-content-sha256"] = EMPTY_SHA256;
      headers["x-amz-date"] = amzDate;
      headers["Authorization"] =
        `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`;
    }

    try {
      const resp = await fetch(requestUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      const text = await resp.text();
      if (!resp.ok) {
        const msgMatch = /<Message>([\s\S]*?)<\/Message>/i.exec(text);
        throw new ConnectorHttpError(
          resp.status >= 400 && resp.status < 500 ? resp.status : 400,
          msgMatch ? `S3 error: ${msgMatch[1]}` : `S3 bucket listing failed (HTTP ${resp.status}).`
        );
      }
      const objects = parseS3ListXml(text, bucket);
      return {
        provider: "s3",
        bucket,
        prefix,
        totalObjects: objects.length,
        parquetCount: objects.filter((o) => o.format === "parquet").length,
        objects,
        executionMs: Number((performance.now() - start).toFixed(2)),
      };
    } catch (err: any) {
      if (err instanceof ConnectorHttpError) throw err;
      throw new ConnectorHttpError(400, `S3 bucket browse failed: ${err?.message || "Network error"}`);
    }
  }

  // Google Cloud Storage JSON API (Read-Only)
  const gcsParams = new URLSearchParams({ maxResults: String(maxKeys) });
  if (prefix) gcsParams.set("prefix", prefix);
  const gcsUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o?${gcsParams.toString()}`;
  const gcsHeaders: Record<string, string> = { Accept: "application/json" };
  if (typeof params.gcsAccessToken === "string" && params.gcsAccessToken.trim().length > 10) {
    gcsHeaders["Authorization"] = `Bearer ${params.gcsAccessToken.trim()}`;
  }

  try {
    const resp = await fetch(gcsUrl, {
      method: "GET",
      headers: gcsHeaders,
      signal: AbortSignal.timeout(15_000),
    });
    const payload: any = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new ConnectorHttpError(
        resp.status >= 400 && resp.status < 500 ? resp.status : 400,
        payload?.error?.message || `GCS bucket listing failed (HTTP ${resp.status}).`
      );
    }
    const items: any[] = Array.isArray(payload?.items) ? payload.items : [];
    const objects: ObjectStorageFileItem[] = items
      .filter((it) => it?.name && !String(it.name).endsWith("/"))
      .map((it) => {
        const key = String(it.name);
        return {
          key,
          uri: `gs://${bucket}/${key}`,
          sizeBytes: Number(it.size || 0),
          lastModified: it.updated || it.timeCreated || null,
          format: classifyObjectFormat(key),
        };
      });

    return {
      provider: "gcs",
      bucket,
      prefix,
      totalObjects: objects.length,
      parquetCount: objects.filter((o) => o.format === "parquet").length,
      objects,
      executionMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err: any) {
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `GCS bucket browse failed: ${err?.message || "Network error"}`);
  }
}
