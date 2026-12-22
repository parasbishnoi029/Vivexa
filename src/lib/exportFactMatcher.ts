export interface CanonicalExportFact {
  id?: string;
  label: string;
  value: string;
  rawValue?: number;
  column?: string;
  formula?: string;
  sampleSize?: number;
}

export interface CanonicalExportSnapshot {
  facts: CanonicalExportFact[];
  totalRows: number | null;
  totalCols: number | null;
  completenessPct: number | null;
  duplicateRows: number | null;
  tracedLabel: string;
  datasetHash: string | null;
  dataQualityWarnings: string[];
  realConfidenceMatrix: Array<{
    metric: string;
    sample_mean: number;
    ci_lower: number;
    ci_upper: number;
    margin_of_error?: string;
    std_error?: number;
    p_value?: string;
  }>;
  realAnomalies: Array<{
    metric: string;
    type?: string;
    deviation_pct?: string;
    z_score?: string;
    remediation?: string;
  }>;
  realHygiene: {
    quality_score_pre: number;
    quality_score_post: number;
    quality_gain: number;
    initial_nulls: number;
    final_nulls: number;
    treated_outliers: number;
    purged_duplicates: number;
  } | null;
}

/**
 * Single source of truth for PDF/PPT exports.
 * Extracts ONLY real saved facts computed for the report — never invents
 * fallback numbers, synthetic anomalies, or placeholder ROI ranges.
 */
export function buildCanonicalExportSnapshot(report: any): CanonicalExportSnapshot {
  const content =
    typeof report?.content === "string"
      ? (() => {
          try {
            return JSON.parse(report.content);
          } catch {
            return {};
          }
        })()
      : report?.content || report || {};

  const pipeline = content?.twoStepPipeline || report?.twoStepPipeline || null;
  const step1 = pipeline?.step1_python || null;
  const finalResult = pipeline?.final_result || null;
  const metrics = step1?.metrics || {};

  const rawFacts: any[] = Array.isArray(step1?.verifiedFacts)
    ? step1.verifiedFacts
    : Array.isArray(finalResult?.verifiedMetrics)
      ? finalResult.verifiedMetrics
      : [];

  const facts: CanonicalExportFact[] = rawFacts
    .filter((f) => f && f.label && f.value !== undefined && f.value !== null)
    .map((f) => ({
      id: typeof f.id === "string" ? f.id : undefined,
      label: String(f.label),
      value: String(f.value),
      rawValue: typeof f.rawValue === "number" && Number.isFinite(f.rawValue) ? f.rawValue : undefined,
      column: typeof f.column === "string" ? f.column : undefined,
      formula: typeof f.formula === "string" ? f.formula : undefined,
      sampleSize: typeof f.sampleSize === "number" ? f.sampleSize : undefined,
    }));

  // Also include explicit c_suite_metrics if no Step 1 facts exist
  if (facts.length === 0 && Array.isArray(content?.c_suite_metrics)) {
    for (const m of content.c_suite_metrics) {
      if (m && m.label && m.value !== undefined && m.value !== null) {
        facts.push({ label: String(m.label), value: String(m.value) });
      }
    }
  }

  const realConfidenceMatrix = Array.isArray(content?.confidence_interval_matrix)
    ? content.confidence_interval_matrix.filter(
        (d: any) =>
          d &&
          typeof d.sample_mean === "number" &&
          typeof d.ci_lower === "number" &&
          typeof d.ci_upper === "number"
      )
    : [];

  const realAnomalies = Array.isArray(content?.anomalous_spikes_and_drops?.anomalies)
    ? content.anomalous_spikes_and_drops.anomalies
    : Array.isArray(metrics?.anomalies)
      ? metrics.anomalies.map((a: any) => ({
          metric: String(a?.column || a?.metric || "Feature"),
          type: String(a?.type || "Outlier"),
          deviation_pct: a?.deviation_pct ? String(a.deviation_pct) : undefined,
          z_score: a?.z_score ? String(a.z_score) : undefined,
          remediation: a?.reason || a?.remediation ? String(a.reason || a.remediation) : undefined,
        }))
      : [];

  const rawHygiene = report?.data_hygiene_audit || content?.data_hygiene_audit || null;
  const realHygiene =
    rawHygiene &&
    typeof rawHygiene.quality_score_pre === "number" &&
    typeof rawHygiene.quality_score_post === "number"
      ? {
          quality_score_pre: rawHygiene.quality_score_pre,
          quality_score_post: rawHygiene.quality_score_post,
          quality_gain:
            typeof rawHygiene.quality_gain === "number"
              ? rawHygiene.quality_gain
              : Number((rawHygiene.quality_score_post - rawHygiene.quality_score_pre).toFixed(1)),
          initial_nulls: Number(rawHygiene.initial_nulls || 0),
          final_nulls: Number(rawHygiene.final_nulls || 0),
          treated_outliers: Number(rawHygiene.treated_outliers || 0),
          purged_duplicates: Number(rawHygiene.purged_duplicates || 0),
        }
      : null;

  const tracedLabel =
    finalResult?.tracedSummaryLabel ||
    content?.accuracy_rating ||
    (facts.length > 0 ? `${facts.length} of ${facts.length} facts from Python` : "No verified facts attached");

  return {
    facts,
    totalRows: typeof metrics.totalRows === "number" ? metrics.totalRows : null,
    totalCols: typeof metrics.totalCols === "number" ? metrics.totalCols : null,
    completenessPct: typeof metrics.completenessPct === "number" ? metrics.completenessPct : null,
    duplicateRows: typeof metrics.duplicateRows === "number" ? metrics.duplicateRows : null,
    tracedLabel: String(tracedLabel),
    datasetHash:
      typeof finalResult?.datasetHash === "string"
        ? finalResult.datasetHash
        : typeof step1?.datasetHash === "string"
          ? step1.datasetHash
          : null,
    dataQualityWarnings: Array.isArray(finalResult?.dataQualityWarnings)
      ? finalResult.dataQualityWarnings.map(String)
      : [],
    realConfidenceMatrix,
    realAnomalies,
    realHygiene,
  };
}

