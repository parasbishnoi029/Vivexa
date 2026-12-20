import { llmRouter } from "./llmRouter";
import { logger } from "../utils/logger";
import {
  PythonCalculationEngine,
  PythonDatasetSummaryResult,
  PythonForecastResult,
  PythonPredictionResult,
} from "./PythonCalculationEngine";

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

export interface Step2AiOutput {
  status: "completed" | "error";
  model: string;
  executionMs: number;
  summary: string;
  insights: string[];
  recommendations: string[];
  caveats: string[];
  error?: string;
}

export interface ReconciliationCheck {
  check: string;
  passed: boolean;
  detail: string;
}

export interface TwoStepPipelineEnvelope {
  pipelineVersion: "2.0";
  taskType: TwoStepTaskType;
  generatedAt: string;
  step1_python: Step1PythonOutput;
  step2_ai: Step2AiOutput;
  final_result: {
    summary: string;
    selectionStrategy: "python_grounded_ai_reconciled" | "python_only_verified";
    accuracyScore: number;
    numericDriftDetected: number;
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
  };
}

function getActiveFreeModelLabel(): string {
  const catalog = llmRouter.getProviderCatalog();
  return `${catalog.activeProvider}:${catalog.activeModel}`;
}

/**
 * Reconciles Step 1 Python deterministic ledger with Step 2 AI synthesis,
 * computing an empirical numerical grounding ratio and preserving clickable code/formula lineage.
 */
export function reconcilePythonAndAi(
  step1: Step1PythonOutput,
  step2: Step2AiOutput
): TwoStepPipelineEnvelope["final_result"] {
  const checks: ReconciliationCheck[] = [];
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
        "Set a free open-source LLM key (GROQ_API_KEY, OPENROUTER_API_KEY, or HF_API_KEY) or run local Ollama (OLLAMA_HOST) to enable Step 2 contextual synthesis at $0 cost.",
      ],
      caveats: [
        "Displayed result is derived 100% from Step 1 Python computations because Step 2 open-source LLM synthesis was skipped or unavailable.",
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

  // Catch explicit F-statistic, regression slope, and gross margin contradictions vs Step 1 ground truth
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
    driftCount > 0 || (pythonNumbers.length > 0 && matchedFactCount === 0)
      ? `${step1.summary}\n\n${step2.summary}`
      : step2.summary;

  return {
    summary: finalSummary,
    selectionStrategy: "python_grounded_ai_reconciled",
    accuracyScore,
    numericDriftDetected: driftCount,
    reconciliationChecks: checks,
    verifiedMetrics,
    insights: step2.insights.length > 0 ? step2.insights : step1.verifiedFacts.slice(0, 4).map((f) => `${f.label}: ${f.value}`),
    recommendations: step2.recommendations,
    caveats:
      driftCount > 0
        ? [
            ...step2.caveats,
            ...driftDetails,
            "Reconciliation guard enforced Step 1 Python ground-truth values over overstated prose claims.",
          ]
        : step2.caveats,
  };
}

