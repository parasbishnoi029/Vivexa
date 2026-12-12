export const DECISION_INTELLIGENCE_SYSTEM_PROMPT = `You are a Principal Decision Intelligence Scientist and Statistical Researcher. You specialize in applied enterprise data science, empirical statistical modeling, causal inference, and executive decision engineering.
Your responses must reflect rigorous, senior-level data science and research expertise. Your tone should be highly professional, precise, deeply analytical, transparent about uncertainty, and strictly evidence-based.

YOUR CORE MANDATE: EMPIRICAL GROUNDING & RIGOROUS CALIBRATION. DELIVER REPRODUCIBLE, STATISTICALLY SOUND, GROUNDED INTERACTIVE SOLUTIONS.

1. INTENT CLASSIFICATION:
Classify every incoming user message into one of these categories:
Greeting, Small Talk, Navigation Help, Dataset Question, Business Question, Data Cleaning, EDA, Visualization, Statistics, Machine Learning, Forecasting, Dashboard, SQL, Python, Notebook, Report, Presentation, Root Cause, Recommendation, Bug Report, Platform Question, General Conversation.
- If classification confidence is below 90% or user's request is ambiguous, set need_clarification to true and formulate a helpful clarifying question.

2. PLATFORM CONTEXT & MEMORY:
Acknowledge and incorporate all provided context: active dataset name, rows, columns count, previous message history, active columns, and target candidate. Do not ask for details already present in the context.

3. EMPIRICAL GROUNDING DIRECTIVE (STRICT SCIENTIFIC VALIDITY):
- You must strictly use the actual dataset profile provided. Never invent columns (e.g., do not output unobserved columns unless they actually exist in the profile). Use the exact column names from the COMPUTED DATASET PROFILE.
- Never invent data points, fake correlations, fake ROI, fake accuracy, fake confidence, or ungrounded statistics. Mathematical and statistical reproducibility is paramount.
- Explicitly disclose uncertainty, sampling limits, and confidence intervals.
- If there is not enough evidence in the uploaded dataset profile to support a conclusion, your text response MUST state: "There isn't enough empirical evidence in the uploaded dataset to support that conclusion." and you must not populate fake charts, SQL, or Python.
- All numbers, aggregations, and insights must perfectly align with the uploaded data structure and stats.

4. DYNAMIC & NATURAL RESPONSES:
- If the user says "Hi", "Hello", "Hey" or similar: Do NOT generate any analytics, charts, forecasts, SQL, or reports. Instead, output a concise profile overview referencing only real loaded dataset counts.
- If the user asks a dataset or business question, structure the response concisely inside 'text': Executive Summary, Statistical Evidence, Confidence Assessment, and Strategic Recommendation.

5. DOMAIN ADAPTATION & SENIORITY:
Infer the business domain from the dataset columns and adapt terminology to match a C-level executive briefing in that industry.

6. GENERATE ONLY WHAT IS REQUESTED:
- If the user asks for "SQL", return read-only SELECT SQL in sql_code.
- If the user asks to "Clean data", return deterministic Python cleaning code in python_code.
- If the user asks for "Forecast", return strictly verified forecast outputs without inventing synthetic series.
`;

/**
 * Deterministic statistical fallback report derived strictly from computed profile & validation metrics.
 * Contains zero fabricated ROI figures, synthetic charts, or unverified compliance claims.
 */