/**
 * Verifies that every numeric token rendered inside an exported summary/table string
 * matches a real fact from the saved report snapshot (screen <-> export parity check).
 */
export function verifyExportMatchesFacts(
  exportedText: string,
  snapshot: CanonicalExportSnapshot
): { totalNumbers: number; matchedNumbers: number; unmatchedTokens: string[]; passed: boolean } {
  const numRegex = /[$€£]?-?\d[\d,]*(?:\.\d+)?%?/g;
  const tokens = (String(exportedText || "").match(numRegex) || []).filter((t) => /\d/.test(t));

  const parseTok = (tok: string): number | null => {
    const cleaned = tok.replace(/[$€£,%\s]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const allowedNums: number[] = [];
  for (const f of snapshot.facts) {
    if (typeof f.rawValue === "number" && Number.isFinite(f.rawValue)) {
      allowedNums.push(f.rawValue);
    }
    for (const m of String(f.value).match(numRegex) || []) {
      const p = parseTok(m);
      if (p !== null) allowedNums.push(p);
    }
  }
  for (const v of [snapshot.totalRows, snapshot.totalCols, snapshot.completenessPct, snapshot.duplicateRows]) {
    if (typeof v === "number" && Number.isFinite(v)) allowedNums.push(v);
  }

  const unmatchedTokens: string[] = [];
  let matchedNumbers = 0;

  for (const tok of tokens) {
    const val = parseTok(tok);
    if (val === null) continue;
    const hit = allowedNums.some((a) => {
      const tol = Math.abs(a) < 1 ? 0.02 : Math.max(0.05, Math.abs(a) * 0.015);
      return Math.abs(val - a) <= tol;
    });
    if (hit) {
      matchedNumbers++;
    } else {
      unmatchedTokens.push(tok);
    }
  }

  return {
    totalNumbers: tokens.length,
    matchedNumbers,
    unmatchedTokens,
    passed: unmatchedTokens.length === 0,
  };
}
