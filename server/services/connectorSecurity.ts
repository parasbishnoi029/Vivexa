import dns from "dns/promises";
import net from "net";
import sqlParserPkg from "node-sql-parser";
import { isBlockedIpLiteral } from "../routes/sso";

export const MAX_CONNECTOR_ROWS = 100_000;
export const API_PREVIEW_ROW_CAP = 5_000;

export class ConnectorHttpError extends Error {
  public statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const SqlParserCtor = (sqlParserPkg as any)?.Parser || (sqlParserPkg as any)?.default?.Parser;
const sqlAstParser = SqlParserCtor ? new SqlParserCtor() : null;

const FORBIDDEN_SQL_FUNCTIONS = new Set([
  "pg_read_file",
  "pg_read_binary_file",
  "pg_ls_dir",
  "pg_write_file",
  "pg_stat_file",
  "lo_import",
  "lo_export",
  "dblink",
  "dblink_exec",
  "dblink_connect",
  "xp_cmdshell",
  "sp_configure",
  "load_file",
  "load_extension",
  "openrowset",
  "opendatasource",
]);

function stripSqlCommentsAndLiterals(sql: string): string {
  return sql
    .replace(/--[^\r\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:''|[^'])*'/g, " '' ");
}

function astContainsForbiddenFunction(node: unknown, depth = 0): string | null {
  if (!node || typeof node !== "object" || depth > 40) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = astContainsForbiddenFunction(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  if (rec.type === "function") {
    const rawName = rec.name as Record<string, any> | string | undefined;
    let fnName = "";
    if (typeof rawName === "string") {
      fnName = rawName;
    } else if (rawName && Array.isArray(rawName.name) && rawName.name.length > 0) {
      const last = rawName.name[rawName.name.length - 1];
      fnName = String(last?.value || last || "");
    } else if (rawName && typeof rawName.value === "string") {
      fnName = rawName.value;
    }
    if (fnName && FORBIDDEN_SQL_FUNCTIONS.has(fnName.toLowerCase())) {
      return fnName.toLowerCase();
    }
  }
  for (const val of Object.values(rec)) {
    const hit = astContainsForbiddenFunction(val, depth + 1);
    if (hit) return hit;
  }
  return null;
}

/**
 * Validates that a SQL query is strictly a single read-only SELECT/WITH statement.
 * Uses AST parsing via `node-sql-parser` across PostgreSQL/MySQL/TSQL/SQLite dialects,
 * paired with comment-stripped keyword checks to block DDL, DML, multi-statement chaining,
 * and dangerous server-side functions.
 */
export function validateReadOnlySql(rawSql: string): { valid: boolean; sql: string; reason?: string } {
  const cleaned = String(rawSql || "").trim().replace(/;+\s*$/, "");
  if (!cleaned) {
    return { valid: false, sql: "", reason: "SQL query is required." };
  }
  if (cleaned.length > 10_000) {
    return { valid: false, sql: "", reason: "SQL query exceeds 10,000 character safety cap." };
  }

  const scrubbed = stripSqlCommentsAndLiterals(cleaned);
  if (scrubbed.includes(";")) {
    return { valid: false, sql: "", reason: "Multi-statement SQL queries are blocked for read-only connectors." };
  }
  if (!/^\s*(SELECT|WITH)\b/i.test(scrubbed)) {
    return { valid: false, sql: "", reason: "Only read-only SELECT or WITH queries are permitted." };
  }

  const forbidden =
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|GRANT|REVOKE|COPY|VACUUM|EXECUTE|EXEC|CALL|MERGE|ATTACH|DETACH|PRAGMA|SET\s+ROLE|INTO\s+OUTFILE|LOAD_FILE|LOAD_EXTENSION|PG_READ_FILE|PG_READ_BINARY_FILE|PG_LS_DIR|PG_WRITE_FILE|PG_STAT_FILE|LO_IMPORT|LO_EXPORT|DBLINK|XP_CMDSHELL|SP_CONFIGURE|OPENROWSET|OPENDATASOURCE)\b/i;
  if (forbidden.test(scrubbed)) {
    return {
      valid: false,
      sql: "",
      reason: "Write operations, DDL, or privileged system functions are forbidden in read-only connectors.",
    };
  }

  if (sqlAstParser) {
    const dialects = ["postgresql", "mysql", "transactsql", "sqlite", "snowflake", "bigquery"];
    let parsedAst: unknown = null;
    for (const database of dialects) {
      try {
        parsedAst = sqlAstParser.astify(cleaned, { database });
        break;
      } catch {
        // Try next dialect
      }
    }

    if (!parsedAst) {
      return {
        valid: false,
        sql: "",
        reason: "SQL query could not be parsed as a valid read-only SELECT/WITH statement in supported dialects.",
      };
    }

    const statements = Array.isArray(parsedAst) ? parsedAst : [parsedAst];
    if (statements.length !== 1) {
      return {
        valid: false,
        sql: "",
        reason: "Multi-statement SQL queries are blocked for read-only connectors.",
      };
    }
    const stmt = statements[0] as Record<string, unknown> | null;
    const stmtType = String(stmt?.type || "").toLowerCase();
    if (stmtType !== "select") {
      return {
        valid: false,
        sql: "",
        reason: `Statement type '${stmtType || "unknown"}' is forbidden. Only read-only SELECT/WITH queries are allowed.`,
      };
    }
    const badFn = astContainsForbiddenFunction(stmt);
    if (badFn) {
      return {
        valid: false,
        sql: "",
        reason: `Privileged function '${badFn}()' is forbidden in read-only connectors.`,
      };
    }
  }

  return { valid: true, sql: cleaned };
}

/**
 * Blocks requests targeting cloud metadata endpoints, loopback, link-local, or private RFC-1918/CGNAT ranges,
 * including post-DNS-resolution IP validation to block DNS rebinding.
 */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedIpLiteral(host);
  }
  return false;
}

export async function assertConnectorHostPublic(hostname: string): Promise<void> {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (isBlockedHost(host)) {
    throw new ConnectorHttpError(
      403,
      "Connection to private RFC-1918, loopback, link-local, or cloud metadata hosts is blocked."
    );
  }
  if (net.isIP(host)) {
    if (isBlockedIpLiteral(host)) {
      throw new ConnectorHttpError(403, "Connection to private or restricted IP addresses is blocked.");
    }
    return;
  }
  let resolved: Array<{ address: string; family: number }> = [];
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new ConnectorHttpError(400, `Unable to resolve database host: ${host}`);
  }
  if (!resolved.length) {
    throw new ConnectorHttpError(400, `No DNS records resolved for host: ${host}`);
  }
  for (const entry of resolved) {
    if (isBlockedIpLiteral(entry.address)) {
      throw new ConnectorHttpError(
        403,
        "Database hostname resolved to a blocked private RFC-1918, loopback, or metadata IP address."
      );
    }
  }
}
