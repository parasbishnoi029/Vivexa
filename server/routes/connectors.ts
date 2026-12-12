import express from "express";
import crypto from "crypto";
import { Client as PgClient } from "pg";
import Papa from "papaparse";
import { arrowFlightEngine } from "../services/arrowFlightEngine";
import {
  ServerStateStore,
  StoredDataConnector,
  SanitizedDataConnector,
  ConnectorScheduleCadence,
} from "../services/ServerStateStore";
import { encryptConnectorSecret, decryptConnectorSecret } from "../utils/secretVault";
import {
  registerConnectorSyncExecutor,
  runDueConnectorSyncs,
  getConnectorSchedulerStatus,
} from "../services/connectorScheduler";
import { isUserAdmin } from "../utils/rbac";
import {
  MAX_CONNECTOR_ROWS,
  API_PREVIEW_ROW_CAP,
  ConnectorHttpError,
  validateReadOnlySql,
  assertConnectorHostPublic,
} from "../services/connectorSecurity";
import {
  runDatabricksReadOnlyQuery,
  runRedshiftReadOnlyQuery,
  runMySqlReadOnlyQuery,
  runMssqlReadOnlyQuery,
  listObjectStorageParquetFiles,
} from "../services/enterpriseConnectorsService";

export { validateReadOnlySql };

export const connectorsRouter = express.Router();

const VALID_SCHEDULES: ConnectorScheduleCadence[] = ["manual", "daily", "weekly"];

function resolveTenantId(req: express.Request): string {
  const user = (req as any).user;
  return String(
    user?.organization_id ||
      user?.user_metadata?.organization_id ||
      user?.id ||
      "default_tenant"
  );
}

function sanitizeTableName(name: string, prefix: string): string {
  const base = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return `${prefix}_${base || crypto.randomBytes(3).toString("hex")}`;
}

async function runPostgresReadOnlyQuery(params: {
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
}) {
  const {
    connectionString,
    host,
    port = 5432,
    database,
    username,
    password,
    ssl = true,
    sslRejectUnauthorized = true,
    sslCaCert,
    sql,
  } = params;
  const sqlCheck = validateReadOnlySql(sql);
  if (!sqlCheck.valid) {
    throw new ConnectorHttpError(400, sqlCheck.reason || "Invalid SQL.");
  }

  let targetHost = "";
  let targetDb = "";
  let clientConfig: any;

  const sslConfig = ssl
    ? {
        rejectUnauthorized: sslRejectUnauthorized !== false,
        ...(typeof sslCaCert === "string" && sslCaCert.includes("BEGIN CERTIFICATE")
          ? { ca: sslCaCert.trim() }
          : {}),
      }
    : undefined;

  try {
    if (typeof connectionString === "string" && connectionString.trim()) {
      const parsed = new URL(connectionString.trim());
      if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
        throw new ConnectorHttpError(400, "Connection string must use postgres:// or postgresql://.");
      }
      targetHost = parsed.hostname;
      targetDb = parsed.pathname.replace(/^\//, "");
      await assertConnectorHostPublic(targetHost);
      clientConfig = {
        connectionString: connectionString.trim(),
        ssl: sslConfig,
        connectionTimeoutMillis: 8000,
        query_timeout: 10000,
      };
    } else {
      if (!host || !database || !username) {
        throw new ConnectorHttpError(
          400,
          "Provide either a PostgreSQL connectionString or host, database, and username."
        );
      }
      targetHost = String(host).trim();
      targetDb = String(database).trim();
      await assertConnectorHostPublic(targetHost);
      clientConfig = {
        host: targetHost,
        port: Math.max(1, Math.min(65535, Number(port) || 5432)),
        database: targetDb,
        user: String(username).trim(),
        password: typeof password === "string" ? password : "",
        ssl: sslConfig,
        connectionTimeoutMillis: 8000,
        query_timeout: 10000,
      };
    }
  } catch (err: any) {
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, "Invalid PostgreSQL connection URL.");
  }

  const client = new PgClient(clientConfig);
  const start = performance.now();

  try {
    await client.connect();
    await client.query("BEGIN TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '10000'");
    const wrappedSql = `SELECT * FROM (${sqlCheck.sql}) AS _vivexa_ro LIMIT ${MAX_CONNECTOR_ROWS}`;
    const result = await client.query(wrappedSql);
    await client.query("COMMIT");

    const rows = result.rows || [];
    const columns = (result.fields || []).map((f) => f.name);
    return {
      targetHost,
      targetDb,
      sql: sqlCheck.sql,
      rows,
      columns,
      executionMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err: any) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    throw new ConnectorHttpError(400, `PostgreSQL read-only query failed: ${err?.message || "Connection error"}`);
  } finally {
    try {
      await client.end();
    } catch {
      // ignore close error
    }
  }
}