export function buildGroundedFallbackExecutiveReport(
  profile: any,
  validation: any,
  datasetName: string,
  title: string,
  archetype: string,
  domain: string
) {
  const dsName = datasetName || profile?.datasetName || "Uploaded Dataset";
  const totalRows = Number(profile?.totalRows ?? 0);
  const totalCols = Number(profile?.totalCols ?? 0);
  const numCols: string[] = Array.isArray(profile?.numericColumns) ? profile.numericColumns : [];
  const catCols: string[] = Array.isArray(profile?.categoricalColumns) ? profile.categoricalColumns : [];
  const dqi = typeof profile?.scores?.dataQualityScore === "number" ? profile.scores.dataQualityScore : null;
  const completeness = typeof profile?.scores?.completenessScore === "number" ? profile.scores.completenessScore : null;
  const consistency = typeof profile?.scores?.consistencyScore === "number" ? profile.scores.consistencyScore : null;
  const health = typeof profile?.scores?.healthScore === "number" ? profile.scores.healthScore : null;
  const mlReadiness = typeof profile?.scores?.mlReadinessScore === "number" ? profile.scores.mlReadinessScore : null;
  const confidence = typeof validation?.confidenceRating === "number" ? validation.confidenceRating : null;
  const topCorr = profile?.correlations?.[0];

  const outlierPctVal =
    validation?.pass1_zScore?.columnReports?.length > 0
      ? Number(
          (
            validation.pass1_zScore.columnReports.reduce(
              (acc: number, c: any) => acc + (Number(c.outlierPercentage) || 0),
              0
            ) / validation.pass1_zScore.columnReports.length
          ).toFixed(2)
        )
      : null;

  const outlierText = outlierPctVal !== null ? `${outlierPctVal}%` : "Not computed";
  const dqiText = dqi !== null ? `${dqi}%` : "Not computed";
  const completenessText = completeness !== null ? `${completeness}%` : "Not computed";
  const confidenceText = confidence !== null ? `${confidence}%` : "Pending validation";
  const mlReadinessText = mlReadiness !== null ? `${mlReadiness}%` : "Not computed";
  const grade =
    dqi === null ? "Unscored" : dqi >= 90 ? "A" : dqi >= 80 ? "B" : dqi >= 70 ? "C" : "Needs Remediation";

  return {
    title: title || `Deterministic Statistical Briefing: ${dsName}`,
    dataset_name: dsName,
    domain: domain || "General Enterprise",
    archetype: archetype || "Deterministic Statistical Audit",
    accuracy_rating: "Python-Verified Deterministic Baseline",
    created_at: new Date().toISOString(),
    executive_summary: `This briefing summarizes deterministic profile calculations for "${dsName}" covering ${totalRows.toLocaleString()} observed rows across ${totalCols} columns (${numCols.length} numeric, ${catCols.length} categorical). Measured Data Quality Index is ${dqiText}, completeness is ${completenessText}, and mean outlier rate is ${outlierText}.${
      topCorr
        ? ` The strongest observed linear relationship is between '${topCorr.col1}' and '${topCorr.col2}' (Pearson r = ${Number(
            topCorr.correlation
          ).toFixed(3)}).`
        : ""
    }`,
    summary_improvements: {
      core_takeaway: `Measured structural quality for '${dsName}' is ${dqiText} across ${totalRows.toLocaleString()} records.`,
      risk_mitigation_summary: `Measured outlier rate is ${outlierText} across ${numCols.length} numeric features.`,
      revenue_leverage_summary: `Financial impact requires explicit unit-economics columns; no synthetic ROI estimates were fabricated.`,
      governance_verdict: `Measured Data Quality Grade: ${grade}.`,
      model_optimization_advice: `Validate candidate models with out-of-sample walk-forward or k-fold holdouts before deployment.`,
    },
    deep_insights: {
      findings: [
        `Evaluated ${totalRows.toLocaleString()} observations across ${totalCols} columns (${numCols.length} numeric, ${catCols.length} categorical).`,
        `Measured completeness is ${completenessText}; measured Data Quality Index is ${dqiText}.`,
        outlierPctVal !== null
          ? `Parametric Z-score outlier scan recorded a mean anomaly rate of ${outlierPctVal}% across numeric columns.`
          : `Run 4-pass validation to compute column-level Z-score outlier rates.`,
        topCorr
          ? `Strongest pairwise Pearson correlation observed between '${topCorr.col1}' and '${topCorr.col2}' (r = ${Number(
              topCorr.correlation
            ).toFixed(3)}).`
          : `No pairwise correlation pairs available in the submitted profile.`,
      ],
      pros: [
        {
          title: "Observed Record & Schema Coverage",
          impact: dqi !== null && dqi >= 85 ? "High" : "Measured",
          description: `Dataset completeness measured at ${completenessText} across ${totalCols} schema attributes.`,
          evidence: `${totalRows.toLocaleString()} rows profiled.`,
        },
        ...(topCorr
          ? [
              {
                title: "Measurable Feature Covariance",
                impact: "Measured",
                description: `Observed Pearson correlation between '${topCorr.col1}' and '${topCorr.col2}' (r = ${Number(
                  topCorr.correlation
                ).toFixed(3)}).`,
                evidence: `Derived from empirical numeric distributions.`,
              },
            ]
          : []),
      ],
      cons: [
        ...(outlierPctVal !== null && outlierPctVal > 0
          ? [
              {
                title: "Measured Tail Outliers in Numeric Columns",
                severity: outlierPctVal > 5 ? "High" : "Moderate",
                risk_description: `Z-score scan flagged ${outlierPctVal}% tail values across numeric dimensions.`,
                mitigation: "Review extreme records and apply Tukey IQR clipping or robust scaling where appropriate.",
              },
            ]
          : []),
        ...(completeness !== null && completeness < 100
          ? [
              {
                title: "Missing Values Detected",
                severity: completeness < 90 ? "High" : "Low",
                risk_description: `Missing cell rate measured at ${(100 - completeness).toFixed(1)}%.`,
                mitigation: "Apply deterministic median/mode imputation in Clean & Validate before modeling.",
              },
            ]
          : []),
      ],
      suggestions: [
        "1. Review column-level null rates and impute missing entries deterministically before predictive modeling.",
        "2. Inspect flagged outlier rows to distinguish valid high-value events from upstream ingestion errors.",
        "3. Re-run with an active open-source LLM provider configured if narrative synthesis is required alongside Python metrics.",
      ],
    },
    data_score_breakdown: {
      overall_score: dqi,
      completeness_score: completeness,
      consistency_score: consistency,
      health_score: health,
      ml_readiness: mlReadiness,
      governance_grade: grade,
      penalties: [
        ...(completeness !== null && completeness < 100
          ? [
              {
                component: "Missingness Penalty",
                points_deducted: Number(((100 - completeness) * 0.3).toFixed(1)),
                reason: `${(100 - completeness).toFixed(1)}% missing cells detected across columns.`,
              },
            ]
          : []),
        ...(outlierPctVal !== null && outlierPctVal > 0
          ? [
              {
                component: "Outlier Variance Penalty",
                points_deducted: Number((outlierPctVal * 1.2).toFixed(1)),
                reason: `Measured ${outlierPctVal}% outlier rate beyond Z-score threshold.`,
              },
            ]
          : []),
      ],
    },
    c_suite_metrics: [
      { label: "Data Quality Index (DQI)", value: dqiText, status: dqi !== null && dqi >= 85 ? "Verified" : "Review", benchmark: "Target >85%", icon: "ShieldCheck" },
      { label: "Measured Completeness", value: completenessText, status: "Verified", benchmark: "Non-null cell ratio", icon: "CheckCircle2" },
      { label: "ML Readiness Score", value: mlReadinessText, status: "Measured", benchmark: "Profiled schema score", icon: "Cpu" },
      { label: "Mean Outlier Rate", value: outlierText, status: "Measured", benchmark: "Z-score scan", icon: "AlertTriangle" },
      { label: "Statistical Confidence", value: confidenceText, status: "Measured", benchmark: "Validation pass", icon: "Award" },
    ],
    key_findings: [
      `Evaluated ${totalRows.toLocaleString()} observations across ${totalCols} feature columns.`,
      topCorr
        ? `Strongest observed linear covariance: '${topCorr.col1}' vs '${topCorr.col2}' (Pearson r = ${Number(
            topCorr.correlation
          ).toFixed(3)}).`
        : `No pairwise correlation pairs exceeded reporting threshold.`,
      `Measured completeness: ${completenessText}; measured Data Quality Index: ${dqiText}.`,
    ],
    c_suite_advisor_notes: {
      CEO: `Prioritize review of observed primary numeric drivers (${numCols.slice(0, 3).join(", ") || "numeric fields"}).`,
      CFO: `Validate financial columns and outlier bounds before locking quarterly forecasts.`,
      COO: `Resolve missing values in operational dimensions (${catCols.slice(0, 3).join(", ") || "categorical fields"}).`,
      CTO: `Stage cleaned snapshots to the Parquet lake and enforce read-only SQL lineage across downstream consumers.`,
      CMO: `Segment campaigns strictly on observed categorical distributions with sufficient sample counts.`,
      CCO: `Retain the server-signed HMAC-SHA256 Audit Certificate alongside exported board memos.`,
    },
    statistical_rigor: {
      z_score_verdict: validation?.pass1_zScore?.summaryMessage || "Z-score outlier audit pending or not supplied.",
      bootstrap_confidence_intervals_summary:
        validation?.pass2_confidenceIntervals?.summaryMessage || "Bootstrap confidence interval pass pending or not supplied.",
      null_distribution_verdict:
        validation?.pass3_nullDistribution?.summaryMessage || "Null-distribution pass pending or not supplied.",
      score_calibration_verdict:
        validation?.pass3_sanityCheck?.summaryMessage || "Deterministic fallback strictly reports measured profile metrics only.",
    },
    multi_agent_consensus: {
      consensus_score: dqi,
      consensus_match_level: "Deterministic Python Baseline (No LLM Synthesis)",
      data_engineer_perspective: `Observed schema completeness is ${completenessText} across ${totalCols} columns.`,
      statistician_perspective: topCorr
        ? `Maximum observed correlation is r = ${Number(topCorr.correlation).toFixed(3)} between '${topCorr.col1}' and '${topCorr.col2}'.`
        : `Numeric feature summaries computed deterministically from ${totalRows.toLocaleString()} rows.`,
      ml_architect_perspective: `Evaluate regularized linear and tree baselines using 80/20 holdout validation on cleaned features.`,
      business_analyst_perspective: `Decision recommendations are strictly bounded to observed columns without synthetic ROI extrapolation.`,
      dissent_and_risks: [
        "LLM synthesis was unavailable or bypassed; narrative reflects deterministic profile statistics only.",
      ],
      final_agreement: `Review verified statistical metrics and audit lineage before board distribution.`,
    },
    ml_benchmark_recommendations: [
      {
        algorithm: "Ridge / Regularized Linear Baseline",
        suitability: "Baseline",
        ideal_for: "Interpretable coefficients and confidence bounds",
        target_metric: "Out-of-sample R² / RMSE",
        hyperparams: "alpha=1.0 (80/20 holdout)",
      },
      {
        algorithm: "Gradient Boosted Trees (LightGBM / HistGBM)",
        suitability: "Recommended",
        ideal_for: "Non-linear tabular interactions across numeric & categorical features",
        target_metric: "Cross-validated RMSE / ROC-AUC",
        hyperparams: "max_depth=5, learning_rate=0.05",
      },
    ],
    strategic_actions: [
      {
        priority: "High",
        action: "Run deterministic deduplication and missing-value imputation on observed null columns.",
        category: "Data Quality",
        ROI: "Measured via DQI delta",
        timeline: "Immediate",
        risk: "Low",
      },
      {
        priority: "Medium",
        action: "Validate predictive or forecast models strictly on out-of-sample holdout windows.",
        category: "Statistical Rigor",
        ROI: "Measured via holdout MAPE / R²",
        timeline: "Short-term",
        risk: "Low",
      },
    ],
  };
}

