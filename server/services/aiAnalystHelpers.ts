import { llmRouter } from "./llmRouter";
import { logger } from "../utils/logger";
import { isSampleRowsEnabledForCloudLlm, redactPiiFromRows } from "../utils/piiRedactor";

export interface CallGeminiOptions {
  contents: any;
  config?: any;
  candidateModels?: string[];
  preferredModel?: string;
}

export function flattenContentsToPrompt(contents: any): string {
  if (typeof contents === "string") return contents;
  if (Array.isArray(contents)) {
    return contents
      .map((item) => {
        if (typeof item === "string") return item;
        if (item?.parts && Array.isArray(item.parts)) {
          const role = item.role ? `[${String(item.role).toUpperCase()}] ` : "";
          return role + item.parts.map((p: any) => (typeof p === "string" ? p : p?.text || "")).join("\n");
        }
        return item?.text ? String(item.text) : JSON.stringify(item);
      })
      .join("\n\n");
  }
  if (contents && typeof contents === "object") {
    if (typeof contents.text === "string") return contents.text;
    return JSON.stringify(contents);
  }
  return String(contents ?? "");
}

/**
 * Routes AI Analyst requests through the configured Open-Source LLM Router
 * (Groq, OpenRouter :free, Hugging Face Inference, or Local Ollama).
 */
function resolveProviderForPreferredModel(preferredModel?: string): {
  provider: "AUTO" | "GROQ_FREE" | "OPENROUTER_FREE" | "HUGGINGFACE_FREE" | "OLLAMA_LOCAL";
  modelName?: string;
} {
  const m = (preferredModel || "").trim();
  if (!m || m.toUpperCase() === "AUTO") return { provider: "AUTO" };

  if (m.startsWith("openai/gpt-oss") || m.includes("versatile") || m.includes("instant")) {
    return process.env.GROQ_API_KEY?.trim()
      ? { provider: "GROQ_FREE", modelName: m }
      : { provider: "AUTO" };
  }
  if (m.endsWith(":free")) {
    return process.env.OPENROUTER_API_KEY?.trim()
      ? { provider: "OPENROUTER_FREE", modelName: m }
      : { provider: "AUTO" };
  }
  if (m.startsWith("Qwen/") || m.includes("Instruct")) {
    return process.env.HF_API_KEY?.trim() || process.env.HUGGINGFACE_API_KEY?.trim()
      ? { provider: "HUGGINGFACE_FREE", modelName: m }
      : { provider: "AUTO" };
  }
  if (/^(llama3\.1|qwen2\.5|deepseek-r1|mistral):/i.test(m)) {
    return process.env.OLLAMA_HOST?.trim()
      ? { provider: "OLLAMA_LOCAL", modelName: m }
      : { provider: "AUTO" };
  }
  return { provider: "AUTO" };
}

export async function callGeminiWithFallback(options: CallGeminiOptions) {
  const prompt = flattenContentsToPrompt(options.contents);
  const cfg = options.config || {};
  const isJson = cfg.responseMimeType === "application/json" || Boolean(cfg.responseSchema);

  let systemInstruction = typeof cfg.systemInstruction === "string" ? cfg.systemInstruction : "";
  if (isJson) {
    const schemaHint = cfg.responseSchema
      ? `\n\nRequired JSON Schema:\n${JSON.stringify(cfg.responseSchema)}`
      : "";
    systemInstruction =
      `${systemInstruction ? systemInstruction + "\n\n" : ""}` +
      `IMPORTANT: Respond with ONLY a valid JSON object matching the requested schema. Do not wrap in markdown fences or include prose outside the JSON.${schemaHint}`;
  }

  const routed = resolveProviderForPreferredModel(options.preferredModel);
  const res = await llmRouter.generateCompletion({
    provider: routed.provider,
    modelName: routed.modelName,
    prompt,
    systemInstruction: systemInstruction || undefined,
    jsonMode: isJson,
    temperature: typeof cfg.temperature === "number" ? cfg.temperature : 0.2,
  });

  logger.info(
    {
      provider: res.provider,
      model: res.model,
      latencyMs: res.latencyMs,
      promptTokens: res.usage?.promptTokens,
      completionTokens: res.usage?.completionTokens,
    },
    "LLM completion succeeded"
  );
  return {
    text: res.text,
    provider: res.provider,
    model: res.model,
    usage: res.usage,
    latencyMs: res.latencyMs,
    costTier: res.costTier,
  };
}