async function runGoogleSheetsReadOnlyFetch(params: {
  sheetUrl: string;
  gid?: string;
  oauthAccessToken?: string;
}) {
  const { sheetUrl, gid = "0", oauthAccessToken } = params;
  if (typeof sheetUrl !== "string" || !sheetUrl.trim()) {
    throw new ConnectorHttpError(400, "Google Sheets URL is required.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(sheetUrl.trim());
  } catch {
    throw new ConnectorHttpError(400, "Invalid Google Sheets URL format.");
  }

  if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "docs.google.com") {
    throw new ConnectorHttpError(
      403,
      "Security Policy: Only https://docs.google.com/spreadsheets/d/... URLs are permitted."
    );
  }

  const idMatch = parsedUrl.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (!idMatch) {
    throw new ConnectorHttpError(
      400,
      "Could not extract spreadsheet ID from URL. Expected https://docs.google.com/spreadsheets/d/<SHEET_ID>/..."
    );
  }

  const sheetId = idMatch[1];
  const gidFromUrl = parsedUrl.searchParams.get("gid") || parsedUrl.hash.match(/gid=(\d+)/)?.[1];
  const safeGid = /^\d+$/.test(String(gidFromUrl || gid || "0"))
    ? String(gidFromUrl || gid || "0")
    : "0";

  const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${safeGid}`;
  const start = performance.now();

  try {
    const headers: Record<string, string> = { Accept: "text/csv" };
    if (typeof oauthAccessToken === "string" && oauthAccessToken.trim().length > 10) {
      headers["Authorization"] = `Bearer ${oauthAccessToken.trim()}`;
    }

    const response = await fetch(exportUrl, {
      method: "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
    });

    if (!response.ok) {
      throw new ConnectorHttpError(
        400,
        `Google Sheets returned HTTP ${response.status}. Ensure the sheet is shared ("Anyone with the link can view") or provide a Google OAuth Bearer token.`
      );
    }

    const contentType = response.headers.get("content-type") || "";
    const csvText = await response.text();
    if (contentType.includes("text/html") || csvText.trimStart().startsWith("<!DOCTYPE html")) {
      throw new ConnectorHttpError(
        400,
        "Google Sheets returned a login page instead of CSV. Share the sheet as 'Anyone with the link -> Viewer' or supply an OAuth access token."
      );
    }

    const parsedCsv = Papa.parse<Record<string, any>>(csvText, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: true,
    });

    const rows = (parsedCsv.data || []).slice(0, MAX_CONNECTOR_ROWS);
    const columns = parsedCsv.meta?.fields || (rows[0] ? Object.keys(rows[0]) : []);
    return {
      sheetId,
      safeGid,
      rows,
      columns,
      executionMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err: any) {
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `Google Sheets fetch failed: ${err?.message || "Network timeout"}`);
  }
}

async function runWarehouseReadOnlyQuery(params: {
  provider: "snowflake" | "bigquery";
  sql: string;
  bearerToken: string;
  accountIdentifier?: string;
  warehouse?: string;
  database?: string;
  schema?: string;
  role?: string;
  projectId?: string;
  location?: string;
}) {
  const {
    provider,
    sql,
    bearerToken,
    accountIdentifier,
    warehouse,
    database,
    schema,
    role,
    projectId,
    location = "US",
  } = params;

  if (provider !== "snowflake" && provider !== "bigquery") {
    throw new ConnectorHttpError(400, "Provider must be 'snowflake' or 'bigquery'.");
  }

  const sqlCheck = validateReadOnlySql(sql);
  if (!sqlCheck.valid) {
    throw new ConnectorHttpError(400, sqlCheck.reason || "Invalid SQL.");
  }

  if (typeof bearerToken !== "string" || bearerToken.trim().length < 10) {
    throw new ConnectorHttpError(
      400,
      `A valid ${provider === "snowflake" ? "Snowflake JWT / OAuth" : "Google Cloud OAuth"} Bearer token is required.`
    );
  }

  const start = performance.now();

  try {
    let columns: string[] = [];
    let rows: Record<string, any>[] = [];
    let connectorMeta: Record<string, any> = {};

    if (provider === "snowflake") {
      const cleanAccount = String(accountIdentifier || "").trim();
      if (!/^[a-zA-Z0-9_-]{2,80}(\.[a-zA-Z0-9_-]{2,40})*$/.test(cleanAccount)) {
        throw new ConnectorHttpError(400, "Invalid Snowflake account identifier (e.g., xy12345.us-east-1).");
      }

      const sfUrl = `https://${cleanAccount}.snowflakecomputing.com/api/v2/statements`;
      const sfResp = await fetch(sfUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${bearerToken.trim()}`,
          "X-Snowflake-Authorization-Token-Type": "KEYPAIR_JWT",
        },
        body: JSON.stringify({
          statement: `SELECT * FROM (${sqlCheck.sql}) LIMIT ${MAX_CONNECTOR_ROWS}`,
          timeout: 15,
          database: database || undefined,
          schema: schema || undefined,
          warehouse: warehouse || undefined,
          role: role || undefined,
        }),
        signal: AbortSignal.timeout(18_000),
      });

      const sfJson: any = await sfResp.json().catch(() => ({}));
      if (!sfResp.ok) {
        throw new ConnectorHttpError(400, sfJson.message || `Snowflake SQL API returned HTTP ${sfResp.status}`);
      }

      const rowType = sfJson?.resultSetMetaData?.rowType || [];
      columns = rowType.map((c: any) => String(c.name));
      const rawData: any[][] = Array.isArray(sfJson?.data) ? sfJson.data : [];
      rows = rawData.slice(0, MAX_CONNECTOR_ROWS).map((arr) => {
        const obj: Record<string, any> = {};
        columns.forEach((col, i) => {
          const val = arr[i];
          const num = val !== null && val !== "" && !Number.isNaN(Number(val)) ? Number(val) : val;
          obj[col] = num;
        });
        return obj;
      });
      connectorMeta = { accountIdentifier: cleanAccount, warehouse, database, schema };
    } else {
      const cleanProject = String(projectId || "").trim();
      if (!/^[a-z][a-z0-9-]{4,30}$/.test(cleanProject)) {
        throw new ConnectorHttpError(
          400,
          "Invalid Google Cloud projectId (must be lowercase letters, digits, hyphens)."
        );
      }

      const bqUrl = `https://bigquery.googleapis.com/bigquery/v2/projects/${cleanProject}/queries`;
      const bqResp = await fetch(bqUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${bearerToken.trim()}`,
        },
        body: JSON.stringify({
          query: `SELECT * FROM (${sqlCheck.sql}) LIMIT ${MAX_CONNECTOR_ROWS}`,
          useLegacySql: false,
          maxResults: MAX_CONNECTOR_ROWS,
          timeoutMs: 15000,
          location: String(location || "US").slice(0, 32),
        }),
        signal: AbortSignal.timeout(18_000),
      });

      const bqJson: any = await bqResp.json().catch(() => ({}));
      if (!bqResp.ok) {
        throw new ConnectorHttpError(400, bqJson?.error?.message || `BigQuery API returned HTTP ${bqResp.status}`);
      }

      const fields = bqJson?.schema?.fields || [];
      columns = fields.map((f: any) => String(f.name));
      const bqRows = Array.isArray(bqJson?.rows) ? bqJson.rows : [];
      rows = bqRows.slice(0, MAX_CONNECTOR_ROWS).map((rowItem: any) => {
        const obj: Record<string, any> = {};
        const cells = Array.isArray(rowItem?.f) ? rowItem.f : [];
        columns.forEach((col, idx) => {
          const rawVal = cells[idx]?.v;
          const fieldType = String(fields[idx]?.type || "").toUpperCase();
          if (rawVal === null || rawVal === undefined) {
            obj[col] = null;
          } else if (["INTEGER", "INT64", "FLOAT", "FLOAT64", "NUMERIC", "BIGNUMERIC"].includes(fieldType)) {
            obj[col] = Number(rawVal);
          } else {
            obj[col] = rawVal;
          }
        });
        return obj;
      });
      connectorMeta = { projectId: cleanProject, location };
    }

    return {
      columns,
      rows,
      connectorMeta,
      sql: sqlCheck.sql,
      executionMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err: any) {
    if (err instanceof ConnectorHttpError) throw err;
    throw new ConnectorHttpError(400, `${provider} read-only query failed: ${err?.message || "Connection error"}`);
  }
}

// 1. GET /api/v1/connectors - List saved read-only connectors for current user (sanitized; encrypted secrets never returned)
connectorsRouter.get("/", (req, res) => {
  const user = (req as any).user;
  const connectors = ServerStateStore.getDataConnectors(user?.id);
  return res.json({
    success: true,
    data: {
      connectors,
      supportedTypes: [
        { id: "postgres", label: "PostgreSQL (Read-Only)", authMode: "Connection String / SSL + AES-256-GCM Vault" },
        { id: "google_sheets", label: "Google Sheets", authMode: "Public CSV Export or Encrypted OAuth Bearer" },
        { id: "snowflake", label: "Snowflake SQL API v2", authMode: "Encrypted Key-Pair JWT / OAuth Bearer" },
        { id: "bigquery", label: "Google BigQuery REST", authMode: "Encrypted Google Cloud OAuth Bearer" },
        { id: "databricks", label: "Databricks SQL Warehouse", authMode: "Encrypted PAT / OAuth Bearer (Statement API v2)" },
        { id: "redshift", label: "Amazon Redshift", authMode: "Read-Only TLS Wire Protocol (Port 5439)" },
        { id: "mysql", label: "MySQL / Aurora / MariaDB", authMode: "Read-Only Transaction + TLS" },
        { id: "mssql", label: "SQL Server / Azure SQL", authMode: "ApplicationIntent=ReadOnly + TDS TLS" },
        { id: "object_storage", label: "S3 / R2 / GCS Parquet Browser", authMode: "AWS SigV4 / GCS Read-Only Prefix Listing" },
      ],
    },
  });
});

// 2. PATCH /api/v1/connectors/:id/schedule - Configure recurring refresh schedule for a saved connector
connectorsRouter.patch("/:id/schedule", (req, res) => {
  const user = (req as any).user;
  const cadence = String(req.body?.scheduleCadence || "").trim().toLowerCase() as ConnectorScheduleCadence;
  if (!VALID_SCHEDULES.includes(cadence)) {
    return res.status(400).json({
      success: false,
      error: "Invalid scheduleCadence. Allowed values: 'manual', 'daily', 'weekly'.",
    });
  }
  const updated = ServerStateStore.updateDataConnectorSchedule(user?.id, req.params.id, cadence);
  if (!updated) {
    return res.status(404).json({ success: false, error: "Connector not found." });
  }
  return res.json({ success: true, data: { connector: updated } });
});

export async function executeConnectorSyncById(
  userId: string,
  connectorId: string,
  tenantIdOverride?: string
) {
  const stored = ServerStateStore.getDataConnectorWithSecret(userId, connectorId);
  if (!stored) {
    throw new ConnectorHttpError(404, "Connector not found.");
  }

  const tenantId = tenantIdOverride || userId || "default_tenant";
  let rows: Record<string, any>[] = [];
  let columns: string[] = [];
  let executionMs = 0;
  let lineageSql = "";
  const tableName =
    typeof stored.config?.lastTableName === "string" && stored.config.lastTableName
      ? stored.config.lastTableName
      : sanitizeTableName(stored.name, stored.connector_type.slice(0, 4));

  if (stored.connector_type === "postgres") {
    if (!stored.encrypted_secret) {
      throw new ConnectorHttpError(
        400,
        "This connector was saved without encrypted credentials. Re-save with the AES-256-GCM Vault enabled to use 1-click re-sync."
      );
    }
    const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
    const out = await runPostgresReadOnlyQuery(secret);
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = out.sql;
  } else if (stored.connector_type === "google_sheets") {
    let sheetUrl = stored.config?.sheetId
      ? `https://docs.google.com/spreadsheets/d/${stored.config.sheetId}/edit#gid=${stored.config.gid || "0"}`
      : "";
    let gid = String(stored.config?.gid || "0");
    let oauthAccessToken: string | undefined;

    if (stored.encrypted_secret) {
      const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
      sheetUrl = secret.sheetUrl || sheetUrl;
      gid = secret.gid || gid;
      oauthAccessToken = secret.oauthAccessToken;
    }

    const out = await runGoogleSheetsReadOnlyFetch({ sheetUrl, gid, oauthAccessToken });
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = `SELECT * FROM ${tableName} -- Synced Google Sheet (${out.sheetId}, gid=${out.safeGid})`;
  } else if (stored.connector_type === "databricks") {
    if (!stored.encrypted_secret) {
      throw new ConnectorHttpError(400, "Re-save Databricks connector with AES-256-GCM Vault enabled for 1-click re-sync.");
    }
    const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
    const out = await runDatabricksReadOnlyQuery(secret);
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = out.sql;
  } else if (stored.connector_type === "redshift") {
    if (!stored.encrypted_secret) {
      throw new ConnectorHttpError(400, "Re-save Redshift connector with AES-256-GCM Vault enabled for 1-click re-sync.");
    }
    const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
    const out = await runRedshiftReadOnlyQuery(secret);
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = out.sql;
  } else if (stored.connector_type === "mysql") {
    if (!stored.encrypted_secret) {
      throw new ConnectorHttpError(400, "Re-save MySQL connector with AES-256-GCM Vault enabled for 1-click re-sync.");
    }
    const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
    const out = await runMySqlReadOnlyQuery(secret);
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = out.sql;
  } else if (stored.connector_type === "mssql") {
    if (!stored.encrypted_secret) {
      throw new ConnectorHttpError(400, "Re-save SQL Server connector with AES-256-GCM Vault enabled for 1-click re-sync.");
    }
    const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
    const out = await runMssqlReadOnlyQuery(secret);
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = out.sql;
  } else {
    if (!stored.encrypted_secret) {
      throw new ConnectorHttpError(
        400,
        "This warehouse connector was saved without encrypted credentials. Re-save with the AES-256-GCM Vault enabled to use 1-click re-sync."
      );
    }
    const secret = decryptConnectorSecret<any>(stored.encrypted_secret);
    const out = await runWarehouseReadOnlyQuery({
      ...secret,
      provider: stored.connector_type,
    });
    rows = out.rows;
    columns = out.columns;
    executionMs = out.executionMs;
    lineageSql = out.sql;
  }

  const lakeSnapshot = await arrowFlightEngine.registerTableWithLakeSnapshot(
    tableName,
    rows.map((r) => ({ ...r, tenant_id: tenantId })),
    { tenantId }
  );

  const updatedSanitized = ServerStateStore.saveDataConnector({
    ...stored,
    config: {
      ...stored.config,
      lastTableName: tableName,
      parquetUri: lakeSnapshot?.objectUri,
      datasetHash: lakeSnapshot?.datasetHash,
    },
    last_synced_at: new Date().toISOString(),
    last_row_count: rows.length,
  });

  return {
    connectorType: stored.connector_type,
    readOnlyEnforced: true,
    tableName,
    columns,
    rows: rows.slice(0, API_PREVIEW_ROW_CAP),
    rowCount: rows.length,
    truncatedPreview: rows.length > API_PREVIEW_ROW_CAP,
    parquetUri: lakeSnapshot?.objectUri,
    datasetHash: lakeSnapshot?.datasetHash,
    storageFormat: lakeSnapshot?.format,
    executionMs,
    lineageSql,
    savedConnector: updatedSanitized,
  };
}

// Register the sync executor into the multi-replica FOR UPDATE SKIP LOCKED cron scheduler
registerConnectorSyncExecutor(async (userId, connectorId, tenantId) => {
  const result = await executeConnectorSyncById(userId, connectorId, tenantId);
  return {
    tableName: result.tableName,
    rowCount: result.rowCount,
    parquetUri: result.parquetUri,
    datasetHash: result.datasetHash,
    executionMs: result.executionMs,
  };
});

// 2b. GET /api/v1/connectors/scheduler/status - Inspect multi-replica connector sync scheduler & Parquet lake status
connectorsRouter.get("/scheduler/status", (_req, res) => {
  return res.json({
    success: true,
    data: {
      scheduler: getConnectorSchedulerStatus(),
      lakeStorage: arrowFlightEngine.getLakeStorageStatus(),
      maxRowsPerSync: MAX_CONNECTOR_ROWS,
    },
  });
});

// 2c. POST /api/v1/connectors/scheduler/run - Admin trigger to sweep due daily/weekly connectors into the worker queue
connectorsRouter.post("/scheduler/run", (req, res) => {
  const user = (req as any).user;
  if (!isUserAdmin(user)) {
    return res.status(403).json({
      success: false,
      error: "Admin privilege required to trigger global connector sync sweeps.",
    });
  }
  const sweep = runDueConnectorSyncs();
  return res.json({ success: true, data: sweep });
});

// 3. POST /api/v1/connectors/:id/sync - 1-Click Re-Sync using AES-256-GCM decrypted credentials
connectorsRouter.post("/:id/sync", async (req, res) => {
  const user = (req as any).user;
  const tenantId = resolveTenantId(req);

  try {
    const syncData = await executeConnectorSyncById(user?.id, req.params.id, tenantId);
    return res.json({
      success: true,
      data: syncData,
    });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({
      success: false,
      error: err?.message || "Connector re-sync failed.",
    });
  }
});

// 4. DELETE /api/v1/connectors/:id - Delete a saved connector owned by the current user
connectorsRouter.delete("/:id", (req, res) => {
  const user = (req as any).user;
  const deleted = ServerStateStore.deleteDataConnector(user?.id, req.params.id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: "Connector not found." });
  }
  return res.json({ success: true, message: "Connector removed." });
});

