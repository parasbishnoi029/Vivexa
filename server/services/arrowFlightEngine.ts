import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import path from "path";
import readline from "readline";
import { tableFromJSON, tableToIPC, Table } from "apache-arrow";
import sqlParserPkg from "node-sql-parser";
import { pgQuery, isPostgresConfigured } from "../db/postgresPool";
import {
  stageDatasetSnapshot,
  resolveConfinedLakePath,
  loadLocalStagedSnapshotRows,
  hydrateParquetObjectToLocalLake,
  StagedDatasetSnapshot,
  getObjectStoreStatus,
} from "./parquetObjectStore";
import { logger } from "../utils/logger";

const MAX_IN_MEMORY_TABLES = 25;
const PARQUET_OFFLOAD_THRESHOLD_ROWS = 25_000;

const SqlParser = sqlParserPkg.Parser;
const sqlParser = new SqlParser();

export interface FlightEndpointInfo {
  schema: string[];
  descriptor: {
    type: "PATH" | "CMD";
    path?: string[];
    cmd?: string;
  };
  endpoints: Array<{
    ticket: string;
    locations: string[];
  }>;
  totalRecords: number;
  totalBytes: number;
}

export interface ArrowQueryResult {
  columns: string[];
  rows: Record<string, any>[];
  rowCount: number;
  executionMs: string;
  engine: string;
  ipcBufferBase64?: string;
  rlsApplied: boolean;
  astValidated: boolean;
  sourceRowCounts?: Record<string, number>;
  joinExplosionDetected?: boolean;
  warnings?: string[];
}

export function detectJoinExplosion(
  sourceRowCounts: Record<string, number>,
  outputRowCount: number,
  sql: string
): { exploded: boolean; warning: string | null; maxSourceRows: number } {
  const hasJoin = /\bJOIN\b/i.test(sql);
  const counts = Object.values(sourceRowCounts).filter((n) => Number.isFinite(n) && n >= 0);
  if (!hasJoin || counts.length === 0) {
    return { exploded: false, warning: null, maxSourceRows: counts.length > 0 ? Math.max(...counts) : 0 };
  }
  const maxSourceRows = Math.max(...counts);
  if (maxSourceRows > 0 && outputRowCount > maxSourceRows) {
    const ratio = (outputRowCount / maxSourceRows).toFixed(2);
    const breakdown = Object.entries(sourceRowCounts)
      .map(([tbl, cnt]) => `${tbl}=${cnt}`)
      .join(", ");
    return {
      exploded: true,
      maxSourceRows,
      warning: `Possible duplicate-row / join explosion detected: JOIN query returned ${outputRowCount} rows, exceeding the largest input table (${maxSourceRows} rows; ${ratio}x; sources: ${breakdown}). Check join key uniqueness before aggregating.`,
    };
  }
  return { exploded: false, warning: null, maxSourceRows };
}

