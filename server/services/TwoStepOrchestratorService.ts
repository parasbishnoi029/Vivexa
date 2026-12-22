import { llmRouter } from "./llmRouter";
import { logger } from "../utils/logger";
import {
  PythonCalculationEngine,
  PythonDatasetSummaryResult,
  PythonForecastResult,
  PythonPredictionResult,
} from "./PythonCalculationEngine";
import {
  reconcilePythonAndAi,
  type TwoStepTaskType,
  type VerifiedFact,
  type Step1PythonOutput,
  type StructuredClaim,
  type Step2AiOutput,
  type ReconciliationCheck,
  type ReconciledFinalResult,
} from "./driftReconciliation";
import {
  buildFactStore,
  collectDataQualityWarnings,
  FactTemplateError,
  renderNarrativeBundle,
} from "./factTemplateRenderer";

export {
  reconcilePythonAndAi,
  type TwoStepTaskType,
  type VerifiedFact,
  type Step1PythonOutput,
  type StructuredClaim,
  type Step2AiOutput,
  type ReconciliationCheck,
  type ReconciledFinalResult,
};

export interface TwoStepPipelineEnvelope {
  pipelineVersion: "2.0";
  taskType: TwoStepTaskType;
  generatedAt: string;
  step1_python: Step1PythonOutput;
  step2_ai: Step2AiOutput;
  final_result: ReconciledFinalResult;
}

function getActiveFreeModelLabel(): string {
  const catalog = llmRouter.getProviderCatalog();
  return `${catalog.activeProvider}:${catalog.activeModel}`;
}