// 5. POST /api/v1/connectors/postgres/query - Real Read-Only PostgreSQL Connector
connectorsRouter.post("/postgres/query", async (req, res) => {
  const user = (req as any).user;
  const {
    name,
    connectionString,
    host,
    port = 5432,
    database,
    username,
    password,
    ssl = true,
    sslRejectUnauthorized = true,
    sslCaCert,
    sql,
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runPostgresReadOnlyQuery({
      connectionString,
      host,
      port,
      database,
      username,
      password,
      ssl,
      sslRejectUnauthorized,
      sslCaCert,
      sql,
    });

    const tenantId = resolveTenantId(req);
    const tableName = sanitizeTableName(name || out.targetDb, "pg");
    const lakeSnapshot = await arrowFlightEngine.registerTableWithLakeSnapshot(
      tableName,
      out.rows.map((r) => ({ ...r, tenant_id: tenantId })),
      { tenantId }
    );

    let savedRecord: SanitizedDataConnector | null = null;
    if (saveConnector && user?.id) {
      let encryptedSecret: string | null = null;
      if (saveEncryptedCredentials) {
        encryptedSecret = encryptConnectorSecret({
          connectionString,
          host,
          port,
          database,
          username,
          password,
          ssl: Boolean(ssl),
          sslRejectUnauthorized: sslRejectUnauthorized !== false,
          sslCaCert: typeof sslCaCert === "string" ? sslCaCert.trim() : undefined,
          sql: out.sql,
        });
      }
      const safeSchedule: ConnectorScheduleCadence = VALID_SCHEDULES.includes(scheduleCadence)
        ? scheduleCadence
        : "manual";
      const record: StoredDataConnector = {
        id: `conn_${crypto.randomBytes(6).toString("hex")}`,
        user_id: user.id,
        name: String(name || `${out.targetDb} (Postgres RO)`).slice(0, 80),
        connector_type: "postgres",
        config: {
          host: out.targetHost,
          database: out.targetDb,
          ssl: Boolean(ssl),
          sslRejectUnauthorized: sslRejectUnauthorized !== false,
          hasCustomCa: Boolean(typeof sslCaCert === "string" && sslCaCert.includes("BEGIN CERTIFICATE")),
          lastTableName: tableName,
          lastSqlPreview: out.sql.slice(0, 240),
        },
        encrypted_secret: encryptedSecret,
        schedule_cadence: safeSchedule,
        last_synced_at: new Date().toISOString(),
        last_row_count: out.rows.length,
        created_at: new Date().toISOString(),
      };
      savedRecord = ServerStateStore.saveDataConnector(record);
    }

    return res.json({
      success: true,
      data: {
        connectorType: "postgres",
        readOnlyEnforced: true,
        tableName,
        columns: out.columns,
        rows: out.rows,
        rowCount: out.rows.length,
        executionMs: out.executionMs,
        lineageSql: out.sql,
        parquetUri: lakeSnapshot?.objectUri || null,
        datasetHash: lakeSnapshot?.datasetHash || null,
        lakeBackend: lakeSnapshot?.storageBackend || null,
        savedConnector: savedRecord,
      },
    });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({
      success: false,
      error: err?.message || "PostgreSQL read-only query failed.",
    });
  }
});