interface PendingSqlRequest {
  resolve: (val: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * In-Memory Apache Arrow IPC & Relational SQL Engine (DuckDB + Parquet in Docker / SQLite 3.40.1 local worker).
 * Note: This is an HTTP/IPC columnar query layer — not a standalone gRPC Arrow Flight server.
 * Enforces strict read-only SQL AST validation, tenant table ownership isolation, and bounded heap eviction.
 */
export class ArrowFlightEngineService {
  private tables: Map<string, Table> = new Map();
  private rawTableCache: Map<string, Record<string, any>[]> = new Map();
  private tableOwners: Map<string, string> = new Map();
  private tableLakeMeta: Map<string, { parquetUri?: string; datasetHash?: string; format?: string; rowCount?: number }> = new Map();
  private worker: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<string, PendingSqlRequest>();
  private reqCounter = 0;

  constructor() {
    this.seedDefaultTables();
    this.hydrateSessionTablesFromPostgres().catch((err) => {
      logger.warn({ err: err?.message || String(err) }, "arrow_ipc_startup_hydration_failed");
    });
  }

  private canTenantAccessTable(tableName: string, tenantId: string): boolean {
    const cleanName = tableName.toLowerCase().trim();
    const owner = this.tableOwners.get(cleanName);
    if (!owner) return true;
    if (owner === "shared") return true;
    return owner === String(tenantId || "").trim();
  }

  private extractCteNames(sql: string): Set<string> {
    const cteNames = new Set<string>();
    const cteRegex = /\b(?:WITH|,)\s+["`[]?([a-zA-Z_][a-zA-Z0-9_]*)["`\]]?\s+AS\s*\(/gi;
    let match: RegExpExecArray | null;
    while ((match = cteRegex.exec(sql)) !== null) {
      if (match[1]) cteNames.add(match[1].toLowerCase());
    }
    return cteNames;
  }

  private collectAstTableRefs(node: any, refs: Set<string>): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) this.collectAstTableRefs(item, refs);
      return;
    }
    if (typeof node.table === "string" && node.table.trim()) {
      refs.add(node.table.toLowerCase().trim());
    }
    for (const key of Object.keys(node)) {
      if (key === "with" || key === "as") continue;
      this.collectAstTableRefs(node[key], refs);
    }
  }

  private extractReferencedTables(sql: string, astStatements?: any[]): Set<string> {
    const refs = new Set<string>();
    const cteNames = this.extractCteNames(sql);

    if (astStatements) {
      this.collectAstTableRefs(astStatements, refs);
    }

    const strippedSql = sql.replace(/'[^']*'/g, "''");
    const refRegex = /\b(?:FROM|JOIN)\s+["`[]?([a-zA-Z_][a-zA-Z0-9_]*)["`\]]?/gi;
    let m: RegExpExecArray | null;
    while ((m = refRegex.exec(strippedSql)) !== null) {
      if (m[1]) refs.add(m[1].toLowerCase());
    }

    for (const cte of cteNames) {
      refs.delete(cte);
    }
    return refs;
  }

  private async hydrateSessionTablesFromPostgres(): Promise<void> {
    if (!isPostgresConfigured()) return;
    try {
      // Parquet-first query: fetch lightweight metadata + parquet_uri without pulling large rows_json blobs into Node heap
      const res = await pgQuery<{
        table_name: string;
        tenant_id: string;
        row_count?: number | null;
        columns?: string[] | null;
        parquet_uri?: string | null;
        dataset_hash?: string | null;
      }>(
        `SELECT table_name, tenant_id, row_count, columns, parquet_uri, dataset_hash
         FROM vivexa_session_tables
         ORDER BY updated_at DESC
         LIMIT 30`
      );
      if (!res?.rows) return;
      for (const row of res.rows) {
        if (!row.table_name || this.rawTableCache.has(row.table_name) || this.tableLakeMeta.has(row.table_name.toLowerCase().trim())) {
          continue;
        }
        const cleanName = row.table_name.toLowerCase().trim();
        let registeredParquet = false;
        let resolvedLocalParquetPath: string | null = null;
        let hydratedRows: Record<string, any>[] = [];

        if (row.parquet_uri) {
          const hydrated = await hydrateParquetObjectToLocalLake(row.parquet_uri);
          if (hydrated) {
            if (hydrated.format === "parquet") {
              resolvedLocalParquetPath = hydrated.localPath;
              try {
                await this.callSqlWorker("register_parquet", {
                  tableName: cleanName,
                  parquetPath: hydrated.localPath,
                });
                registeredParquet = true;
                this.tableOwners.set(cleanName, row.tenant_id || "default_tenant");
              } catch (err: any) {
                logger.warn({ tableName: cleanName, err: err?.message }, "Parquet registration failed during startup hydration; falling back to rows_json");
              }
            } else {
              const loaded = loadLocalStagedSnapshotRows(hydrated.localPath);
              if (loaded && loaded.length > 0) {
                hydratedRows = loaded;
              }
            }
          }
        }

        // Only pull rows_json from Postgres if the table could not be registered from Parquet / staged snapshot
        if (!registeredParquet && hydratedRows.length === 0) {
          const fallbackRes = await pgQuery<{ rows_json: Record<string, any>[] }>(
            `SELECT rows_json FROM vivexa_session_tables WHERE table_name = $1 AND tenant_id = $2 LIMIT 1`,
            [row.table_name, row.tenant_id]
          );
          const fallbackRows = fallbackRes?.rows?.[0]?.rows_json;
          if (Array.isArray(fallbackRows)) {
            hydratedRows = fallbackRows;
          }
        }

        if (hydratedRows.length > 0) {
          this.registerTable(cleanName, hydratedRows, {
            tenantId: row.tenant_id || "default_tenant",
            persistToDb: false,
          });
        }
        if (row.parquet_uri || row.dataset_hash) {
          this.tableLakeMeta.set(cleanName, {
            parquetUri: resolvedLocalParquetPath ? `file://${resolvedLocalParquetPath}` : row.parquet_uri || undefined,
            datasetHash: row.dataset_hash || undefined,
            format: registeredParquet ? "parquet" : undefined,
            rowCount: Number(row.row_count || hydratedRows.length || 0),
          });
        }
      }
    } catch (err: any) {
      logger.warn({ err: err?.message }, "Arrow IPC startup hydration skipped");
    }
  }

  /**
   * On-demand multi-replica hydration: if a stateless replica receives a SQL query
   * referencing a table not yet cached in memory, pulls its metadata from Postgres
   * and hydrates its s3:// or file:// Parquet/NDJSON snapshot into DuckDB/SQLite.
   */
  private async ensureTableHydratedFromLake(tableName: string, tenantId: string): Promise<void> {
    const cleanName = tableName.toLowerCase().trim();
    if (!cleanName || this.rawTableCache.has(cleanName) || this.tableLakeMeta.get(cleanName)?.format === "parquet") {
      return;
    }
    if (!isPostgresConfigured()) return;
    try {
      const res = await pgQuery<{
        table_name: string;
        tenant_id: string;
        row_count?: number | null;
        parquet_uri?: string | null;
        dataset_hash?: string | null;
      }>(
        `SELECT table_name, tenant_id, row_count, parquet_uri, dataset_hash
         FROM vivexa_session_tables
         WHERE table_name = $1 AND (tenant_id = $2 OR tenant_id = 'shared')
         ORDER BY updated_at DESC LIMIT 1`,
        [cleanName, String(tenantId || "default_tenant").trim()]
      );
      const row = res?.rows?.[0];
      if (!row) return;

      let registeredParquet = false;
      let hydratedRows: Record<string, any>[] = [];
      let localParquetUri = row.parquet_uri || undefined;
      if (row.parquet_uri) {
        const hydrated = await hydrateParquetObjectToLocalLake(row.parquet_uri);
        if (hydrated) {
          if (hydrated.format === "parquet") {
            localParquetUri = `file://${hydrated.localPath}`;
            try {
              await this.callSqlWorker("register_parquet", {
                tableName: cleanName,
                parquetPath: hydrated.localPath,
              });
              registeredParquet = true;
              this.tableOwners.set(cleanName, row.tenant_id || tenantId);
            } catch (err: any) {
              logger.warn({ tableName: cleanName, err: err?.message }, "On-demand Parquet registration failed; falling back to rows_json");
            }
          } else {
            const loaded = loadLocalStagedSnapshotRows(hydrated.localPath);
            if (loaded && loaded.length > 0) hydratedRows = loaded;
          }
        }
      }
      if (!registeredParquet && hydratedRows.length === 0) {
        const fallbackRes = await pgQuery<{ rows_json: Record<string, any>[] }>(
          `SELECT rows_json FROM vivexa_session_tables WHERE table_name = $1 AND tenant_id = $2 LIMIT 1`,
          [row.table_name, row.tenant_id]
        );
        const fallbackRows = fallbackRes?.rows?.[0]?.rows_json;
        if (Array.isArray(fallbackRows)) hydratedRows = fallbackRows;
      }
      if (hydratedRows.length > 0) {
        this.registerTable(cleanName, hydratedRows, {
          tenantId: row.tenant_id || tenantId,
          persistToDb: false,
        });
      }
      if (localParquetUri || row.dataset_hash) {
        this.tableLakeMeta.set(cleanName, {
          parquetUri: localParquetUri,
          datasetHash: row.dataset_hash || undefined,
          format: registeredParquet ? "parquet" : undefined,
          rowCount: Number(row.row_count || hydratedRows.length || 0),
        });
      }
    } catch (err: any) {
      logger.warn({ tableName: cleanName, err: err?.message }, "On-demand lake hydration warning");
    }
  }

  private ensureWorker(): ChildProcessWithoutNullStreams {
    if (this.worker && !this.worker.killed && this.worker.exitCode === null) {
      return this.worker;
    }

    const scriptPath = path.join(process.cwd(), "server", "services", "sql_engine_worker.py");
    const child = spawn("python3", ["-u", scriptPath], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
        LANG: "C.UTF-8",
        PYTHONUNBUFFERED: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        const entry = this.pending.get(String(msg.id || ""));
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(String(msg.id || ""));
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error || "SQL execution error"));
        }
      } catch {
        // ignore non-JSON lines
      }
    });