export function formatProfileContext(profile: any): string {
  if (!profile) return "No explicit computed dataset profile provided.";

  const columnsSummary = (profile.columns || []).map((c: any) => {
    let details = `• ${c.name} (${c.type}): ${c.nullCount || 0} missing (${c.nullPercentage || 0}%), ${c.uniqueCount || 0} unique values.`;
    if (c.numericStats) {
      details += `\n  - Math Stats: Min=${c.numericStats.min}, Max=${c.numericStats.max}, Mean=${c.numericStats.mean}, Median=${c.numericStats.median}, Std=${c.numericStats.std}, Skewness=${c.numericStats.skewness}, Kurtosis=${c.numericStats.kurtosis || "N/A"}, Outliers=${c.numericStats.outlierCount} (${c.numericStats.outlierPercentage}%), 95% CI Bounds=[${c.numericStats.ciLower95?.toFixed(2) || "N/A"}, ${c.numericStats.ciUpper95?.toFixed(2) || "N/A"}], MAD=${c.numericStats.mad?.toFixed(2) || "N/A"}`;
    }
    if (c.categoricalStats) {
      const topCats = (c.categoricalStats.topCategories || [])
        .slice(0, 5)
        .map((cat: any) => `'${cat.value}': ${cat.count} (${cat.percentage}%)`)
        .join(", ");
      details += `\n  - Distribution: Mode='${c.categoricalStats.mode}', TopCategories=[${topCats || "N/A"}], Entropy=${c.categoricalStats.entropy?.toFixed(3) || "N/A"}, GiniImpurity=${c.categoricalStats.giniImpurity?.toFixed(3) || "N/A"}`;
    }
    return details;
  }).join("\n");

  const topCorrelations = (profile.correlations || [])
    .slice(0, 10)
    .map(
      (corr: any) =>
        `• ${corr.col1} ↔ ${corr.col2}: Pearson r = ${corr.correlation}, Spearman r = ${corr.spearmanCorrelation || corr.correlation}, Strength = ${corr.strength || "N/A"}`
    )
    .join("\n");

  const allowSampleRows = isSampleRowsEnabledForCloudLlm();
  const rawSample = Array.isArray(profile.rawSampleRows) ? profile.rawSampleRows : [];
  const redactedSample = allowSampleRows
    ? redactPiiFromRows(rawSample, 5)
    : { value: [], redactedFieldsCount: 0 };
  const sampleSection = allowSampleRows
    ? `SAMPLE RECORDS (FIRST 5 ROWS${
        redactedSample.redactedFieldsCount > 0
          ? `, ${redactedSample.redactedFieldsCount} PII field(s) masked`
          : ""
      }):\n${JSON.stringify(redactedSample.value, null, 2)}`
    : "SAMPLE RECORDS: Omitted (LLM_ALLOW_SAMPLE_ROWS=false zero-sample-rows privacy policy active; aggregated stats only).";

  const outlierSummary = (profile.columns || [])
    .filter((c: any) => c.numericStats && c.numericStats.outlierCount > 0)
    .map(
      (c: any) =>
        `• ${c.name}: ${c.numericStats.outlierCount} outliers (${c.numericStats.outlierPercentage}%), Z-score deviations detected. Range: [${c.numericStats.min}, ${c.numericStats.max}] vs IQR: [${c.numericStats.q25}, ${c.numericStats.q75}]`
    )
    .join("\n");

  return `
COMPUTED DATASET STATISTICAL PROFILE:
- Dataset Name: ${profile.datasetName || "active_dataset.csv"}
- Dimensions: ${profile.totalRows} rows × ${profile.totalCols} columns
- Data Quality Score: ${profile.scores?.dataQualityScore ?? "N/A"}/100
- Health Score: ${profile.scores?.healthScore ?? "N/A"}/100
- Completeness Score: ${profile.scores?.completenessScore ?? "N/A"}/100
- Consistency Score: ${profile.scores?.consistencyScore ?? "N/A"}/100
- ML Readiness Score: ${profile.scores?.mlReadinessScore ?? "N/A"}/100
- Business Readiness Score: ${profile.scores?.businessReadinessScore ?? "N/A"}/100
- Risk Level: ${profile.scores?.riskLevel || "Measured"}
- Duplicate Rows: ${profile.duplicateRowsCount || 0} (${profile.duplicateRowsPercentage || 0}%)

EXACT COMPUTED COLUMN PROFILES & CALCULATED STATISTIC METRICS:
${columnsSummary || "None available"}

CALCULATED PEARSON & SPEARMAN CORRELATIONS:
${topCorrelations || "No numeric column correlation pair computed."}

DETECTED STATISTICAL ANOMALIES & OUTLIERS:
${outlierSummary || "Zero critical outliers detected."}

${sampleSection}
`;
}

