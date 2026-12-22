import crypto from "crypto";
import type { VerifiedFact } from "./driftReconciliation";

export type FactTemplateErrorCode =
  | "UNVERIFIED_NUMBER"
  | "UNVERIFIED_DIRECTION_CLAIM"
  | "UNKNOWN_FACT"
  | "MALFORMED_PLACEHOLDER";

export class FactTemplateError extends Error {
  public readonly code: FactTemplateErrorCode;
  public readonly detail: string;

  constructor(code: FactTemplateErrorCode, message: string, detail?: string) {
    super(message);
    this.name = "FactTemplateError";
    this.code = code;
    this.detail = detail || message;
  }
}

export interface FactStoreEntry {
  id: string;
  label: string;
  value: string;
  rawValue?: number;
  unit?: string;
  direction?: "rose" | "fell" | "remained flat";
  column?: string;
  formula?: string;
  pythonCode?: string;
  sqlQuery?: string;
  pValue?: number;
  sampleSize?: number;
  datasetHash?: string;
}

export interface FactStore {
  datasetHash: string;
  entries: FactStoreEntry[];
  values: Record<string, string>;
}

export interface FreeformNumberAuditResult {
  totalNumbersCount: number;
  tracedNumbersCount: number;
  unverifiedNumbersCount: number;
  tracedTokens: string[];
  unverifiedTokens: string[];
  tracedLabel: string;
}

export interface NarrativeTemplateBundle {
  summary: string;
  insights: string[];
  recommendations: string[];
  caveats?: string[];
}

export function slugifyFactId(label: string): string {
  const base = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!base) return "fact";
  // Ensure IDs start with a letter or underscore so placeholder regex \w+ stays clean
  return /^[0-9]/.test(base) ? `f_${base}` : base;
}

function inferUnit(valueStr: string, label: string): string | undefined {
  const v = String(valueStr || "");
  if (v.includes("$")) return "USD";
  if (v.includes("€")) return "EUR";
  if (v.includes("£")) return "GBP";
  if (v.includes("%")) return "%";
  if (/row|record|sample/i.test(label)) return "rows";
  return undefined;
}

export function computeDirection(delta: number, epsilon: number = 1e-6): "rose" | "fell" | "remained flat" {
  if (!Number.isFinite(delta) || Math.abs(delta) <= epsilon) return "remained flat";
  return delta > 0 ? "rose" : "fell";
}

export function computeDatasetHash(
  metrics: Record<string, any> | undefined,
  verifiedFacts: VerifiedFact[]
): string {
  const payload = JSON.stringify({
    datasetName: metrics?.datasetName || "",
    totalRows: metrics?.totalRows ?? null,
    totalCols: metrics?.totalCols ?? null,
    facts: verifiedFacts.map((f) => ({ l: f.label, v: f.value, r: f.rawValue ?? null })),
  });
  return `sha256:${crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16)}`;
}

/**
 * Builds the canonical Fact Store shared by narrative templates, audit checks,
 * reports, forecasts, and chat. Includes derived label & direction facts so
 * the AI never needs to type raw digits or guess trend direction.
 */
