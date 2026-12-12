import dns from "dns/promises";
import net from "net";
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

/**
 * Validates that a SQL query is strictly a single read-only SELECT/WITH statement.
 * Rejects DDL, DML, multi-statement chaining, and dangerous server-side functions.
 */
export function validateReadOnlySql(rawSql: string): { valid: boolean; sql: string; reason?: string } {
  const cleaned = String(rawSql || "").trim().replace(/;+\s*$/, "");
  if (!cleaned) {
    return { valid: false, sql: "", reason: "SQL query is required." };
  }
  if (cleaned.length > 10_000) {
    return { valid: false, sql: "", reason: "SQL query exceeds 10,000 character safety cap." };
  }
  if (cleaned.includes(";")) {
    return { valid: false, sql: "", reason: "Multi-statement SQL queries are blocked for read-only connectors." };
  }
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    return { valid: false, sql: "", reason: "Only read-only SELECT or WITH queries are permitted." };
  }

  const forbidden =
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|GRANT|REVOKE|COPY|VACUUM|EXECUTE|EXEC|CALL|MERGE|ATTACH|DETACH|PRAGMA|SET\s+ROLE|INTO\s+OUTFILE|LOAD_FILE|pg_read_file|pg_ls_dir|pg_write_file|lo_import|lo_export|dblink|xp_cmdshell|sp_configure|OPENROWSET)\b/i;
  if (forbidden.test(cleaned)) {
    return {
      valid: false,
      sql: "",
      reason: "Write operations, DDL, or privileged system functions are forbidden in read-only connectors.",
    };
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