// 6. POST /api/v1/connectors/google-sheets/fetch - Real Read-Only Google Sheets CSV Connector
connectorsRouter.post("/google-sheets/fetch", async (req, res) => {
  const user = (req as any).user;
  const {
    name,
    sheetUrl,
    gid = "0",
    oauthAccessToken,
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runGoogleSheetsReadOnlyFetch({ sheetUrl, gid, oauthAccessToken });
    const tenantId = resolveTenantId(req);
    const tableName = sanitizeTableName(name || `sheet_${out.sheetId.slice(0, 8)}`, "gsheet");
    const lakeSnapshot = await arrowFlightEngine.registerTableWithLakeSnapshot(
      tableName,
      out.rows.map((r) => ({ ...r, tenant_id: tenantId })),
      { tenantId }
    );

    let savedRecord: SanitizedDataConnector | null = null;
    if (saveConnector && user?.id) {
      let encryptedSecret: string | null = null;
      if (saveEncryptedCredentials && typeof oauthAccessToken === "string" && oauthAccessToken.trim().length > 10) {
        encryptedSecret = encryptConnectorSecret({
          sheetUrl: String(sheetUrl).trim(),
          gid: out.safeGid,
          oauthAccessToken: oauthAccessToken.trim(),
        });
      }
      const safeSchedule: ConnectorScheduleCadence = VALID_SCHEDULES.includes(scheduleCadence)
        ? scheduleCadence
        : "manual";
      const record: StoredDataConnector = {
        id: `conn_${crypto.randomBytes(6).toString("hex")}`,
        user_id: user.id,
        name: String(name || `Google Sheet (${out.sheetId.slice(0, 8)})`).slice(0, 80),
        connector_type: "google_sheets",
        config: {
          sheetId: out.sheetId,
          gid: out.safeGid,
          lastTableName: tableName,
        },
        encrypted_secret: encryptedSecret,
        schedule_cadence: safeSchedule,
        last_synced_at: new Date().toISOString(),
        last_row_count: out.rows.length,
        created_at: new Date().toISOString(),
      };
      savedRecord = ServerStateStore.saveDataConnector(record);
    }

    return res.json({
      success: true,
      data: {
        connectorType: "google_sheets",
        readOnlyEnforced: true,
        sheetId: out.sheetId,
        gid: out.safeGid,
        tableName,
        columns: out.columns,
        rows: out.rows,
        rowCount: out.rows.length,
        executionMs: out.executionMs,
        lineageSql: `SELECT * FROM ${tableName} -- Source: Google Sheets (${out.sheetId}, gid=${out.safeGid})`,
        parquetUri: lakeSnapshot?.objectUri || null,
        datasetHash: lakeSnapshot?.datasetHash || null,
        lakeBackend: lakeSnapshot?.storageBackend || null,
        savedConnector: savedRecord,
      },
    });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({
      success: false,
      error: err?.message || "Google Sheets fetch failed.",
    });
  }
});