export function buildFactStore(
  verifiedFacts: VerifiedFact[],
  metrics?: Record<string, any>
): FactStore {
  const datasetHash = computeDatasetHash(metrics, verifiedFacts);
  const entries: FactStoreEntry[] = [];
  const values: Record<string, string> = {};
  const usedIds = new Set<string>();

  const register = (entry: Omit<FactStoreEntry, "id" | "datasetHash">, preferredId?: string) => {
    const rawId = slugifyFactId(preferredId || entry.label);
    let uniqueId = rawId;
    let suffix = 2;
    while (usedIds.has(uniqueId)) {
      uniqueId = `${rawId}_${suffix++}`;
    }
    usedIds.add(uniqueId);
    const full: FactStoreEntry = { ...entry, id: uniqueId, datasetHash };
    entries.push(full);
    values[uniqueId] = String(entry.value);
    return uniqueId;
  };

  for (const f of verifiedFacts) {
    const unit = inferUnit(f.value, f.label);
    register(
      {
        label: f.label,
        value: f.value,
        rawValue: f.rawValue,
        unit,
        column: f.column,
        formula: f.formula,
        pythonCode: f.pythonCode,
        sqlQuery: f.sqlQuery,
        pValue: f.pValue,
        sampleSize: f.sampleSize,
      },
      f.id || f.label
    );
  }

  // Register deterministic label & direction facts from metrics
  if (metrics && typeof metrics === "object") {
    if (typeof metrics.datasetName === "string" && metrics.datasetName.trim()) {
      register({ label: "Dataset Name", value: metrics.datasetName.trim() }, "dataset_name");
    }
    if (typeof metrics.periodLabel === "string" && metrics.periodLabel.trim()) {
      register({ label: "Period Label", value: metrics.periodLabel.trim() }, "period_label");
    }
    if (typeof metrics.modelName === "string" && metrics.modelName.trim()) {
      register({ label: "Selected Model", value: metrics.modelName.trim() }, "selected_model");
    }
    if (typeof metrics.projectedDeltaPct === "number" && Number.isFinite(metrics.projectedDeltaPct)) {
      const direction = computeDirection(metrics.projectedDeltaPct);
      register(
        {
          label: "Projected Trend Direction",
          value: direction,
          direction,
          rawValue: metrics.projectedDeltaPct,
          unit: "%",
          formula: "sign(projected_end - latest_actual)",
        },
        "projected_direction"
      );
      register(
        {
          label: "Projected Delta (%)",
          value: `${metrics.projectedDeltaPct >= 0 ? "+" : ""}${metrics.projectedDeltaPct}%`,
          rawValue: metrics.projectedDeltaPct,
          unit: "%",
        },
        "projected_delta_pct"
      );
    }
    if (typeof metrics.delta_pct === "number" && Number.isFinite(metrics.delta_pct)) {
      const direction = computeDirection(metrics.delta_pct);
      register(
        {
          label: "Change Direction",
          value: direction,
          direction,
          rawValue: metrics.delta_pct,
          unit: "%",
        },
        "change_direction"
      );
    }
  }

  return { datasetHash, entries, values };
}

export interface UnverifiedDirectionClaim {
  phrase: string;
  sentence: string;
  reason: string;
}

