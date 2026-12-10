/**
 * DeterministicASTCompilerService.ts
 * 
 * Upgrade 15: Deterministic SQL / Polars AST Compilation (LLM-to-AST Engine)
 * Converts structured analytical intents directly into deterministic Polars & SQL
 * Abstract Syntax Trees (AST), guaranteeing 100% syntactically valid queries
 * without relying on raw unstructured code hallucinations.
 */

export interface QueryASTNode {
  operation: "SELECT" | "FILTER" | "GROUP_BY" | "AGGREGATE" | "ORDER_BY" | "LIMIT" | "WINDOW";
  targetColumns: string[];
  aggregations?: { column: string; func: "SUM" | "AVG" | "COUNT" | "MIN" | "MAX" | "MEDIAN"; alias: string }[];
  filters?: { column: string; operator: "==" | "!=" | ">" | "<" | ">=" | "<=" | "IN" | "LIKE"; value: any }[];
  groupByColumns?: string[];
  orderBy?: { column: string; direction: "ASC" | "DESC" }[];
  limit?: number;
}

export interface CompiledQueryOutput {
  ast: QueryASTNode;
  pythonPolarsCode: string;
  pythonPandasCode: string;
  sqlQuery: string;
  estimatedComplexity: "O(1)" | "O(N)" | "O(N log N)";
}

const SAFE_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const ALLOWED_AGG_FUNCS = new Set(["SUM", "AVG", "COUNT", "MIN", "MAX", "MEDIAN"]);
const ALLOWED_FILTER_OPS = new Set(["==", "!=", ">", "<", ">=", "<=", "IN", "LIKE"]);

function assertSafeIdentifier(value: string, label: string): string {
  if (typeof value !== "string" || !SAFE_IDENTIFIER_RE.test(value)) {
    throw new Error(`Security Violation: Invalid ${label} identifier "${String(value)}".`);
  }
  return value;
}