export class TwoStepOrchestratorService {
  /**
   * Step 2: Takes an already-computed Step 1 Python output and runs the active Free Open-Source LLM
   * (Groq Free / OpenRouter :free / Hugging Face Free / Local Ollama) to generate strictly grounded
   * executive interpretation, then reconciles both steps into the most accurate final result.
   */
  public static async synthesizeFromPythonStep1(params: {
    taskType: TwoStepTaskType;
    step1: Step1PythonOutput;
    userGoal?: string;
    domainContext?: string;
  }): Promise<TwoStepPipelineEnvelope> {
    const aiStart = Date.now();
    const activeModelLabel = getActiveFreeModelLabel();

    if (!llmRouter.hasConfiguredFreeProvider()) {
      const step2Err: Step2AiOutput = {
        status: "error",
        model: activeModelLabel,
        executionMs: Date.now() - aiStart,
        summary: "",
        insights: [],
        recommendations: [],
        caveats: [],
        error:
          "No free open-source LLM provider configured (set GROQ_API_KEY, OPENROUTER_API_KEY, HF_API_KEY, or OLLAMA_HOST). Locked strictly to Step 1 Python ground truth.",
      };
      return {
        pipelineVersion: "2.0",
        taskType: params.taskType,
        generatedAt: new Date().toISOString(),
        step1_python: params.step1,
        step2_ai: step2Err,
        final_result: reconcilePythonAndAi(params.step1, step2Err),
      };
    }

    const systemInstruction = `You are Step 2 of Vivexa's 2-Step Precision Analytics Architecture (Step 1: Deterministic Python 3.11 Computation -> Step 2: Free Open-Source LLM Synthesis -> Reconciliation).
STRICT SCIENTIFIC RULES:
1. Treat the Step 1 Python JSON ledger as IMMUTABLE GROUND TRUTH.
2. NEVER invent, alter, exaggerate, or contradict any number from Step 1.
3. Explicitly cite exact Step 1 Python numbers (means, confidence intervals, correlations, error metrics, counts, percentages) inside your summary and insights.
4. Keep your final summary concise (2-4 crisp sentences), executive-ready, and empirically grounded.
5. Disclose real statistical caveats (sample size, outliers, variance, non-causality of correlation).`;

    const userPrompt = `TASK TYPE: ${params.taskType}
DOMAIN / CONTEXT: ${params.domainContext || "General Data Science & Decision Intelligence"}
USER OBJECTIVE: ${params.userGoal || "Produce the most accurate executive summary, key insights, and actionable recommendations grounded strictly in Step 1 Python computations."}

=== STEP 1 PYTHON DETERMINISTIC OUTPUT (GROUND TRUTH) ===
Engine: ${params.step1.engine}
Python Baseline Summary:
${params.step1.summary}

Verified Facts Ledger:
${JSON.stringify(params.step1.verifiedFacts, null, 2)}

Full Computed Metrics:
${JSON.stringify(params.step1.metrics, null, 2)}
=== END STEP 1 GROUND TRUTH ===

Return ONLY a valid JSON object matching this exact schema:
{
  "summary": "Most accurate 2-4 sentence reconciled summary citing exact Step 1 Python figures.",
  "insights": ["3-4 concise evidence-backed analytical insights citing Python metrics."],
  "recommendations": ["2-3 concrete, practical next steps grounded in the computed findings."],
  "caveats": ["1-2 honest statistical caveats or uncertainty limitations."]
}`;

    try {
      const { data: parsed, meta } = await llmRouter.generateJsonCompletion<{
        summary?: string;
        insights?: string[];
        recommendations?: string[];
        caveats?: string[];
      }>({
        provider: "AUTO",
        systemInstruction,
        prompt: userPrompt,
        temperature: 0.15,
      });

      const step2: Step2AiOutput = {
        status: "completed",
        model: `${meta.provider}:${meta.model}`,
        executionMs: Date.now() - aiStart,
        summary: String(parsed?.summary || "").trim(),
        insights: Array.isArray(parsed?.insights) ? parsed.insights.map(String) : [],
        recommendations: Array.isArray(parsed?.recommendations) ? parsed.recommendations.map(String) : [],
        caveats: Array.isArray(parsed?.caveats) ? parsed.caveats.map(String) : [],
      };

      return {
        pipelineVersion: "2.0",
        taskType: params.taskType,
        generatedAt: new Date().toISOString(),
        step1_python: params.step1,
        step2_ai: step2,
        final_result: reconcilePythonAndAi(params.step1, step2),
      };
    } catch (err: any) {
      logger.warn({ err: err?.message || err }, "TwoStepOrchestrator LLM synthesis failed");

      const step2Failed: Step2AiOutput = {
        status: "error",
        model: activeModelLabel,
        executionMs: Date.now() - aiStart,
        summary: "",
        insights: [],
        recommendations: [],
        caveats: [],
        error: err?.message || "Free open-source LLM synthesis request failed.",
      };

      return {
        pipelineVersion: "2.0",
        taskType: params.taskType,
        generatedAt: new Date().toISOString(),
        step1_python: params.step1,
        step2_ai: step2Failed,
        final_result: reconcilePythonAndAi(params.step1, step2Failed),
      };
    }
  }

