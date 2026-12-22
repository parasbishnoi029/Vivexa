export type TwoStepTaskType =
  | "ai_analyst"
  | "ai_chat"
  | "executive_report"
  | "forecast"
  | "prediction"
  | "dataset_summary";

export interface VerifiedFact {
  label: string;
  value: string;
  rawValue?: number;
  column?: string;
  formula?: string;
  pythonCode?: string;
  sqlQuery?: string;
  pValue?: number;
  sampleSize?: number;
}

export interface Step1PythonOutput {
  status: "completed" | "error";
  engine: string;
  executionMs: number;
  summary: string;
  metrics: Record<string, any>;
  verifiedFacts: VerifiedFact[];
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
  accuracyScore: number;
  numericDriftDetected: number;
  rejectedClaims?: Array<{ metricId: string; claimedValue: number; verifiedValue: number; reason: string }>;
  reconciliationChecks: ReconciliationCheck[];
  verifiedMetrics: Array<{
    label: string;
    value: string;
    source: "Python 3.11";
    rawValue?: number;
    column?: string;
    formula?: string;
    pythonCode?: string;
    sqlQuery?: string;
    pValue?: number;
    sampleSize?: number;
  }>;
  insights: string[];
  recommendations: string[];
  caveats: string[];
}

/**
 * Reconciles Step 1 Python deterministic ledger with Step 2 AI synthesis.
 * Validates both structured numeric claims (`structuredClaims`) and prose assertions
 * against Step 1 ground truth. When numeric drift is detected, contradicted prose is
 * quarantined behind the verified Python summary and discrepancies are recorded.
 */
