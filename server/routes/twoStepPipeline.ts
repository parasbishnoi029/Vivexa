import express from "express";
import { TwoStepOrchestratorService, TwoStepTaskType } from "../services/TwoStepOrchestratorService";
import { enforceAiQuotaMiddleware } from "../limits";
import { logger } from "../utils/logger";

export const twoStepPipelineRouter = express.Router();
twoStepPipelineRouter.use(enforceAiQuotaMiddleware);

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

/**
 * POST /api/v1/pipeline/two-step
 * Universal 2-Step Pipeline (Step 1: Python 3.11 -> Step 2: Gemini AI -> Reconciled Final Result)
 */
twoStepPipelineRouter.post("/two-step", async (req: express.Request, res: express.Response) => {
  try {
    const {
      taskType = "dataset_summary",
      datasetName,
      rows,
      profile,
      userGoal,
      domainContext,
    } = req.body || {};

    const allowedTasks: TwoStepTaskType[] = [
      "ai_analyst",
      "ai_chat",
      "executive_report",
      "forecast",
      "prediction",
      "dataset_summary",
    ];
    const safeTaskType: TwoStepTaskType = allowedTasks.includes(taskType) ? taskType : "dataset_summary";

    const { pythonResult, envelope } = await TwoStepOrchestratorService.runDatasetTwoStep({
      taskType: safeTaskType,
      datasetName: typeof datasetName === "string" ? datasetName : undefined,
      rows: Array.isArray(rows) ? rows : undefined,
      profile,
      userGoal: typeof userGoal === "string" ? userGoal : undefined,
      domainContext: typeof domainContext === "string" ? domainContext : undefined,
    });

    return res.json(
      successResponse({
        pythonResult,
        twoStepPipeline: envelope,
      })
    );
  } catch (err: any) {
    logger.error({ err }, "TwoStepPipeline /two-step error");
    return res.status(500).json({
      success: false,
      data: null,
      error: err?.message || "Failed to execute 2-step pipeline.",
    });
  }
});

/**
 * POST /api/v1/pipeline/forecast
 * 2-Step Time-Series Forecast directly on supplied dates & values (Step 1: Python -> Step 2: AI)
 */
twoStepPipelineRouter.post("/forecast", async (req: express.Request, res: express.Response) => {
  try {
    const {
      datasetName = "Enterprise Time Series",
      targetColumn = "value",
      dates,
      values,
      horizon = 12,
      freq = "Monthly",
      confidenceInterval = 95,
      modelPreference = "Auto Model Selector",
    } = req.body || {};

    if (!Array.isArray(dates) || !Array.isArray(values) || values.length < 5) {
      return res.status(400).json({
        success: false,
        data: null,
        error: "At least 5 historical date/value pairs are required for 2-step forecasting.",
      });
    }

    const safeHorizon = Math.max(1, Math.min(365, Number(horizon) || 12));
    const safeConf = Number(confidenceInterval) <= 1 ? Number(confidenceInterval) * 100 : Number(confidenceInterval) || 95;

    const { forecastResult, envelope } = await TwoStepOrchestratorService.runForecastTwoStep({
      datasetName: String(datasetName),
      targetColumn: String(targetColumn),
      dates: dates.map(String),
      values: values.map(Number),
      horizon: safeHorizon,
      freq: String(freq),
      confidenceInterval: safeConf,
      modelPreference: String(modelPreference),
    });

    return res.json(
      successResponse({
        forecastResult,
        twoStepPipeline: envelope,
      })
    );
  } catch (err: any) {
    logger.error({ err }, "TwoStepPipeline /forecast error");
    return res.status(500).json({
      success: false,
      data: null,
      error: err?.message || "Failed to execute 2-step forecast pipeline.",
    });
  }
});

/**
 * POST /api/v1/pipeline/predict
 * 2-Step Predictive ML Training & Inference (Step 1: Python Ridge/NB -> Step 2: AI Diagnostics)
 */
twoStepPipelineRouter.post("/predict", async (req: express.Request, res: express.Response) => {
  try {
    const {
      datasetName = "Active Dataset",
      rows,
      targetColumn,
      featureColumns,
      modelType = "Auto",
      inferenceInput,
    } = req.body || {};

    if (!Array.isArray(rows) || rows.length < 8) {
      return res.status(400).json({
        success: false,
        data: null,
        error: "At least 8 data rows are required for Python model training.",
      });
    }
    if (!targetColumn || !Array.isArray(featureColumns) || featureColumns.length === 0) {
      return res.status(400).json({
        success: false,
        data: null,
        error: "targetColumn and at least one featureColumn are required.",
      });
    }

    const { predictionResult, envelope } = await TwoStepOrchestratorService.runPredictionTwoStep({
      datasetName: String(datasetName),
      rows,
      targetColumn: String(targetColumn),
      featureColumns: featureColumns.map(String),
      modelType: String(modelType),
      inferenceInput: inferenceInput && typeof inferenceInput === "object" ? inferenceInput : undefined,
    });

    return res.json(
      successResponse({
        predictionResult,
        twoStepPipeline: envelope,
      })
    );
  } catch (err: any) {
    logger.error({ err }, "TwoStepPipeline /predict error");
    return res.status(500).json({
      success: false,
      data: null,
      error: err?.message || "Failed to execute 2-step prediction pipeline.",
    });
  }
});
