import { duckdbEngine } from "./duckdbEngine";
import { useAuthStore } from "@/stores/authStore";

export interface SecurityContext {
  userId?: string;
  userRole?: string;
  tenantId?: string;
  regions?: string[];
}

export interface QueryCostForecast {
  estimatedDataScannedBytes: number;
  estimatedDataScannedFormatted: string;
  cloudWarehouseEstimatedCostUsd: number;
  duckdbEdgeCostUsd: number;
  projectedSavingsUsd: number;
  savingsPercentage: number;
  carbonGramsEstimate: number;
  complexityScore: "LOW" | "MEDIUM" | "HIGH" | "COMPLEX";
  recommendation: string;
  breakdown: {
    scanCostUsd: number;
    computeCostUsd: number;
    egressCostUsd: number;
  };
}

export interface QueryRouteDecision {
  engine: "DuckDB-WASM-Vectorized" | "Cloud-Warehouse-Pushdown" | "Server-OLAP-Streaming" | "MicroVM-Container-Pod";
  targetWarehouse?: "Snowflake" | "Databricks" | "BigQuery" | "ClickHouse" | "PostgreSQL" | "Enterprise-Lakehouse";
  reason: string;
  datasetSizeBytes: number;
  rowCount: number;
  isPushdown: boolean;
  costSavedUsd: number;
  costForecast?: QueryCostForecast;
  partitionsScanned?: number;
  securityEnforced?: {
    clsMaskedColumns: string[];
    rlsFiltersApplied: string[];
  };
}

export interface AdaptiveQueryResult {
  success: boolean;
  columns?: string[];
  rows?: Record<string, any>[];
  rowCount?: number;
  durationMs?: number;
  executionTimeMs?: number;
  scannedRows?: number;
  scannedBytes?: string;
  engine:
    | "DuckDB-WASM-Vectorized"
    | "Cloud-Warehouse-Pushdown"
    | "Server-OLAP-Streaming"
    | "MicroVM-Container-Pod"
    | "local_wasm"
    | "remote_pushdown";
  routeDecision?: QueryRouteDecision;
  costForecast?: QueryCostForecast;
  error?: string;
  plan?: string;
  sourceTable?: string;
}

export interface DatasetProfile {
  id?: string;
  name: string;
  sizeBytes?: number;
  rowCount?: number;
  storageType?: string;
  sourceType?: "InMemory" | "CSV" | "Parquet" | "Snowflake" | "Databricks" | "BigQuery" | "PostgreSQL" | "ClickHouse";
  connectorId?: string;
  remoteWarehouseUrl?: string;
  requiresMicroVM?: boolean;
}

export class AdaptiveQueryRouter {
  private static readonly WASM_MAX_SIZE_BYTES = 250 * 1024 * 1024;
  private static readonly WASM_MAX_ROWS = 1000000;

