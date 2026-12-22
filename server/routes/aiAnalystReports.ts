import express from "express";
import { TwoStepOrchestratorService } from "../services/TwoStepOrchestratorService";
import {
  callGeminiWithFallback,
  buildGroundedFallbackAnalyze,
  buildGroundedFallbackEnterprise,
  normalizeAnalyzeSummary,
  normalizeEnterpriseIntelligence,
} from "../services/aiAnalystHelpers";
import {
  DECISION_INTELLIGENCE_SYSTEM_PROMPT,
  buildGroundedFallbackExecutiveReport,
} from "../services/aiAnalystFallbacks";
import { logger } from "../utils/logger";

const STANDARD_FALLBACK_MODELS = ["AUTO"];
const ENTERPRISE_FALLBACK_MODELS = ["AUTO"];

const ANALYZE_SUMMARY_SCHEMA_SPEC = `{
  "dataset_name": "string",
  "executive_summary": "string (2-4 sentences citing ONLY exact Step 1 Python counts, percentages, and correlations)",
  "key_findings": ["string"],
  "anomalies_and_risks": ["string"],
  "strategic_actions": [{ "priority": "High|Medium|Low", "action": "string" }],
  "ml_strategy_narrative": "string",
  "feature_drivers": [{ "feature": "EXACT_COLUMN_NAME_FROM_SCHEMA", "impact": "High|Medium|Low", "reasoning": "string" }],
  "data_quality_strategy": "string",
  "bias_and_fairness_assessment": "string",
  "ml_benchmark_recommendations": [{ "algorithm": "string", "task_type": "string", "target_variable": "string", "expected_metric": "string", "suitability_score": 0, "rationale": "string" }],
  "multi_agent_consensus": {
    "consensus_score": 0,
    "consensus_match_level": "string",
    "data_engineer_perspective": "string",
    "statistician_perspective": "string",
    "business_analyst_perspective": "string",
    "ml_architect_perspective": "string",
    "dissent_and_risks": ["string"],
    "final_agreement": "string"
  }
}`;

const ENTERPRISE_SCHEMA_SPEC = `{
  "detected_domain": "string",
  "confidence_percentage": 0,
  "business_profile": { "industry": "string", "business_model": "string", "products_or_services": ["string"], "target_customers": "string", "revenue_streams": ["string"], "primary_business_goal": "string", "key_kpis": ["string"], "common_risks": ["string"] },
  "industry_knowledge": { "benchmarks": [{ "metric": "string", "benchmark": "string", "status": "string" }], "business_processes": ["string"], "regulations": ["string"], "typical_dashboards": ["string"], "ml_use_cases": ["string"] },
  "business_insights": [{ "title": "string", "business_meaning": "string", "impact": "string", "risk": "string", "recommended_action": "string", "expected_benefit": "string" }],
  "executive_advisor": { "CEO": "string", "CFO": "string", "COO": "string", "CMO": "string", "CTO": "string" },
  "business_questions": ["string"],
  "decision_support": [{ "priority": "string", "impact": "string", "effort": "string", "estimated_risk": "string", "dependencies": ["string"], "expected_outcome": "string", "success_metrics": ["string"] }]
}`;

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

function resolveFullRowsOrUndefined(rawRows: any, totalRows: number): Record<string, any>[] | undefined {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return undefined;
  // Prevent silent row-count drift: only pass rawRows directly to Python if it represents the full dataset
  if (totalRows > 0 && rawRows.length < totalRows) return undefined;
  return rawRows;
}