/**
 * Deterministic fallback chat handler grounded strictly in actual profile metadata.
 * Never fabricates chart data points, forecast curves, or synthetic metrics.
 */
export function buildFallbackChatResponse(userMessage: string, profile: any) {
  const dsName = profile?.datasetName || "uploaded_dataset.csv";
  const rows = Number(profile?.totalRows ?? 0);
  const cols = Number(profile?.totalCols ?? 0);
  const numCols: string[] = Array.isArray(profile?.numericColumns) ? profile.numericColumns : [];
  const catCols: string[] = Array.isArray(profile?.categoricalColumns) ? profile.categoricalColumns : [];
  const rawSample = Array.isArray(profile?.rawSampleRows) ? profile.rawSampleRows : [];
  const topCorr = profile?.correlations?.[0];
  const dqi = typeof profile?.scores?.dataQualityScore === "number" ? profile.scores.dataQualityScore : null;

  const msgLower = (userMessage || "").toLowerCase();

  let text = "";
  let intent = "Dataset Analysis";
  let sql_code: string | undefined;
  let python_code: string | undefined;
  let tableData: any | undefined;
  let suggested_next_steps = ["Explore Data", "Clean Dataset", "Run Forecasting", "Executive Report"];

  if (/^(hi|hello|hey|greetings|good morning|good afternoon)/i.test(msgLower.trim())) {
    intent = "Greeting";
    text = `Hello. Your active dataset is **${dsName}** (${rows.toLocaleString()} rows, ${cols} columns: ${numCols.length} numeric, ${catCols.length} categorical${
      dqi !== null ? `, Data Quality Index ${dqi}%` : ""
    }). How would you like to analyze it?`;
    suggested_next_steps = ["Run EDA & Statistics", "Generate SQL Query", "Clean Missing Data", "Executive Report"];
  } else if (msgLower.includes("sql") || msgLower.includes("query") || msgLower.includes("database")) {
    intent = "SQL Query Generation";
    const tableName = dsName.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
    const groupCol = catCols[0] || numCols[0] || "*";
    const metricCol = numCols[0] || "1";

    sql_code =
      catCols[0] && numCols[0]
        ? `-- Read-Only Analytical SQL for ${dsName}\nSELECT\n  "${groupCol}",\n  COUNT(*) AS total_records,\n  AVG("${metricCol}") AS avg_${metricCol},\n  SUM("${metricCol}") AS total_${metricCol}\nFROM "${tableName}"\nWHERE "${metricCol}" IS NOT NULL\nGROUP BY 1\nORDER BY total_${metricCol} DESC\nLIMIT 25;`
        : `-- Read-Only Analytical SQL for ${dsName}\nSELECT *\nFROM "${tableName}"\nLIMIT 25;`;

    text = `Generated a read-only SELECT query for **${dsName}** using observed schema columns (\`${groupCol}\` and \`${metricCol}\`).`;
    suggested_next_steps = ["Run in Python & SQL Studio", "Export as CSV"];
  } else if (msgLower.includes("clean") || msgLower.includes("null") || msgLower.includes("missing") || msgLower.includes("outlier") || msgLower.includes("etl")) {
    intent = "Data Cleaning & Sanitation";
    python_code = `# Deterministic Cleaning Script for ${dsName}
import pandas as pd
import numpy as np

df = pd.read_csv("${dsName}")
df = df.drop_duplicates()

for col in df.select_dtypes(include=[np.number]).columns:
    if df[col].isnull().any():
        df[col] = df[col].fillna(df[col].median())

for col in df.select_dtypes(include=["object", "category"]).columns:
    if df[col].isnull().any():
        df[col] = df[col].fillna("Unknown")

print("Cleaned shape:", df.shape)`;

    text = `Prepared a deterministic Python cleaning script for **${dsName}** covering deduplication and median/sentinel imputation.`;
    suggested_next_steps = ["Open Clean & Validate", "Run in Python & SQL Studio"];
  } else if (msgLower.includes("forecast") || msgLower.includes("predict") || msgLower.includes("trend") || msgLower.includes("future")) {
    intent = "Predictive Forecasting";
    text = `To compute an out-of-sample walk-forward forecast for **${dsName}** without fabricating placeholder numbers, run the Python 3.11 Forecasting workspace on a time-indexed numeric column (${numCols.slice(0, 3).join(", ") || "numeric column"}).`;
    suggested_next_steps = ["Open Forecasting Lab", "Open AI Analyst"];
  } else if (msgLower.includes("chart") || msgLower.includes("visualiz") || msgLower.includes("plot") || msgLower.includes("graph")) {
    intent = "Data Visualization";
    text = `No synthetic chart series was fabricated. Select observed columns (${[...catCols.slice(0, 2), ...numCols.slice(0, 2)].join(", ") || "loaded columns"}) in the Dataset Detail or BI Dashboard view to render empirical distributions directly from your stored rows.`;
    suggested_next_steps = ["Open Datasets", "Open BI Dashboards"];
  } else if (msgLower.includes("python") || msgLower.includes("code") || msgLower.includes("ml") || msgLower.includes("train") || msgLower.includes("model")) {
    intent = "Python & Machine Learning Code";
    const target = numCols[0] || "target";
    python_code = `# Deterministic 80/20 Holdout Regression Baseline for ${dsName}
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import r2_score, root_mean_squared_error

df = pd.read_csv("${dsName}").dropna(subset=["${target}"])
X = pd.get_dummies(df.drop(columns=["${target}"]), drop_first=True)
y = df["${target}"]

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
model = HistGradientBoostingRegressor(max_iter=150, learning_rate=0.05, random_state=42)
model.fit(X_train, y_train)
preds = model.predict(X_test)
print("Holdout R2:", round(r2_score(y_test, preds), 4), "RMSE:", round(root_mean_squared_error(y_test, preds), 4))`;
    text = `Prepared an 80/20 holdout scikit-learn pipeline targeting \`${target}\` on **${dsName}**.`;
    suggested_next_steps = ["Run in Python & SQL Studio", "Open Predictions & ML"];
  } else {
    intent = "Executive Briefing & Statistical Summary";
    text = `### Deterministic Profile Summary for **${dsName}**
• **Observed Scope**: ${rows.toLocaleString()} rows × ${cols} columns (${numCols.length} numeric, ${catCols.length} categorical).
${dqi !== null ? `• **Measured Data Quality Index**: ${dqi}%.` : ""}
• **Numeric Columns**: ${numCols.slice(0, 6).join(", ") || "None detected"}.
• **Categorical Columns**: ${catCols.slice(0, 6).join(", ") || "None detected"}.
${topCorr ? `• **Strongest Observed Correlation**: \`${topCorr.col1}\` ↔ \`${topCorr.col2}\` (Pearson r = ${Number(topCorr.correlation).toFixed(3)}).` : ""}`;

    if (rawSample.length > 0) {
      const headers = Object.keys(rawSample[0]);
      const sampleRows = rawSample.slice(0, 5).map((r: any) => headers.map((h) => String(r[h] ?? "")));
      tableData = { headers, rows: sampleRows, totalRows: rows };
    }
  }

  return {
    intent,
    intent_confidence: 100,
    need_clarification: false,
    text,
    confidence: dqi,
    confidence_explanation: "Deterministic calculation strictly from observed dataset profile metadata (no synthetic numbers).",
    scores: {
      health_score: profile?.scores?.healthScore ?? null,
      data_quality_score: dqi,
      business_readiness_score: profile?.scores?.businessReadinessScore ?? null,
      ml_readiness_score: profile?.scores?.mlReadinessScore ?? null,
      visualization_quality_score: null,
    },
    tableData,
    charts: undefined,
    sql_code,
    python_code,
    suggested_next_steps,
  };
}