const DIRECTION_SIZE_RULES: Array<{
  pattern: RegExp;
  kind: "up" | "down" | "flat" | "double" | "triple" | "half" | "comparison";
  label: string;
}> = [
  { pattern: /\b(doubled|twofold|two times|double(?!-check\b|-checked\b|-checking\b)|twice as\s+(?:high|large|big|much|low|small))\b/i, kind: "double", label: "multiplier (~2x)" },
  { pattern: /\b(tripled|threefold|three times|quadrupled|fourfold|tenfold)\b/i, kind: "triple", label: "multiplier (>=3x)" },
  { pattern: /\b(halved|cut in half|half as\s+(?:high|large|big|much))\b/i, kind: "half", label: "multiplier (~0.5x)" },
  { pattern: /\b(rose|risen|rising|jumped|jumping|surged|surging|spiked|soared|increased|increasing|grew|growing|expanded|skyrocketed)\b/i, kind: "up", label: "upward direction" },
  { pattern: /\b(fell|fallen|falling|dropped|dropping|declined|declining|decreased|decreasing|shrank|shrinking|contracted|plummeted|tumbled|collapsed|crashed)\b/i, kind: "down", label: "downward direction" },
  { pattern: /\b(remained flat|stayed flat|unchanged|held steady)\b/i, kind: "flat", label: "flat direction" },
  { pattern: /\b(higher than|lower than|greater than|less than|more than|fewer than|larger than|smaller than|bigger than|exceeds|exceeded|outperformed|underperformed|above average|below average|largest|smallest|highest|lowest)\b/i, kind: "comparison", label: "size/comparison claim" },
  { pattern: /\b(ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+percent\b/i, kind: "comparison", label: "written-out percentage claim" },
];

/**
 * Strictly renders an AI-authored template containing `{fact_id}` placeholders.
 * - Rejects ANY digit (`\d`) written outside `{word}` placeholders.
 * - Rejects ANY bare direction, magnitude, or comparison claim outside `{word}` placeholders
 *   (AI must emit Python-computed placeholders such as `{projected_direction}` instead).
 * - Rejects malformed braces (e.g. `{bad-id}` or unmatched `{` / `}`).
 * - Rejects any unknown placeholder ID not owned by `facts`.
 */
export function renderFactTemplate(template: string, facts: Record<string, string>): string {
  const input = String(template ?? "");
  const withoutValidPlaceholders = input.replace(/\{\w+\}/g, "");

  if (/[{}]/.test(withoutValidPlaceholders)) {
    throw new FactTemplateError(
      "MALFORMED_PLACEHOLDER",
      "Malformed placeholder in AI text",
      "Placeholders must match {fact_id} using only letters, digits, and underscores."
    );
  }

  if (/\d/.test(withoutValidPlaceholders)) {
    const offending = withoutValidPlaceholders.match(/\S*\d\S*/g)?.slice(0, 5) || [];
    throw new FactTemplateError(
      "UNVERIFIED_NUMBER",
      `Unverified number in AI text: ${offending.join(", ") || "digit detected"}`,
      "AI must not type raw digits outside {fact_id} placeholders."
    );
  }

  for (const rule of DIRECTION_SIZE_RULES) {
    const match = withoutValidPlaceholders.match(rule.pattern);
    if (match) {
      throw new FactTemplateError(
        "UNVERIFIED_DIRECTION_CLAIM",
        `Unverified ${rule.label} in AI text: "${match[0]}"`,
        `Use a Python-computed placeholder (e.g. {projected_direction} or {change_direction}) instead of typing "${match[0]}".`
      );
    }
  }

  return input.replace(/\{(\w+)\}/g, (_, id: string) => {
    if (!Object.hasOwn(facts, id)) {
      throw new FactTemplateError("UNKNOWN_FACT", `Unknown fact: ${id}`);
    }
    return facts[id];
  });
}

/**
 * Checks freeform AI prose for direction, magnitude, or relative comparison words
 * ("doubled", "fell", "higher than", etc.) that are NOT backed by a Python-computed fact.
 */
export function auditDirectionAndSizeClaims(
  text: string,
  verifiedFacts: VerifiedFact[],
  metrics?: Record<string, any>
): {
  totalClaimsChecked: number;
  verifiedCount: number;
  unverifiedClaims: UnverifiedDirectionClaim[];
} {
  const raw = String(text || "").trim();
  if (!raw) return { totalClaimsChecked: 0, verifiedCount: 0, unverifiedClaims: [] };

  // Collect Python-computed delta percentages & directions
  const pythonDeltas: number[] = [];
  const pythonDirs = new Set<"rose" | "fell" | "remained flat">();
  const hasComparisonFact = verifiedFacts.some((f) =>
    /(largest|smallest|highest|lowest|rank|top |bottom |compare|vs\.?|difference|ratio|multiple|spread)/i.test(
      `${f.label} ${f.formula || ""}`
    )
  );

  for (const f of verifiedFacts) {
    if (f.direction) pythonDirs.add(f.direction);
    if (typeof f.rawValue === "number" && Number.isFinite(f.rawValue)) {
      if (/(delta|change|growth|pct|percent)/i.test(f.label)) {
        pythonDeltas.push(f.rawValue);
      }
    }
  }

  if (metrics && typeof metrics === "object") {
    for (const k of ["projectedDeltaPct", "delta_pct", "revenue_delta_pct", "growth_pct"]) {
      const v = metrics[k];
      if (typeof v === "number" && Number.isFinite(v)) {
        pythonDeltas.push(v);
        pythonDirs.add(computeDirection(v));
      }
    }
  }

  const sentences = raw.match(/[^.!?]+(?:[.!?]+|$)/g) || [raw];
  const unverifiedClaims: UnverifiedDirectionClaim[] = [];
  let totalClaimsChecked = 0;
  let verifiedCount = 0;

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    for (const rule of DIRECTION_SIZE_RULES) {
      const match = trimmed.match(rule.pattern);
      if (!match) continue;
      totalClaimsChecked++;
      const phrase = match[0];

      let isVerified = false;
      let reason = "";

      if (rule.kind === "up") {
        isVerified = pythonDirs.has("rose");
        reason = pythonDirs.has("fell")
          ? `AI claimed "${phrase}" (upward) while Python computed a downward change.`
          : pythonDirs.has("remained flat")
            ? `AI claimed "${phrase}" (upward) while Python computed no change (flat).`
            : `AI claimed "${phrase}" with no Python-computed direction fact.`;
      } else if (rule.kind === "down") {
        isVerified = pythonDirs.has("fell");
        reason = pythonDirs.has("rose")
          ? `AI claimed "${phrase}" (downward) while Python computed an upward change.`
          : pythonDirs.has("remained flat")
            ? `AI claimed "${phrase}" (downward) while Python computed no change (flat).`
            : `AI claimed "${phrase}" with no Python-computed direction fact.`;
      } else if (rule.kind === "flat") {
        isVerified = pythonDirs.has("remained flat");
        reason = `AI claimed "${phrase}" with no Python-computed flat direction fact.`;
      } else if (rule.kind === "double") {
        isVerified = pythonDeltas.some((d) => d >= 90 && d <= 110);
        reason = `AI claimed "${phrase}" (~2x) with no Python delta fact near +100%.`;
      } else if (rule.kind === "triple") {
        isVerified = pythonDeltas.some((d) => d >= 185);
        reason = `AI claimed "${phrase}" (>=3x) with no Python delta fact confirming a 3x+ change.`;
      } else if (rule.kind === "half") {
        isVerified = pythonDeltas.some((d) => d <= -45 && d >= -55);
        reason = `AI claimed "${phrase}" (~0.5x) with no Python delta fact near -50%.`;
      } else if (rule.kind === "comparison") {
        isVerified = hasComparisonFact;
        reason = `AI made a relative comparison ("${phrase}") with no matching Python ranking or comparison fact.`;
      }

      if (isVerified) {
        verifiedCount++;
      } else {
        unverifiedClaims.push({ phrase, sentence: trimmed, reason });
      }
    }
  }

  return { totalClaimsChecked, verifiedCount, unverifiedClaims };
}