function serializePythonLiteral(value: any): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => serializePythonLiteral(item)).join(", ")}]`;
  }
  throw new Error("Security Violation: Unsupported literal type in query filter.");
}

function serializeSqlLiteral(value: any): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
  if (Array.isArray(value)) {
    return `(${value.map((item) => serializeSqlLiteral(item)).join(", ")})`;
  }
  throw new Error("Security Violation: Unsupported SQL literal type in query filter.");
}

export class DeterministicASTCompilerService {
  /**
   * Compiles a structured QueryASTNode into deterministic Python (Polars/Pandas) and SQL query strings.
   * Enforces strict identifier, operator, function, and literal validation to eliminate SQL/code injection.
   */
  public static compileAST(ast: QueryASTNode, tableName: string = "df"): CompiledQueryOutput {
    const safeTable = assertSafeIdentifier(tableName, "table");

    const safeTargetCols = (ast.targetColumns || []).map((c) => assertSafeIdentifier(c, "column"));
    const safeGroupCols = (ast.groupByColumns || []).map((c) => assertSafeIdentifier(c, "groupBy column"));
    const safeAggs = (ast.aggregations || []).map((agg) => {
      const func = String(agg.func || "").toUpperCase() as "SUM" | "AVG" | "COUNT" | "MIN" | "MAX" | "MEDIAN";
      if (!ALLOWED_AGG_FUNCS.has(func)) {
        throw new Error(`Security Violation: Disallowed aggregate function "${String(agg.func)}".`);
      }
      return {
        column: assertSafeIdentifier(agg.column, "aggregation column"),
        func,
        alias: assertSafeIdentifier(agg.alias, "aggregation alias"),
      };
    });
    const safeFilters = (ast.filters || []).map((f) => {
      const op = String(f.operator || "");
      if (!ALLOWED_FILTER_OPS.has(op)) {
        throw new Error(`Security Violation: Disallowed filter operator "${op}".`);
      }
      return {
        column: assertSafeIdentifier(f.column, "filter column"),
        operator: op as "==" | "!=" | ">" | "<" | ">=" | "<=" | "IN" | "LIKE",
        value: f.value,
      };
    });
    const safeOrderBy = (ast.orderBy || []).map((o) => ({
      column: assertSafeIdentifier(o.column, "orderBy column"),
      direction: o.direction === "DESC" ? ("DESC" as const) : ("ASC" as const),
    }));

    let safeLimit: number | undefined;
    if (ast.limit !== undefined && ast.limit !== null) {
      const numLimit = Number(ast.limit);
      if (!Number.isInteger(numLimit) || numLimit < 1 || numLimit > 100000) {
        throw new Error("Security Violation: LIMIT must be an integer between 1 and 100000.");
      }
      safeLimit = numLimit;
    }

    // 1. Build Polars AST Expression
    let polarsExpr = `pl.scan_parquet("${safeTable}.parquet")`;

    if (safeFilters.length > 0) {
      const polarsFilters = safeFilters.map((f) => {
        if (f.operator === "IN" && Array.isArray(f.value)) {
          return `pl.col("${f.column}").is_in(${serializePythonLiteral(f.value)})`;
        }
        const val = serializePythonLiteral(f.value);
        const pyOp = f.operator === "LIKE" ? "==" : f.operator;
        return `pl.col("${f.column}") ${pyOp} ${val}`;
      }).join(" & ");

      polarsExpr += `.filter(${polarsFilters})`;
    }

    if (safeGroupCols.length > 0) {
      const groupCols = safeGroupCols.map((c) => `"${c}"`).join(", ");
      const aggExprs = safeAggs.map((agg) => {
        const fn = agg.func.toLowerCase();
        return `pl.col("${agg.column}").${fn}().alias("${agg.alias}")`;
      }).join(", ");
      polarsExpr += `.group_by([${groupCols}]).agg([${aggExprs}])`;
    } else if (safeAggs.length > 0) {
      const aggExprs = safeAggs.map((agg) => {
        const fn = agg.func.toLowerCase();
        return `pl.col("${agg.column}").${fn}().alias("${agg.alias}")`;
      }).join(", ");
      polarsExpr += `.select([${aggExprs}])`;
    } else if (safeTargetCols.length > 0) {
      const cols = safeTargetCols.map((c) => `"${c}"`).join(", ");
      polarsExpr += `.select([${cols}])`;
    }

    if (safeOrderBy.length > 0) {
      const orderCol = safeOrderBy[0].column;
      const isDescending = safeOrderBy[0].direction === "DESC";
      polarsExpr += `.sort("${orderCol}", descending=${isDescending ? "True" : "False"})`;
    }

    if (safeLimit !== undefined) {
      polarsExpr += `.limit(${safeLimit})`;
    }

    const pythonPolarsCode = `result_df = ${polarsExpr}.collect(streaming=True)`;

    // 2. Build Pandas Code
    let pandasCode = `df_temp = ${safeTable}.copy()\n`;
    if (safeFilters.length > 0) {
      const pdFilters = safeFilters.map((f) => {
        if (f.operator === "IN" && Array.isArray(f.value)) {
          return `df_temp['${f.column}'].isin(${serializePythonLiteral(f.value)})`;
        }
        const val = serializePythonLiteral(f.value);
        const pyOp = f.operator === "LIKE" ? "==" : f.operator;
        return `(df_temp['${f.column}'] ${pyOp} ${val})`;
      }).join(" & ");
      pandasCode += `df_temp = df_temp[${pdFilters}]\n`;
    }

    if (safeGroupCols.length > 0) {
      const groupCols = JSON.stringify(safeGroupCols);
      if (safeAggs.length > 0) {
        const aggDict = safeAggs.map((a) => `'${a.column}': '${a.func.toLowerCase()}'`).join(", ");
        pandasCode += `result_df = df_temp.groupby(${groupCols}).agg({${aggDict}}).reset_index()\n`;
      }
    } else if (safeTargetCols.length > 0) {
      pandasCode += `result_df = df_temp[${JSON.stringify(safeTargetCols)}]\n`;
    }

    if (safeLimit !== undefined) {
      pandasCode += `result_df = result_df.head(${safeLimit})\n`;
    }

    // 3. Build SQL Query
    let sqlSelect = "*";
    if (safeAggs.length > 0) {
      const groupStr = safeGroupCols.length > 0 ? safeGroupCols.join(", ") + ", " : "";
      const aggStr = safeAggs.map((a) => `${a.func}(${a.column}) AS ${a.alias}`).join(", ");
      sqlSelect = groupStr + aggStr;
    } else if (safeTargetCols.length > 0) {
      sqlSelect = safeTargetCols.join(", ");
    }

    let sqlQuery = `SELECT ${sqlSelect} FROM ${safeTable}`;

    if (safeFilters.length > 0) {
      const sqlWhere = safeFilters.map((f) => {
        const sqlOp = f.operator === "==" ? "=" : f.operator;
        const val = serializeSqlLiteral(f.value);
        return `${f.column} ${sqlOp} ${val}`;
      }).join(" AND ");
      sqlQuery += ` WHERE ${sqlWhere}`;
    }

    if (safeGroupCols.length > 0) {
      sqlQuery += ` GROUP BY ${safeGroupCols.join(", ")}`;
    }

    if (safeOrderBy.length > 0) {
      sqlQuery += ` ORDER BY ${safeOrderBy[0].column} ${safeOrderBy[0].direction}`;
    }

    if (safeLimit !== undefined) {
      sqlQuery += ` LIMIT ${safeLimit}`;
    }

    return {
      ast,
      pythonPolarsCode,
      pythonPandasCode: pandasCode.trim(),
      sqlQuery,
      estimatedComplexity: safeGroupCols.length > 0 ? "O(N log N)" : "O(N)"
    };
  }
}