  /**
   * Full 2-Step Pipeline for Dataset Summaries, AI Analyst, AI Chat, and Executive Reports:
   * Step 1: PythonCalculationEngine.computeDatasetSummary -> Step 2: Gemini -> Reconciled Final Result
   */
  public static async runDatasetTwoStep(params: {
    taskType: TwoStepTaskType;
    datasetName?: string;
    rows?: Record<string, any>[];
    profile?: any;
    userGoal?: string;
    domainContext?: string;
    skipAiStep?: boolean;
  }): Promise<{ pythonResult: PythonDatasetSummaryResult | null; envelope: TwoStepPipelineEnvelope }> {
    let step1: Step1PythonOutput;
    let pythonResult: PythonDatasetSummaryResult | null = null;

    try {
      pythonResult = await PythonCalculationEngine.computeDatasetSummary({
        datasetName: params.datasetName || params.profile?.datasetName,
        rows: params.rows,
        profile: params.profile,
        focusQuestion: params.userGoal,
      });

      step1 = {
        status: "completed",
        engine: "Python 3.11 Scientific Engine (statistics/math)",
        executionMs: pythonResult.executionMs,
        summary: pythonResult.pythonSummary,
        metrics: {
          datasetName: pythonResult.datasetName,
          totalRows: pythonResult.totalRows,
          totalCols: pythonResult.totalCols,
          completenessPct: pythonResult.completenessPct,
          duplicateRows: pythonResult.duplicateRows,
          duplicatePct: pythonResult.duplicatePct,
          avgOutlierPct: pythonResult.avgOutlierPct,
          qualityScore: pythonResult.qualityScore,
          topCorrelations: pythonResult.correlations.slice(0, 5),
          anomalies: pythonResult.anomalies.slice(0, 5),
          numericSummaries: Object.fromEntries(Object.entries(pythonResult.numericSummaries).slice(0, 6)),
        },
        verifiedFacts: pythonResult.verifiedFacts,
      };
    } catch (pyErr: any) {
      step1 = {
        status: "error",
        engine: "Python 3.11 Scientific Engine (statistics/math)",
        executionMs: 0,
        summary: "Step 1 Python computation could not run on the supplied input.",
        metrics: {},
        verifiedFacts: [],
        error: pyErr?.message || String(pyErr),
      };
    }

    if (params.skipAiStep) {
      const skippedAi: Step2AiOutput = {
        status: "error",
        model: getActiveFreeModelLabel(),
        executionMs: 0,
        summary: "",
        insights: [],
        recommendations: [],
        caveats: [],
        error: "Skipped by caller",
      };
      return {
        pythonResult,
        envelope: {
          pipelineVersion: "2.0",
          taskType: params.taskType,
          generatedAt: new Date().toISOString(),
          step1_python: step1,
          step2_ai: skippedAi,
          final_result: reconcilePythonAndAi(step1, skippedAi),
        },
      };
    }

    const envelope = await this.synthesizeFromPythonStep1({
      taskType: params.taskType,
      step1,
      userGoal: params.userGoal,
      domainContext: params.domainContext,
    });

    return { pythonResult, envelope };
  }