/**
 * Validates and renders an entire AI output bundle (summary, insights, recommendations, caveats).
 * Every field is held to the exact same zero-raw-digit placeholder rule.
 */
export function renderNarrativeBundle(
  bundle: NarrativeTemplateBundle,
  facts: Record<string, string>
): { summary: string; insights: string[]; recommendations: string[]; caveats: string[] } {
  return {
    summary: renderFactTemplate(bundle.summary, facts),
    insights: (bundle.insights || []).map((item) => renderFactTemplate(item, facts)),
    recommendations: (bundle.recommendations || []).map((item) => renderFactTemplate(item, facts)),
    caveats: (bundle.caveats || []).map((item) => renderFactTemplate(item, facts)),
  };
}

/**
 * Matches an extracted numeric token (e.g. "$125,000", "42%", "0.998", "-3.2")
 * against numeric values in the verified Step 1 fact store.
 */
export function parseNumberToken(token: string): number | null {
  const raw = String(token || "").trim();
  const isParenNeg = raw.startsWith("(") && raw.endsWith(")");
  const suffixMult = /b$/i.test(raw) ? 1e9 : /m$/i.test(raw) ? 1e6 : /k$/i.test(raw) ? 1e3 : 1;
  const cleaned = raw
    .replace(/[(),$€£%\s]/g, "")
    .replace(/[kmb]$/i, "");
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  const scaled = num * suffixMult;
  return isParenNeg ? -Math.abs(scaled) : scaled;
}

