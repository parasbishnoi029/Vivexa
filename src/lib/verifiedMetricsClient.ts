import { getAuthHeaders } from "@/lib/workspaceApi";

export interface VerifiedMetricRecord {
  id: string;
  name: string;
  formulaSql: string;
  description?: string;
  owner?: string;
  status?: string;
  grain?: string;
  version?: number;
}

export interface VerifiedMetricsBlockResult {
  metrics: VerifiedMetricRecord[];
  promptBlock: string;
}

export async function fetchVerifiedMetricsBlock(
  workspaceId?: string | null
): Promise<VerifiedMetricsBlockResult> {
  try {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    const res = await fetch(`/api/v1/metrics${qs}`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) return { metrics: [], promptBlock: "" };
    const json = await res.json();
    const rawList = Array.isArray(json?.data?.metrics)
      ? json.data.metrics
      : Array.isArray(json?.metrics)
        ? json.metrics
        : [];

    const metrics: VerifiedMetricRecord[] = rawList
      .map((m: Record<string, unknown>) => ({
        id: String(m.id ?? ""),
        name: String(m.name ?? m.label ?? "").trim(),
        formulaSql: String(m.formulaSql ?? m.formula_sql ?? m.sqlExpression ?? m.sql_expression ?? "").trim(),
        description: String(m.description ?? "").trim() || undefined,
        owner: String(m.owner ?? "").trim() || undefined,
        status: String(m.status ?? "verified").trim() || "verified",
        grain: String(m.grain ?? "").trim() || undefined,
        version: Number.isFinite(Number(m.version)) ? Number(m.version) : undefined,
      }))
      .filter((m: VerifiedMetricRecord) => m.name && m.formulaSql);

    if (!metrics.length) return { metrics: [], promptBlock: "" };

    const lines = metrics.slice(0, 20).map((m) => {
      const meta = [m.grain ? `grain=${m.grain}` : "", m.owner ? `owner=${m.owner}` : ""]
        .filter(Boolean)
        .join(", ");
      return `- ${m.name}${meta ? ` (${meta})` : ""}: \`${m.formulaSql}\`${m.description ? ` — ${m.description}` : ""}`;
    });

    const promptBlock = [
      "[GOVERNED METRIC LAYER — ENFORCE THESE EXACT SQL DEFINITIONS]",
      ...lines,
      "Always compute matching KPIs using the exact SQL formulas above and flag any definition drift.",
    ].join("\n");

    return { metrics, promptBlock };
  } catch {
    return { metrics: [], promptBlock: "" };
  }
}

export interface SqlAggregateAst {
  fn: string;
  argRaw: string;
  columns: string[];
  hasDistinct: boolean;
  hasFilter: boolean;
}

export interface MetricDriftWarning {
  metricName: string;
  formulaSql: string;
  reason: string;
  detectedAggregate?: string;
}

const SQL_KEYWORDS = new Set([
  "select", "from", "where", "group", "by", "order", "having", "limit",
  "case", "when", "then", "else", "end", "and", "or", "not", "null", "is",
  "as", "in", "distinct", "true", "false", "cast", "coalesce", "nullif",
  "filter", "over", "partition", "numeric", "float", "int", "integer",
]);

/** Strip SQL line comments (-- ...), block comments, and single-quoted string literals safely. */
function stripSqlNoise(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      out += " ";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }
    if (ch === "'") {
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") { i += 2; continue; }
        if (sql[i] === "'") { i++; break; }
        i++;
      }
      out += " '' ";
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Parse balanced aggregate function calls (SUM, AVG, COUNT, MIN, MAX) into lightweight AST nodes. */
export function parseSqlAggregates(rawSql: string): SqlAggregateAst[] {
  const cleaned = stripSqlNoise(rawSql);
  const results: SqlAggregateAst[] = [];
  const fnRe = /\b(SUM|AVG|COUNT|MIN|MAX)\s*\(/gi;
  let match: RegExpExecArray | null;

  while ((match = fnRe.exec(cleaned)) !== null) {
    const fn = match[1].toUpperCase();
    const startIdx = match.index + match[0].length;
    let depth = 1;
    let cursor = startIdx;
    while (cursor < cleaned.length && depth > 0) {
      if (cleaned[cursor] === "(") depth++;
      else if (cleaned[cursor] === ")") depth--;
      cursor++;
    }
    if (depth !== 0) continue;

    const argRaw = cleaned.slice(startIdx, cursor - 1).trim();
    const afterParen = cleaned.slice(cursor, cursor + 40).trimStart().toUpperCase();
    const hasFilter = afterParen.startsWith("FILTER");
    const hasDistinct = /^DISTINCT\b/i.test(argRaw);
    const columns = argRaw
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((tok) => tok.length >= 2 && !/^\d+$/.test(tok) && !SQL_KEYWORDS.has(tok));

    results.push({
      fn,
      argRaw,
      columns: Array.from(new Set(columns)),
      hasDistinct,
      hasFilter,
    });
  }
  return results;
}

/**
 * AST-based metric drift check: compares parsed SQL aggregate nodes in candidate
 * text/code against the governed SQL definition instead of naive substring checks.
 */
export function detectMetricDrift(
  text: string,
  metrics: VerifiedMetricRecord[]
): MetricDriftWarning[] {
  if (!text || !metrics.length) return [];
  const lower = text.toLowerCase();
  const candidateAggs = parseSqlAggregates(text);
  if (!candidateAggs.length) return [];

  const warnings: MetricDriftWarning[] = [];

  for (const m of metrics) {
    const mName = m.name.toLowerCase();
    if (!mName || !lower.includes(mName)) continue;

    const governedAggs = parseSqlAggregates(m.formulaSql);
    if (!governedAggs.length) continue;

    const governedFns = new Set(governedAggs.map((a) => a.fn));
    const governedCols = new Set(governedAggs.flatMap((a) => a.columns));
    const requiresDistinct = governedAggs.some((a) => a.hasDistinct);
    const requiresFilter = governedAggs.some((a) => a.hasFilter);

    // Check if at least one candidate aggregate matches the governed function AND shares a core column
    const matchedExact = candidateAggs.some((c) => {
      if (!governedFns.has(c.fn)) return false;
      const colOverlap = c.columns.some((col) => governedCols.has(col));
      if (!colOverlap) return false;
      if (requiresDistinct && !c.hasDistinct) return false;
      if (requiresFilter && !c.hasFilter) return false;
      return true;
    });

    if (!matchedExact) {
      const sample = candidateAggs[0];
      const qualifiers = [
        requiresDistinct && !candidateAggs.some((c) => c.hasDistinct) ? "missing DISTINCT" : "",
        requiresFilter && !candidateAggs.some((c) => c.hasFilter) ? "missing FILTER clause" : "",
      ].filter(Boolean);

      warnings.push({
        metricName: m.name,
        formulaSql: m.formulaSql,
        detectedAggregate: `${sample.fn}(${sample.argRaw})`,
        reason: qualifiers.length
          ? `"${m.name}" aggregate ${sample.fn}(${sample.argRaw}) diverges from governed SQL (${qualifiers.join(", ")}).`
          : `"${m.name}" aggregate ${sample.fn}(${sample.argRaw}) does not match governed SQL expression.`,
      });
    }
  }
  return warnings;
}