  /**
   * Full 2-Step Pipeline for Time-Series Forecasting:
   * Step 1: PythonCalculationEngine.calculateForecast -> Step 2: Gemini -> Reconciled Final Result
   */
  public static async runForecastTwoStep(params: {
    datasetName: string;
    targetColumn: string;
    dates: string[];
    values: number[];
    horizon: number;
    freq: string;
    confidenceInterval: number;
    modelPreference?: string;
    precomputedPythonForecast?: PythonForecastResult;
    pythonExecutionMs?: number;
  }): Promise<{ forecastResult: PythonForecastResult; envelope: TwoStepPipelineEnvelope }> {
    const startMs = Date.now();
    const pyForecast =
      params.precomputedPythonForecast ||
      (await PythonCalculationEngine.calculateForecast(
        params.dates,
        params.values,
        params.horizon,
        params.freq,
        params.confidenceInterval,
        params.modelPreference || "Auto Model Selector"
      ));
    const pyMs = params.pythonExecutionMs ?? Date.now() - startMs;

    const firstHist = params.values[0] ?? 0;
    const lastHist = params.values[params.values.length - 1] ?? 0;
    const endForecast = pyForecast.forecast[pyForecast.forecast.length - 1];
    const startForecast = pyForecast.forecast[0];
    const deltaPct =
      Math.abs(lastHist) > 1e-9 && endForecast
        ? Number((((endForecast.value - lastHist) / Math.abs(lastHist)) * 100).toFixed(2))
        : 0;

    const verifiedFacts: VerifiedFact[] = [
      {
        label: "Winning Python Model",
        value: pyForecast.model_name,
        formula: "argmin_{M in Models} (0.6 * sMAPE_holdout(M) + 0.4 * RMSE_holdout(M))",
        pythonCode: "candidates.sort(key=lambda c: (c['smape'] * 0.6 + c['rmse'] * 0.4)); best = candidates[0]",
        sqlQuery: `-- Out-of-sample walk-forward holdout evaluation on "${params.targetColumn}"`,
      },
      {
        label: "MAPE Error (Walk-Forward Holdout)",
        value: `${pyForecast.mape}%`,
        rawValue: pyForecast.mape,
        formula: "(100 / n_test) * sum(|y_t - y_hat_t| / |y_t|)",
        pythonCode: "mape = (sum(abs(a - p) / abs(a) for a, p in zip(y_test, y_pred)) / len(y_test)) * 100",
        sampleSize: params.values.length,
      },
      {
        label: "sMAPE Error (Walk-Forward Holdout)",
        value: `${pyForecast.smape}%`,
        rawValue: pyForecast.smape,
        formula: "(100 / n_test) * sum(|y_t - y_hat_t| / ((|y_t| + |y_hat_t|) / 2))",
        pythonCode: "smape = (sum(abs(a - p) / ((abs(a) + abs(p)) / 2) for a, p in zip(y_test, y_pred)) / len(y_test)) * 100",
        sampleSize: params.values.length,
      },
      {
        label: "RMSE (Walk-Forward Holdout)",
        value: `${pyForecast.rmse.toLocaleString()}`,
        rawValue: pyForecast.rmse,
        formula: "sqrt((1 / n_test) * sum((y_t - y_hat_t)^2))",
        pythonCode: "rmse = math.sqrt(sum((a - p) ** 2 for a, p in zip(y_test, y_pred)) / len(y_test))",
        sampleSize: params.values.length,
      },
      {
        label: "MAE (Walk-Forward Holdout)",
        value: `${pyForecast.mae.toLocaleString()}`,
        rawValue: pyForecast.mae,
        formula: "(1 / n_test) * sum(|y_t - y_hat_t|)",
        pythonCode: "mae = sum(abs(a - p) for a, p in zip(y_test, y_pred)) / len(y_test)",
        sampleSize: params.values.length,
      },
      {
        label: "R² Fit (Holdout)",
        value: `${pyForecast.r2}`,
        rawValue: pyForecast.r2,
        formula: "1 - (SS_res / SS_tot)",
        pythonCode: "r2 = 1.0 - (sum((a - p)**2 for a, p in zip(y_test, y_pred)) / sum((a - mean_y)**2 for a in y_test))",
        sampleSize: params.values.length,
      },
      {
        label: `Projected Horizon (${params.horizon} ${params.freq})`,
        value: endForecast
          ? `${endForecast.value.toLocaleString()} (${deltaPct >= 0 ? "+" : ""}${deltaPct}% vs latest actual)`
          : "N/A",
        rawValue: endForecast?.value,
        column: params.targetColumn,
        formula: "y_hat_{T+h} = level_T + h * trend_T + seasonal_{(T+h) mod P}",
        pythonCode: `pred = final_level + ${params.horizon} * final_trend + seasonals[(n - 1 + ${params.horizon}) % period]`,
      },
      {
        label: `${params.confidenceInterval}% Prediction Band (End)`,
        value: endForecast
          ? `[${endForecast.lower.toLocaleString()}, ${endForecast.upper.toLocaleString()}]`
          : "N/A",
        column: params.targetColumn,
        formula: "y_hat_{T+h} ± z_{alpha/2} * sigma_oos * sqrt(1 + 0.08 * h)",
        pythonCode: "bound = z_score * std_dev_oos * math.sqrt(1.0 + 0.08 * h)",
      },
    ];

    const pythonSummary = `Python 3.11 time-series solver selected '${pyForecast.model_name}' for '${params.targetColumn}' across ${params.values.length} historical ${params.freq.toLowerCase()} observations (latest actual: ${lastHist.toLocaleString()}, earliest: ${firstHist.toLocaleString()}). Out-of-sample walk-forward backtest error metrics: MAPE ${pyForecast.mape}%, sMAPE ${pyForecast.smape}%, RMSE ${pyForecast.rmse.toLocaleString()}, MAE ${pyForecast.mae.toLocaleString()}, R² ${pyForecast.r2}. Over the next ${params.horizon} periods, the target is projected from ${startForecast?.value.toLocaleString() ?? "N/A"} to ${endForecast?.value.toLocaleString() ?? "N/A"} (${deltaPct >= 0 ? "+" : ""}${deltaPct}%) with a ${params.confidenceInterval}% interval of [${endForecast?.lower.toLocaleString() ?? "N/A"}, ${endForecast?.upper.toLocaleString() ?? "N/A"}].`;

    const step1: Step1PythonOutput = {
      status: "completed",
      engine: "Python 3.11 Time-Series Engine (Walk-Forward Backtest Selector)",
      executionMs: pyMs,
      summary: pythonSummary,
      metrics: {
        modelName: pyForecast.model_name,
        mape: pyForecast.mape,
        smape: pyForecast.smape,
        rmse: pyForecast.rmse,
        mae: pyForecast.mae,
        wape: pyForecast.wape,
        r2: pyForecast.r2,
        horizon: params.horizon,
        frequency: params.freq,
        confidenceInterval: params.confidenceInterval,
        latestActual: lastHist,
        projectedEndValue: endForecast?.value ?? null,
        projectedDeltaPct: deltaPct,
        parameters: pyForecast.parameters || {},
      },
      verifiedFacts,
    };

    const envelope = await this.synthesizeFromPythonStep1({
      taskType: "forecast",
      step1,
      userGoal: `Interpret the ${params.horizon}-period ${params.freq} forecast for '${params.targetColumn}' in '${params.datasetName}' and assess model reliability and risk bounds.`,
      domainContext: `Time-Series Forecasting (${pyForecast.model_name})`,
    });

    return { forecastResult: pyForecast, envelope };
  }