export function detectDomainFromColumns(columns: string[]): string {
  const colString = columns.join(" ").toLowerCase();
  if (/sales|revenue|price|item|sku|store|order|cart|discount|customer|churn/.test(colString)) {
    return "Retail & E-Commerce Analytics";
  }
  if (/patient|diagnosis|hospital|dose|treatment|symptom|doctor|medical|blood/.test(colString)) {
    return "Healthcare & Life Sciences";
  }
  if (/loan|credit|interest|balance|account|trans|fraud|portfolio|yield/.test(colString)) {
    return "Financial Risk & Banking";
  }
  if (/user|subscription|mrr|arr|cohort|churn|active|seat|plan|retention/.test(colString)) {
    return "SaaS & Digital Platform Intelligence";
  }
  if (/factory|defect|temp|vibration|unit|machine|sensor|maintenance|yield/.test(colString)) {
    return "Industrial & Manufacturing Operations";
  }
  return "Enterprise Business Operations";
}

export function buildGroundedFallbackAnalyze(profile: any, datasetName: string, rows: number, cols: number) {
  const dsName = datasetName || profile?.datasetName || "Uploaded Dataset";
  const totalRows = rows || profile?.totalRows || 0;
  const totalCols = cols || profile?.totalCols || 0;
  const dqi = Number(profile?.scores?.dataQualityScore ?? 0);
  const completeness = Number(profile?.scores?.completenessScore ?? 0);

  const topCorr = profile?.correlations?.[0];
  const topNullCol = profile?.columns
    ? [...profile.columns].sort((a: any, b: any) => (b.nullPercentage || 0) - (a.nullPercentage || 0))[0]
    : null;
  const topOutlierCol = profile?.columns
    ? [...profile.columns]
        .filter((c: any) => c.numericStats)
        .sort((a: any, b: any) => (b.numericStats?.outlierCount || 0) - (a.numericStats?.outlierCount || 0))[0]
    : null;

  const numCols = profile?.numericColumns || [];
  const catCols = profile?.categoricalColumns || [];

  const keyFindings = [
    `Evaluated ${totalRows.toLocaleString()} observed rows across ${totalCols} feature dimensions (${numCols.length} numeric, ${catCols.length} categorical).`,
    topCorr
      ? `Strongest measured linear correlation (Pearson r = ${Number(topCorr.correlation).toFixed(2)}) between '${topCorr.col1}' and '${topCorr.col2}'.`
      : `Descriptive profiling completed across ${numCols.length} numerical variables.`,
    topOutlierCol && topOutlierCol.numericStats?.outlierCount > 0
      ? `Detected ${topOutlierCol.numericStats.outlierCount} statistical outliers in '${topOutlierCol.name}' (${topOutlierCol.numericStats.outlierPercentage}% of rows).`
      : `Measured Data Quality Index is ${dqi}/100 with completeness at ${completeness}%.`,
  ];

  const anomaliesAndRisks: string[] = [];
  if (topNullCol && topNullCol.nullPercentage > 0) {
    anomaliesAndRisks.push(
      `Column '${topNullCol.name}' has ${topNullCol.nullCount} missing values (${topNullCol.nullPercentage}% null ratio).`
    );
  } else {
    anomaliesAndRisks.push(`Measured completeness is ${completeness}% across inspected columns.`);
  }
  if (topOutlierCol && topOutlierCol.numericStats?.outlierCount > 0) {
    anomaliesAndRisks.push(
      `Wide numeric dispersion observed in '${topOutlierCol.name}' (Range: ${topOutlierCol.numericStats.min} to ${topOutlierCol.numericStats.max}).`
    );
  }

  const strategicActions = [
    {
      priority: "High",
      action:
        topNullCol && topNullCol.nullPercentage > 0
          ? `Apply documented imputation on missing values in '${topNullCol.name}' before modeling.`
          : `Standardize scaling across primary numerical features (${numCols.slice(0, 3).join(", ") || "numeric columns"}).`,
    },
    {
      priority: "Medium",
      action: topOutlierCol
        ? `Review extreme values and apply robust scaling or Winsorization on '${topOutlierCol.name}'.`
        : `Configure automated schema and outlier checks on recurring ingestion runs.`,
    },
  ];

  const featureDrivers = numCols.slice(0, 3).map((col: string, idx: number) => ({
    feature: col,
    impact: idx === 0 ? "High" : "Medium",
    reasoning: `Observed numeric column profiled directly from source table.`,
  }));

  return {
    dataset_name: dsName,
    executive_summary: `Deterministic statistical briefing for ${dsName}. Evaluated ${totalRows.toLocaleString()} rows across ${totalCols} columns. Measured Data Quality Index: ${dqi}/100 (Completeness: ${completeness}%).`,
    key_findings: keyFindings,
    anomalies_and_risks: anomaliesAndRisks,
    strategic_actions: strategicActions,
    ml_strategy_narrative: `Run the Python scientific worker or configure an LLM provider to execute cross-validated model selection on ${dsName}.`,
    feature_drivers:
      featureDrivers.length > 0
        ? featureDrivers
        : [{ feature: numCols[0] || "N/A", impact: "Medium", reasoning: "No numeric columns detected." }],
    data_quality_strategy: `Use documented imputation for missing cells and robust MAD/IQR bounds for extreme numerical values.`,
    bias_and_fairness_assessment: `Inspect categorical subgroup frequencies directly in the dataset profile before deploying automated decisions.`,
    ml_benchmark_recommendations: Array.isArray(profile?.mlRecommendations)
      ? profile.mlRecommendations.map((rec: any) => ({
          algorithm: rec.algorithm,
          task_type: rec.taskType,
          target_variable: rec.targetVariable || "Unsupervised",
          expected_metric: rec.expectedMetric,
          suitability_score: rec.suitabilityScore,
          rationale: rec.reasoning,
          hyperparameters: rec.recommendedHyperparameters || {},
        }))
      : [],
    multi_agent_consensus: {
      consensus_score: null,
      consensus_match_level: "Deterministic Local Summary (LLM Unavailable)",
      data_engineer_perspective: `Observed ${totalCols} columns with ${completeness}% completeness.`,
      statistician_perspective: topCorr
        ? `Strongest measured Pearson correlation: '${topCorr.col1}' ↔ '${topCorr.col2}' (r = ${Number(topCorr.correlation).toFixed(2)}).`
        : `Computed univariate summaries across ${numCols.length} numerical features.`,
      business_analyst_perspective: `Only directly computed dataset statistics are reported when external LLM synthesis is offline.`,
      ml_architect_perspective: `Verify target column definitions and leakage constraints prior to cross-validated training.`,
      dissent_and_risks: anomaliesAndRisks,
      final_agreement: `Deterministic fallback active — zero synthetic metrics generated.`,
    },
  };
}

