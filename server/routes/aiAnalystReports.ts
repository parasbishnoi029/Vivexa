import express from "express";
import { TwoStepOrchestratorService } from "../services/TwoStepOrchestratorService";
import {
  callGeminiWithFallback,
  buildGroundedFallbackAnalyze,
  buildGroundedFallbackEnterprise,
} from "../services/aiAnalystHelpers";
import {
  DECISION_INTELLIGENCE_SYSTEM_PROMPT,
  buildGroundedFallbackExecutiveReport,
} from "../services/aiAnalystFallbacks";

const STANDARD_FALLBACK_MODELS = ["AUTO"];
const ENTERPRISE_FALLBACK_MODELS = ["AUTO"];

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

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
CRITICAL: Do NOT hallucinate specific dollar amounts, exact percentages, standard errors, statistical p-values, or bootstrap iterations unless explicitly provided in the dataset summary. Use qualitative assessments (e.g., "High", "Significant", "Potential") instead of making up exact numerical metrics.

You MUST output ONLY valid JSON matching the schema with detected_domain, confidence_percentage, business_profile, industry_knowledge, business_insights, executive_advisor, business_questions, and decision_support.`;

      let jsonResult: any;
      try {
        const response = await callGeminiWithFallback({
          contents: prompt,
          candidateModels: ENTERPRISE_FALLBACK_MODELS,
          preferredModel: req.body.model,
          config: { temperature: 0 },
        });
        const clean = response.text.replace(/```json/g, "").replace(/```/g, "").trim();
        jsonResult = JSON.parse(clean);
      } catch (e: any) {
        console.warn("Enterprise Intelligence LLM fallback:", e.message);
        jsonResult = buildGroundedFallbackEnterprise(profile, dsName);
      }

      return res.json(successResponse(jsonResult));
    } catch (err: any) {
      console.error("Enterprise Intelligence Error:", err);
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // POST /api/v1/gemini/analyze
  router.post("/analyze", async (req: express.Request, res: express.Response) => {
    try {
      const { profile, rawRows, dataset_name, rows, cols, columns, sample_data } = req.body;
      const dsName = profile?.datasetName || dataset_name || "Uploaded Dataset";
      const totalRows = profile?.totalRows ?? rows ?? 0;
      const totalCols = profile?.totalCols ?? cols ?? 0;

      const { pythonResult, envelope: twoStepPipeline } = await TwoStepOrchestratorService.runDatasetTwoStep({
        taskType: "ai_analyst",
        datasetName: dsName,
        rows: Array.isArray(rawRows) ? rawRows : Array.isArray(sample_data) ? sample_data : profile?.rawSampleRows,
        profile,
        userGoal: `Deliver an executive statistical analysis and strategic decision summary for dataset '${dsName}'.`,
      });

      const analysisPrompt = `${DECISION_INTELLIGENCE_SYSTEM_PROMPT}

STEP 1 PYTHON DETERMINISTIC GROUND TRUTH (IMMUTABLE):
${twoStepPipeline.step1_python.summary}
Verified Facts:
${JSON.stringify(twoStepPipeline.step1_python.verifiedFacts, null, 2)}

You are analyzing the dataset "${dsName}".
Rows: ${totalRows}, Columns: ${totalCols}.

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
          correlations: profile.correlations?.slice(0, 5),
          statisticalTests: profile.statisticalTests,
          mlRecommendations: profile.mlRecommendations,
          sampleRows: profile.rawSampleRows?.slice(0, 3),
        },
        null,
        2
      )
    : `Columns: ${JSON.stringify(columns)}, Sample: ${JSON.stringify(sample_data)}`
}