const NUMBER_TOKEN_EXTRACT_REGEX =
  /(?:\(\$?\d[\d,]*(?:\.\d+)?[kKmMbB]?\)|[$€£]?-?\d[\d,]*(?:\.\d+)?[kKmMbB]?%?)/g;

export function extractNumberTokens(text: string): string[] {
  const raw = String(text || "");
  // Exclude digits that are part of alphanumeric identifiers like "Python 3.11" only? No — be strict on numbers!
  const matches = raw.match(NUMBER_TOKEN_EXTRACT_REGEX) || [];
  return matches.filter((m) => /\d/.test(m));
}

function collectVerifiedNumericValues(verifiedFacts: VerifiedFact[], metrics?: Record<string, any>): number[] {
  const values: number[] = [];
  for (const f of verifiedFacts) {
    if (typeof f.rawValue === "number" && Number.isFinite(f.rawValue)) {
      values.push(f.rawValue);
    }
    const tokens = extractNumberTokens(String(f.value || ""));
    for (const t of tokens) {
      const parsed = parseNumberToken(t);
      if (parsed !== null && Number.isFinite(parsed)) values.push(parsed);
    }
  }
  if (metrics && typeof metrics === "object") {
    const scalarKeys = [
      "totalRows",
      "totalCols",
      "completenessPct",
      "duplicateRows",
      "duplicatePct",
      "avgOutlierPct",
      "qualityScore",
      "mape",
      "smape",
      "rmse",
      "mae",
      "r2",
      "f_statistic",
      "slope",
      "gross_margin_pct",
      "projectedDeltaPct",
      "projectedEndValue",
      "latestActual",
      "horizon",
      "confidenceInterval",
    ];
    for (const k of scalarKeys) {
      const v = metrics[k];
      if (typeof v === "number" && Number.isFinite(v)) values.push(v);
    }
    const corrs = Array.isArray(metrics.topCorrelations)
      ? metrics.topCorrelations
      : Array.isArray(metrics.correlations)
        ? metrics.correlations
        : [];
    for (const c of corrs) {
      const rv = typeof c?.r === "number" ? c.r : typeof c?.correlation === "number" ? c.correlation : NaN;
      if (Number.isFinite(rv)) values.push(rv);
    }
  }
  return values;
}

export function isNumberGrounded(
  token: string,
  verifiedNumbers: number[]
): boolean {
  const val = parseNumberToken(token);
  if (val === null || !Number.isFinite(val)) return false;
  return verifiedNumbers.some((v) => {
    const tol =
      Math.abs(v) < 1
        ? 0.02
        : Math.max(0.05, Math.abs(v) * 0.015);
    return Math.abs(val - v) <= tol;
  });
}

export function formatTracedLabel(traced: number, total: number): string {
  if (total === 0) return "No numeric claims in text";
  return `${traced} of ${total} numbers traced`;
}

/**
 * Checks EVERY numeric token in freeform AI prose against the verified Step 1 fact store.
 * Returns concrete counts ("8 of 9 numbers traced") rather than a synthetic 100 score.
 */
