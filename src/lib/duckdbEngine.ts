import * as duckdb from "@duckdb/duckdb-wasm";
import { clientLogger } from "./clientLogger";

export interface DuckDBQueryResult {
  columns: string[];
  rows: Record<string, any>[];
  rowCount: number;
  executionTimeMs: number;
  scannedRows: number;
  engine:
    | "DuckDB-WASM-Vectorized"
    | "Embedded-SQL-WASM"
    | "Server-Sandboxed-Container-Worker"
    | "Apache-Arrow-Flight-SQL";
  plan?: string;
  cspFallbackActive?: boolean;
}

export interface DuckDBTableInfo {
  name: string;
  rowCount: number;
  columnCount: number;
  columns: { name: string; type: string }[];
  sizeEstimate: string;
  sourceType: "InMemory" | "Parquet" | "CSV" | "JSON";
  isDemo?: boolean;
}

export interface DuckDBTableQuality {
  tableName: string;
  totalRows: number;
  totalCols: number;
  totalCells: number;
  nullCells: number;
  nullPct: number;
  duplicateRows: number;
  duplicatePct: number;
  numericCols: string[];
  outlierCount: number;
  outlierPct: number;
  completenessScore: number;
  uniquenessScore: number;
  qualityScore: number;
  confidenceScore: number;
  computedBySql: boolean;
}

export function sanitizeIdentifier(raw: string): string {
  const cleaned = String(raw || "dataset")
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  if (!cleaned) return "dataset";
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}

export function quoteIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString()} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isNumericDuckDBType(type: string): boolean {
  const t = String(type || "").toUpperCase();
  return (
    t.includes("INT") ||
    t.includes("DOUBLE") ||
    t.includes("FLOAT") ||
    t.includes("DECIMAL") ||
    t.includes("NUMERIC") ||
    t.includes("REAL") ||
    t.includes("HUGEINT")
  );
}

function isStringDuckDBType(type: string): boolean {
  const t = String(type || "").toUpperCase();
  return t.includes("CHAR") || t.includes("TEXT") || t.includes("STRING");
}

function inferJsonSchema(data: Record<string, any>[]): { name: string; type: string }[] {
  const sample = data.slice(0, Math.min(200, data.length));
  const keyOrder: string[] = [];
  const keyTypes = new Map<string, Set<string>>();

  for (const row of sample) {
    if (!row || typeof row !== "object") continue;
    for (const key of Object.keys(row)) {
      if (!keyTypes.has(key)) {
        keyTypes.set(key, new Set());
        keyOrder.push(key);
      }
      const val = row[key];
      if (val === null || val === undefined || val === "") continue;
      if (typeof val === "number") {
        keyTypes.get(key)!.add(Number.isInteger(val) ? "BIGINT" : "DOUBLE");
      } else if (typeof val === "boolean") {
        keyTypes.get(key)!.add("BOOLEAN");
      } else if (val instanceof Date) {
        keyTypes.get(key)!.add("TIMESTAMP");
      } else {
        keyTypes.get(key)!.add("VARCHAR");
      }
    }
  }

  return keyOrder.map((name) => {
    const types = keyTypes.get(name)!;
    if (types.size === 0) return { name, type: "VARCHAR" };
    if (types.has("VARCHAR")) return { name, type: "VARCHAR" };
    if (types.has("DOUBLE") && types.has("BIGINT")) return { name, type: "DOUBLE" };
    if (types.size === 1) return { name, type: Array.from(types)[0] };
    return { name, type: "VARCHAR" };
  });
}

function normalizeArrowValue(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === "bigint") {
    const n = Number(val);
    return Number.isSafeInteger(n) ? n : val.toString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === "object") {
    if (typeof val.toJSON === "function") {
      try {
        return val.toJSON();
      } catch {
        // fall through
      }
    }
    if (ArrayBuffer.isView(val)) {
      return Array.from(val as any);
    }
  }
  return val;
}

class DuckDBEngineService {
  private db: duckdb.AsyncDuckDB | null = null;
  private conn: duckdb.AsyncDuckDBConnection | null = null;
  private isInitializing: boolean = false;
  private isReady: boolean = false;
  private initPromise: Promise<boolean> | null = null;
  private registeredTables: Map<string, DuckDBTableInfo> = new Map();
  private inMemoryFallbackData: Map<string, Record<string, any>[]> = new Map();
  private opfsSupported: boolean = false;
  private opfsBytesUsed: number = 0;
  private opfsFileSizes: Map<string, number> = new Map();
  private lastInitError: string | null = null;