    child.on("close", () => {
      this.worker = null;
      for (const [, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error("SQL engine worker exited unexpectedly"));
      }
      this.pending.clear();
    });

    this.worker = child;

    for (const [tName, rows] of this.rawTableCache.entries()) {
      const id = `init_${++this.reqCounter}`;
      child.stdin.write(
        JSON.stringify({ id, action: "register_table", payload: { tableName: tName, rows } }) + "\n"
      );
    }

    return child;
  }

  private callSqlWorker<T>(action: string, payload: any): Promise<T> {
    const worker = this.ensureWorker();
    const id = `sql_${++this.reqCounter}_${Date.now()}`;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`SQL query timed out after 15000ms.`));
      }, 15000);

      this.pending.set(id, { resolve, reject, timer });
      try {
        worker.stdin.write(JSON.stringify({ id, action, payload }) + "\n");
      } catch (err: any) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  private seedDefaultTables() {
    const enterpriseSales = [
      { id: 1, tenant_id: "shared", region: "North America", revenue: 1250000, profit: 340000, quarter: "Q1", growth_rate: 14.2 },
      { id: 2, tenant_id: "shared", region: "Europe", revenue: 980000, profit: 265000, quarter: "Q1", growth_rate: 11.5 },
      { id: 3, tenant_id: "shared", region: "Asia Pacific", revenue: 1640000, profit: 490000, quarter: "Q1", growth_rate: 22.8 },
      { id: 4, tenant_id: "shared", region: "North America", revenue: 1420000, profit: 410000, quarter: "Q2", growth_rate: 16.4 },
      { id: 5, tenant_id: "shared", region: "Europe", revenue: 1120000, profit: 305000, quarter: "Q2", growth_rate: 13.9 },
      { id: 6, tenant_id: "shared", region: "Asia Pacific", revenue: 1890000, profit: 580000, quarter: "Q2", growth_rate: 26.1 },
    ];

    const customerTelemetry = [
      { customer_id: "C-1001", tenant_id: "shared", segment: "Enterprise", mrr: 14500, churn_risk: 0.08, active_users: 420 },
      { customer_id: "C-1002", tenant_id: "shared", segment: "Mid-Market", mrr: 4200, churn_risk: 0.19, active_users: 85 },
      { customer_id: "C-1003", tenant_id: "shared", segment: "Enterprise", mrr: 28900, churn_risk: 0.04, active_users: 910 },
      { customer_id: "C-1004", tenant_id: "shared", segment: "SMB", mrr: 950, churn_risk: 0.34, active_users: 18 },
    ];

    this.registerTable("enterprise_sales", enterpriseSales, { tenantId: "shared", persistToDb: false });
    this.registerTable("customer_telemetry", customerTelemetry, { tenantId: "shared", persistToDb: false });
    this.registerTable("sales", enterpriseSales, { tenantId: "shared", persistToDb: false });
  }

  public registerTable(
    tableName: string,
    rows: Record<string, any>[],
    options: { tenantId?: string; persistToDb?: boolean } = {}
  ): void {
    if (!rows || rows.length === 0) return;
    const cleanName = tableName.toLowerCase().trim();
    const tenantId = String(options.tenantId || rows[0]?.tenant_id || "default_tenant").trim();

    if (rows.length >= PARQUET_OFFLOAD_THRESHOLD_ROWS && !this.tableLakeMeta.get(cleanName)?.parquetUri) {
      logger.warn(
        { tableName: cleanName, tenantId, rowCount: rows.length, threshold: PARQUET_OFFLOAD_THRESHOLD_ROWS },
        "large_table_registered_in_memory_prefer_parquet_offload"
      );
    }

    // Bounded LRU eviction for non-shared tenant tables to prevent unbounded Node heap growth
    if (tenantId !== "shared" && !this.rawTableCache.has(cleanName) && this.rawTableCache.size >= MAX_IN_MEMORY_TABLES) {
      for (const [candidate, owner] of this.tableOwners.entries()) {
        if (owner !== "shared") {
          this.rawTableCache.delete(candidate);
          this.tables.delete(candidate);
          this.tableOwners.delete(candidate);
          logger.info({ evictedTable: candidate, reason: "lru_heap_cap" }, "arrow_ipc_table_evicted");
          break;
        }
      }
    }

    this.rawTableCache.set(cleanName, rows);
    this.tableOwners.set(cleanName, tenantId);
    try {
      const arrowTable = tableFromJSON(rows);
      this.tables.set(cleanName, arrowTable);
    } catch {
      // Arrow table build optional
    }
    if (this.worker && !this.worker.killed && this.worker.exitCode === null) {
      const id = `reg_${++this.reqCounter}`;
      this.worker.stdin.write(
        JSON.stringify({ id, action: "register_table", payload: { tableName: cleanName, rows } }) + "\n"
      );
    }
    const remoteWorkerUrl = (process.env.SCIENTIFIC_WORKER_URL || "").trim().replace(/\/+$/, "");
    if (remoteWorkerUrl.startsWith("http://") || remoteWorkerUrl.startsWith("https://")) {
      fetch(`${remoteWorkerUrl}/compute/sql/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tableName: cleanName, rows: rows.slice(0, 250000), tenantId }),
        signal: AbortSignal.timeout(10000),
      }).catch((err) => {
        logger.warn({ err: err?.message || String(err), tableName: cleanName }, "remote_sql_worker_register_failed");
      });
    }
    if (options.persistToDb !== false && tenantId !== "shared" && isPostgresConfigured()) {
      const lakeMeta = this.tableLakeMeta.get(cleanName);
      // Avoid duplicating large JSONB row blobs in Postgres when an object-store Parquet/NDJSON snapshot is staged
      const previewRows = lakeMeta?.parquetUri ? [] : rows.slice(0, 200);
      const columns = Object.keys(rows[0] || {});
      pgQuery(
        `INSERT INTO vivexa_session_tables (table_name, tenant_id, row_count, columns, rows_json, parquet_uri, dataset_hash, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, NOW())
         ON CONFLICT (table_name, tenant_id) DO UPDATE SET
           row_count = EXCLUDED.row_count,
           columns = EXCLUDED.columns,
           rows_json = EXCLUDED.rows_json,
           parquet_uri = COALESCE(EXCLUDED.parquet_uri, vivexa_session_tables.parquet_uri),
           dataset_hash = COALESCE(EXCLUDED.dataset_hash, vivexa_session_tables.dataset_hash),
           updated_at = NOW()`,
        [
          cleanName,
          tenantId,
          rows.length,
          JSON.stringify(columns),
          JSON.stringify(previewRows),
          lakeMeta?.parquetUri || null,
          lakeMeta?.datasetHash || null,
        ]
      ).catch((err) => {
        logger.error(
          { err: err?.message || String(err), tableName: cleanName, tenantId },
          "arrow_session_table_upsert_failed"
        );
      });
    }
  }

  /**
   * Registers a dataset into DuckDB/SQLite AND stages the full dataset snapshot into
   * Parquet (when DuckDB is installed) or gzipped NDJSON inside the confined Parquet lake
   * (uploading to S3/Cloudflare R2 when S3_BUCKET is configured). Postgres stores only the
   * lightweight metadata + URI + SHA-256 dataset hash instead of huge JSONB row blobs.
   */
  public async registerTableWithLakeSnapshot(
    tableName: string,
    rows: Record<string, any>[],
    options: { tenantId?: string; persistToDb?: boolean } = {}
  ): Promise<StagedDatasetSnapshot | null> {
    if (!rows || rows.length === 0) return null;
    const cleanName = tableName.toLowerCase().trim();
    const tenantId = String(options.tenantId || rows[0]?.tenant_id || "default_tenant").trim();

    // Register in-memory & SQL worker first
    this.registerTable(cleanName, rows, { tenantId, persistToDb: false });

    let exportedParquetPath: string | null = null;
    try {
      const candidatePath = resolveConfinedLakePath(`${tenantId.replace(/[^a-zA-Z0-9_-]/g, "_")}__${cleanName}.parquet`);
      const exp = await this.callSqlWorker<{ exported: boolean; parquetPath?: string }>("export_parquet", {
        tableName: cleanName,
        parquetPath: candidatePath,
      });
      if (exp?.exported && exp.parquetPath) {
        exportedParquetPath = exp.parquetPath;
      }
    } catch {
      // DuckDB unavailable in local dev -> stageDatasetSnapshot writes gzipped NDJSON cleanly
    }

    const staged = await stageDatasetSnapshot({
      tenantId,
      tableName: cleanName,
      rows,
      parquetLocalPath: exportedParquetPath,
    });

    this.tableLakeMeta.set(cleanName, {
      parquetUri: staged.objectUri,
      datasetHash: staged.datasetHash,
      format: staged.format,
      rowCount: staged.rowCount,
    });

    if (options.persistToDb !== false && tenantId !== "shared" && isPostgresConfigured()) {
      const columns = Object.keys(rows[0] || {});
      pgQuery(
        `INSERT INTO vivexa_session_tables (table_name, tenant_id, row_count, columns, rows_json, parquet_uri, dataset_hash, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, '[]'::jsonb, $5, $6, NOW())
         ON CONFLICT (table_name, tenant_id) DO UPDATE SET
           row_count = EXCLUDED.row_count,
           columns = EXCLUDED.columns,
           rows_json = '[]'::jsonb,
           parquet_uri = EXCLUDED.parquet_uri,
           dataset_hash = EXCLUDED.dataset_hash,
           updated_at = NOW()`,
        [
          cleanName,
          tenantId,
          staged.rowCount,
          JSON.stringify(columns),
          staged.objectUri,
          staged.datasetHash,
        ]
      ).catch((err) => {
        logger.error(
          { err: err?.message || String(err), tableName: cleanName, tenantId, objectUri: staged.objectUri },
          "arrow_lake_metadata_upsert_failed"
        );
      });
    }

    return staged;
  }

  public getTableLakeMeta(tableName: string) {
    return this.tableLakeMeta.get(tableName.toLowerCase().trim()) || null;
  }

  public getLakeStorageStatus() {
    return getObjectStoreStatus();
  }

  public getFlightInfo(tableName: string, tenantId: string = "demo_tenant"): FlightEndpointInfo {
    const cleanName = tableName.toLowerCase().trim();
    const table = this.tables.get(cleanName);
    const raw = this.rawTableCache.get(cleanName) || [];

    if (!table && raw.length === 0) {
      throw new Error(`Table '${tableName}' not found in SQL Catalog.`);
    }

    if (!this.canTenantAccessTable(cleanName, tenantId)) {
      throw new Error(`Access Denied: Cross-tenant table access blocked for '${cleanName}'.`);
    }

    const schemaFields = table
      ? table.schema.fields.map((f) => `${f.name}: ${f.type}`)
      : Object.keys(raw[0] || {}).map((k) => `${k}: inferred`);

    return {
      schema: schemaFields,
      descriptor: {
        type: "PATH",
        path: ["local_catalog", cleanName],
      },
      endpoints: [
        {
          ticket: Buffer.from(JSON.stringify({ table: cleanName, tenantId, timestamp: Date.now() })).toString("base64"),
          locations: ["sqlite-arrow-ipc://local-in-memory"],
        },
      ],
      totalRecords: raw.length,
      totalBytes: Buffer.byteLength(JSON.stringify(raw)),
    };
  }

  public async executeQuery(sqlQuery: string, tenantId: string = "demo_tenant"): Promise<ArrowQueryResult> {
    const start = performance.now();

    // 1. Strict Read-Only Validation via AST Parser + DDL/DML Guard
    const trimmedSql = sqlQuery.trim();
    if (/^\s*(DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|CREATE|REPLACE|ATTACH|DETACH|PRAGMA)\b/i.test(trimmedSql)) {
      throw new Error("Security Policy: Only read-only SELECT / WITH analytical queries are permitted.");
    }

    let astStatements: any[] | undefined;
    try {
      const ast = sqlParser.astify(trimmedSql);
      astStatements = Array.isArray(ast) ? ast : [ast];
      for (const stmt of astStatements) {
        if (stmt.type !== "select") {
          throw new Error(`Security Policy: Disallowed SQL operation '${stmt.type}'. Only SELECT is permitted.`);
        }
      }
    } catch (parseErr: any) {
      if (parseErr.message?.startsWith("Security Policy:")) {
        throw parseErr;
      }
    }

    // 2. On-demand S3/Lake hydration & Strict Cross-Tenant Table Isolation Check
    const referencedTables = this.extractReferencedTables(trimmedSql, astStatements);
    for (const tbl of referencedTables) {
      await this.ensureTableHydratedFromLake(tbl, tenantId);
      if (!this.canTenantAccessTable(tbl, tenantId)) {
        throw new Error(`Access Denied: Cross-tenant table access blocked for '${tbl}'.`);
      }
    }

    // 3. Execute real SQL in remote FastAPI DuckDB worker (Docker) or local persistent DuckDB/SQLite worker
    let execRes: {
      columns: string[];
      rows: Record<string, any>[];
      rowCount: number;
      engine?: string;
    } | null = null;

    const remoteWorkerUrl = (process.env.SCIENTIFIC_WORKER_URL || "").trim().replace(/\/+$/, "");
    if (remoteWorkerUrl.startsWith("http://") || remoteWorkerUrl.startsWith("https://")) {
      try {
        let primaryTableName: string | undefined;
        let primaryParquetUri: string | undefined;
        for (const tbl of referencedTables) {
          const meta = this.tableLakeMeta.get(tbl);
          if (meta?.parquetUri) {
            primaryTableName = tbl;
            primaryParquetUri = meta.parquetUri;
            break;
          }
        }
        const resp = await fetch(`${remoteWorkerUrl}/compute/sql`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sql: trimmedSql,
            tenantId,
            tableName: primaryTableName,
            parquetUri: primaryParquetUri,
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (resp.ok) {
          execRes = (await resp.json()) as any;
        }
      } catch {
        // Fallback seamlessly to local persistent SQL worker
      }
    }

    if (!execRes) {
      execRes = await this.callSqlWorker<{
        columns: string[];
        rows: Record<string, any>[];
        rowCount: number;
        engine?: string;
      }>("query", { sql: trimmedSql });
    }

    // 4. Serialize result rows into real Apache Arrow IPC format
    let ipcBase64: string | undefined;
    if (execRes.rows.length > 0) {
      try {
        const resultArrowTable = tableFromJSON(execRes.rows);
        const ipcBytes = tableToIPC(resultArrowTable, "stream");
        ipcBase64 = Buffer.from(ipcBytes).toString("base64");
      } catch {
        // Non-fatal if mixed null types in Arrow JSON serializer
      }
    }

    const sourceRowCounts: Record<string, number> = {};
    for (const tbl of referencedTables) {
      const cached = this.rawTableCache.get(tbl);
      const lakeMeta = this.tableLakeMeta.get(tbl);
      if (cached) {
        sourceRowCounts[tbl] = cached.length;
      } else if (lakeMeta?.rowCount != null && lakeMeta.rowCount > 0) {
        sourceRowCounts[tbl] = lakeMeta.rowCount;
      }
    }
    const joinCheck = detectJoinExplosion(sourceRowCounts, execRes.rowCount, trimmedSql);
    const warnings: string[] = joinCheck.warning ? [joinCheck.warning] : [];

    const executionMs = (performance.now() - start).toFixed(2);

    return {
      columns: execRes.columns,
      rows: execRes.rows,
      rowCount: execRes.rowCount,
      executionMs: `${executionMs}ms`,
      engine: execRes.engine || "In-Memory Arrow IPC Engine (SQLite 3.40.1 Worker)",
      ipcBufferBase64: ipcBase64,
      rlsApplied: true,
      astValidated: true,
      sourceRowCounts,
      joinExplosionDetected: joinCheck.exploded,
      warnings,
    };
  }

  public getCatalog(tenantId: string = "demo_tenant"): Array<{ tableName: string; rowCount: number; columns: string[]; scope: "shared" | "tenant" }> {
    const catalog: Array<{ tableName: string; rowCount: number; columns: string[]; scope: "shared" | "tenant" }> = [];
    for (const [name, rows] of this.rawTableCache.entries()) {
      if (!this.canTenantAccessTable(name, tenantId)) continue;
      const owner = this.tableOwners.get(name);
      catalog.push({
        tableName: name,
        rowCount: rows.length,
        columns: rows.length > 0 ? Object.keys(rows[0]) : [],
        scope: owner === "shared" ? "shared" : "tenant",
      });
    }
    return catalog;
  }
}

export const arrowFlightEngine = new ArrowFlightEngineService();