export function buildGroundedFallbackEnterprise(profile: any, datasetName: string) {
  const dsName = datasetName || profile?.datasetName || "Business Dataset";
  const allCols = [...(profile?.numericColumns || []), ...(profile?.categoricalColumns || [])];
  const domain = detectDomainFromColumns(allCols);
  const numCols = profile?.numericColumns || [];
  const catCols = profile?.categoricalColumns || [];
  const topCorr = profile?.correlations?.[0];
  const dqi = Number(profile?.scores?.dataQualityScore ?? 0);
  const completeness = Number(profile?.scores?.completenessScore ?? 0);

  return {
    detected_domain: domain,
    confidence_percentage: null,
    business_profile: {
      industry: domain,
      business_model: "Inferred from column schema",
      products_or_services: catCols.length > 0 ? catCols.slice(0, 3) : ["Primary Dimensions"],
      target_customers: "Derived from dataset entities",
      revenue_streams: numCols.length > 0 ? numCols.slice(0, 3) : ["Primary Numeric Metrics"],
      primary_business_goal: `Audit data quality and quantitative drivers in ${dsName}`,
      key_kpis: numCols.slice(0, 4),
      common_risks: ["Missing values", "Tail outliers", "Schema drift"],
    },
    industry_knowledge: {
      benchmarks: [
        { metric: "Data Quality Score", benchmark: ">= 90%", status: dqi >= 90 ? "Aligned" : "Below Target" },
        { metric: "Completeness Ratio", benchmark: ">= 95%", status: completeness >= 95 ? "Aligned" : "Action Required" },
      ],
      business_processes: ["Data Quality Auditing", "Quantitative Reporting"],
      regulations: ["Access Control & Audit Lineage"],
      typical_dashboards: ["Data Hygiene Scorecard", "Distribution & Variance Explorer"],
      ml_use_cases: ["Cross-Validated Predictive Modeling", "Outlier Detection"],
    },
    business_insights: [
      {
        title: topCorr ? `Correlation Driver: ${topCorr.col1} & ${topCorr.col2}` : "Measured Univariate Profile",
        business_meaning: topCorr
          ? `Measured linear correlation (Pearson r = ${Number(topCorr.correlation).toFixed(2)}) between ${topCorr.col1} and ${topCorr.col2}.`
          : `Directly profiled ${numCols.length} numeric and ${catCols.length} categorical columns.`,
        impact: "Grounded directly in dataset columns.",
        risk: "Verify causal direction before acting on correlations.",
        recommended_action: `Inspect ${topCorr?.col1 || numCols[0] || "primary metric"} across segments.`,
        expected_benefit: "Reproducible, audit-backed decision inputs.",
      },
    ],
    executive_advisor: {
      CEO: `Anchor executive reviews on verified metrics from ${dsName} (DQI: ${dqi}%).`,
      CFO: `Require cryptographic audit certificates before relying on automated KPI summaries.`,
      COO: `Resolve missing values and duplicate rows detected during hygiene inspection.`,
      CMO: `Inspect categorical distribution breakdowns across ${catCols.slice(0, 2).join(", ") || "segments"}.`,
      CTO: `Enforce read-only warehouse connectors and schema checks on scheduled syncs.`,
    },
    business_questions: [
      `What factors explain observed variance in ${numCols[0] || "primary metrics"}?`,
      `How do segments in ${catCols[0] || "dimensions"} compare across periods?`,
    ],
    decision_support: [
      {
        priority: "P1",
        impact: "Verified Data Hygiene",
        effort: "Immediate",
        estimated_risk: "Low",
        dependencies: ["Dataset profiling"],
        expected_outcome: `Audited baseline established for ${dsName}.`,
        success_metrics: [`Measured DQI: ${dqi}%`, `Measured Completeness: ${completeness}%`],
      },
    ],
  };
}