// 7. POST /api/v1/connectors/warehouse/query - Real Read-Only Snowflake SQL API v2 & Google BigQuery REST Connector
connectorsRouter.post("/warehouse/query", async (req, res) => {
  const user = (req as any).user;
  const {
    provider,
    name,
    sql,
    bearerToken,
    accountIdentifier,
    warehouse,
    database,
    schema,
    role,
    projectId,
    location = "US",
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runWarehouseReadOnlyQuery({
      provider,
      sql,
      bearerToken,
      accountIdentifier,
      warehouse,
      database,
      schema,
      role,
      projectId,
      location,
    });

    const tenantId = resolveTenantId(req);
    const tableName = sanitizeTableName(name || provider, provider === "snowflake" ? "sf" : "bq");
    const lakeSnapshot = await arrowFlightEngine.registerTableWithLakeSnapshot(
      tableName,
      out.rows.map((r) => ({ ...r, tenant_id: tenantId })),
      { tenantId }
    );

    let savedRecord: SanitizedDataConnector | null = null;
    if (saveConnector && user?.id) {
      let encryptedSecret: string | null = null;
      if (saveEncryptedCredentials) {
        encryptedSecret = encryptConnectorSecret({
          provider,
          bearerToken: String(bearerToken).trim(),
          accountIdentifier,
          warehouse,
          database,
          schema,
          role,
          projectId,
          location,
          sql: out.sql,
        });
      }
      const safeSchedule: ConnectorScheduleCadence = VALID_SCHEDULES.includes(scheduleCadence)
        ? scheduleCadence
        : "manual";
      const record: StoredDataConnector = {
        id: `conn_${crypto.randomBytes(6).toString("hex")}`,
        user_id: user.id,
        name: String(name || `${String(provider).toUpperCase()} Warehouse`).slice(0, 80),
        connector_type: provider,
        config: { ...out.connectorMeta, lastTableName: tableName },
        encrypted_secret: encryptedSecret,
        schedule_cadence: safeSchedule,
        last_synced_at: new Date().toISOString(),
        last_row_count: out.rows.length,
        created_at: new Date().toISOString(),
      };
      savedRecord = ServerStateStore.saveDataConnector(record);
    }

    return res.json({
      success: true,
      data: {
        connectorType: provider,
        readOnlyEnforced: true,
        tableName,
        columns: out.columns,
        rows: out.rows,
        rowCount: out.rows.length,
        executionMs: out.executionMs,
        lineageSql: out.sql,
        parquetUri: lakeSnapshot?.objectUri || null,
        datasetHash: lakeSnapshot?.datasetHash || null,
        lakeBackend: lakeSnapshot?.storageBackend || null,
        savedConnector: savedRecord,
      },
    });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({
      success: false,
      error: err?.message || `${provider} read-only query failed.`,
    });
  }
});