Generate an executive C-Suite report in valid JSON strictly aligned with the Step 1 Python facts above (keys: dataset_name, executive_summary, key_findings, anomalies_and_risks, strategic_actions, ml_strategy_narrative, feature_drivers, data_quality_strategy, bias_and_fairness_assessment, ml_benchmark_recommendations, multi_agent_consensus).`;

      let aiOutput: any = null;
      try {
        const response = await callGeminiWithFallback({
          contents: analysisPrompt,
          candidateModels: STANDARD_FALLBACK_MODELS,
          preferredModel: req.body.model,
          config: { responseMimeType: "application/json" },
        });
        const cleanJson = (response.text || "{}").replace(/```json/g, "").replace(/```/g, "").trim();
        aiOutput = JSON.parse(cleanJson);
      } catch (apiOrParseErr: any) {
        console.warn("Analyze LLM fallback:", apiOrParseErr.message);
        aiOutput = buildGroundedFallbackAnalyze(profile, dsName, totalRows, totalCols);
      }

      if (aiOutput && twoStepPipeline?.final_result?.summary) {
        aiOutput.executive_summary = twoStepPipeline.final_result.summary;
      }

      return res.json(
        successResponse({
          dataset_name: dsName,
          scores: {
            ...(profile?.scores || {}),
            dataQualityScore: pythonResult?.qualityScore ?? profile?.scores?.dataQualityScore ?? null,
            completenessScore: pythonResult?.completenessPct ?? profile?.scores?.completenessScore ?? null,
          },
          scoreExplanations: profile?.scoreExplanations || null,
          summary: aiOutput,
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
      console.error("Analyze Error:", error);
      return res.status(500).json(successResponse(null, { error: error.message }));
    }
  });

  // POST /api/v1/gemini/batch-analyze
  router.post("/batch-analyze", async (req: express.Request, res: express.Response) => {
    try {
      const { profile, rawRows, dataset_name, rows, cols, project_description, industry_hint, model } = req.body;
      const dsName = dataset_name || profile?.datasetName || "Business Dataset";
      const totalRows = rows ?? profile?.totalRows ?? 0;
      const totalCols = cols ?? profile?.totalCols ?? 0;

      const { pythonResult, envelope: twoStepPipeline } = await TwoStepOrchestratorService.runDatasetTwoStep({
        taskType: "ai_analyst",
        datasetName: dsName,
        rows: Array.isArray(rawRows) ? rawRows : profile?.rawSampleRows,
        profile,
        userGoal: `Generate executive dataset analysis, anomalies, predictive signals, and strategic playbooks for '${dsName}'.`,
        domainContext: industry_hint || project_description || "Enterprise Decision Intelligence",
      });

      const combinedPrompt = `You are a Senior Data Scientist and Enterprise Strategist analyzing "${dsName}" (${totalRows} rows, ${totalCols} columns).
Project Context: ${project_description || "None provided"} | Industry: ${industry_hint || "Agnostic"}

=== STEP 1 PYTHON DETERMINISTIC GROUND TRUTH (IMMUTABLE) ===
${twoStepPipeline.step1_python.summary}
Verified Facts: ${JSON.stringify(twoStepPipeline.step1_python.verifiedFacts, null, 2)}
Python Anomalies: ${JSON.stringify(pythonResult?.anomalies || [], null, 2)}
Python Top Correlations: ${JSON.stringify(pythonResult?.correlations?.slice(0, 5) || [], null, 2)}

Statistical Profile:
${JSON.stringify(profile?.columns?.slice(0, 20), null, 2)}

Return ONLY raw valid JSON with top-level keys "analyze" and "enterprise". Every figure must match Step 1 Python ground truth.`;

      let batchData: any = null;
      try {
        const response = await callGeminiWithFallback({
          contents: combinedPrompt,
          candidateModels: STANDARD_FALLBACK_MODELS,
          preferredModel: model,
          config: { responseMimeType: "application/json" },
        });
        const cleanJson = (response.text || "{}").replace(/```json/g, "").replace(/```/g, "").trim();
        batchData = JSON.parse(cleanJson);
      } catch (apiErr: any) {
        console.warn("Batch Analyze LLM fallback:", apiErr.message);
        batchData = {
          analyze: buildGroundedFallbackAnalyze(profile, dsName, totalRows, totalCols),
          enterprise: buildGroundedFallbackEnterprise(profile, dsName),
        };
      }

      if (batchData.analyze) {
        if (typeof batchData.analyze.summary === "string" && twoStepPipeline?.final_result?.summary) {
          batchData.analyze.summary = twoStepPipeline.final_result.summary;
        } else if (
          batchData.analyze.summary &&
          typeof batchData.analyze.summary === "object" &&
          twoStepPipeline?.final_result?.summary
        ) {
          batchData.analyze.summary.executive_summary = twoStepPipeline.final_result.summary;
        }
        batchData.analyze.computedScores = {
          ...(profile?.scores || {}),
          ...(pythonResult
            ? {
                dataQualityScore: pythonResult.qualityScore,
                completenessScore: pythonResult.completenessPct,
              }
            : {}),
        };
        batchData.analyze.validationReport = profile?.validationReport || null;
        batchData.analyze.sampleRows = profile?.rawSampleRows || [];
        batchData.analyze.twoStepPipeline = twoStepPipeline;
      }
      batchData.twoStepPipeline = twoStepPipeline;

      return res.json(successResponse(batchData));
    } catch (error: any) {
      console.error("Batch Analyze Error:", error);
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
        console.warn("Report Generation LLM fallback:", err.message);
        reportData = buildGroundedFallbackExecutiveReport(
          profile,
          validation,
          dsName,
          reportTitle,
          reportArchetype,
          reportDomain
        );
      }

      reportData.accuracy_rating = `${twoStepPipeline.final_result.accuracyScore}% Reconciled (Python -> AI)`;
      if (twoStepPipeline?.final_result?.summary) {
        reportData.executive_summary = `${twoStepPipeline.final_result.summary}\n\n${reportData.executive_summary || ""}`.trim();
      }
      reportData.twoStepPipeline = twoStepPipeline;

      return res.json(successResponse(reportData));
    } catch (error: any) {
      console.error("Executive Report Generation Error:", error);
      return res.status(500).json(successResponse(null, { error: error.message }));
    }
  });

  return router;
}