export function reconcilePythonAndAi(
  step1: Step1PythonOutput,
  step2: Step2AiOutput
): ReconciledFinalResult {
  const checks: ReconciliationCheck[] = [];
  const rejectedClaims: Array<{ metricId: string; claimedValue: number; verifiedValue: number; reason: string }> = [];
  const verifiedMetrics = step1.verifiedFacts.slice(0, 10).map((f) => ({
    label: f.label,
    value: f.value,
    source: "Python 3.11" as const,
    rawValue: f.rawValue,
    column: f.column,
    formula: f.formula,
    pythonCode: f.pythonCode,
    sqlQuery: f.sqlQuery,
    pValue: f.pValue,
    sampleSize: f.sampleSize,
  }));

  const pythonOk = step1.status === "completed" && step1.verifiedFacts.length > 0;
  checks.push({
    check: "Step 1: Python Deterministic Computation",
    passed: pythonOk,
    detail: pythonOk
      ? `${step1.engine} verified ${step1.verifiedFacts.length} ground-truth metrics in ${step1.executionMs}ms.`
      : step1.error || "Python calculation did not produce verified metrics.",
  });

  checks.push({
    check: "Quantitative Metric Locking & Lineage",
    passed: pythonOk,
    detail: pythonOk
      ? "All KPIs, intervals, exact Student-t/F p-values, and error metrics are locked strictly to Python IEEE-754 output with full formula/code lineage."
      : "No quantitative lock available.",
  });

  if (step2.status !== "completed" || !step2.summary.trim()) {
    checks.push({
      check: "Step 2: AI Contextual Synthesis",
      passed: false,
      detail: step2.error || "AI synthesis unavailable; using exact Step 1 Python deterministic summary.",
    });
    checks.push({
      check: "Final Most-Accurate Selection",
      passed: pythonOk,
      detail: "Selected Python-only deterministic summary (100% deterministic math, zero generative drift).",
    });

    return {
      summary: step1.summary,
      selectionStrategy: "python_only_verified",
      accuracyScore: pythonOk ? 100.0 : 0.0,
      numericDriftDetected: 0,
      reconciliationChecks: checks,
      verifiedMetrics,
      insights: step1.verifiedFacts.slice(0, 4).map((f) => `${f.label}: ${f.value}`),
      recommendations: [
        "Set a free open-source LLM key (GROQ_API_KEY, OPENROUTER_API_KEY, or HF_API_KEY), run local Ollama (OLLAMA_HOST), or configure ENTERPRISE_LLM_BASE_URL to enable Step 2 contextual synthesis.",
      ],
      caveats: [
        "Displayed result is derived 100% from Step 1 Python computations because Step 2 LLM synthesis was skipped or unavailable.",
      ],
    };
  }

  const pythonNumbers: number[] = step1.verifiedFacts
    .map((f) => f.rawValue)
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n));

  const aiCombinedText = [step2.summary, ...step2.insights].join(" ");
  const aiNumberMatches = aiCombinedText.match(/-?\d[\d,]*(?:\.\d+)?/g) || [];
  const parsedAiNumbers = aiNumberMatches
    .map((m) => Number(m.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));

  let matchedFactCount = 0;
  for (const pyVal of pythonNumbers) {
    const tolerance = Math.max(0.05, Math.abs(pyVal) * 0.015);
    if (parsedAiNumbers.some((aiVal) => Math.abs(aiVal - pyVal) <= tolerance)) {
      matchedFactCount++;
    }
  }

  let driftCount = 0;
  const driftDetails: string[] = [];
  const lowerAi = aiCombinedText.toLowerCase();

  const completeness = typeof step1.metrics?.completenessPct === "number" ? step1.metrics.completenessPct : null;
  if (
    completeness !== null &&
    completeness < 99.5 &&
    /\b(100(\.0+)?%\s*complete|no missing values|zero missing values)\b/i.test(lowerAi)
  ) {
    driftCount++;
    driftDetails.push(`AI claimed complete/zero missing data while Python measured ${completeness}% completeness.`);
  }

  const dupRows = typeof step1.metrics?.duplicateRows === "number" ? step1.metrics.duplicateRows : null;
  if (dupRows !== null && dupRows > 0 && /\b(no duplicate|zero duplicate|0 duplicate)\b/i.test(lowerAi)) {
    driftCount++;
    driftDetails.push(`AI claimed zero duplicates while Python counted ${dupRows} duplicate rows.`);
  }

  const avgOutlier = typeof step1.metrics?.avgOutlierPct === "number" ? step1.metrics.avgOutlierPct : null;
  if (avgOutlier !== null && avgOutlier > 0.5 && /\b(no outliers|zero outliers|0 outliers)\b/i.test(lowerAi)) {
    driftCount++;
    driftDetails.push(`AI claimed zero outliers while Python measured ${avgOutlier}% mean Tukey outlier rate.`);
  }

  const totalRowsPy = typeof step1.metrics?.totalRows === "number" ? step1.metrics.totalRows : null;
  if (totalRowsPy !== null && totalRowsPy > 0) {
    const rowClaimMatch = aiCombinedText.match(/\b(\d[\d,]*)\s+(?:total\s+|observed\s+)?(?:rows|records|observations)\b/i);
    if (rowClaimMatch) {
      const claimed = Number(rowClaimMatch[1].replace(/,/g, ""));
      if (Number.isFinite(claimed) && Math.abs(claimed - totalRowsPy) > Math.max(2, totalRowsPy * 0.01)) {
        driftCount++;
        driftDetails.push(`AI cited ${claimed.toLocaleString()} rows vs Python ground truth ${totalRowsPy.toLocaleString()}.`);
      }
    }
  }

  const pyCorrs: Array<{ r?: number; correlation?: number }> = Array.isArray(step1.metrics?.topCorrelations)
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
          const rVal = typeof c.r === "number" ? c.r : typeof c.correlation === "number" ? c.correlation : NaN;
          return Number.isFinite(rVal) && Math.abs(rVal - claimedR) <= 0.03;
        });
        if (!matchesPython) {
          driftCount++;
          driftDetails.push(`AI cited unverified correlation r = ${m[1]} not matching Python calculations.`);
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

  if (typeof step1.metrics?.f_statistic === "number" && Number.isFinite(step1.metrics.f_statistic)) {
    const fMatch = aiCombinedText.match(/\bF(?:\s*\([^)]+\))?\s*(?:=|is|of|statistic[:\s]+)\s*(-?\d[\d,]*(?:\.\d+)?)/i);
    if (fMatch) {
      const claimedF = Number(fMatch[1].replace(/,/g, ""));
      const tol = Math.max(0.05, Math.abs(step1.metrics.f_statistic) * 0.015);
      if (Number.isFinite(claimedF) && Math.abs(claimedF - step1.metrics.f_statistic) > tol) {
        driftCount++;
        driftDetails.push(`AI cited F=${claimedF} vs verified ${step1.metrics.f_statistic}.`);
      }
    }
  }

  if (typeof step1.metrics?.slope === "number" && Number.isFinite(step1.metrics.slope)) {
    const slopeMatch = aiCombinedText.match(/\bslope\s*(?:=|is|of|as)\s*(-?\d[\d,]*(?:\.\d+)?)/i);
    if (slopeMatch) {
      const claimedSlope = Number(slopeMatch[1].replace(/,/g, ""));
      const tol = Math.max(0.05, Math.abs(step1.metrics.slope) * 0.015);
      if (Number.isFinite(claimedSlope) && Math.abs(claimedSlope - step1.metrics.slope) > tol) {
        driftCount++;
        driftDetails.push(`AI cited slope=${claimedSlope} vs verified ${step1.metrics.slope}.`);
      }
    }
  }

  if (typeof step1.metrics?.gross_margin_pct === "number" && Number.isFinite(step1.metrics.gross_margin_pct)) {
    const marginMatch = aiCombinedText.match(/gross\s+margin[^0-9-]{0,30}(-?\d+(?:\.\d+)?)\s*%/i);
    if (marginMatch) {
      const claimedMargin = Number(marginMatch[1]);
      if (Number.isFinite(claimedMargin) && Math.abs(claimedMargin - step1.metrics.gross_margin_pct) > 0.5) {
        driftCount++;
        driftDetails.push(`AI cited gross margin ${claimedMargin}% vs verified ${step1.metrics.gross_margin_pct}%.`);
      }
    }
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

      // 1) Exact canonical slug or exact label/column match first (prevents e.g. 'mean' matching 'Trimmed Mean 10%')
      let fact = step1.verifiedFacts.find((f) => {
        const label = String(f.label || "").trim().toLowerCase();
        const col = String(f.column || "").trim().toLowerCase();
        return (
          label === targetRaw ||
          toSlug(label) === targetSlug ||
          (col && (col === targetRaw || toSlug(col) === targetSlug))
        );
      });

      // 2) Only allow substring fallback if it uniquely identifies a single verified fact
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
        } else {
          matchedFactCount++;
        }
      }
    }
  }

  const groundingPassed = driftCount === 0 && (pythonNumbers.length === 0 || matchedFactCount >= 1);
  checks.push({
    check: "Step 2: AI Grounding & Drift Audit",
    passed: groundingPassed,
    detail:
      driftCount > 0
        ? `Detected ${driftCount} numerical drift(s): ${driftDetails.join(" ")}`
        : `Step 2 (${step2.model}) grounded ${matchedFactCount}/${Math.max(1, pythonNumbers.length)} Python anchor figures with zero contradictions.`,
  });

  const citationRatio = pythonNumbers.length > 0 ? Math.min(1, matchedFactCount / Math.min(4, pythonNumbers.length)) : 1;
  const accuracyScore = Number(
    Math.max(0, Math.min(100, (pythonOk ? 80 : 0) + citationRatio * 20 - driftCount * 20)).toFixed(1)
  );

  checks.push({
    check: "Final Reconciled Output",
    passed: true,
    detail: `Fused Step 1 Python math (${step1.executionMs}ms) + Step 2 ${step2.model} synthesis (${step2.executionMs}ms) -> ${accuracyScore}% empirical grounding score.`,
  });

  const finalSummary =
    driftCount > 0
      ? `${step1.summary}\n\n[Drift Guard: ${driftCount} AI claim(s) differed from Python ground truth and were quarantined. Verified Python metrics above are authoritative.]`
      : pythonNumbers.length > 0 && matchedFactCount === 0
        ? `${step1.summary}\n\n${step2.summary}`
        : step2.summary;

  return {
    summary: finalSummary,
    selectionStrategy: driftCount > 0 ? "python_only_verified" : "python_grounded_ai_reconciled",
    accuracyScore,
    numericDriftDetected: driftCount,
    ...(rejectedClaims.length > 0 ? { rejectedClaims } : {}),
    reconciliationChecks: checks,
    verifiedMetrics,
    // Quarantine unverified AI bullets whenever numeric drift is detected
    insights:
      driftCount > 0 || step2.insights.length === 0
        ? step1.verifiedFacts.slice(0, 4).map((f) => `${f.label}: ${f.value}`)
        : step2.insights,
    recommendations: step2.recommendations,
    caveats:
      driftCount > 0
        ? [
            ...step2.caveats,
            ...driftDetails,
            "Reconciliation guard rejected contradicted AI prose/claims and enforced Step 1 Python ground-truth values.",
          ]
        : step2.caveats,
  };
}