// Helper to persist + stage rows for enterprise SQL connectors
async function finalizeEnterpriseConnectorQuery(params: {
  req: express.Request;
  connectorType: "databricks" | "redshift" | "mysql" | "mssql";
  prefix: string;
  label: string;
  out: { columns: string[]; rows: Record<string, any>[]; sql: string; executionMs: number; connectorMeta: Record<string, any> };
  saveConnector: boolean;
  saveEncryptedCredentials: boolean;
  scheduleCadence: any;
  secretPayload: Record<string, any>;
}) {
  const user = (params.req as any).user;
  const tenantId = resolveTenantId(params.req);
  const tableName = sanitizeTableName(params.label, params.prefix);
  const lakeSnapshot = await arrowFlightEngine.registerTableWithLakeSnapshot(
    tableName,
    params.out.rows.map((r) => ({ ...r, tenant_id: tenantId })),
    { tenantId }
  );

  let savedRecord: SanitizedDataConnector | null = null;
  if (params.saveConnector && user?.id) {
    const encryptedSecret = params.saveEncryptedCredentials
      ? encryptConnectorSecret({ ...params.secretPayload, sql: params.out.sql })
      : null;
    const safeSchedule: ConnectorScheduleCadence = VALID_SCHEDULES.includes(params.scheduleCadence)
      ? params.scheduleCadence
      : "manual";
    const record: StoredDataConnector = {
      id: `conn_${crypto.randomBytes(6).toString("hex")}`,
      user_id: user.id,
      name: String(params.label).slice(0, 80),
      connector_type: params.connectorType,
      config: {
        ...params.out.connectorMeta,
        lastTableName: tableName,
        lastSqlPreview: params.out.sql.slice(0, 240),
      },
      encrypted_secret: encryptedSecret,
      schedule_cadence: safeSchedule,
      last_synced_at: new Date().toISOString(),
      last_row_count: params.out.rows.length,
      created_at: new Date().toISOString(),
    };
    savedRecord = ServerStateStore.saveDataConnector(record);
  }

  return {
    connectorType: params.connectorType,
    readOnlyEnforced: true,
    tableName,
    columns: params.out.columns,
    rows: params.out.rows.slice(0, API_PREVIEW_ROW_CAP),
    rowCount: params.out.rows.length,
    truncatedPreview: params.out.rows.length > API_PREVIEW_ROW_CAP,
    executionMs: params.out.executionMs,
    lineageSql: params.out.sql,
    parquetUri: lakeSnapshot?.objectUri || null,
    datasetHash: lakeSnapshot?.datasetHash || null,
    lakeBackend: lakeSnapshot?.storageBackend || null,
    savedConnector: savedRecord,
  };
}

