export type WarehouseDialect =
  | "postgres"
  | "snowflake"
  | "bigquery"
  | "redshift"
  | "databricks"
  | "mysql";

export interface PushdownAggregateRequest {
  dialect: WarehouseDialect;
  tableName: string;
  dimensionCol: string;
  measureCol: string;
  agg: "SUM" | "AVG" | "COUNT" | "MIN" | "MAX";
  dateCol?: string | null;
  limit?: number;
}

export interface PushdownPlan {
  dialect: WarehouseDialect;
  sql: string;
  strategy: "warehouse_pushdown" | "in_memory_ipc";
  rationale: string;
}

function quoteIdent(ident: string, dialect: WarehouseDialect): string {
  const safe = String(ident || "").replace(/[^a-zA-Z0-9_]/g, "");
  if (!safe) {
    throw new Error(`Invalid SQL identifier: "${ident}"`);
  }
  if (dialect === "bigquery" || dialect === "mysql" || dialect === "databricks") {
    return `\`${safe}\``;
  }
  return `"${safe}"`;
}

function quoteTable(table: string, dialect: WarehouseDialect): string {
  const parts = String(table || "")
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) throw new Error("Table name is required for warehouse pushdown.");
  return parts.map((p) => quoteIdent(p, dialect)).join(".");
}

/**
 * Generates safe, dialect-accurate read-only aggregation SQL so large enterprise
 * datasets (>100K rows) execute inside Snowflake/BigQuery/Postgres instead of
 * shipping raw rows into browser DuckDB/SQLite WASM memory.
 */
export function buildWarehousePushdownPlan(
  req: PushdownAggregateRequest,
  estimatedRowCount = 0
): PushdownPlan {
  const allowedAgg = new Set(["SUM", "AVG", "COUNT", "MIN", "MAX"]);
  const agg = allowedAgg.has(req.agg) ? req.agg : "SUM";
  const limit = Math.max(1, Math.min(500, Math.floor(req.limit ?? 50)));

  const tbl = quoteTable(req.tableName, req.dialect);
  const dim = quoteIdent(req.dimensionCol, req.dialect);
  const mea = quoteIdent(req.measureCol, req.dialect);
  const valExpr = agg === "COUNT" ? `COUNT(*)` : `${agg}(${mea})`;

  const dateOrder = req.dateCol
    ? `, MIN(${quoteIdent(req.dateCol, req.dialect)}) AS first_seen, MAX(${quoteIdent(req.dateCol, req.dialect)}) AS last_seen`
    : "";

  const sql = `SELECT ${dim} AS dimension, ${valExpr} AS metric_value, COUNT(*) AS row_count${dateOrder}\nFROM ${tbl}\nGROUP BY 1\nORDER BY 2 DESC\nLIMIT ${limit};`;

  const shouldPushDown = estimatedRowCount >= 100_000;
  return {
    dialect: req.dialect,
    sql,
    strategy: shouldPushDown ? "warehouse_pushdown" : "in_memory_ipc",
    rationale: shouldPushDown
      ? `Estimated ${estimatedRowCount.toLocaleString()} rows exceeds 100K local IPC threshold; push aggregation down to ${req.dialect}.`
      : `Estimated ${estimatedRowCount.toLocaleString()} rows fits safely in local Arrow IPC / WASM cache; pushdown SQL ready when scaled.`,
  };
}
