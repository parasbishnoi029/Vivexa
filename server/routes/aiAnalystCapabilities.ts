import express from "express";
import { PythonASTStaticValidatorService } from "../services/PythonASTStaticValidatorService";
import { SemanticMetricDictionaryService } from "../services/SemanticMetricDictionaryService";
import { DataNormalizationPipelineService } from "../services/DataNormalizationPipelineService";
import { AdaptiveChunkingSummarizationService } from "../services/AdaptiveChunkingSummarizationService";
import { DeterministicASTCompilerService, QueryASTNode } from "../services/DeterministicASTCompilerService";
import { callGeminiWithFallback, formatProfileContext } from "../services/aiAnalystHelpers";
import { logger } from "../utils/logger";

const STANDARD_FALLBACK_MODELS = ["AUTO"];

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

export function createAiAnalystCapabilitiesRouter(): express.Router {
  const router = express.Router();

  // POST /api/v1/gemini/execute-capability
  router.post("/execute-capability", async (req: express.Request, res: express.Response) => {
    try {
      const { capabilityId, profile, customInput, model } = req.body;
      const dsName = profile?.datasetName || "enterprise_dataset.csv";
      const totalRows = profile?.totalRows ?? 0;
      const totalCols = profile?.totalCols ?? 0;
      const profileContext = profile ? formatProfileContext(profile) : "No active dataset profile loaded.";

      const prompt = `You are a Principal Decision Intelligence Advisor.
Execute capability "${capabilityId}" on dataset "${dsName}" (${totalRows} rows x ${totalCols} columns).
COMPUTED DATASET STATISTICAL PROFILE:
${profileContext}

Operational directive: "${customInput || "Analyze full empirical scope using only observed columns and computed metrics."}"

MANDATE: Output ONLY valid JSON (no markdown fences) appropriate for "${capabilityId}". Never invent dollar amounts, synthetic chart rows, or unverified metrics not present in the dataset profile.`;

      const response = await callGeminiWithFallback({
        contents: prompt,
        candidateModels: STANDARD_FALLBACK_MODELS,
        preferredModel: model,
        config: { temperature: 0 },
      });

      const cleanJson = response.text.replace(/```json/g, "").replace(/```/g, "").trim();
      const resultJson = JSON.parse(cleanJson);
      return res.json(successResponse(resultJson));
    } catch (err: any) {
      logger.error({ err }, "Capability execution endpoint error");
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Zero-Shot AST Code Validation & Static Analysis
  router.post("/validate-python-ast", async (req, res) => {
    try {
      const { code } = req.body;
      const result = PythonASTStaticValidatorService.validatePythonCode(code || "");
      return res.json(successResponse(result));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Semantic Metric Dictionary
  router.get("/semantic-metrics", async (_req, res) => {
    try {
      const metrics = SemanticMetricDictionaryService.getAllMetrics();
      return res.json(successResponse(metrics));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Automatic Column Type Coercion & Data Normalization Pipeline
  router.post("/normalize-dataset", async (req, res) => {
    try {
      const { rawRows } = req.body;
      const result = DataNormalizationPipelineService.normalizeDataset(rawRows || []);
      const boilerplate = DataNormalizationPipelineService.getPythonDataCleaningBoilerplate();
      return res.json(successResponse({ ...result, pythonSanitizeFunction: boilerplate }));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Incremental Result Chunking & Adaptive Summarization
  router.post("/adaptive-summarize", async (req, res) => {
    try {
      const { dataRows } = req.body;
      const summary = AdaptiveChunkingSummarizationService.createAdaptiveSummary(dataRows || []);
      return res.json(successResponse(summary));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Deterministic SQL / Polars AST Compilation
  router.post("/compile-ast-query", async (req, res) => {
    try {
      const { ast, tableName } = req.body as { ast: QueryASTNode; tableName?: string };
      const compiled = DeterministicASTCompilerService.compileAST(ast, tableName || "df");
      return res.json(successResponse(compiled));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  return router;
}