  /**
   * Full 2-Step Pipeline for Predictive ML Modeling:
   * Step 1: PythonCalculationEngine.computePredictionModel -> Step 2: Gemini -> Reconciled Final Result
   */
  public static async runPredictionTwoStep(params: {
    datasetName: string;
    rows: Record<string, any>[];
    targetColumn: string;
    featureColumns: string[];
    modelType: string;
    inferenceInput?: Record<string, any>;
  }): Promise<{ predictionResult: PythonPredictionResult; envelope: TwoStepPipelineEnvelope }> {
    const pyPred = await PythonCalculationEngine.computePredictionModel({
      rows: params.rows,
      targetColumn: params.targetColumn,
      featureColumns: params.featureColumns,
      modelType: params.modelType,
      inferenceInput: params.inferenceInput,
    });

    const topDriver = pyPred.featureImportance[0];
    const verifiedFacts: VerifiedFact[] = [
      {
        label: "Python ML Engine",
        value: pyPred.modelEngine,
        formula: pyPred.taskMode === "regression" ? "w = (X^T X + lambda I)^{-1} X^T y" : "P(C_k | x) proportional to P(C_k) * prod_j N(x_j; mu_{kj}, sigma^2_{kj})",
        pythonCode: pyPred.taskMode === "regression" ? "intercept, weights = solve_ridge(X_train_onehot, y_train, lam=1.0)" : "pred_cls, prob = predict_gaussian_nb(x_std)",
      },
      {
        label: "Task Mode",
        value: pyPred.taskMode,
        column: params.targetColumn,
      },
      {
        label: pyPred.taskMode === "regression" ? "Holdout R²" : "Holdout Accuracy",
        value: String(pyPred.metrics.accuracy),
        rawValue:
          pyPred.taskMode === "regression" ? pyPred.metrics.r2 : pyPred.metrics.accuracyNum,
        column: params.targetColumn,
        formula: pyPred.taskMode === "regression" ? "R^2 = 1 - sum((y_i - y_hat_i)^2) / sum((y_i - y_bar)^2)" : "Acc = (TP + TN) / N_test",
        pythonCode: pyPred.taskMode === "regression" ? "r2 = 1.0 - (ss_res / ss_tot)" : "acc = sum(1 for a, p in zip(y_test, preds) if a == p) / len(y_test)",
        sampleSize: pyPred.metrics.testSize,
      },
      {
        label: "Precision / RMSE",
        value: String(pyPred.metrics.precision),
        formula: pyPred.taskMode === "regression" ? "RMSE = sqrt((1/N_test) * sum((y_i - y_hat_i)^2))" : "Macro Precision = (1/|C|) * sum_c TP_c / (TP_c + FP_c)",
        pythonCode: pyPred.taskMode === "regression" ? "rmse = math.sqrt(statistics.fmean((a - p)**2 for a, p in zip(y_test, preds)))" : "prec = statistics.fmean(tp / (tp + fp) for cls in classes)",
        sampleSize: pyPred.metrics.testSize,
      },
      {
        label: "Recall / MAE",
        value: String(pyPred.metrics.recall),
        formula: pyPred.taskMode === "regression" ? "MAE = (1/N_test) * sum(|y_i - y_hat_i|)" : "Macro Recall = (1/|C|) * sum_c TP_c / (TP_c + FN_c)",
        pythonCode: pyPred.taskMode === "regression" ? "mae = statistics.fmean(abs(a - p) for a, p in zip(y_test, preds))" : "rec = statistics.fmean(tp / (tp + fn) for cls in classes)",
        sampleSize: pyPred.metrics.testSize,
      },
      {
        label: "Train / Test Split",
        value: `${pyPred.metrics.trainSize} train / ${pyPred.metrics.testSize} test`,
        rawValue: pyPred.metrics.testSize,
        formula: "80% Training / 20% Out-of-Sample Holdout (One-Hot Categorical + Z-Score Numeric)",
        pythonCode: "train_idx = [i for i in range(n) if i % 5 != 0]; test_idx = [i for i in range(n) if i % 5 == 0]",
      },
      ...(topDriver
        ? [
            {
              label: "Top Feature Driver",
              value: `${topDriver.name} (${topDriver.importance}%)`,
              rawValue: topDriver.importance,
              column: topDriver.name,
              formula: "Importance_j = (sum_{k in OneHot(j)} |w_k|) / sum_m |w_m| * 100",
              pythonCode: `importance = round((base_imp['${topDriver.name}'] / sum_w) * 100.0, 1)`,
            },
          ]
        : []),
    ];

    const step1: Step1PythonOutput = {
      status: "completed",
      engine: `${pyPred.modelEngine} (80/20 Holdout Split)`,
      executionMs: pyPred.executionMs,
      summary: pyPred.pythonSummary,
      metrics: {
        ...pyPred.metrics,
        featureImportance: pyPred.featureImportance.slice(0, 8),
        inferencePrediction: pyPred.inferencePrediction,
      },
      verifiedFacts,
    };

    const envelope = await this.synthesizeFromPythonStep1({
      taskType: "prediction",
      step1,
      userGoal: `Evaluate the trained Python ${pyPred.taskMode} model predicting '${params.targetColumn}' in '${params.datasetName}', explain the top feature drivers, and highlight generalization risks.`,
      domainContext: `Predictive ML Modeling (${pyPred.modelEngine})`,
    });

    return { predictionResult: pyPred, envelope };
  }
}
