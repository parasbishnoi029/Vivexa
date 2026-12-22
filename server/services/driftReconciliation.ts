import {
  auditDirectionAndSizeClaims,
  auditFreeformTextNumbers,
  buildFactStore,
  collectDataQualityWarnings,
  filterOrMarkUnverifiedSentences,
  formatTracedLabel,
  type UnverifiedDirectionClaim,
} from "./factTemplateRenderer";

export type TwoStepTaskType =
  | "ai_analyst"
  | "ai_chat"
  | "executive_report"
  | "forecast"
  | "prediction"
  | "dataset_summary";

export interface VerifiedFact {
  id?: string;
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

export interface Step1PythonOutput {
  status: "completed" | "error";
  engine: string;
  executionMs: number;
  summary: string;
  metrics: Record<string, any>;
  verifiedFacts: VerifiedFact[];
  datasetHash?: string;
  dataQualityWarnings?: string[];
  error?: string;
}

export interface StructuredClaim {
  metricId: string;
  label?: string;
  claimedValue: number;
  unit?: string;
  sourceRef?: string;
}

export interface Step2AiOutput {
  status: "completed" | "error";
  model: string;
  executionMs: number;
  summary: string;
  insights: string[];
  recommendations: string[];
  caveats: string[];
  structuredClaims?: StructuredClaim[];
  placeholderMode?: "strict_placeholders" | "freeform_audited" | "python_only_fallback";
  templateValidationError?: string;
  templateRetried?: boolean;
  error?: string;
}

export interface ReconciliationCheck {
  check: string;
  passed: boolean;
  detail: string;
}

export interface ReconciledFinalResult {
  summary: string;
  selectionStrategy: "python_grounded_ai_reconciled" | "python_only_verified";
  /** Legacy numeric field kept for API backwards compatibility — do not display as a fake "100%" claim. */
  accuracyScore: number;
  tracedNumbersCount: number;
  totalNumbersCount: number;
  unverifiedNumbersCount: number;
  tracedSummaryLabel: string;
  placeholderModeUsed: "strict_placeholders" | "freeform_audited" | "python_only_fallback";
  numericDriftDetected: number;
  unverifiedTokens?: string[];
  unverifiedDirectionClaims?: UnverifiedDirectionClaim[];
  filteredSummary?: string;
  dataQualityWarnings: string[];
  datasetHash?: string;
  rejectedClaims?: Array<{
    metricId: string;
    claimedValue: number;
    verifiedValue: number;
    reason: string;
  }>;
  reconciliationChecks: ReconciliationCheck[];
  verifiedMetrics: Array<{
    id?: string;
    label: string;
    value: string;
    source: "Python 3.11";
    rawValue?: number;
    unit?: string;
    column?: string;
    formula?: string;
    pythonCode?: string;
    sqlQuery?: string;
    pValue?: number;
    sampleSize?: number;
    datasetHash?: string;
  }>;
  insights: string[];
  recommendations: string[];
  caveats: string[];
}

/**
 * Reconciles Step 1 Python deterministic ledger with Step 2 AI synthesis.
 * - If Step 2 passed strict `{placeholder}` rendering (zero digits typed by the AI),
 *   every rendered number is 100% traced by construction to the Fact Store.
 * - Otherwise, EVERY single numeric token across summary, insights, and recommendations
 *   is checked against Step 1 facts. Unverified numbers are NEVER passed silently:
 *   contradicted prose is quarantined behind the verified Python summary, and the result
 *   reports concrete traced counts (e.g. "1 of 4 numbers traced"), never a fake 100 score.
 */
export function reconcilePythonAndAi(
  step1: Step1PythonOutput,
  step2: Step2AiOutput,
  taskType?: TwoStepTaskType
): ReconciledFinalResult {
  const factStore = buildFactStore(step1.verifiedFacts, step1.metrics);
  const datasetHash = step1.datasetHash || factStore.datasetHash;
  const dataQualityWarnings = Array.from(
    new Set([
      ...(step1.dataQualityWarnings || []),
      ...collectDataQualityWarnings(step1.metrics, taskType),
    ])
  );

  const checks: ReconciliationCheck[] = [];
  const rejectedClaims: Array<{
    metricId: string;
    claimedValue: number;
    verifiedValue: number;
    reason: string;
  }> = [];

  const verifiedMetrics = factStore.entries.slice(0, 10).map((f) => ({
    id: f.id,
    label: f.label,
    value: f.value,
    source: "Python 3.11" as const,
    rawValue: f.rawValue,
    unit: f.unit,
    column: f.column,
    formula: f.formula,
    pythonCode: f.pythonCode,
    sqlQuery: f.sqlQuery,
    pValue: f.pValue,
    sampleSize: f.sampleSize,
    datasetHash: f.datasetHash,
  }));

  const pythonOk = step1.status === "completed" && step1.verifiedFacts.length > 0;
  checks.push({
    check: "Step 1: Python Deterministic Computation",
    passed: pythonOk,
    detail: pythonOk
      ? `${step1.engine} verified ${step1.verifiedFacts.length} facts in ${step1.executionMs}ms (hash ${datasetHash}).`
      : step1.error || "Python calculation did not produce verified metrics.",
  });

  // Case A: Step 2 unavailable or fell back to Python-only after placeholder failure
  if (step2.status !== "completed" || !step2.summary.trim()) {
    const factCount = step1.verifiedFacts.length;
    const tracedLabel =
      factCount > 0
        ? `${factCount} of ${factCount} facts from Python (no AI text)`
        : "0 facts computed";

    checks.push({
      check: "Step 2: AI Contextual Synthesis",
      passed: false,
      detail:
        step2.templateValidationError ||
        step2.error ||
        "AI synthesis unavailable; showing verified Python output only.",
    });
    checks.push({
      check: "Trace Summary",
      passed: pythonOk,
      detail: tracedLabel,
    });

    return {
      summary: step1.summary,
      selectionStrategy: "python_only_verified",
      accuracyScore: pythonOk ? 100 : 0,
      tracedNumbersCount: factCount,
      totalNumbersCount: factCount,
      unverifiedNumbersCount: 0,
      tracedSummaryLabel: tracedLabel,
      placeholderModeUsed: "python_only_fallback",
      numericDriftDetected: 0,
      dataQualityWarnings,
      datasetHash,
      reconciliationChecks: checks,
      verifiedMetrics,
      insights: step1.verifiedFacts.slice(0, 4).map((f) => `${f.label}: ${f.value}`),
      recommendations: [
        "Set a free open-source LLM key (GROQ_API_KEY, OPENROUTER_API_KEY, or HF_API_KEY), run local Ollama (OLLAMA_HOST), or configure ENTERPRISE_LLM_BASE_URL to enable placeholder-locked narrative synthesis.",
      ],
      caveats: [
        step2.templateValidationError
          ? `AI draft failed strict placeholder verification (${step2.templateValidationError}); showing Python-only summary.`
          : "Displayed result is derived directly from Step 1 Python computations because Step 2 synthesis was skipped or unavailable.",
      ],
    };
  }

  // Case B: Step 2 passed strict placeholder rendering — AI typed zero digits!
  if (step2.placeholderMode === "strict_placeholders") {
    const numberAudit = auditFreeformTextNumbers(
      [step2.summary, ...step2.insights, ...step2.recommendations].join(" "),
      step1.verifiedFacts,
      step1.metrics
    );
    const tracedCount = numberAudit.totalNumbersCount;
    const tracedLabel =
      tracedCount > 0
        ? `${tracedCount} of ${tracedCount} numbers traced (placeholders)`
        : "0 numeric claims (placeholder template verified)";

    checks.push({
      check: "Step 2: Placeholder-Locked AI Synthesis",
      passed: true,
      detail: `AI wrote only {fact_id} placeholders with zero raw digits${step2.templateRetried ? " (passed on retry)" : ""}. ${tracedLabel}.`,
    });

    return {
      summary: step2.summary,
      selectionStrategy: "python_grounded_ai_reconciled",
      accuracyScore: 100,
      tracedNumbersCount: tracedCount,
      totalNumbersCount: tracedCount,
      unverifiedNumbersCount: 0,
      tracedSummaryLabel: tracedLabel,
      placeholderModeUsed: "strict_placeholders",
      numericDriftDetected: 0,
      dataQualityWarnings,
      datasetHash,
      reconciliationChecks: checks,
      verifiedMetrics,
      insights:
        step2.insights.length > 0
          ? step2.insights
          : step1.verifiedFacts.slice(0, 4).map((f) => `${f.label}: ${f.value}`),
      recommendations: step2.recommendations,
      caveats: step2.caveats,
    };
  }

  // Case C: Freeform AI prose — audit EVERY numeric token AND every direction/size claim
  const aiCombinedText = [step2.summary, ...step2.insights, ...step2.recommendations].join(" ");
  const numberAudit = auditFreeformTextNumbers(
    aiCombinedText,
    step1.verifiedFacts,
    step1.metrics
  );
  const directionAudit = auditDirectionAndSizeClaims(
    aiCombinedText,
    step1.verifiedFacts,
    step1.metrics
  );

  let driftCount = 0;
  const driftDetails: string[] = [];
  const lowerAi = aiCombinedText.toLowerCase();

  // Record every unverified numeric token directly
  if (numberAudit.unverifiedNumbersCount > 0) {
    driftCount += numberAudit.unverifiedNumbersCount;
    driftDetails.push(
      `Unverified number(s) in AI text with no matching Python fact: ${numberAudit.unverifiedTokens.join(", ")}.`
    );
  }

  // Record every unverified direction, magnitude, or relative comparison claim
  if (directionAudit.unverifiedClaims.length > 0) {
    driftCount += directionAudit.unverifiedClaims.length;
    for (const c of directionAudit.unverifiedClaims) {
      driftDetails.push(c.reason);
    }
  }

  // Check qualitative contradictions against measured data quality
  const completeness =
    typeof step1.metrics?.completenessPct === "number" ? step1.metrics.completenessPct : null;
  if (
    completeness !== null &&
    completeness < 99.5 &&
    /\b(100(\.0+)?%\s*complete|no missing values|zero missing values)\b/i.test(lowerAi)
  ) {
    driftCount++;
    driftDetails.push(
      `AI claimed complete/zero missing data while Python measured ${completeness}% completeness.`
    );
  }

  const dupRows =
    typeof step1.metrics?.duplicateRows === "number" ? step1.metrics.duplicateRows : null;
  if (
    dupRows !== null &&
    dupRows > 0 &&
    /\b(no duplicate|zero duplicate|0 duplicate)\b/i.test(lowerAi)
  ) {
    driftCount++;
    driftDetails.push(`AI claimed zero duplicates while Python counted ${dupRows} duplicate rows.`);
  }

  const avgOutlier =
    typeof step1.metrics?.avgOutlierPct === "number" ? step1.metrics.avgOutlierPct : null;
  if (
    avgOutlier !== null &&
    avgOutlier > 0.5 &&
    /\b(no outliers|zero outliers|0 outliers)\b/i.test(lowerAi)
  ) {
    driftCount++;
    driftDetails.push(
      `AI claimed zero outliers while Python measured ${avgOutlier}% mean Tukey outlier rate.`
    );
  }

  const totalRowsPy = typeof step1.metrics?.totalRows === "number" ? step1.metrics.totalRows : null;
  if (totalRowsPy !== null && totalRowsPy > 0) {
    const rowClaimMatch = aiCombinedText.match(
      /\b(\d[\d,]*)\s+(?:total\s+|observed\s+)?(?:rows|records|observations)\b/i
    );
    if (rowClaimMatch) {
      const claimed = Number(rowClaimMatch[1].replace(/,/g, ""));
      if (Number.isFinite(claimed) && Math.abs(claimed - totalRowsPy) > Math.max(2, totalRowsPy * 0.01)) {
        driftCount++;
        driftDetails.push(
          `AI cited ${claimed.toLocaleString()} rows vs Python ground truth ${totalRowsPy.toLocaleString()}.`
        );
      }
    }
  }

  const pyCorrs: Array<{ r?: number; correlation?: number }> = Array.isArray(
    step1.metrics?.topCorrelations
  )
    ? step1.metrics.topCorrelations
    : Array.isArray(step1.metrics?.correlations)
      ? step1.metrics.correlations
      : [];
  const rMatches = Array.from(aiCombinedText.matchAll(/\br\s*=\s*(-?0?\.\d+|-?1(?:\.0+)?)/gi));
  if (rMatches.length > 0 && pyCorrs.length > 0) {
    for (const m of rMatches) {
      const claimedR = parseFloat(m[1]);
      if (Number.isFinite(claimedR)) {
        const matchesPython = pyCorrs.some((c) => {
          const rVal =
            typeof c.r === "number" ? c.r : typeof c.correlation === "number" ? c.correlation : NaN;
          return Number.isFinite(rVal) && Math.abs(rVal - claimedR) <= 0.03;
        });
        if (!matchesPython) {
          driftCount++;
          driftDetails.push(
            `AI cited unverified correlation r = ${m[1]} not matching Python calculations.`
          );
        }
      }
    }
  }

  if (
    typeof step1.metrics?.mape === "number" &&
    step1.metrics.mape > 0.5 &&
    (lowerAi.includes("zero error") || lowerAi.includes("0% error"))
  ) {
    driftCount++;
    driftDetails.push(`AI claimed zero error while Python measured ${step1.metrics.mape}% holdout MAPE.`);
  }

  const toSlug = (val: string) =>
    String(val || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");

  // Programmatic validation of structured claims emitted alongside prose
  if (Array.isArray(step2.structuredClaims) && step2.structuredClaims.length > 0) {
    for (const claim of step2.structuredClaims) {
      if (!claim || typeof claim.claimedValue !== "number" || !Number.isFinite(claim.claimedValue)) {
        continue;
      }
      const targetRaw = String(claim.metricId || claim.label || "").trim().toLowerCase();
      const targetSlug = toSlug(claim.metricId || claim.label || "");
      if (!targetRaw || !targetSlug) continue;

      let fact = step1.verifiedFacts.find((f) => {
        const label = String(f.label || "").trim().toLowerCase();
        const col = String(f.column || "").trim().toLowerCase();
        return (
          label === targetRaw ||
          toSlug(label) === targetSlug ||
          (col && (col === targetRaw || toSlug(col) === targetSlug))
        );
      });

      if (!fact) {
        const candidates = step1.verifiedFacts.filter((f) => {
          const label = String(f.label || "").trim().toLowerCase();
          return label.includes(targetRaw) || targetRaw.includes(label);
        });
        if (candidates.length === 1) {
          fact = candidates[0];
        }
      }

      if (fact && typeof fact.rawValue === "number" && Number.isFinite(fact.rawValue)) {
        const tol = Math.max(0.05, Math.abs(fact.rawValue) * 0.015);
        if (Math.abs(claim.claimedValue - fact.rawValue) > tol) {
          driftCount++;
          const reason = `Structured claim mismatch for '${claim.label || claim.metricId}': AI claimed ${claim.claimedValue}${claim.unit || ""} vs Python verified ${fact.rawValue}${claim.unit || ""}.`;
          driftDetails.push(reason);
          rejectedClaims.push({
            metricId: claim.metricId,
            claimedValue: claim.claimedValue,
            verifiedValue: fact.rawValue,
            reason,
          });
        }
      }
    }
  }

  const totalVerifiableClaims =
    numberAudit.totalNumbersCount + directionAudit.totalClaimsChecked;
  const totalVerifiedClaims =
    numberAudit.tracedNumbersCount + directionAudit.verifiedCount;

  const baseTracedLabel =
    totalVerifiableClaims === 0
      ? "Unchecked text (0 verifiable Python claims)"
      : directionAudit.unverifiedClaims.length > 0
        ? `${formatTracedLabel(numberAudit.tracedNumbersCount, numberAudit.totalNumbersCount)} · ${directionAudit.unverifiedClaims.length} unverified direction/size claim(s)`
        : formatTracedLabel(numberAudit.tracedNumbersCount, numberAudit.totalNumbersCount);

  // Never compute a fake "100" when text had zero verifiable claims OR any unverified number/direction/size claim!
  const tracedRatio =
    totalVerifiableClaims > 0
      ? totalVerifiedClaims / totalVerifiableClaims
      : 0;
  const hasUnverifiedClaims =
    numberAudit.unverifiedNumbersCount > 0 ||
    directionAudit.unverifiedClaims.length > 0 ||
    driftCount > 0;
  const accuracyScore = Number(
    Math.max(
      0,
      Math.min(
        !hasUnverifiedClaims && totalVerifiableClaims > 0 ? 100 : 80,
        (pythonOk && totalVerifiableClaims > 0 ? tracedRatio * 100 : 0) -
          Math.max(
            0,
            driftCount -
              numberAudit.unverifiedNumbersCount -
              directionAudit.unverifiedClaims.length
          ) *
            15
      )
    ).toFixed(1)
  );

  const filteredSummary =
    numberAudit.unverifiedNumbersCount > 0
      ? filterOrMarkUnverifiedSentences(step2.summary, step1.verifiedFacts, "mark", step1.metrics)
      : step2.summary;

  const groundingPassed =
    driftCount === 0 &&
    numberAudit.unverifiedNumbersCount === 0 &&
    directionAudit.unverifiedClaims.length === 0 &&
    totalVerifiableClaims > 0;
  checks.push({
    check: "Step 2: Every-Number & Direction/Size Trace Audit",
    passed: groundingPassed,
    detail:
      driftCount > 0
        ? `${baseTracedLabel}. Flagged ${driftCount} issue(s): ${driftDetails.join(" ")}`
        : totalVerifiableClaims === 0
          ? "No verifiable numeric or direction/size facts found in AI prose; cannot mark as verified."
          : `${baseTracedLabel} in Step 2 (${step2.model}) with zero unverified claims or contradictions.`,
  });

  const finalSummary =
    driftCount > 0
      ? `${step1.summary}\n\n[Trace Guard: ${baseTracedLabel}. ${driftCount} unverified/contradicted AI claim(s) were quarantined. Verified Python metrics above are authoritative.]`
      : numberAudit.totalNumbersCount === 0
        ? `${step1.summary}\n\n${step2.summary}`
        : step2.summary;

  // Filter recommendations to strip/mark unverified numeric sentences when drift occurs
  const safeRecommendations =
    driftCount > 0
      ? step2.recommendations
          .map((r) => filterOrMarkUnverifiedSentences(r, step1.verifiedFacts, "remove", step1.metrics))
          .filter(Boolean)
      : step2.recommendations;

  return {
    summary: finalSummary,
    selectionStrategy: driftCount > 0 ? "python_only_verified" : "python_grounded_ai_reconciled",
    accuracyScore,
    tracedNumbersCount: numberAudit.tracedNumbersCount,
    totalNumbersCount: numberAudit.totalNumbersCount,
    unverifiedNumbersCount: numberAudit.unverifiedNumbersCount,
    tracedSummaryLabel: baseTracedLabel,
    placeholderModeUsed: "freeform_audited",
    numericDriftDetected: driftCount,
    ...(numberAudit.unverifiedTokens.length > 0
      ? { unverifiedTokens: numberAudit.unverifiedTokens }
      : {}),
    ...(directionAudit.unverifiedClaims.length > 0
      ? { unverifiedDirectionClaims: directionAudit.unverifiedClaims }
      : {}),
    filteredSummary,
    dataQualityWarnings,
    datasetHash,
    ...(rejectedClaims.length > 0 ? { rejectedClaims } : {}),
    reconciliationChecks: checks,
    verifiedMetrics,
    // Quarantine unverified AI insights whenever ANY numeric drift is detected
    insights:
      driftCount > 0 || step2.insights.length === 0
        ? step1.verifiedFacts.slice(0, 4).map((f) => `${f.label}: ${f.value}`)
        : step2.insights,
    recommendations: safeRecommendations,
    caveats:
      driftCount > 0
        ? [
            ...step2.caveats,
            ...driftDetails,
            "Trace guard quarantined unverified AI text and enforced Step 1 Python ground-truth values.",
          ]
        : step2.caveats,
  };
}