  /**
   * Routes SQL queries to real in-browser DuckDB-WASM when within browser memory limits,
   * and fails over cleanly to the authenticated server SQL endpoint (/api/v1/notebook/run)
   * when DuckDB-WASM cannot initialize or the dataset exceeds browser WASM limits.
   * Real SQL syntax/catalog errors from DuckDB are surfaced directly instead of being masked.
   */
  public static async execute(
    sql: string,
    datasetProfile?: DatasetProfile,
    datasetRows?: Record<string, any>[],
    securityContext?: SecurityContext
  ): Promise<AdaptiveQueryResult> {
    const startTime = performance.now();
    const cleanSql = sql.trim().replace(/;+$/, "");
    const profile = datasetProfile || {
      name: "dataset",
      sizeBytes: 1024 * 1024,
      rowCount: datasetRows?.length || 0,
      sourceType: "InMemory",
    };
    const userRole = securityContext?.userRole || "Analyst";

    const rowCount = datasetRows?.length || profile.rowCount || 0;
    const sizeBytes = profile.sizeBytes || Math.max(1024, rowCount * 256);
    const isCloudNative =
      ["Snowflake", "Databricks", "BigQuery", "ClickHouse", "PostgreSQL"].includes(profile.sourceType || "") ||
      Boolean(profile.remoteWarehouseUrl);

    const deviceRamGb =
      typeof navigator !== "undefined" && (navigator as any).deviceMemory ? (navigator as any).deviceMemory : 8;
    const effectiveWasmLimit = deviceRamGb < 4 ? 100 * 1024 * 1024 : this.WASM_MAX_SIZE_BYTES;

    const exceedsWasmMemoryBoundary = sizeBytes > effectiveWasmLimit;
    const shouldUsePushdown =
      !datasetRows?.length && (exceedsWasmMemoryBoundary || rowCount > this.WASM_MAX_ROWS || isCloudNative);

    if (!shouldUsePushdown) {
      try {
        if (datasetRows && datasetRows.length > 0) {
          await duckdbEngine.registerDatasetAliases(datasetRows, profile.name);
        }

        const wasmResult = await duckdbEngine.query(cleanSql);
        const execTime = Number((performance.now() - startTime).toFixed(2));
        const { rows: maskedRows, maskedColumns } = this.applyColumnMasking(wasmResult.rows, userRole);

        return {
          success: true,
          columns: wasmResult.columns,
          rows: maskedRows,
          rowCount: wasmResult.rowCount,
          durationMs: execTime,
          executionTimeMs: execTime,
          scannedRows: rowCount || wasmResult.scannedRows,
          engine: "DuckDB-WASM-Vectorized",
          routeDecision: {
            engine: "DuckDB-WASM-Vectorized",
            reason: `Executed in-browser via DuckDB-WASM (${rowCount.toLocaleString()} rows).`,
            datasetSizeBytes: sizeBytes,
            rowCount,
            isPushdown: false,
            costSavedUsd: 0,
            securityEnforced: {
              clsMaskedColumns: maskedColumns,
              rlsFiltersApplied: [],
            },
          },
        };
      } catch (wasmErr: any) {
        const message = wasmErr?.message || String(wasmErr);
        const isUnavailable =
          message.includes("DUCKDB_UNAVAILABLE") ||
          /worker|wasm|instantiate|script-src|csp|importScripts/i.test(message);

        // Surface real DuckDB SQL errors directly so the user (and AI Error Doctor) can fix the query
        if (!isUnavailable) {
          return {
            success: false,
            error: message,
            durationMs: Number((performance.now() - startTime).toFixed(2)),
            executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
            engine: "DuckDB-WASM-Vectorized",
          };
        }
        console.warn("DuckDB-WASM unavailable, failing over to server SQL kernel:", message);
      }
    }

    // Fail over to authenticated server SQL execution (/api/v1/notebook/run)
    try {
      const serverResult = await this.executeServerSql(cleanSql, profile, datasetRows);
      const execTime = Number((performance.now() - startTime).toFixed(2));
      const { rows: maskedRows, maskedColumns } = this.applyColumnMasking(serverResult.rows, userRole);

      return {
        success: true,
        columns: serverResult.columns,
        rows: maskedRows,
        rowCount: maskedRows.length,
        durationMs: execTime,
        executionTimeMs: execTime,
        scannedRows: serverResult.scannedRows || rowCount,
        engine: "Server-OLAP-Streaming",
        routeDecision: {
          engine: "Server-OLAP-Streaming",
          targetWarehouse: (profile.sourceType as any) || "Enterprise-Lakehouse",
          reason: "Executed on Vivexa server SQL kernel.",
          datasetSizeBytes: sizeBytes,
          rowCount,
          isPushdown: true,
          costSavedUsd: 0,
          securityEnforced: {
            clsMaskedColumns: maskedColumns,
            rlsFiltersApplied: [],
          },
        },
      };
    } catch (serverErr: any) {
      return {
        success: false,
        error: serverErr?.message || "SQL query execution failed.",
        durationMs: Number((performance.now() - startTime).toFixed(2)),
        executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
        engine: "Server-OLAP-Streaming",
      };
    }
  }

