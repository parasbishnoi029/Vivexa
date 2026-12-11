import { issueSignedAuditCertificate } from "@/lib/auditCertificateClient";

export function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function triggerFileDownload(content: string, mimeType: string, filename: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportSignedReportAsHtml(report: any, token: string | null) {
  const content = typeof report.content === "string" ? JSON.parse(report.content) : report.content || report;
  const title = report.title || content.title || "Executive Briefing";
  const datasetName = content.dataset_name || report.dataset_name || "Dataset";
  const domain = content.domain || report.domain || "Enterprise Analytics";
  const archetype = content.archetype || report.format || "C-Suite Strategic Briefing";
  const accuracy = content.accuracy_rating || "2-Step Python + AI Verified";
  const summary = content.executive_summary || "";
  const findings = content.key_findings || [];
  const metrics = content.c_suite_metrics || [];
  const actions = content.strategic_actions || [];
  const mlRecs = content.ml_benchmark_recommendations || [];
  const hygiene = content.data_hygiene_audit || {};
  const rigor = content.statistical_rigor || {};
  const ciMatrix = content.confidence_interval_matrix || [];
  const anomalies = content.anomalous_spikes_and_drops?.anomalies || [];

  const cert = await issueSignedAuditCertificate({
    reportTitle: title,
    datasetName,
    pythonVersion: "Python 3.11 (SciPy / Statsmodels / DuckDB)",
    codeSnippets: Array.isArray(content.lineage_code) ? content.lineage_code : [],
    sqlQueries: Array.isArray(content.lineage_sql) ? content.lineage_sql : [],
    verifiedMetrics: {
      accuracy,
      metricsCount: metrics.length,
      findingsCount: findings.length,
    },
    outputs: {
      executiveSummary: String(summary).slice(0, 600),
    },
    token,
  });

  const htmlString = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0f172a; color: #f8fafc; margin: 0; padding: 40px; line-height: 1.6; }
    .container { max-width: 960px; margin: 0 auto; background-color: #1e293b; padding: 40px; border-radius: 16px; border: 1px solid #334155; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5); }
    h1 { color: #ffffff; margin-top: 0; font-size: 26px; }
    .kicker { color: #34d399; font-size: 12px; font-weight: 700; margin-bottom: 10px; }
    .meta { color: #94a3b8; font-size: 13px; margin-bottom: 25px; border-bottom: 1px solid #334155; padding-bottom: 15px; }
    .hero-summary { background: linear-gradient(135deg, rgba(99, 102, 241, 0.14), rgba(15, 23, 42, 0.85)); border: 1px solid rgba(99, 102, 241, 0.3); padding: 20px; border-radius: 12px; margin-bottom: 25px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-bottom: 25px; }
    .card { background-color: #0f172a; border: 1px solid #334155; border-radius: 12px; padding: 14px; }
    .card-label { color: #94a3b8; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; }
    .card-value { color: #ffffff; font-size: 20px; font-weight: bold; margin: 4px 0; font-variant-numeric: tabular-nums; }
    .card-status { color: #34d399; font-size: 11px; font-weight: 600; }
    .section-title { font-size: 16px; color: #ffffff; border-bottom: 1px solid #334155; padding-bottom: 8px; margin-top: 28px; margin-bottom: 14px; }
    ul { padding-left: 20px; }
    li { margin-bottom: 8px; color: #cbd5e1; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; font-variant-numeric: tabular-nums; }
    th, td { text-align: left; padding: 10px; border-bottom: 1px solid #334155; }
    th { background-color: #0f172a; color: #94a3b8; text-transform: uppercase; font-size: 10px; }
    .cert-box { margin-top: 28px; background-color: #0f172a; border: 1px solid #4f46e5; border-radius: 12px; padding: 16px; font-size: 12px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #a5b4fc; word-break: break-all; }
    .watermark { text-align: right; margin-top: 32px; font-size: 13px; font-weight: 600; color: #64748b; }
  </style>
</head>
<body>
  <div class="container">
    <div class="kicker">${escapeHtml(accuracy)}</div>
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">
      Dataset: <strong>${escapeHtml(datasetName)}</strong> · Domain: <strong>${escapeHtml(domain)}</strong> · Format: <strong>${escapeHtml(archetype)}</strong> · Generated: ${escapeHtml(new Date().toLocaleString())}
    </div>
    <div class="hero-summary">
      <h3 style="margin-top:0; color:#a5b4fc; font-size:15px;">Senior Data Scientist Executive Summary</h3>
      <p style="margin:0; font-size:13px; color:#e2e8f0;">${escapeHtml(summary).replace(/\n/g, "<br/>")}</p>
    </div>
    <div class="section-title">C-Suite Key Performance Metrics</div>
    <div class="grid">
      ${metrics
        .map(
          (m: any) => `
        <div class="card">
          <div class="card-label">${escapeHtml(m.label)}</div>
          <div class="card-value">${escapeHtml(m.value)}</div>
          <div class="card-status">${escapeHtml(m.status)} (${escapeHtml(m.benchmark)})</div>
        </div>`
        )
        .join("")}
    </div>
    ${
      hygiene.quality_score_post !== undefined
        ? `
      <div class="section-title">Data Hygiene &amp; Cleaning Audit</div>
      <div class="grid">
        <div class="card">
          <div class="card-label">Quality Score Lift</div>
          <div class="card-value">${escapeHtml(hygiene.quality_score_pre)}% → ${escapeHtml(hygiene.quality_score_post)}%</div>
          <div class="card-status">+${escapeHtml(hygiene.quality_gain ?? 0)}% improvement</div>
        </div>
        <div class="card">
          <div class="card-label">Missing Cells Resolved</div>
          <div class="card-value">${escapeHtml((hygiene.initial_nulls ?? 0) - (hygiene.final_nulls ?? 0))}</div>
          <div class="card-status">${escapeHtml(hygiene.initial_nulls ?? 0)} initial → ${escapeHtml(hygiene.final_nulls ?? 0)} remaining</div>
        </div>
        <div class="card">
          <div class="card-label">Outliers &amp; Duplicates</div>
          <div class="card-value">${escapeHtml(hygiene.treated_outliers ?? 0)} / ${escapeHtml(hygiene.purged_duplicates ?? 0)}</div>
          <div class="card-status">Outliers adjusted / Dupes purged</div>
        </div>
      </div>
      ${
        Array.isArray(hygiene.transformations) && hygiene.transformations.length > 0
          ? `<ul>${hygiene.transformations.map((t: string) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`
          : ""
      }`
        : ""
    }
    <div class="section-title">Key Statistical Findings</div>
    <ul>${findings.map((f: string) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>
    ${
      Object.keys(rigor).length > 0
        ? `
      <div class="section-title">Statistical Rigor &amp; Verification Bounds</div>
      <ul>
        ${rigor.z_score_verdict ? `<li><strong>Z-Score Audit:</strong> ${escapeHtml(rigor.z_score_verdict)}</li>` : ""}
        ${rigor.bootstrap_confidence_intervals_summary ? `<li><strong>Bootstrap Confidence Intervals:</strong> ${escapeHtml(rigor.bootstrap_confidence_intervals_summary)}</li>` : ""}
        ${rigor.null_distribution_verdict ? `<li><strong>Null Distribution:</strong> ${escapeHtml(rigor.null_distribution_verdict)}</li>` : ""}
        ${rigor.score_calibration_verdict ? `<li><strong>Calibration:</strong> ${escapeHtml(rigor.score_calibration_verdict)}</li>` : ""}
      </ul>`
        : ""
    }
    ${
      ciMatrix.length > 0
        ? `
      <div class="section-title">95% Bootstrap Confidence Interval Matrix</div>
      <table>
        <thead><tr><th>Metric</th><th>Sample Mean</th><th>95% CI Lower</th><th>95% CI Upper</th><th>Margin of Error</th></tr></thead>
        <tbody>
          ${ciMatrix
            .map(
              (ci: any) =>
                `<tr><td>${escapeHtml(ci.metric)}</td><td>${escapeHtml(ci.sample_mean)}</td><td>${escapeHtml(ci.ci_lower)}</td><td>${escapeHtml(ci.ci_upper)}</td><td>${escapeHtml(ci.margin_of_error)}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>`
        : ""
    }
    ${
      anomalies.length > 0
        ? `
      <div class="section-title">Anomalous Spikes &amp; Drops</div>
      <table>
        <thead><tr><th>Metric</th><th>Type</th><th>Z-Score</th><th>Severity</th><th>Remediation</th></tr></thead>
        <tbody>
          ${anomalies
            .map(
              (a: any) =>
                `<tr><td>${escapeHtml(a.metric)}</td><td>${escapeHtml(a.type)}</td><td>${escapeHtml(a.z_score)}</td><td>${escapeHtml(a.severity)}</td><td>${escapeHtml(a.remediation || a.root_cause)}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>`
        : ""
    }
    ${
      mlRecs.length > 0
        ? `
      <div class="section-title">ML Benchmark Recommendations</div>
      <table>
        <thead><tr><th>Algorithm</th><th>Suitability</th><th>Ideal For</th><th>Target Metric</th><th>Hyperparameters</th></tr></thead>
        <tbody>
          ${mlRecs
            .map(
              (rec: any) =>
                `<tr><td><strong>${escapeHtml(rec.algorithm)}</strong></td><td>${escapeHtml(rec.suitability)}</td><td>${escapeHtml(rec.ideal_for)}</td><td>${escapeHtml(rec.target_metric)}</td><td class="mono">${escapeHtml(rec.hyperparams || "-")}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>`
        : ""
    }
    <div class="section-title">Strategic Action Roadmap</div>
    <table>
      <thead><tr><th>Priority</th><th>Strategic Action</th><th>Category</th><th>Timeline</th><th>Estimated ROI</th></tr></thead>
      <tbody>
        ${actions
          .map(
            (a: any) =>
              `<tr><td><strong>${escapeHtml(a.priority)}</strong></td><td>${escapeHtml(a.action)}</td><td>${escapeHtml(a.category || "General")}</td><td>${escapeHtml(a.timeline || "0-30 Days")}</td><td>${escapeHtml(a.ROI || "High")}</td></tr>`
          )
          .join("")}
      </tbody>
    </table>
    <div class="cert-box">
      <div style="font-weight:700; color:#e0e7ff; margin-bottom:6px;">Signed Audit Certificate</div>
      <div>Certificate ID: <span class="mono">${escapeHtml(cert.id)}</span> · Mode: <strong>${escapeHtml(cert.mode)}</strong> · Issued: ${escapeHtml(cert.issuedAt)}</div>
      <div style="margin-top:4px;">SHA-256 Digest: <span class="mono">${escapeHtml(cert.sha256Hash)}</span></div>
    </div>
    <div class="watermark">Vivexa</div>
  </div>
</body>
</html>`;

  triggerFileDownload(htmlString, "text/html;charset=utf-8", `${title.replace(/[^a-zA-Z0-9]/g, "_")}.html`);
  return cert;
}

export async function exportSignedReportAsMarkdown(report: any, token: string | null) {
  const content = typeof report.content === "string" ? JSON.parse(report.content) : report.content || report;
  const title = report.title || content.title || "Executive Briefing";
  const datasetName = content.dataset_name || report.dataset_name || "Dataset";

  const cert = await issueSignedAuditCertificate({
    reportTitle: title,
    datasetName,
    pythonVersion: "Python 3.11 (SciPy / Statsmodels / DuckDB)",
    codeSnippets: Array.isArray(content.lineage_code) ? content.lineage_code : [],
    sqlQueries: Array.isArray(content.lineage_sql) ? content.lineage_sql : [],
    verifiedMetrics: {
      accuracy: content.accuracy_rating || "2-Step Python + AI Verified",
      metricsCount: (content.c_suite_metrics || []).length,
      findingsCount: (content.key_findings || []).length,
    },
    outputs: {
      executiveSummary: String(content.executive_summary || "").slice(0, 600),
    },
    token,
  });

  let textContent = `# ${title}\n\n`;
  textContent += `**Verification Engine**: ${content.accuracy_rating || "2-Step Python + AI Verified"}\n`;
  textContent += `**Dataset**: ${datasetName} | **Domain**: ${content.domain || "Enterprise"} | **Format**: ${content.archetype || "Briefing"}\n\n`;
  textContent += `## Executive Summary\n${content.executive_summary || ""}\n\n`;

  if (Array.isArray(content.c_suite_metrics) && content.c_suite_metrics.length > 0) {
    textContent += `## C-Suite Key Performance Metrics\n`;
    content.c_suite_metrics.forEach((m: any) => {
      textContent += `- **${m.label}**: ${m.value} (${m.status} · ${m.benchmark})\n`;
    });
    textContent += `\n`;
  }

  const hygiene = content.data_hygiene_audit;
  if (hygiene) {
    textContent += `## Data Hygiene & Cleaning Audit\n`;
    textContent += `- **Quality Score Lift**: ${hygiene.quality_score_pre}% -> ${hygiene.quality_score_post}% (+${hygiene.quality_gain ?? 0}%)\n`;
    textContent += `- **Missing Cells Resolved**: ${(hygiene.initial_nulls ?? 0) - (hygiene.final_nulls ?? 0)} (${hygiene.initial_nulls ?? 0} -> ${hygiene.final_nulls ?? 0})\n`;
    textContent += `- **Outliers Treated**: ${hygiene.treated_outliers ?? 0} | **Duplicate Rows Purged**: ${hygiene.purged_duplicates ?? 0}\n`;
    if (Array.isArray(hygiene.transformations) && hygiene.transformations.length > 0) {
      hygiene.transformations.forEach((t: string, idx: number) => {
        textContent += `  ${idx + 1}. ${t}\n`;
      });
    }
    textContent += `\n`;
  }

  textContent += `## Key Statistical Findings\n`;
  (content.key_findings || []).forEach((kf: string, i: number) => {
    textContent += `${i + 1}. ${kf}\n`;
  });

  const rigor = content.statistical_rigor;
  if (rigor) {
    textContent += `\n## Statistical Rigor\n`;
    if (rigor.z_score_verdict) textContent += `- **Z-Score Audit**: ${rigor.z_score_verdict}\n`;
    if (rigor.bootstrap_confidence_intervals_summary) textContent += `- **Bootstrap CI**: ${rigor.bootstrap_confidence_intervals_summary}\n`;
    if (rigor.null_distribution_verdict) textContent += `- **Null Distribution**: ${rigor.null_distribution_verdict}\n`;
    if (rigor.score_calibration_verdict) textContent += `- **Calibration**: ${rigor.score_calibration_verdict}\n`;
  }

  if (Array.isArray(content.confidence_interval_matrix) && content.confidence_interval_matrix.length > 0) {
    textContent += `\n## 95% Confidence Interval Matrix\n`;
    textContent += `| Metric | Sample Mean | 95% CI Lower | 95% CI Upper | Margin of Error |\n| --- | --- | --- | --- | --- |\n`;
    content.confidence_interval_matrix.forEach((ci: any) => {
      textContent += `| ${ci.metric} | ${ci.sample_mean} | ${ci.ci_lower} | ${ci.ci_upper} | ${ci.margin_of_error} |\n`;
    });
  }

  const anomalies = content.anomalous_spikes_and_drops?.anomalies || [];
  if (anomalies.length > 0) {
    textContent += `\n## Anomalous Spikes & Drops\n`;
    anomalies.forEach((a: any) => {
      textContent += `- **${a.metric}** (${a.type}, ${a.z_score}, ${a.severity}): ${a.remediation || a.root_cause}\n`;
    });
  }

  if (Array.isArray(content.ml_benchmark_recommendations) && content.ml_benchmark_recommendations.length > 0) {
    textContent += `\n## ML Benchmark Recommendations\n`;
    content.ml_benchmark_recommendations.forEach((rec: any) => {
      textContent += `- **${rec.algorithm}** (${rec.suitability}): ${rec.ideal_for} · Target: ${rec.target_metric}\n`;
    });
  }

  textContent += `\n## Strategic Action Items\n`;
  (content.strategic_actions || []).forEach((sa: any, i: number) => {
    textContent += `${i + 1}. [${sa.priority}] ${sa.action} (Timeline: ${sa.timeline || "0-30 Days"}, ROI: ${sa.ROI || "High"})\n`;
  });

  textContent += `\n## Signed Audit Certificate\n`;
  textContent += `- **Certificate ID**: \`${cert.id}\`\n`;
  textContent += `- **Mode**: ${cert.mode}\n`;
  textContent += `- **SHA-256 Digest**: \`${cert.sha256Hash}\`\n`;
  textContent += `- **Issued At**: ${cert.issuedAt}\n`;
  textContent += `\n---\n*Generated by Vivexa*\n`;

  triggerFileDownload(textContent, "text/markdown;charset=utf-8", `${title.replace(/[^a-zA-Z0-9]/g, "_")}.md`);
  return cert;
}