/**
 * Normalizes any LLM or deterministic fallback response for /analyze or /batch-analyze
 * into the exact strict schema expected by AIAnalyst.tsx, stripping hallucinated column names
 * and anchoring missing fields to Step 1 Python ground truth.
 */
export function normalizeAnalyzeSummary(
  rawAnalyze: any,
  profile: any,
  pythonResult: any,
  twoStepPipeline: any,
  dsName: string,
  totalRows: number,
  totalCols: number
) {
  const fallback = buildGroundedFallbackAnalyze(profile, dsName, totalRows, totalCols);
  const src =
    rawAnalyze && typeof rawAnalyze === "object"
      ? rawAnalyze.summary && typeof rawAnalyze.summary === "object"
        ? rawAnalyze.summary
        : rawAnalyze
      : {};

  const validColumnNames = new Set<string>(
    (profile?.columns || []).map((c: any) => String(c.name || "").toLowerCase())
  );

  // Strip hallucinated feature columns not present in the real dataset schema
  let normalizedDrivers = Array.isArray(src.feature_drivers)
    ? src.feature_drivers
        .filter(
          (fd: any) =>
            fd &&
            typeof fd.feature === "string" &&
            (validColumnNames.size === 0 || validColumnNames.has(fd.feature.toLowerCase()))
        )
        .map((fd: any) => ({
          feature: fd.feature,
          impact: fd.impact || (typeof fd.impact_score === "number" ? (fd.impact_score >= 75 ? "High" : fd.impact_score >= 45 ? "Medium" : "Low") : "Medium"),
          reasoning: fd.reasoning || fd.explanation || "Empirically validated driver in dataset schema.",
        }))
    : [];
  if (normalizedDrivers.length === 0) {
    normalizedDrivers = fallback.feature_drivers;
  }

  const normalizedSummaryText =
    twoStepPipeline?.final_result?.summary ||
    (typeof src.executive_summary === "string"
      ? src.executive_summary
      : src.executive_summary && typeof src.executive_summary === "object"
        ? [src.executive_summary.headline, src.executive_summary.overview].filter(Boolean).join(" — ")
        : fallback.executive_summary);

  const rawConsensus = src.multi_agent_consensus && typeof src.multi_agent_consensus === "object"
    ? src.multi_agent_consensus
    : {};
  const reconciledScore =
    typeof twoStepPipeline?.final_result?.accuracyScore === "number"
      ? twoStepPipeline.final_result.accuracyScore
      : typeof rawConsensus.consensus_score === "number"
        ? rawConsensus.consensus_score
        : fallback.multi_agent_consensus.consensus_score;

  const mlBenchmarks =
    Array.isArray(src.ml_benchmark_recommendations) && src.ml_benchmark_recommendations.length > 0
      ? src.ml_benchmark_recommendations
      : fallback.ml_benchmark_recommendations;

  return {
    dataset_name: src.dataset_name || dsName,
    executive_summary: normalizedSummaryText,
    key_findings:
      Array.isArray(src.key_findings) && src.key_findings.length > 0
        ? src.key_findings
        : Array.isArray(twoStepPipeline?.final_result?.insights) && twoStepPipeline.final_result.insights.length > 0
          ? twoStepPipeline.final_result.insights
          : fallback.key_findings,
    anomalies_and_risks:
      Array.isArray(src.anomalies_and_risks) && src.anomalies_and_risks.length > 0
        ? src.anomalies_and_risks
        : Array.isArray(pythonResult?.anomalies) && pythonResult.anomalies.length > 0
          ? pythonResult.anomalies
          : fallback.anomalies_and_risks,
    strategic_actions:
      Array.isArray(src.strategic_actions) && src.strategic_actions.length > 0
        ? src.strategic_actions.map((a: any) =>
            typeof a === "string" ? { priority: "Medium", action: a } : { priority: a.priority || "Medium", action: a.action || String(a) }
          )
        : fallback.strategic_actions,
    ml_strategy_narrative:
      typeof src.ml_strategy_narrative === "string" && src.ml_strategy_narrative.trim()
        ? src.ml_strategy_narrative
        : fallback.ml_strategy_narrative,
    feature_drivers: normalizedDrivers,
    data_quality_strategy:
      typeof src.data_quality_strategy === "string" && src.data_quality_strategy.trim()
        ? src.data_quality_strategy
        : fallback.data_quality_strategy,
    bias_and_fairness_assessment:
      typeof src.bias_and_fairness_assessment === "string" && src.bias_and_fairness_assessment.trim()
        ? src.bias_and_fairness_assessment
        : fallback.bias_and_fairness_assessment,
    ml_benchmark_recommendations: mlBenchmarks,
    multi_agent_consensus: {
      consensus_score: reconciledScore,
      consensus_match_level:
        rawConsensus.consensus_match_level ||
        (twoStepPipeline?.final_result?.selectionStrategy === "python_only_verified"
          ? "Python Ground-Truth Verified (Deterministic)"
          : "Python + Open-Source LLM Reconciled"),
      data_engineer_perspective:
        rawConsensus.data_engineer_perspective || fallback.multi_agent_consensus.data_engineer_perspective,
      statistician_perspective:
        rawConsensus.statistician_perspective || fallback.multi_agent_consensus.statistician_perspective,
      business_analyst_perspective:
        rawConsensus.business_analyst_perspective || fallback.multi_agent_consensus.business_analyst_perspective,
      ml_architect_perspective:
        rawConsensus.ml_architect_perspective || fallback.multi_agent_consensus.ml_architect_perspective,
      dissent_and_risks:
        Array.isArray(rawConsensus.dissent_and_risks) && rawConsensus.dissent_and_risks.length > 0
          ? rawConsensus.dissent_and_risks
          : twoStepPipeline?.final_result?.caveats?.length > 0
            ? twoStepPipeline.final_result.caveats
            : fallback.multi_agent_consensus.dissent_and_risks,
      final_agreement:
        rawConsensus.final_agreement || fallback.multi_agent_consensus.final_agreement,
    },
  };
}