  /**
   * Applies Column-Level Security (CLS) masking to sensitive columns for non-admin roles.
   */
  private static applyColumnMasking(
    rows: Record<string, any>[],
    userRole: string
  ): { rows: Record<string, any>[]; maskedColumns: string[] } {
    if (!rows || rows.length === 0) return { rows, maskedColumns: [] };
    if (userRole === "Super Admin" || userRole === "Admin" || userRole === "Owner") {
      return { rows, maskedColumns: [] };
    }

    const sensitiveMasks: Record<string, (val: any) => string> = {
      ssn: () => "•••-••-••••",
      credit_card: (v: string) => `••••-••••-••••-${String(v).slice(-4) || "0000"}`,
      password: () => "••••••••",
      secret: () => "••••••••",
    };

    const maskedColSet = new Set<string>();
    const maskedRows = rows.map((row) => {
      const masked = { ...row };
      for (const [key, val] of Object.entries(row)) {
        const lowerKey = key.toLowerCase();
        for (const [pattern, maskFn] of Object.entries(sensitiveMasks)) {
          if (lowerKey.includes(pattern) && val !== null && val !== undefined) {
            masked[key] = maskFn(val);
            maskedColSet.add(key);
          }
        }
      }
      return masked;
    });

    return { rows: maskedRows, maskedColumns: Array.from(maskedColSet) };
  }

  /**
   * Executes SQL via the authenticated /api/v1/notebook/run server endpoint.
   */
  private static async executeServerSql(
    sql: string,
    profile: DatasetProfile,
    datasetRows?: Record<string, any>[]
  ): Promise<{ columns: string[]; rows: Record<string, any>[]; scannedRows?: number }> {
    const token = useAuthStore.getState().session?.access_token;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch("/api/v1/notebook/run", {
      method: "POST",
      headers,
      body: JSON.stringify({
        code: sql,
        type: "sql",
        datasetId: profile.id || "none",
        datasetName: profile.name || "dataset",
        datasetRows: datasetRows && datasetRows.length > 0 ? datasetRows.slice(0, 5000) : undefined,
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.success === false) {
      throw new Error(payload.error || `Server SQL execution failed (HTTP ${response.status}).`);
    }

    const inner = payload.data && !Array.isArray(payload.data) ? payload.data : payload;
    if (inner?.outputType === "error") {
      throw new Error(inner?.error?.message || inner?.text || "Server SQL execution error.");
    }

    const rows: Record<string, any>[] = Array.isArray(inner?.rows)
      ? inner.rows
      : Array.isArray(inner?.data)
        ? inner.data
        : Array.isArray(payload.rows)
          ? payload.rows
          : Array.isArray(payload.data)
            ? payload.data
            : [];
    const columns: string[] = Array.isArray(inner?.columns)
      ? inner.columns
      : Array.isArray(payload.columns)
        ? payload.columns
        : rows.length > 0
          ? Object.keys(rows[0])
          : [];

    return { columns, rows, scannedRows: rows.length };
  }

  /**
   * Estimates query scan complexity for programmatic callers.
   */
  public static forecastCost(sql: string, profile?: DatasetProfile): QueryCostForecast {
    const rawSql = (sql || "").trim().toUpperCase();
    const totalBytes = profile?.sizeBytes || 1024 * 1024;
    let complexity: "LOW" | "MEDIUM" | "HIGH" | "COMPLEX" = "LOW";
    if (rawSql.includes("JOIN")) complexity = "HIGH";
    else if (rawSql.includes("GROUP BY") || rawSql.includes("ORDER BY")) complexity = "MEDIUM";
    if (rawSql.includes("OVER (") || rawSql.includes("PARTITION BY")) complexity = "COMPLEX";

    const scannedMb = totalBytes / (1024 * 1024);
    const formattedSize =
      scannedMb < 1
        ? `${(totalBytes / 1024).toFixed(1)} KB`
        : `${scannedMb.toFixed(1)} MB`;

    return {
      estimatedDataScannedBytes: totalBytes,
      estimatedDataScannedFormatted: formattedSize,
      cloudWarehouseEstimatedCostUsd: 0,
      duckdbEdgeCostUsd: 0,
      projectedSavingsUsd: 0,
      savingsPercentage: 0,
      carbonGramsEstimate: 0,
      complexityScore: complexity,
      recommendation: "Executed locally in DuckDB-WASM.",
      breakdown: { scanCostUsd: 0, computeCostUsd: 0, egressCostUsd: 0 },
    };
  }
}
