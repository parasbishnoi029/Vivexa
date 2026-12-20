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
}

function sanitizeIdentifier(raw: string): string {
  const cleaned = String(raw || "dataset")
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  if (!cleaned) return "dataset";
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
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

        await this.restoreTablesFromOpfs();
        return true;
      } catch (err) {
        clientLogger.warn("duckdb.worker_init_failed", { error: err instanceof Error ? err.message : String(err) });
        this.isReady = false;
        this.isInitializing = false;
        this.initPromise = null;
        return false;
      }
    })();

    return this.initPromise;
  }

  public async persistToOpfs(filename: string, content: string): Promise<boolean> {
    if (!this.opfsSupported) return false;
    try {
      const root = await navigator.storage.getDirectory();
      const vivexaDir = await root.getDirectoryHandle("vivexa_tables", { create: true });
      const fileHandle = await vivexaDir.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(content);
      await writable.close();
      this.opfsBytesUsed += content.length;
      return true;
    } catch {
      return false;
    }
  }

  private async restoreTablesFromOpfs(): Promise<void> {
    if (!this.opfsSupported || !this.db || !this.conn) return;
    try {
      const root = await navigator.storage.getDirectory();
      const vivexaDir = await root.getDirectoryHandle("vivexa_tables", { create: true });

      for await (const entry of (vivexaDir as any).values()) {
        if (entry.kind === "file") {
          const file = await entry.getFile();
          const text = await file.text();
          const tableName = entry.name.replace(/\.(json|csv)$/, "");

          if (entry.name.endsWith(".json")) {
            const data = JSON.parse(text);
            await this.registerTableFromJson(tableName, data);
          } else if (entry.name.endsWith(".csv")) {
            await this.registerTableFromCsv(tableName, text);
          }
          this.opfsBytesUsed += file.size;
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

  public getStatus(): { isReady: boolean; isInitializing: boolean; tableCount: number } {
    return {
      isReady: this.isReady,
      isInitializing: this.isInitializing,
      tableCount: this.registeredTables.size,
    };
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
    data: Record<string, any>[]
  ): Promise<DuckDBTableInfo> {
    const cleanName = sanitizeIdentifier(tableName);
    this.inMemoryFallbackData.set(cleanName, data || []);

    if (!data || data.length === 0) {
      const emptyInfo: DuckDBTableInfo = {
        name: cleanName,
        rowCount: 0,
        columnCount: 0,
        columns: [],
        sizeEstimate: "0 KB",
        sourceType: "JSON",
      };
      this.registeredTables.set(cleanName, emptyInfo);
      return emptyInfo;
    }

    const firstRow = data[0];
    const columns = Object.keys(firstRow).map((key) => {
      const val = firstRow[key];
      let type = "VARCHAR";
      if (typeof val === "number") {
        type = Number.isInteger(val) ? "BIGINT" : "DOUBLE";
      } else if (typeof val === "boolean") {
        type = "BOOLEAN";
      } else if (val instanceof Date) {
        type = "TIMESTAMP";
      }
      return { name: key, type };
    });

    const info: DuckDBTableInfo = {
      name: cleanName,
      rowCount: data.length,
      columnCount: columns.length,
      columns,
      sizeEstimate: `${Math.max(1, Math.round(JSON.stringify(data).length / 1024)).toLocaleString()} KB`,
      sourceType: "InMemory",
    };
    this.registeredTables.set(cleanName, info);

    try {
      await this.init();
      if (this.db && this.conn) {
        const jsonStr = JSON.stringify(data);
        const fileName = `${cleanName}.json`;
        await this.db.registerFileText(fileName, jsonStr);
        await this.conn.query(
          `CREATE OR REPLACE TABLE "${cleanName}" AS SELECT * FROM read_json_auto('${fileName}');`
        );
        // Inspect actual DuckDB inferred column types
        try {
          const desc = await this.conn.query(`DESCRIBE "${cleanName}"`);
          const inferredCols: { name: string; type: string }[] = [];
          for (let i = 0; i < desc.numRows; i++) {
            const cName = String(desc.getChild("column_name")?.get(i) ?? "");
            const cType = String(desc.getChild("column_type")?.get(i) ?? "VARCHAR");
            if (cName) inferredCols.push({ name: cName, type: cType });
          }
          if (inferredCols.length > 0) {
            info.columns = inferredCols;
            info.columnCount = inferredCols.length;
            this.registeredTables.set(cleanName, info);
          }
        } catch {
          // keep JS-inferred schema
        }
        this.persistToOpfs(fileName, jsonStr).catch(() => {});
      }
    } catch (e) {
      clientLogger.warn("duckdb.table_register_failed", { table: cleanName, error: e instanceof Error ? e.message : String(e) });
    }

    return info;
  }

  /**
   * Registers raw CSV text directly into DuckDB WASM Virtual File System.
   */
  public async registerTableFromCsv(
    tableName: string,
    csvContent: string
  ): Promise<DuckDBTableInfo> {
    const cleanName = sanitizeIdentifier(tableName);
    const byteSize = new TextEncoder().encode(csvContent).length;
    const maxWasmBytes = 250 * 1024 * 1024;

    if (byteSize > maxWasmBytes) {
      throw new Error(
        `WASM_MEMORY_LIMIT_EXCEEDED: CSV payload (${(byteSize / 1024 / 1024).toFixed(1)} MB) exceeds 250MB browser WASM safety limit.`
      );
    }

    const lines = csvContent.trim().split("\n");
    const headers =
      lines[0]?.split(",").map((h, i) => h.trim().replace(/^["']|["']$/g, "") || `column_${i + 1}`) || [];
    const rowCount = Math.max(0, lines.length - 1);

    const info: DuckDBTableInfo = {
      name: cleanName,
      rowCount,
      columnCount: headers.length,
      columns: headers.map((h, i) => ({ name: h || `column_${i + 1}`, type: "VARCHAR" })),
      sizeEstimate: `${Math.max(1, Math.round(csvContent.length / 1024)).toLocaleString()} KB`,
      sourceType: "CSV",
    };
    this.registeredTables.set(cleanName, info);

    try {
      await this.init();
      if (this.db && this.conn) {
        const fileName = `${cleanName}.csv`;
        await this.db.registerFileText(fileName, csvContent);
        await this.conn.query(
          `CREATE OR REPLACE TABLE "${cleanName}" AS SELECT * FROM read_csv_auto('${fileName}');`
        );
        this.persistToOpfs(fileName, csvContent).catch(() => {});
      }
    } catch (e) {
      clientLogger.warn("duckdb.csv_register_failed", { table: cleanName, error: e instanceof Error ? e.message : String(e) });
    }

    return info;
  }

  /**
   * Executes ANSI SQL directly inside DuckDB WASM.
   * When DuckDB is initialized, real SQL errors (syntax, missing column/table, type mismatch)
   * are thrown directly instead of being masked by a fallback parser.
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
      return {
        columns,
        rows,
        rowCount: rows.length,
        executionTimeMs,
        scannedRows: rows.length,
        engine: "DuckDB-WASM-Vectorized",
      };
    }

    throw new Error("DUCKDB_UNAVAILABLE: DuckDB-WASM could not initialize in this browser context.");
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