// 8. POST /api/v1/connectors/databricks/query - Databricks SQL Warehouse (Statement Execution API v2)
connectorsRouter.post("/databricks/query", async (req, res) => {
  const {
    name,
    host,
    warehouseId,
    accessToken,
    catalog,
    schema,
    sql,
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runDatabricksReadOnlyQuery({ host, warehouseId, accessToken, catalog, schema, sql });
    const data = await finalizeEnterpriseConnectorQuery({
      req,
      connectorType: "databricks",
      prefix: "dbx",
      label: name || `Databricks (${warehouseId})`,
      out,
      saveConnector: Boolean(saveConnector),
      saveEncryptedCredentials: Boolean(saveEncryptedCredentials),
      scheduleCadence,
      secretPayload: { host, warehouseId, accessToken, catalog, schema },
    });
    return res.json({ success: true, data });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({ success: false, error: err?.message || "Databricks query failed." });
  }
});

// 9. POST /api/v1/connectors/redshift/query - Amazon Redshift Read-Only Connector
connectorsRouter.post("/redshift/query", async (req, res) => {
  const {
    name,
    connectionString,
    host,
    port = 5439,
    database,
    username,
    password,
    ssl = true,
    sslRejectUnauthorized = true,
    sslCaCert,
    sql,
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runRedshiftReadOnlyQuery({
      connectionString,
      host,
      port,
      database,
      username,
      password,
      ssl,
      sslRejectUnauthorized,
      sslCaCert,
      sql,
    });
    const data = await finalizeEnterpriseConnectorQuery({
      req,
      connectorType: "redshift",
      prefix: "rs",
      label: name || `${out.connectorMeta.database || "Redshift"} (RO)`,
      out,
      saveConnector: Boolean(saveConnector),
      saveEncryptedCredentials: Boolean(saveEncryptedCredentials),
      scheduleCadence,
      secretPayload: { connectionString, host, port, database, username, password, ssl, sslRejectUnauthorized, sslCaCert },
    });
    return res.json({ success: true, data });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({ success: false, error: err?.message || "Amazon Redshift query failed." });
  }
});