export function auditFreeformTextNumbers(
  text: string,
  verifiedFacts: VerifiedFact[],
  metrics?: Record<string, any>
): FreeformNumberAuditResult {
  const tokens = extractNumberTokens(text);
  const verifiedNumbers = collectVerifiedNumericValues(verifiedFacts, metrics);
  const tracedTokens: string[] = [];
  const unverifiedTokens: string[] = [];

  for (const tok of tokens) {
    if (isNumberGrounded(tok, verifiedNumbers)) {
      tracedTokens.push(tok);
    } else {
      unverifiedTokens.push(tok);
    }
  }

  return {
    totalNumbersCount: tokens.length,
    tracedNumbersCount: tracedTokens.length,
    unverifiedNumbersCount: unverifiedTokens.length,
    tracedTokens,
    unverifiedTokens,
    tracedLabel: formatTracedLabel(tracedTokens.length, tokens.length),
  };
}

/**
 * Removes or marks sentences containing any unverified numeric claim.
 */
export function filterOrMarkUnverifiedSentences(
  text: string,
  verifiedFacts: VerifiedFact[],
  mode: "mark" | "remove" = "mark",
  metrics?: Record<string, any>
): string {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const verifiedNumbers = collectVerifiedNumericValues(verifiedFacts, metrics);
  const sentences = raw.match(/[^.!?]+(?:[.!?]+|$)/g) || [raw];

  const out: string[] = [];
  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    const tokens = extractNumberTokens(trimmed);
    const hasUnverified = tokens.some((tok) => !isNumberGrounded(tok, verifiedNumbers));
    if (hasUnverified) {
      if (mode === "mark") {
        out.push(`${trimmed} [unverified]`);
      }
      // mode === "remove" omits the sentence
    } else {
      out.push(trimmed);
    }
  }
  return out.join(" ");
}

/**
 * Generates plain-language data-quality and "not enough data" warnings
 * meant to render ABOVE conclusions.
 */
export function collectDataQualityWarnings(
  metrics?: Record<string, any>,
  taskType?: string
): string[] {
  const warnings: string[] = [];
  if (!metrics || typeof metrics !== "object") return warnings;

  const totalRows = typeof metrics.totalRows === "number" ? metrics.totalRows : null;
  if (totalRows !== null && totalRows < 10) {
    warnings.push(
      `Not enough data: only ${totalRows} row(s) observed. Statistical tests and forecasts are not reliable below 10 rows.`
    );
  } else if (totalRows !== null && totalRows < 30 && (taskType === "forecast" || taskType === "prediction")) {
    warnings.push(
      `Limited sample size (${totalRows} rows): treat forecast intervals and holdout accuracy with caution.`
    );
  }

  if (typeof metrics.completenessPct === "number" && metrics.completenessPct < 99.5) {
    warnings.push(
      `Missing values detected: dataset is ${metrics.completenessPct}% complete (${(100 - metrics.completenessPct).toFixed(1)}% missing).`
    );
  }
  if (typeof metrics.duplicateRows === "number" && metrics.duplicateRows > 0) {
    warnings.push(
      `Duplicate rows detected: ${metrics.duplicateRows} duplicate row(s) found. Confirm whether totals should be deduplicated.`
    );
  }
  if (typeof metrics.avgOutlierPct === "number" && metrics.avgOutlierPct > 0.5) {
    warnings.push(
      `Outliers detected: ${metrics.avgOutlierPct}% mean Tukey outlier rate may skew averages.`
    );
  }
  if (typeof metrics.mixedDateFormats === "number" && metrics.mixedDateFormats > 1) {
    warnings.push(
      `Mixed date formats detected (${metrics.mixedDateFormats} styles). Confirm date format before time-series trends.`
    );
  }
  if (typeof metrics.mape === "number" && metrics.mape > 35) {
    warnings.push(
      `Not enough signal for a reliable forecast: holdout MAPE is ${metrics.mape}% (above 35% threshold).`
    );
  }
  if (typeof metrics.r2 === "number" && metrics.r2 < 0 && taskType === "forecast") {
    warnings.push(
      `Forecast model underperformed a flat mean baseline (holdout R² = ${metrics.r2}). Treat projection as exploratory only.`
    );
  }

  return warnings;
}