export function createAiAnalystReportsRouter(): express.Router {
  const router = express.Router();

  // POST /api/v1/gemini/enterprise-intelligence
  router.post("/enterprise-intelligence", async (req: express.Request, res: express.Response) => {
    try {
      const { profile, dataset_name, project_description, industry_hint } = req.body;
      const dsName = dataset_name || profile?.datasetName || "Business Dataset";
      const numCols = profile?.numericColumns?.join(", ") || "None detected";
      const catCols = profile?.categoricalColumns?.join(", ") || "None detected";

      const prompt = `You are Vivexa's Chief Enterprise Business Intelligence Consultant.
Analyze the following dataset profile and project details to provide rigorous, industry-specific intelligence.

Dataset Name: ${dsName}
Numeric Columns: ${numCols}
Categorical Columns: ${catCols}
Project Description: ${project_description || "General Business Analytics"}
Industry Hint: ${industry_hint || "Auto-detect"}
CRITICAL: Do NOT hallucinate specific dollar amounts, exact percentages, standard errors, statistical p-values, or bootstrap iterations unless explicitly provided in the dataset summary.

You MUST output ONLY valid JSON strictly matching this schema:
${ENTERPRISE_SCHEMA_SPEC}`;

      let jsonResult: any;
      try {
        const response = await callGeminiWithFallback({
          contents: prompt,
          candidateModels: ENTERPRISE_FALLBACK_MODELS,
          preferredModel: req.body.model,
          config: { responseMimeType: "application/json", temperature: 0 },
        });
        const clean = response.text.replace(/```json/g, "").replace(/```/g, "").trim();
        jsonResult = normalizeEnterpriseIntelligence(JSON.parse(clean), profile, dsName);
      } catch (e: any) {
        logger.warn({ err: e?.message }, "Enterprise intelligence LLM fallback engaged");
        jsonResult = buildGroundedFallbackEnterprise(profile, dsName);
      }

      return res.json(successResponse(jsonResult));
    } catch (err: any) {
      logger.error({ err }, "Enterprise intelligence error");
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // POST /api/v1/gemini/analyze
  router.post("/analyze", async (req: express.Request, res: express.Response) => {
    try {
      const { profile, rawRows, dataset_name, rows, cols, columns, sample_data, customHypothesis, analystNotes } = req.body;
      const dsName = profile?.datasetName || dataset_name || "Uploaded Dataset";
      const totalRows = profile?.totalRows ?? rows ?? (Array.isArray(rawRows) ? rawRows.length : 0);
      const totalCols = profile?.totalCols ?? cols ?? 0;

      const userObjectiveParts = [
        `Deliver an executive statistical analysis and strategic decision summary for dataset '${dsName}'.`,
        customHypothesis ? `Evaluate user hypothesis: ${customHypothesis}` : "",
        analystNotes ? `Analyst notes & constraints: ${analystNotes}` : "",
      ].filter(Boolean);

      const { pythonResult, envelope: twoStepPipeline } = await TwoStepOrchestratorService.runDatasetTwoStep({
        taskType: "ai_analyst",
        datasetName: dsName,
        rows: resolveFullRowsOrUndefined(rawRows, totalRows),
        profile,
        userGoal: userObjectiveParts.join(" "),
      });

      const analysisPrompt = `${DECISION_INTELLIGENCE_SYSTEM_PROMPT}

STEP 1 PYTHON DETERMINISTIC GROUND TRUTH (IMMUTABLE):
${twoStepPipeline.step1_python.summary}
Verified Facts:
${JSON.stringify(twoStepPipeline.step1_python.verifiedFacts, null, 2)}

You are analyzing the dataset "${dsName}".
Rows: ${totalRows}, Columns: ${totalCols}.
${customHypothesis ? `USER HYPOTHESIS TO TEST: ${customHypothesis}` : ""}
${analystNotes ? `ANALYST NOTES: ${analystNotes}` : ""}

COMPUTED PROFILE DATA:
${
  profile
    ? JSON.stringify(
        {
          scores: profile.scores,
          scoreExplanations: profile.scoreExplanations,
          numericColumns: profile.numericColumns,
          categoricalColumns: profile.categoricalColumns,
          columnsSummary: profile.columns?.map((c: any) => ({
            name: c.name,
            type: c.type,
            nullPct: c.nullPercentage,
            uniqueCount: c.uniqueCount,
            numStats: c.numericStats,
            topCat: c.categoricalStats?.topCategories?.slice(0, 3),
          })),
          correlations: profile.correlations?.slice(0, 8),
          statisticalTests: profile.statisticalTests,
          mlRecommendations: profile.mlRecommendations,
          sampleRows: profile.rawSampleRows?.slice(0, 3),
        },
        null,
        2
      )
    : `Columns: ${JSON.stringify(columns)}, Sample: ${JSON.stringify(sample_data)}`
}

Return ONLY valid JSON strictly matching this schema (use ONLY real column names from the dataset):
${ANALYZE_SUMMARY_SCHEMA_SPEC}`;

      let aiOutput: any = null;
      try {
        const response = await callGeminiWithFallback({
          contents: analysisPrompt,
          candidateModels: STANDARD_FALLBACK_MODELS,
          preferredModel: req.body.model,
          config: { responseMimeType: "application/json", temperature: 0.1 },
        });
        const cleanJson = (response.text || "{}").replace(/```json/g, "").replace(/```/g, "").trim();
        aiOutput = JSON.parse(cleanJson);
      } catch (apiOrParseErr: any) {
        logger.warn({ err: apiOrParseErr?.message }, "Analyze LLM fallback engaged");
        aiOutput = buildGroundedFallbackAnalyze(profile, dsName, totalRows, totalCols);
      }

      const normalizedSummary = normalizeAnalyzeSummary(
        aiOutput,
        profile,
        pythonResult,
        twoStepPipeline,
        dsName,
        totalRows,
        totalCols
      );

      return res.json(
        successResponse({
          dataset_name: dsName,
          scores: {
            ...(profile?.scores || {}),
            dataQualityScore: pythonResult?.qualityScore ?? profile?.scores?.dataQualityScore ?? null,
            completenessScore: pythonResult?.completenessPct ?? profile?.scores?.completenessScore ?? null,
          },
          scoreExplanations: profile?.scoreExplanations || null,
          summary: normalizedSummary,
          twoStepPipeline,
          columns: profile?.columns || [],
          numericColumns: profile?.numericColumns || [],
          categoricalColumns: profile?.categoricalColumns || [],
          correlations: profile?.correlations || [],
          statisticalTests: profile?.statisticalTests || [],
          mlRecommendations: profile?.mlRecommendations || [],
          chartData: profile?.chartData || null,
          sampleRows: profile?.rawSampleRows || [],
        })
      );
    } catch (error: any) {
      logger.error({ err: error }, "Analyze route error");
      return res.status(500).json(successResponse(null, { error: error.message }));
    }
  });

  // POST /api/v1/gemini/batch-analyze
  router.post("/batch-analyze", async (req: express.Request, res: express.Response) => {
    try {
      const {
        profile,
        rawRows,
        dataset_name,
        rows,
        cols,
        project_description,
        industry_hint,
        customHypothesis,
        analystNotes,
        model,
      } = req.body;
      const dsName = dataset_name || profile?.datasetName || "Business Dataset";
      const totalRows = rows ?? profile?.totalRows ?? (Array.isArray(rawRows) ? rawRows.length : 0);
      const totalCols = cols ?? profile?.totalCols ?? 0;

      const userObjectiveParts = [
        `Generate executive dataset analysis, anomalies, predictive signals, and strategic playbooks for '${dsName}'.`,
        customHypothesis ? `Evaluate user hypothesis: ${customHypothesis}` : "",
        analystNotes ? `Analyst notes: ${analystNotes}` : "",
      ].filter(Boolean);

      const { pythonResult, envelope: twoStepPipeline } = await TwoStepOrchestratorService.runDatasetTwoStep({
        taskType: "ai_analyst",
        datasetName: dsName,
        rows: resolveFullRowsOrUndefined(rawRows, totalRows),
        profile,
        userGoal: userObjectiveParts.join(" "),
        domainContext: industry_hint || project_description || "Enterprise Decision Intelligence",
      });

      const combinedPrompt = `${DECISION_INTELLIGENCE_SYSTEM_PROMPT}

You are analyzing "${dsName}" (${totalRows} rows, ${totalCols} columns).
Project Context: ${project_description || "None provided"} | Industry: ${industry_hint || "Agnostic"}
${customHypothesis ? `USER HYPOTHESIS: ${customHypothesis}` : ""}
${analystNotes ? `ANALYST NOTES: ${analystNotes}` : ""}

=== STEP 1 PYTHON DETERMINISTIC GROUND TRUTH (IMMUTABLE) ===
${twoStepPipeline.step1_python.summary}
Verified Facts: ${JSON.stringify(twoStepPipeline.step1_python.verifiedFacts, null, 2)}
Python Anomalies: ${JSON.stringify(pythonResult?.anomalies || [], null, 2)}
Python Top Correlations: ${JSON.stringify(pythonResult?.correlations?.slice(0, 8) || [], null, 2)}

Statistical Profile:
${JSON.stringify(profile?.columns?.slice(0, 20), null, 2)}

Return ONLY valid JSON with top-level keys "analyze" and "enterprise". Every figure must match Step 1 Python ground truth and every column name must exist in the dataset schema:
{
  "analyze": ${ANALYZE_SUMMARY_SCHEMA_SPEC},
  "enterprise": ${ENTERPRISE_SCHEMA_SPEC}
}`;

      let rawBatch: any = null;
      try {
        const response = await callGeminiWithFallback({
          contents: combinedPrompt,
          candidateModels: STANDARD_FALLBACK_MODELS,
          preferredModel: model,
          config: { responseMimeType: "application/json", temperature: 0.1 },
        });
        const cleanJson = (response.text || "{}").replace(/```json/g, "").replace(/```/g, "").trim();
        rawBatch = JSON.parse(cleanJson);
      } catch (apiErr: any) {
        logger.warn({ err: apiErr?.message }, "Batch analyze LLM fallback engaged");
        rawBatch = {
          analyze: buildGroundedFallbackAnalyze(profile, dsName, totalRows, totalCols),
          enterprise: buildGroundedFallbackEnterprise(profile, dsName),
        };
      }

      const normalizedSummary = normalizeAnalyzeSummary(
        rawBatch?.analyze,
        profile,
        pythonResult,
        twoStepPipeline,
        dsName,
        totalRows,
        totalCols
      );
      const normalizedEnterprise = normalizeEnterpriseIntelligence(rawBatch?.enterprise, profile, dsName);

      const computedScores = {
        ...(profile?.scores || {}),
        ...(pythonResult
          ? {
              dataQualityScore: pythonResult.qualityScore,
              completenessScore: pythonResult.completenessPct,
            }
          : {}),
      };

      const batchData = {
        analyze: {
          dataset_name: dsName,
          scores: computedScores,
          computedScores,
          scoreExplanations: profile?.scoreExplanations || null,
          summary: normalizedSummary,
          validationReport: profile?.validationReport || null,
          sampleRows: profile?.rawSampleRows || [],
          twoStepPipeline,
        },
        enterprise: normalizedEnterprise,
        twoStepPipeline,
      };

      return res.json(successResponse(batchData));
    } catch (error: any) {
      logger.error({ err: error }, "Batch analyze route error");
      return res.status(500).json(successResponse(null, { error: error.message }));
    }
  });

  // POST /api/v1/gemini/generate-report
  router.post("/generate-report", async (req: express.Request, res: express.Response) => {
    try {
      const { dataset_name, title, archetype, domain, profile, rawRows, validation, model } = req.body;
      const dsName = dataset_name || profile?.datasetName || "Enterprise Dataset";
      const totalRows = profile?.totalRows ?? 0;
      const totalCols = profile?.totalCols ?? 0;
      const reportTitle = title || `Senior Data Scientist C-Suite Briefing: ${dsName}`;
      const reportArchetype = archetype || "Senior Data Scientist Deep-Dive";
      const reportDomain = domain || "General Enterprise";

      const { pythonResult, envelope: twoStepPipeline } = await TwoStepOrchestratorService.runDatasetTwoStep({
        taskType: "executive_report",
        datasetName: dsName,
        rows: Array.isArray(rawRows) ? rawRows : profile?.rawSampleRows,
        profile,
        userGoal: `Write a rigorous C-Suite executive briefing titled '${reportTitle}' (${reportArchetype}) focused on ${reportDomain}.`,
        domainContext: reportDomain,
      });

      const reportPrompt = `${DECISION_INTELLIGENCE_SYSTEM_PROMPT}

=== STEP 1 PYTHON DETERMINISTIC GROUND TRUTH (IMMUTABLE) ===
${twoStepPipeline.step1_python.summary}
Verified Facts:
${JSON.stringify(twoStepPipeline.step1_python.verifiedFacts, null, 2)}

Report Title: "${reportTitle}" | Archetype: "${reportArchetype}" | Domain: "${reportDomain}"
Dataset: "${dsName}" (${totalRows} Rows x ${totalCols} Columns)

STATISTICAL PROFILE:
${
  profile
    ? JSON.stringify(
        {
          scores: profile.scores,
          numericColumns: profile.numericColumns,
          categoricalColumns: profile.categoricalColumns,
          correlations: profile.correlations?.slice(0, 6),
          statisticalTests: profile.statisticalTests,
          mlRecommendations: profile.mlRecommendations,
        },
        null,
        2
      )
    : "No profile summary provided"
}

VALIDATION RESULTS:
${validation ? JSON.stringify({ qualityGrade: validation.qualityGrade, confidenceRating: validation.confidenceRating }, null, 2) : "None"}

Output ONLY valid JSON adhering to the executive report schema (title, dataset_name, domain, archetype, accuracy_rating, created_at, executive_summary, c_suite_metrics, key_findings, c_suite_advisor_notes, statistical_rigor, multi_agent_consensus, ml_benchmark_recommendations, strategic_actions). Never invent ROI or synthetic figures.`;

      let reportData: any = null;
      try {
        const response = await callGeminiWithFallback({
          contents: reportPrompt,
          candidateModels: ENTERPRISE_FALLBACK_MODELS,
          preferredModel: model,
          config: { responseMimeType: "application/json" },
        });
        const cleanJson = (response.text || "{}").replace(/```json/g, "").replace(/```/g, "").trim();
        reportData = JSON.parse(cleanJson);
      } catch (err: any) {
        logger.warn({ err: err?.message }, "Executive report generation LLM fallback engaged");
        reportData = buildGroundedFallbackExecutiveReport(
          profile,
          validation,
          dsName,
          reportTitle,
          reportArchetype,
          reportDomain
        );
      }

      reportData.accuracy_rating =
        twoStepPipeline.final_result.tracedSummaryLabel ||
        `${twoStepPipeline.final_result.tracedNumbersCount} of ${twoStepPipeline.final_result.totalNumbersCount} numbers traced`;
      if (twoStepPipeline?.final_result?.summary) {
        reportData.executive_summary = `${twoStepPipeline.final_result.summary}\n\n${reportData.executive_summary || ""}`.trim();
      }
      reportData.twoStepPipeline = twoStepPipeline;

      return res.json(successResponse(reportData));
    } catch (error: any) {
      logger.error({ err: error }, "Executive report generation error");
      return res.status(500).json(successResponse(null, { error: error.message }));
    }
  });

  return router;
}