// 10. POST /api/v1/connectors/mysql/query - MySQL / Aurora / MariaDB Read-Only Connector
connectorsRouter.post("/mysql/query", async (req, res) => {
  const {
    name,
    host,
    port = 3306,
    database,
    username,
    password,
    ssl = true,
    sslRejectUnauthorized = true,
    sql,
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runMySqlReadOnlyQuery({
      host,
      port,
      database,
      username,
      password,
      ssl,
      sslRejectUnauthorized,
      sql,
    });
    const data = await finalizeEnterpriseConnectorQuery({
      req,
      connectorType: "mysql",
      prefix: "mysql",
      label: name || `${database || "MySQL"} (RO)`,
      out,
      saveConnector: Boolean(saveConnector),
      saveEncryptedCredentials: Boolean(saveEncryptedCredentials),
      scheduleCadence,
      secretPayload: { host, port, database, username, password, ssl, sslRejectUnauthorized },
    });
    return res.json({ success: true, data });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({ success: false, error: err?.message || "MySQL query failed." });
  }
});

// 11. POST /api/v1/connectors/mssql/query - SQL Server / Azure SQL Read-Only Connector
connectorsRouter.post("/mssql/query", async (req, res) => {
  const {
    name,
    server,
    port = 1433,
    database,
    username,
    password,
    encrypt = true,
    trustServerCertificate = false,
    sql,
    saveConnector = false,
    saveEncryptedCredentials = false,
    scheduleCadence = "manual",
  } = req.body || {};

  try {
    const out = await runMssqlReadOnlyQuery({
      server,
      port,
      database,
      username,
      password,
      encrypt,
      trustServerCertificate,
      sql,
    });
    const data = await finalizeEnterpriseConnectorQuery({
      req,
      connectorType: "mssql",
      prefix: "mssql",
      label: name || `${database || "SQL Server"} (RO)`,
      out,
      saveConnector: Boolean(saveConnector),
      saveEncryptedCredentials: Boolean(saveEncryptedCredentials),
      scheduleCadence,
      secretPayload: { server, port, database, username, password, encrypt, trustServerCertificate },
    });
    return res.json({ success: true, data });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({ success: false, error: err?.message || "SQL Server query failed." });
  }
});

// 12. POST /api/v1/connectors/object-storage/list - Read-Only S3 / Cloudflare R2 / GCS Parquet Folder Browser
connectorsRouter.post("/object-storage/list", async (req, res) => {
  const {
    provider = "s3",
    bucket,
    prefix = "",
    region = "us-east-1",
    endpoint,
    accessKeyId,
    secretAccessKey,
    gcsAccessToken,
    maxKeys = 100,
  } = req.body || {};

  try {
    const result = await listObjectStorageParquetFiles({
      provider: provider === "gcs" ? "gcs" : "s3",
      bucket,
      prefix,
      region,
      endpoint,
      accessKeyId,
      secretAccessKey,
      gcsAccessToken,
      maxKeys,
    });
    return res.json({ success: true, data: result });
  } catch (err: any) {
    const code = err instanceof ConnectorHttpError ? err.statusCode : 400;
    return res.status(code).json({ success: false, error: err?.message || "Object storage listing failed." });
  }
});