  /**
   * Initializes the DuckDB WASM Engine using web workers and SIMD/EH bundles.
   */
  public async init(): Promise<boolean> {
    if (this.isReady && this.db && this.conn) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      this.isInitializing = true;
      try {
        if (typeof window !== "undefined" && "storage" in navigator && "getDirectory" in navigator.storage) {
          this.opfsSupported = true;
        }

        const JSDELIVR_BUNDLES = duckdb.getJsDelivrBundles();
        const bundle = await duckdb.selectBundle(JSDELIVR_BUNDLES);

        const workerUrl = URL.createObjectURL(
          new Blob([`importScripts("${bundle.mainWorker!}");`], {
            type: "text/javascript",
          })
        );

        const worker = new Worker(workerUrl);
        const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
        const dbInstance = new duckdb.AsyncDuckDB(logger, worker);

        await dbInstance.instantiate(bundle.mainModule, bundle.pthreadWorker);
        URL.revokeObjectURL(workerUrl);

        this.db = dbInstance;
        this.conn = await this.db.connect();
        this.isReady = true;
        this.isInitializing = false;
        this.lastInitError = null;

        await this.restoreTablesFromOpfs();
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        clientLogger.warn("duckdb.worker_init_failed", { error: msg });
        this.lastInitError = msg;
        this.isReady = false;
        this.isInitializing = false;
        this.initPromise = null;
        return false;
      }
    })();

    return this.initPromise;
  }

  public async persistToOpfs(filename: string, content: string | Uint8Array): Promise<boolean> {
    if (!this.opfsSupported) return false;
    try {
      const root = await navigator.storage.getDirectory();
      const vivexaDir = await root.getDirectoryHandle("vivexa_tables", { create: true });
      const fileHandle = await vivexaDir.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      const byteLength =
        typeof content === "string" ? new TextEncoder().encode(content).byteLength : content.byteLength;
      await writable.write(content as any);
      await writable.close();

      const prevSize = this.opfsFileSizes.get(filename) || 0;
      this.opfsFileSizes.set(filename, byteLength);
      this.opfsBytesUsed = Math.max(0, this.opfsBytesUsed - prevSize + byteLength);
      return true;
    } catch {
      return false;
    }
  }

  private async removeFromOpfs(tableName: string): Promise<void> {
    if (!this.opfsSupported) return;
    try {
      const root = await navigator.storage.getDirectory();
      const vivexaDir = await root.getDirectoryHandle("vivexa_tables", { create: true });
      for (const ext of ["json", "csv", "parquet"]) {
        const fname = `${tableName}.${ext}`;
        try {
          await vivexaDir.removeEntry(fname);
          const prev = this.opfsFileSizes.get(fname) || 0;
          this.opfsFileSizes.delete(fname);
          this.opfsBytesUsed = Math.max(0, this.opfsBytesUsed - prev);
        } catch {
          // file did not exist
        }
      }
    } catch {
      // OPFS cleanup is best-effort
    }
  }

  private async restoreTablesFromOpfs(): Promise<void> {
    if (!this.opfsSupported || !this.db || !this.conn) return;
    try {
      const root = await navigator.storage.getDirectory();
      const vivexaDir = await root.getDirectoryHandle("vivexa_tables", { create: true });

      for await (const entry of (vivexaDir as any).values()) {
        if (entry.kind !== "file") continue;
        const file: File = await entry.getFile();
        const tableName = entry.name.replace(/\.(json|csv|parquet)$/i, "");
        if (this.registeredTables.has(sanitizeIdentifier(tableName))) continue;

        try {
          if (/\.json$/i.test(entry.name)) {
            const data = JSON.parse(await file.text());
            if (Array.isArray(data)) {
              await this.registerTableFromJson(tableName, data, { skipOpfsPersist: true, sourceType: "JSON" });
            }
          } else if (/\.csv$/i.test(entry.name)) {
            await this.registerTableFromCsv(tableName, await file.text(), { skipOpfsPersist: true });
          } else if (/\.parquet$/i.test(entry.name)) {
            const buffer = new Uint8Array(await file.arrayBuffer());
            await this.registerTableFromParquet(tableName, buffer, { skipOpfsPersist: true });
          }
          const prevSize = this.opfsFileSizes.get(entry.name) || 0;
          this.opfsFileSizes.set(entry.name, file.size);
          this.opfsBytesUsed = Math.max(0, this.opfsBytesUsed - prevSize + file.size);
        } catch (err) {
          clientLogger.warn("duckdb.opfs_restore_skipped", {
            file: entry.name,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    } catch {
      // OPFS restoration is optional
    }
  }

  public async getOpfsStorageStats(): Promise<{ supported: boolean; bytesUsed: number; formattedSize: string }> {
    if (!this.opfsSupported) {
      return { supported: false, bytesUsed: 0, formattedSize: "Disabled" };
    }
    const sizeMb = (this.opfsBytesUsed / (1024 * 1024)).toFixed(2);
    return {
      supported: true,
      bytesUsed: this.opfsBytesUsed,
      formattedSize: `${sizeMb} MB Persistent OPFS Disk`,
    };
  }

  public getStatus(): {
    isReady: boolean;
    isInitializing: boolean;
    tableCount: number;
    opfsSupported: boolean;
    lastInitError: string | null;
  } {
    return {
      isReady: this.isReady,
      isInitializing: this.isInitializing,
      tableCount: this.registeredTables.size,
      opfsSupported: this.opfsSupported,
      lastInitError: this.lastInitError,
    };
  }

  private async inspectTableFromDuckDB(cleanName: string): Promise<{
    columns: { name: string; type: string }[];
    rowCount: number;
  }> {
    if (!this.conn) throw new Error("DuckDB connection is not open.");
    const quoted = quoteIdent(cleanName);
    const [desc, cnt] = await Promise.all([
      this.conn.query(`DESCRIBE ${quoted}`),
      this.conn.query(`SELECT COUNT(*)::BIGINT AS total_rows FROM ${quoted}`),
    ]);

    const columns: { name: string; type: string }[] = [];
    for (let i = 0; i < desc.numRows; i++) {
      const cName = String(desc.getChild("column_name")?.get(i) ?? "");
      const cType = String(desc.getChild("column_type")?.get(i) ?? "VARCHAR");
      if (cName) columns.push({ name: cName, type: cType });
    }

    const rawCount = cnt.getChild("total_rows")?.get(0);
    const rowCount = Number(normalizeArrowValue(rawCount) ?? 0);
    return { columns, rowCount: Number.isFinite(rowCount) ? rowCount : 0 };
  }

  private estimateScannedRows(sql: string, outputRows: number): number {
    // Collect CTE names so they are not treated as base tables
    const cteNames = new Set<string>();
    const cteRegex = /(?:WITH|,)\s*(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+AS\s*\(/gi;
    let m: RegExpExecArray | null;
    while ((m = cteRegex.exec(sql)) !== null) {
      const name = (m[1] || m[2] || "").toLowerCase();
      if (name) cteNames.add(name);
    }

    const referenced = new Set<string>();
    const fromJoinRegex = /\b(?:FROM|JOIN)\s+(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))/gi;
    while ((m = fromJoinRegex.exec(sql)) !== null) {
      const rawName = m[1] || m[2] || "";
      const key = rawName.toLowerCase();
      if (!key || cteNames.has(key)) continue;
      if (this.registeredTables.has(key)) {
        referenced.add(key);
      } else {
        const sanitized = sanitizeIdentifier(rawName);
        if (this.registeredTables.has(sanitized)) referenced.add(sanitized);
      }
    }

    if (referenced.size === 0) return outputRows;
    let total = 0;
    for (const t of referenced) {
      total += this.registeredTables.get(t)?.rowCount || 0;
    }
    return total > 0 ? total : outputRows;
  }

  /**
   * Registers a dataset under all standard Studio aliases:
   * `dataset`, `df`, `data`, `workspace_dataset`, and the sanitized dataset name.
   */
  public async registerDatasetAliases(
    data: Record<string, any>[],
    datasetName?: string
  ): Promise<DuckDBTableInfo> {
    const baseInfo = await this.registerTableFromJson("dataset", data);
    const aliases = new Set<string>(["df", "data", "workspace_dataset"]);
    if (datasetName) {
      const cleaned = sanitizeIdentifier(datasetName);
      if (cleaned && cleaned !== "dataset") {
        aliases.add(cleaned);
      }
    }

    for (const alias of aliases) {
      this.inMemoryFallbackData.set(alias, data);
      this.registeredTables.set(alias, { ...baseInfo, name: alias });
    }

    if (this.db && this.conn && data && data.length > 0) {
      for (const alias of aliases) {
        try {
          await this.conn.query(`CREATE OR REPLACE VIEW "${alias}" AS SELECT * FROM "dataset";`);
        } catch (err) {
          clientLogger.warn("duckdb.alias_view_skipped", { alias, error: err instanceof Error ? err.message : String(err) });
        }
      }
    }

    return baseInfo;
  }

  /**
   * Registers a JSON dataset as an in-memory SQL table in DuckDB.
   */
  public async registerTableFromJson(
    tableName: string,
    data: Record<string, any>[],
    options?: { skipOpfsPersist?: boolean; sourceType?: "InMemory" | "JSON"; isDemo?: boolean }
  ): Promise<DuckDBTableInfo> {
    const cleanName = sanitizeIdentifier(tableName);

    if (!data || data.length === 0) {
      const emptyInfo: DuckDBTableInfo = {
        name: cleanName,
        rowCount: 0,
        columnCount: 0,
        columns: [],
        sizeEstimate: "0 KB",
        sourceType: options?.sourceType || "JSON",
        isDemo: options?.isDemo,
      };
      this.inMemoryFallbackData.set(cleanName, []);
      this.registeredTables.set(cleanName, emptyInfo);
      return emptyInfo;
    }

    const jsonStr = JSON.stringify(data);
    const byteSize = new TextEncoder().encode(jsonStr).byteLength;
    const maxWasmBytes = 250 * 1024 * 1024;
    if (byteSize > maxWasmBytes) {
      throw new Error(
        `WASM_MEMORY_LIMIT_EXCEEDED: JSON payload (${(byteSize / 1024 / 1024).toFixed(1)} MB) exceeds 250MB browser WASM safety limit.`
      );
    }

    const fallbackColumns = inferJsonSchema(data);
    const info: DuckDBTableInfo = {
      name: cleanName,
      rowCount: data.length,
      columnCount: fallbackColumns.length,
      columns: fallbackColumns,
      sizeEstimate: formatBytes(byteSize),
      sourceType: options?.sourceType || "InMemory",
      isDemo: options?.isDemo,
    };

    const ready = await this.init();
    if (ready && this.db && this.conn) {
      const fileName = `${cleanName}.json`;
      await this.db.registerFileText(fileName, jsonStr);
      await this.conn.query(
        `CREATE OR REPLACE TABLE ${quoteIdent(cleanName)} AS SELECT * FROM read_json_auto('${fileName.replace(/'/g, "''")}');`
      );
      try {
        const inspected = await this.inspectTableFromDuckDB(cleanName);
        if (inspected.columns.length > 0) {
          info.columns = inspected.columns;
          info.columnCount = inspected.columns.length;
        }
        info.rowCount = inspected.rowCount;
      } catch (err) {
        clientLogger.warn("duckdb.json_inspect_failed", {
          table: cleanName,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      this.inMemoryFallbackData.set(cleanName, data);
      this.registeredTables.set(cleanName, info);

      if (!options?.skipOpfsPersist && !options?.isDemo) {
        this.persistToOpfs(fileName, jsonStr).catch((err) => {
          clientLogger.warn("duckdb.opfs_persist_json_failed", { table: cleanName, error: String(err) });
        });
      }
      return info;
    }

    throw new Error(
      `DUCKDB_UNAVAILABLE: DuckDB-WASM could not initialize${this.lastInitError ? ` (${this.lastInitError})` : ""}.`
    );
  }

  /**
   * Registers raw CSV text directly into DuckDB WASM Virtual File System.
   */
  public async registerTableFromCsv(
    tableName: string,
    csvContent: string,
    options?: { skipOpfsPersist?: boolean }
  ): Promise<DuckDBTableInfo> {
    const cleanName = sanitizeIdentifier(tableName);
    const byteSize = new TextEncoder().encode(csvContent).byteLength;
    const maxWasmBytes = 250 * 1024 * 1024;

    if (byteSize > maxWasmBytes) {
      throw new Error(
        `WASM_MEMORY_LIMIT_EXCEEDED: CSV payload (${(byteSize / 1024 / 1024).toFixed(1)} MB) exceeds 250MB browser WASM safety limit.`
      );
    }

    const ready = await this.init();
    if (!ready || !this.db || !this.conn) {
      throw new Error(
        `DUCKDB_UNAVAILABLE: DuckDB-WASM could not initialize${this.lastInitError ? ` (${this.lastInitError})` : ""}.`
      );
    }

    const fileName = `${cleanName}.csv`;
    await this.db.registerFileText(fileName, csvContent);
    await this.conn.query(
      `CREATE OR REPLACE TABLE ${quoteIdent(cleanName)} AS SELECT * FROM read_csv_auto('${fileName.replace(/'/g, "''")}');`
    );

    const inspected = await this.inspectTableFromDuckDB(cleanName);
    const info: DuckDBTableInfo = {
      name: cleanName,
      rowCount: inspected.rowCount,
      columnCount: inspected.columns.length,
      columns: inspected.columns,
      sizeEstimate: formatBytes(byteSize),
      sourceType: "CSV",
    };

    this.registeredTables.set(cleanName, info);
    if (!options?.skipOpfsPersist) {
      this.persistToOpfs(fileName, csvContent).catch((err) => {
        clientLogger.warn("duckdb.opfs_persist_csv_failed", { table: cleanName, error: String(err) });
      });
    }
    return info;
  }

  /**
   * Registers a binary Parquet file directly into DuckDB WASM using registerFileBuffer + read_parquet.
   */
  public async registerTableFromParquet(
    tableName: string,
    buffer: Uint8Array,
    options?: { skipOpfsPersist?: boolean }
  ): Promise<DuckDBTableInfo> {
    const cleanName = sanitizeIdentifier(tableName);
    const maxWasmBytes = 250 * 1024 * 1024;

    if (buffer.byteLength > maxWasmBytes) {
      throw new Error(
        `WASM_MEMORY_LIMIT_EXCEEDED: Parquet payload (${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB) exceeds 250MB browser WASM safety limit.`
      );
    }

    const ready = await this.init();
    if (!ready || !this.db || !this.conn) {
      throw new Error(
        `DUCKDB_UNAVAILABLE: DuckDB-WASM could not initialize${this.lastInitError ? ` (${this.lastInitError})` : ""}.`
      );
    }

    const fileName = `${cleanName}.parquet`;
    await this.db.registerFileBuffer(fileName, buffer);
    await this.conn.query(
      `CREATE OR REPLACE TABLE ${quoteIdent(cleanName)} AS SELECT * FROM read_parquet('${fileName.replace(/'/g, "''")}');`
    );

    const inspected = await this.inspectTableFromDuckDB(cleanName);
    const info: DuckDBTableInfo = {
      name: cleanName,
      rowCount: inspected.rowCount,
      columnCount: inspected.columns.length,
      columns: inspected.columns,
      sizeEstimate: formatBytes(buffer.byteLength),
      sourceType: "Parquet",
    };

    this.registeredTables.set(cleanName, info);
    if (!options?.skipOpfsPersist) {
      this.persistToOpfs(fileName, buffer).catch((err) => {
        clientLogger.warn("duckdb.opfs_persist_parquet_failed", { table: cleanName, error: String(err) });
      });
    }
    return info;
  }

  /**
   * Drops a table or view from DuckDB memory, registry, and OPFS.
   */
  public async dropTable(tableName: string): Promise<void> {
    const cleanName = sanitizeIdentifier(tableName);
    if (this.conn) {
      try {
        await this.conn.query(`DROP TABLE IF EXISTS ${quoteIdent(cleanName)};`);
      } catch {
        // may be a view
      }
      try {
        await this.conn.query(`DROP VIEW IF EXISTS ${quoteIdent(cleanName)};`);
      } catch {
        // ignore
      }
    }
    this.registeredTables.delete(cleanName);
    this.inMemoryFallbackData.delete(cleanName);
    await this.removeFromOpfs(cleanName);
  }

  /**
   * Computes real vectorized table quality metrics directly via DuckDB SQL.
   */
  public async computeTableQuality(tableName: string): Promise<DuckDBTableQuality> {
    const cleanName = sanitizeIdentifier(tableName);
    const ready = await this.init();
    if (!ready || !this.conn) {
      throw new Error("DUCKDB_UNAVAILABLE: DuckDB-WASM is not initialized.");
    }

    const quotedTable = quoteIdent(cleanName);
    const { columns, rowCount } = await this.inspectTableFromDuckDB(cleanName);
    const totalCols = columns.length;
    const totalCells = rowCount * totalCols;
    const numericCols = columns.filter((c) => isNumericDuckDBType(c.type)).map((c) => c.name);

    if (rowCount === 0 || totalCols === 0) {
      return {
        tableName: cleanName,
        totalRows: rowCount,
        totalCols,
        totalCells,
        nullCells: 0,
        nullPct: 0,
        duplicateRows: 0,
        duplicatePct: 0,
        numericCols,
        outlierCount: 0,
        outlierPct: 0,
        completenessScore: 0,
        uniquenessScore: 0,
        qualityScore: 0,
        confidenceScore: 0,
        computedBySql: true,
      };
    }

    // 1. Exact null/null-like cell count
    const nullExprs = columns.map((c) => {
      const col = quoteIdent(c.name);
      if (isStringDuckDBType(c.type)) {
        return `SUM(CASE WHEN ${col} IS NULL OR TRIM(CAST(${col} AS VARCHAR)) = '' OR LOWER(TRIM(CAST(${col} AS VARCHAR))) IN ('null','nan','n/a','na','none','undefined') THEN 1 ELSE 0 END)`;
      }
      return `SUM(CASE WHEN ${col} IS NULL THEN 1 ELSE 0 END)`;
    });

    const nullRes = await this.conn.query(
      `SELECT (${nullExprs.join(" + ")})::BIGINT AS null_cells FROM ${quotedTable}`
    );
    const nullCells = Number(normalizeArrowValue(nullRes.getChild("null_cells")?.get(0)) ?? 0);
    const nullPct = totalCells > 0 ? Math.min(100, (nullCells / totalCells) * 100) : 0;

    // 2. Exact duplicate row count via DISTINCT
    const distinctRes = await this.conn.query(
      `SELECT COUNT(*)::BIGINT AS distinct_rows FROM (SELECT DISTINCT * FROM ${quotedTable})`
    );
    const distinctRows = Number(normalizeArrowValue(distinctRes.getChild("distinct_rows")?.get(0)) ?? rowCount);
    const duplicateRows = Math.max(0, rowCount - distinctRows);
    const duplicatePct = rowCount > 0 ? (duplicateRows / rowCount) * 100 : 0;

    // 3. Vectorized Tukey IQR outliers across numeric columns (when rowCount >= 8)
    let outlierCount = 0;
    let totalNumericValues = 0;
    if (numericCols.length > 0 && rowCount >= 8) {
      const boundExprs = numericCols.map((name, i) => {
        const col = quoteIdent(name);
        return `QUANTILE_CONT(CAST(${col} AS DOUBLE), 0.25) AS q1_${i}, QUANTILE_CONT(CAST(${col} AS DOUBLE), 0.75) AS q3_${i}`;
      });
      const boundsRes = await this.conn.query(`SELECT ${boundExprs.join(", ")} FROM ${quotedTable}`);

      const countExprs: string[] = [];
      const nonNullExprs: string[] = [];
      numericCols.forEach((name, i) => {
        const col = quoteIdent(name);
        const rawQ1 = normalizeArrowValue(boundsRes.getChild(`q1_${i}`)?.get(0));
        const rawQ3 = normalizeArrowValue(boundsRes.getChild(`q3_${i}`)?.get(0));
        const q1 = rawQ1 === null || rawQ1 === undefined ? NaN : Number(rawQ1);
        const q3 = rawQ3 === null || rawQ3 === undefined ? NaN : Number(rawQ3);
        if (Number.isFinite(q1) && Number.isFinite(q3) && q3 > q1) {
          const iqr = q3 - q1;
          const lo = q1 - 1.5 * iqr;
          const hi = q3 + 1.5 * iqr;
          countExprs.push(
            `SUM(CASE WHEN CAST(${col} AS DOUBLE) < ${lo} OR CAST(${col} AS DOUBLE) > ${hi} THEN 1 ELSE 0 END)`
          );
          nonNullExprs.push(`COUNT(${col})`);
        }
      });

      if (countExprs.length > 0) {
        const outRes = await this.conn.query(
          `SELECT (${countExprs.join(" + ")})::BIGINT AS outlier_cnt, (${nonNullExprs.join(" + ")})::BIGINT AS num_cnt FROM ${quotedTable}`
        );
        outlierCount = Number(normalizeArrowValue(outRes.getChild("outlier_cnt")?.get(0)) ?? 0);
        totalNumericValues = Number(normalizeArrowValue(outRes.getChild("num_cnt")?.get(0)) ?? 0);
      }
    }

    const outlierPct = totalNumericValues > 0 ? Math.min(100, (outlierCount / totalNumericValues) * 100) : 0;

    // Unified, non-double-counted quality score (0-100)
    const completenessScore = Math.max(0, Math.min(100, Math.round((1 - nullPct / 100) * 1000) / 10));
    const uniquenessScore = Math.max(0, Math.min(100, Math.round((1 - duplicatePct / 100) * 1000) / 10));
    const nullPenalty = Math.min(45, nullPct * 0.9);
    const dupPenalty = Math.min(25, duplicatePct * 0.5);
    const outlierPenalty = Math.min(18, outlierPct * 1.2);
    const qualityScore = Math.max(0, Math.min(100, Math.round(100 - nullPenalty - dupPenalty - outlierPenalty)));

    // Sample-size-aware statistical reliability confidence
    const sampleFactor = 1 - 1 / Math.sqrt(Math.max(10, rowCount));
    const confidenceScore = Math.round(
      Math.max(40, Math.min(99, sampleFactor * 100 - nullPct * 0.2 - duplicatePct * 0.05))
    );

    return {
      tableName: cleanName,
      totalRows: rowCount,
      totalCols,
      totalCells,
      nullCells,
      nullPct: Number(nullPct.toFixed(2)),
      duplicateRows,
      duplicatePct: Number(duplicatePct.toFixed(2)),
      numericCols,
      outlierCount,
      outlierPct: Number(outlierPct.toFixed(2)),
      completenessScore,
      uniquenessScore,
      qualityScore,
      confidenceScore,
      computedBySql: true,
    };
  }

  /**
   * Executes ANSI SQL directly inside DuckDB WASM.
   * Real SQL errors (syntax, missing column/table, type mismatch) are thrown directly.
   */
  public async query(sqlQuery: string): Promise<DuckDBQueryResult> {
    const startTime = performance.now();
    const cleanSql = sqlQuery.trim().replace(/;+$/, "");

    if (!cleanSql) {
      throw new Error("SQL query is empty.");
    }

    const ready = await this.init();
    if (ready && this.db && this.conn) {
      const arrowResult = await this.conn.query(cleanSql);
      const rows: Record<string, any>[] = [];
      const columns = arrowResult.schema.fields.map((f) => f.name);

      for (let i = 0; i < arrowResult.numRows; i++) {
        const row: Record<string, any> = {};
        for (const col of columns) {
          row[col] = normalizeArrowValue(arrowResult.getChild(col)?.get(i));
        }
        rows.push(row);
      }

      const executionTimeMs = Number((performance.now() - startTime).toFixed(2));
      const scannedRows = this.estimateScannedRows(cleanSql, rows.length);
      return {
        columns,
        rows,
        rowCount: rows.length,
        executionTimeMs,
        scannedRows,
        engine: "DuckDB-WASM-Vectorized",
      };
    }

    throw new Error(
      `DUCKDB_UNAVAILABLE: DuckDB-WASM could not initialize in this browser context${this.lastInitError ? ` (${this.lastInitError})` : ""}.`
    );
  }

  /**
   * Generate EXPLAIN physical execution plan.
   */
  public async explain(sqlQuery: string): Promise<string> {
    const ready = await this.init();
    if (ready && this.conn) {
      const res = await this.conn.query(`EXPLAIN ${sqlQuery.trim().replace(/;+$/, "")}`);
      const planCol = res.schema.fields[1]?.name || res.schema.fields[0]?.name;
      const planText = res.getChild(planCol)?.get(0) || "";
      return String(planText);
    }
    throw new Error("DuckDB engine is not initialized for EXPLAIN.");
  }

  public getTables(): DuckDBTableInfo[] {
    return Array.from(this.registeredTables.values());
  }

  public getRegisteredTables(): DuckDBTableInfo[] {
    return this.getTables();
  }
}

export const duckdbEngine = new DuckDBEngineService();