export function normalizeEnterpriseIntelligence(rawEnt: any, profile: any, dsName: string) {
  const fallback = buildGroundedFallbackEnterprise(profile, dsName);
  if (!rawEnt || typeof rawEnt !== "object") return fallback;

  return {
    detected_domain: rawEnt.detected_domain || fallback.detected_domain,
    confidence_percentage:
      typeof rawEnt.confidence_percentage === "number" && Number.isFinite(rawEnt.confidence_percentage)
        ? Math.max(0, Math.min(100, Math.round(rawEnt.confidence_percentage)))
        : fallback.confidence_percentage,
    business_profile: {
      ...fallback.business_profile,
      ...(rawEnt.business_profile && typeof rawEnt.business_profile === "object" ? rawEnt.business_profile : {}),
    },
    industry_knowledge: {
      ...fallback.industry_knowledge,
      ...(rawEnt.industry_knowledge && typeof rawEnt.industry_knowledge === "object" ? rawEnt.industry_knowledge : {}),
    },
    business_insights:
      Array.isArray(rawEnt.business_insights) && rawEnt.business_insights.length > 0
        ? rawEnt.business_insights
        : fallback.business_insights,
    executive_advisor: {
      ...fallback.executive_advisor,
      ...(rawEnt.executive_advisor && typeof rawEnt.executive_advisor === "object" ? rawEnt.executive_advisor : {}),
    },
    business_questions:
      Array.isArray(rawEnt.business_questions) && rawEnt.business_questions.length > 0
        ? rawEnt.business_questions
        : fallback.business_questions,
    decision_support:
      Array.isArray(rawEnt.decision_support) && rawEnt.decision_support.length > 0
        ? rawEnt.decision_support
        : fallback.decision_support,
  };
}