export class TwoStepOrchestratorService {
  /**
   * Step 2: Takes an already-computed Step 1 Python output and runs the active Free Open-Source LLM
   * to generate narrative templates using ONLY `{fact_id}` placeholders (zero raw digits typed by AI).
   * Retries once if a placeholder check fails, then falls back cleanly to the Python-only summary.
   */
  public static async synthesizeFromPythonStep1(params: {
    taskType: TwoStepTaskType;
    step1: Step1PythonOutput;
    userGoal?: string;
    domainContext?: string;
  }): Promise<TwoStepPipelineEnvelope> {
    const aiStart = Date.now();
    const activeModelLabel = getActiveFreeModelLabel();
    const factStore = buildFactStore(params.step1.verifiedFacts, params.step1.metrics);
    const enrichedStep1: Step1PythonOutput = {
      ...params.step1,
      datasetHash: params.step1.datasetHash || factStore.datasetHash,
      dataQualityWarnings: Array.from(
        new Set([
          ...(params.step1.dataQualityWarnings || []),
          ...collectDataQualityWarnings(params.step1.metrics, params.taskType),
        ])
      ),
    };

    if (!llmRouter.hasConfiguredFreeProvider()) {
      const step2Err: Step2AiOutput = {
        status: "error",
        model: activeModelLabel,
        executionMs: Date.now() - aiStart,
        summary: "",
        insights: [],
        recommendations: [],
        caveats: [],
        placeholderMode: "python_only_fallback",
        error:
          "No free open-source LLM provider configured (set GROQ_API_KEY, OPENROUTER_API_KEY, HF_API_KEY, or OLLAMA_HOST). Locked strictly to Step 1 Python ground truth.",
      };
      return {
        pipelineVersion: "2.0",
        taskType: params.taskType,
        generatedAt: new Date().toISOString(),
        step1_python: enrichedStep1,
        step2_ai: step2Err,
        final_result: reconcilePythonAndAi(enrichedStep1, step2Err, params.taskType),
      };
    }

    const availableFactsJson = JSON.stringify(factStore.values, null, 2);

    const systemInstruction = `You are Step 2 of Vivexa's Zero-Hallucination Analytics Pipeline.
CRITICAL PLACEHOLDER RULE:
1. NEVER type ANY digit (0-9) anywhere in summary, insights, recommendations, or caveats.
2. NEVER type bare direction, magnitude, or comparison words (such as "doubled", "tripled", "halved", "rose", "fell", "dropped", "jumped", "increased", "decreased", "higher than", "lower than", "greater than", "less than", "largest", "smallest", "flat") outside placeholders.
3. Whenever you mention a number, percentage, currency, date, label, or trend direction, insert a placeholder matching an EXACT key from the Allowed Placeholders map, e.g. {total_rows}, {projected_direction}, {projected_delta_pct}.
4. Even words like "top 3", "Q3", or "2-week" are FORBIDDEN as raw digits — write "top", "the latest quarter", or use a provided placeholder.
5. Any output containing a raw digit, an unverified direction/size word, or an unknown {fact_id} is automatically rejected.
6. Disclose real caveats (missing values, duplicates, small sample size, correlation != causation).`;

    const buildPrompt = (retryError?: string) => `TASK TYPE: ${params.taskType}
DOMAIN / CONTEXT: ${params.domainContext || "Monthly Finance Review & Verified Analytics"}
USER OBJECTIVE: ${params.userGoal || "Produce a crisp executive summary, key insights, and actionable recommendations using ONLY {fact_id} placeholders."}
${retryError ? `\nPREVIOUS ATTEMPT REJECTED: ${retryError}\nFix this strictly: emit ZERO digits outside {fact_id} braces and use ONLY keys listed below.\n` : ""}
=== ALLOWED PLACEHOLDERS (id -> exact rendered value) ===
${availableFactsJson}
=== END ALLOWED PLACEHOLDERS ===

=== DATA QUALITY WARNINGS (acknowledge if present) ===
${enrichedStep1.dataQualityWarnings && enrichedStep1.dataQualityWarnings.length > 0 ? enrichedStep1.dataQualityWarnings.join("\n") : "None detected."}
=== END WARNINGS ===

Return ONLY a valid JSON object matching this exact schema (NO raw digits anywhere outside {placeholder}):
{
  "summary": "Two to four crisp sentences using {fact_id} placeholders instead of numbers.",
  "insights": ["Concise evidence-backed bullets using {fact_id} placeholders instead of numbers."],
  "recommendations": ["Concrete practical next steps with zero raw digits."],
  "caveats": ["Honest statistical or data-quality caveats with zero raw digits."]
}`;

    let lastTemplateError: string | undefined;
    let retried = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt === 1) retried = true;
      try {
        const { data: parsed, meta } = await llmRouter.generateJsonCompletion<{
          summary?: string;
          insights?: string[];
          recommendations?: string[];
          caveats?: string[];
        }>({
          provider: "AUTO",
          systemInstruction,
          prompt: buildPrompt(lastTemplateError),
          temperature: attempt === 0 ? 0.1 : 0.0,
        });

        const rawBundle = {
          summary: String(parsed?.summary || "").trim(),
          insights: Array.isArray(parsed?.insights) ? parsed.insights.map(String) : [],
          recommendations: Array.isArray(parsed?.recommendations)
            ? parsed.recommendations.map(String)
            : [],
          caveats: Array.isArray(parsed?.caveats) ? parsed.caveats.map(String) : [],
        };

        if (!rawBundle.summary) {
          throw new FactTemplateError("MALFORMED_PLACEHOLDER", "AI returned an empty summary.");
        }

        const rendered = renderNarrativeBundle(rawBundle, factStore.values);

        const step2: Step2AiOutput = {
          status: "completed",
          model: `${meta.provider}:${meta.model}`,
          executionMs: Date.now() - aiStart,
          summary: rendered.summary,
          insights: rendered.insights,
          recommendations: rendered.recommendations,
          caveats: rendered.caveats,
          placeholderMode: "strict_placeholders",
          templateRetried: retried,
        };

        return {
          pipelineVersion: "2.0",
          taskType: params.taskType,
          generatedAt: new Date().toISOString(),
          step1_python: enrichedStep1,
          step2_ai: step2,
          final_result: reconcilePythonAndAi(enrichedStep1, step2, params.taskType),
        };
      } catch (err: any) {
        if (err instanceof FactTemplateError) {
          lastTemplateError = err.message;
          logger.warn(
            { attempt, code: err.code, err: err.message },
            "TwoStepOrchestrator placeholder verification failed"
          );
          continue;
        }
        logger.warn({ err: err?.message || err }, "TwoStepOrchestrator LLM synthesis failed");
        const step2Failed: Step2AiOutput = {
          status: "error",
          model: activeModelLabel,
          executionMs: Date.now() - aiStart,
          summary: "",
          insights: [],
          recommendations: [],
          caveats: [],
          placeholderMode: "python_only_fallback",
          error: err?.message || "Free open-source LLM synthesis request failed.",
        };
        return {
          pipelineVersion: "2.0",
          taskType: params.taskType,
          generatedAt: new Date().toISOString(),
          step1_python: enrichedStep1,
          step2_ai: step2Failed,
          final_result: reconcilePythonAndAi(enrichedStep1, step2Failed, params.taskType),
        };
      }
    }

    // Both placeholder attempts failed — fall back cleanly to Python-only summary
    const step2Fallback: Step2AiOutput = {
      status: "error",
      model: activeModelLabel,
      executionMs: Date.now() - aiStart,
      summary: "",
      insights: [],
      recommendations: [],
      caveats: [],
      placeholderMode: "python_only_fallback",
      templateRetried: true,
      templateValidationError:
        lastTemplateError || "AI failed strict placeholder check after retry.",
      error: lastTemplateError || "AI failed strict placeholder check after retry.",
    };

    return {
      pipelineVersion: "2.0",
      taskType: params.taskType,
      generatedAt: new Date().toISOString(),
      step1_python: enrichedStep1,
      step2_ai: step2Fallback,
      final_result: reconcilePythonAndAi(enrichedStep1, step2Fallback, params.taskType),
    };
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
      ...(pyForecast.naiveBaselineMape != null
        ? [
            {
              label: "Naive Baseline MAPE (Same as Last Period)",
              value: `${pyForecast.naiveBaselineMape}% (${pyForecast.beatsNaiveBaseline ? "beaten by model" : "not beaten"})`,
              rawValue: pyForecast.naiveBaselineMape,
              column: params.targetColumn,
              formula: "y_hat_naive(t) = y_{train_last}",
              pythonCode: "naive_preds = [train_vals[-1]] * len(test_vals)",
              sampleSize: params.values.length,
            },
          ]
        : []),
    ];

    const naiveNote = pyForecast.naiveBaselineWarning ? ` WARNING: ${pyForecast.naiveBaselineWarning}` : "";
    const pythonSummary = `Python 3.11 time-series solver selected '${pyForecast.model_name}' for '${params.targetColumn}' across ${params.values.length} historical ${params.freq.toLowerCase()} observations (latest actual: ${lastHist.toLocaleString()}, earliest: ${firstHist.toLocaleString()}). Out-of-sample walk-forward backtest error metrics: MAPE ${pyForecast.mape}%, sMAPE ${pyForecast.smape}%, RMSE ${pyForecast.rmse.toLocaleString()}, MAE ${pyForecast.mae.toLocaleString()}, R² ${pyForecast.r2}. Over the next ${params.horizon} periods, the target is projected from ${startForecast?.value.toLocaleString() ?? "N/A"} to ${endForecast?.value.toLocaleString() ?? "N/A"} (${deltaPct >= 0 ? "+" : ""}${deltaPct}%) with a ${params.confidenceInterval}% interval of [${endForecast?.lower.toLocaleString() ?? "N/A"}, ${endForecast?.upper.toLocaleString() ?? "N/A"}].${naiveNote}`;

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
        naiveBaselineMape: pyForecast.naiveBaselineMape ?? null,
        naiveBaselineSmape: pyForecast.naiveBaselineSmape ?? null,
        naiveBaselineRmse: pyForecast.naiveBaselineRmse ?? null,
        beatsNaiveBaseline: pyForecast.beatsNaiveBaseline ?? null,
        naiveBaselineWarning: pyForecast.naiveBaselineWarning ?? null,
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
      ...(pyPred.blockedLeakageColumns && pyPred.blockedLeakageColumns.length > 0
        ? [
            {
              label: "Blocked Leakage Columns",
              value: pyPred.blockedLeakageColumns.join(", "),
              rawValue: pyPred.blockedLeakageColumns.length,
              column: params.targetColumn,
              formula: "Excluded on training split when |r| >= 0.995, exact target copy, or leakage name pattern",
            },
          ]
        : []),
    ];

    const step1: Step1PythonOutput = {
      status: "completed",
      engine: `${pyPred.modelEngine} (80/20 Holdout Split, Pre-Split Preprocessing)`,
      executionMs: pyPred.executionMs,
      summary: pyPred.pythonSummary,
      metrics: {
        ...pyPred.metrics,
        featureImportance: pyPred.featureImportance.slice(0, 8),
        inferencePrediction: pyPred.inferencePrediction,
        splitBeforePreprocessing: pyPred.splitBeforePreprocessing ?? true,
        blockedLeakageColumns: pyPred.blockedLeakageColumns || [],
        leakageWarnings: pyPred.leakageWarnings || [],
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
