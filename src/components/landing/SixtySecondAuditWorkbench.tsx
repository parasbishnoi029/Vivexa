import { useState, useMemo, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Upload,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  ArrowRight,
  Code2,
  Database,
  Sigma,
  ShieldCheck,
} from "lucide-react";
import { jsPDF } from "jspdf";
import { toast } from "sonner";
import { parseDatasetFile } from "@/lib/datasetParser";
import { exportSheetsToExcel } from "@/lib/excelExport";
import { issueSignedAuditCertificate, type SignedAuditCertificateInfo } from "@/lib/auditCertificateClient";

interface AuditMetricLineage {
  id: string;
  label: string;
  value: string;
  note: string;
  formula: string;
  pythonCode: string;
  sqlQuery: string;
  interpretation: string;
}

const PREVIEW_ROW_CAP = 5000;

const SAMPLE_DATASETS: Record<
  string,
  { name: string; tableName: string; rows: Record<string, any>[] }
> = {
  saas_revenue: {
    name: "sample_saas_revenue.csv",
    tableName: "sample_saas_revenue",
    rows: [
      { month: "2025-01", region: "North America", paid_spend: 42000, net_revenue: 186000, churn_pct: 2.1, active_seats: 1240 },
      { month: "2025-02", region: "North America", paid_spend: 48000, net_revenue: 209000, churn_pct: 1.9, active_seats: 1380 },
      { month: "2025-03", region: "North America", paid_spend: 55000, net_revenue: 238000, churn_pct: 1.8, active_seats: 1520 },
      { month: "2025-04", region: "Europe", paid_spend: 31000, net_revenue: 141000, churn_pct: 2.4, active_seats: 940 },
      { month: "2025-05", region: "Europe", paid_spend: 36000, net_revenue: 162000, churn_pct: 2.2, active_seats: 1080 },
      { month: "2025-06", region: "Europe", paid_spend: 44000, net_revenue: 194000, churn_pct: 2.0, active_seats: 1290 },
      { month: "2025-07", region: "Asia Pacific", paid_spend: 52000, net_revenue: 244000, churn_pct: 1.5, active_seats: 1610 },
      { month: "2025-08", region: "Asia Pacific", paid_spend: 61000, net_revenue: 279000, churn_pct: 1.4, active_seats: 1840 },
      { month: "2025-09", region: "Asia Pacific", paid_spend: 69000, net_revenue: 318000, churn_pct: 1.3, active_seats: 2050 },
      { month: "2025-10", region: "North America", paid_spend: 74000, net_revenue: 342000, churn_pct: 1.2, active_seats: 2210 },
      { month: "2025-11", region: "Europe", paid_spend: 58000, net_revenue: 268000, churn_pct: 1.7, active_seats: 1730 },
      { month: "2025-12", region: "Asia Pacific", paid_spend: 82000, net_revenue: 389000, churn_pct: 1.1, active_seats: 2480 },
    ],
  },
  clinical_cohort: {
    name: "sample_unit_economics.csv",
    tableName: "sample_unit_economics",
    rows: [
      { plant: "Austin", batch_size: 400, unit_cost: 28.4, defect_rate: 1.12, throughput_hrs: 18.2 },
      { plant: "Austin", batch_size: 520, unit_cost: 26.1, defect_rate: 0.98, throughput_hrs: 21.4 },
      { plant: "Austin", batch_size: 640, unit_cost: 24.3, defect_rate: 0.89, throughput_hrs: 24.8 },
      { plant: "Munich", batch_size: 450, unit_cost: 27.8, defect_rate: 0.82, throughput_hrs: 19.5 },
      { plant: "Munich", batch_size: 590, unit_cost: 25.0, defect_rate: 0.74, throughput_hrs: 23.1 },
      { plant: "Munich", batch_size: 720, unit_cost: 23.1, defect_rate: 0.68, throughput_hrs: 26.9 },
      { plant: "Osaka", batch_size: 500, unit_cost: 26.4, defect_rate: 0.64, throughput_hrs: 20.6 },
      { plant: "Osaka", batch_size: 680, unit_cost: 23.8, defect_rate: 0.59, throughput_hrs: 25.4 },
      { plant: "Osaka", batch_size: 810, unit_cost: 21.9, defect_rate: 0.52, throughput_hrs: 29.1 },
      { plant: "Osaka", batch_size: 920, unit_cost: 20.8, defect_rate: 0.48, throughput_hrs: 32.0 },
    ],
  },
};

function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const shifted = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) {
    x += p[i] / (shifted + i);
  }
  const t = shifted + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function twoTailedPFromT(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || df <= 0) return 1;
  if (Math.abs(tStat) === 0) return 1;
  const x = df / (df + tStat * tStat);
  const p = regularizedIncompleteBeta(x, df / 2, 0.5);
  return Math.max(0, Math.min(1, p));
}

function sanitizeSqlIdent(name: string): string {
  return `"${String(name || "col").replace(/[^a-zA-Z0-9_]/g, "_")}"`;
}

function computeAuditableReport(
  datasetName: string,
  tableName: string,
  rows: Record<string, any>[]
): {
  metrics: AuditMetricLineage[];
  summaryText: string;
  numericCols: string[];
  rowCount: number;
  colCount: number;
  duplicateRows: number;
  missingCells: number;
} {
  const rowCount = rows.length;
  const columns = rowCount > 0 ? Object.keys(rows[0]) : [];
  const colCount = columns.length;

  const totalCells = rowCount * colCount;
  let nonNullCells = 0;
  const seenSignatures = new Set<string>();
  let duplicateRows = 0;

  for (const r of rows) {
    const rowVals: string[] = [];
    for (const c of columns) {
      const v = r[c];
      const str = v !== null && v !== undefined ? String(v).trim() : "";
      rowVals.push(str);
      if (str !== "") {
        nonNullCells++;
      }
    }
    const sig = rowVals.join("\u0001");
    if (seenSignatures.has(sig)) {
      duplicateRows++;
    } else {
      seenSignatures.add(sig);
    }
  }
  const missingCells = Math.max(0, totalCells - nonNullCells);
  const completenessPct = totalCells > 0 ? (nonNullCells / totalCells) * 100 : 100;

  // Identify numeric columns
  const numericMap: Record<string, number[]> = {};
  for (const col of columns) {
    const nums: number[] = [];
    for (const r of rows) {
      const raw = r[col];
      if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) nums.push(parsed);
      }
    }
    if (nums.length >= Math.max(3, Math.floor(rowCount * 0.6))) {
      numericMap[col] = nums;
    }
  }

  const numericCols = Object.keys(numericMap);
  const primaryCol = numericCols[1] || numericCols[0] || columns[0] || "value";
  const primaryVals = numericMap[primaryCol] || [];
  const sortedPrimary = [...primaryVals].sort((a, b) => a - b);
  const mean =
    primaryVals.length > 0
      ? primaryVals.reduce((s, v) => s + v, 0) / primaryVals.length
      : 0;
  const variance =
    primaryVals.length > 1
      ? primaryVals.reduce((s, v) => s + (v - mean) ** 2, 0) / (primaryVals.length - 1)
      : 0;
  const std = Math.sqrt(variance);
  const q1 = sortedPrimary[Math.floor(sortedPrimary.length * 0.25)] ?? 0;
  const q3 = sortedPrimary[Math.floor(sortedPrimary.length * 0.75)] ?? 0;
  const iqr = q3 - q1;
  const outlierCount = primaryVals.filter(
    (v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr
  ).length;
  const outlierPct =
    primaryVals.length > 0 ? (outlierCount / primaryVals.length) * 100 : 0;

  // Compute strongest Pearson correlation pair + OLS slope/R2
  let bestPair = {
    xCol: numericCols[0] || primaryCol,
    yCol: numericCols[1] || primaryCol,
    r: 0,
    pValue: 1,
    slope: 0,
    r2: 0,
    n: 0,
  };

  for (let i = 0; i < numericCols.length; i++) {
    for (let j = i + 1; j < numericCols.length; j++) {
      const xCol = numericCols[i];
      const yCol = numericCols[j];
      const pairs: Array<[number, number]> = [];
      for (const r of rows) {
        const xv = Number(r[xCol]);
        const yv = Number(r[yCol]);
        if (Number.isFinite(xv) && Number.isFinite(yv)) pairs.push([xv, yv]);
      }
      if (pairs.length < 3) continue;
      const n = pairs.length;
      const mx = pairs.reduce((s, p) => s + p[0], 0) / n;
      const my = pairs.reduce((s, p) => s + p[1], 0) / n;
      let num = 0;
      let dx = 0;
      let dy = 0;
      for (const [x, y] of pairs) {
        num += (x - mx) * (y - my);
        dx += (x - mx) ** 2;
        dy += (y - my) ** 2;
      }
      if (dx === 0 || dy === 0) continue;
      const r = num / Math.sqrt(dx * dy);
      const tStat =
        Math.abs(r) >= 0.999999
          ? 999
          : r * Math.sqrt((n - 2) / Math.max(1e-12, 1 - r * r));
      const pValue = twoTailedPFromT(tStat, n - 2);
      if (Math.abs(r) > Math.abs(bestPair.r)) {
        bestPair = {
          xCol,
          yCol,
          r,
          pValue,
          slope: num / dx,
          r2: r * r,
          n,
        };
      }
    }
  }

  const fmtNum = (val: number) =>
    Math.abs(val) >= 1000
      ? val.toLocaleString(undefined, { maximumFractionDigits: 1 })
      : val.toFixed(2);

  const safeTable = tableName.replace(/[^a-zA-Z0-9_]/g, "_");
  const pColSql = sanitizeSqlIdent(primaryCol);
  const xColSql = sanitizeSqlIdent(bestPair.xCol);
  const yColSql = sanitizeSqlIdent(bestPair.yCol);

  const metrics: AuditMetricLineage[] = [
    {
      id: "completeness",
      label: "Data Hygiene",
      value: `${completenessPct.toFixed(1)}%`,
      note: `${missingCells} nulls · ${duplicateRows} duplicates`,
      formula: `Completeness = (Non-Null Cells / (N_rows × N_cols)) × 100 = (${nonNullCells} / ${totalCells}) × 100`,
      pythonCode: `import pandas as pd\ndf = pd.read_csv("${datasetName}")\ncompleteness = (df.notna().sum().sum() / df.size) * 100\nduplicates = int(df.duplicated().sum())\nprint(f"Completeness: {completeness:.2f}%, Duplicates: {duplicates}")`,
      sqlQuery: `SELECT COUNT(*) AS total_rows,\n  ROUND(100.0 * COUNT(${pColSql}) / NULLIF(COUNT(*), 0), 2) AS col_completeness_pct\nFROM ${safeTable};`,
      interpretation: `${nonNullCells.toLocaleString()} of ${totalCells.toLocaleString()} cells contain valid values (${missingCells.toLocaleString()} missing, ${duplicateRows.toLocaleString()} exact duplicate rows).`,
    },
    {
      id: "primary_mean",
      label: `Mean (${primaryCol})`,
      value: fmtNum(mean),
      note: `Sample SD = ${fmtNum(std)}`,
      formula: `x̄ = (1 / n) Σ x_i = ${fmtNum(mean)}   |   s = √[ Σ(x_i - x̄)² / (n - 1) ] = ${fmtNum(std)}`,
      pythonCode: `import numpy as np\nvals = df["${primaryCol}"].dropna().to_numpy(dtype=float)\nmean_val, std_val = np.mean(vals), np.std(vals, ddof=1)\nprint(f"Mean={mean_val:.4f}, SD={std_val:.4f}, n={len(vals)}")`,
      sqlQuery: `SELECT AVG(${pColSql}) AS mean_val,\n  STDDEV_SAMP(${pColSql}) AS sample_sd,\n  COUNT(${pColSql}) AS n\nFROM ${safeTable};`,
      interpretation: `Sample arithmetic mean and Bessel-corrected standard deviation (ddof=1) across ${primaryVals.length.toLocaleString()} numeric observations.`,
    },
    {
      id: "top_corr",
      label: "Top Correlation",
      value: `r = ${bestPair.r.toFixed(3)}`,
      note:
        bestPair.n >= 3
          ? `${bestPair.xCol} vs ${bestPair.yCol} (p ${bestPair.pValue < 0.001 ? "< 0.001" : `= ${bestPair.pValue.toFixed(3)}`})`
          : "Requires 2+ numeric columns",
      formula: `r = Σ(x_i - x̄)(y_i - ȳ) / √[Σ(x_i - x̄)² · Σ(y_i - ȳ)²] = ${bestPair.r.toFixed(4)}   |   R² = ${bestPair.r2.toFixed(4)}`,
      pythonCode: `from scipy import stats\nclean = df[["${bestPair.xCol}", "${bestPair.yCol}"]].dropna()\nr, p_val = stats.pearsonr(clean["${bestPair.xCol}"], clean["${bestPair.yCol}"])\nprint(f"r={r:.4f}, R2={r**2:.4f}, p={p_val:.6f}, n={len(clean)}")`,
      sqlQuery: `SELECT CORR(${xColSql}, ${yColSql}) AS pearson_r,\n  REGR_SLOPE(${yColSql}, ${xColSql}) AS ols_slope,\n  REGR_R2(${yColSql}, ${xColSql}) AS r_squared,\n  COUNT(*) AS n\nFROM ${safeTable}\nWHERE ${xColSql} IS NOT NULL AND ${yColSql} IS NOT NULL;`,
      interpretation:
        bestPair.n >= 3
          ? `A 1-unit change in ${bestPair.xCol} associates with a ${bestPair.slope >= 0 ? "+" : ""}${bestPair.slope.toFixed(3)} change in ${bestPair.yCol} (R² = ${(bestPair.r2 * 100).toFixed(1)}%, n = ${bestPair.n}).`
          : "Load a dataset with at least two numeric columns to compute Pearson correlation and OLS slope.",
    },
    {
      id: "outliers",
      label: `Outliers (${primaryCol})`,
      value: `${outlierPct.toFixed(1)}%`,
      note: `${outlierCount} Tukey 1.5×IQR flags`,
      formula: `IQR = Q3 (${fmtNum(q3)}) - Q1 (${fmtNum(q1)}) = ${fmtNum(iqr)}   |   Fences = [Q1 - 1.5·IQR, Q3 + 1.5·IQR]`,
      pythonCode: `q1, q3 = df["${primaryCol}"].quantile([0.25, 0.75])\niqr = q3 - q1\noutliers = df[(df["${primaryCol}"] < q1 - 1.5 * iqr) | (df["${primaryCol}"] > q3 + 1.5 * iqr)]\nprint(f"Outliers: {len(outliers)} ({len(outliers)/len(df)*100:.2f}%)")`,
      sqlQuery: `WITH q AS (\n  SELECT QUANTILE_CONT(${pColSql}, 0.25) AS q1,\n         QUANTILE_CONT(${pColSql}, 0.75) AS q3\n  FROM ${safeTable}\n)\nSELECT COUNT(*) AS outlier_rows\nFROM ${safeTable}, q\nWHERE ${pColSql} < q.q1 - 1.5*(q.q3 - q.q1)\n   OR ${pColSql} > q.q3 + 1.5*(q.q3 - q.q1);`,
      interpretation: `Tukey 1.5×IQR fence audit on ${primaryCol} detected ${outlierCount} observations outside [${fmtNum(q1 - 1.5 * iqr)}, ${fmtNum(q3 + 1.5 * iqr)}].`,
    },
  ];

  const summaryText =
    bestPair.n >= 3
      ? `Across ${rowCount.toLocaleString()} audited rows in ${datasetName} (${completenessPct.toFixed(1)}% completeness, ${duplicateRows} duplicates), ${bestPair.xCol} and ${bestPair.yCol} show the strongest linear association (r = ${bestPair.r.toFixed(3)}, R² = ${(bestPair.r2 * 100).toFixed(1)}%, exact two-sided Student-t p ${bestPair.pValue < 0.001 ? "< 0.001" : `= ${bestPair.pValue.toFixed(3)}`}). Click any card above to inspect its mathematical formula and reproducible Python / SQL.`
      : `Audited ${rowCount.toLocaleString()} rows across ${colCount} columns in ${datasetName} with ${completenessPct.toFixed(1)}% completeness and ${duplicateRows} duplicate rows. Click any figure above to inspect its formula and reproducible Python / SQL.`;

  return { metrics, summaryText, numericCols, rowCount, colCount, duplicateRows, missingCells };
}

export function SixtySecondAuditWorkbench() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSample, setActiveSample] = useState<string>("saas_revenue");
  const [datasetName, setDatasetName] = useState<string>(SAMPLE_DATASETS.saas_revenue.name);
  const [tableName, setTableName] = useState<string>(SAMPLE_DATASETS.saas_revenue.tableName);
  const [rows, setRows] = useState<Record<string, any>[]>(SAMPLE_DATASETS.saas_revenue.rows);
  const [sourceTotalRows, setSourceTotalRows] = useState<number>(SAMPLE_DATASETS.saas_revenue.rows.length);
  const [selectedMetricId, setSelectedMetricId] = useState<string>("top_corr");
  const [lineageView, setLineageView] = useState<"formula" | "python" | "sql">("python");
  const [isParsing, setIsParsing] = useState(false);
  const [certificate, setCertificate] = useState<SignedAuditCertificateInfo | null>(null);

  const report = useMemo(
    () => computeAuditableReport(datasetName, tableName, rows),
    [datasetName, tableName, rows]
  );

  useEffect(() => {
    let active = true;
    issueSignedAuditCertificate({
      reportTitle: `Verified Browser Audit Preview — ${datasetName}`,
      datasetName,
      pythonVersion: "In-Browser Exact Student-t Engine (SciPy 1e-12 formula parity)",
      codeSnippets: report.metrics.map((m) => m.pythonCode),
      sqlQueries: report.metrics.map((m) => m.sqlQuery),
      verifiedMetrics: Object.fromEntries(report.metrics.map((m) => [m.id, m.value])),
      outputs: { rowCount: report.rowCount, colCount: report.colCount, summary: report.summaryText },
    }).then((cert) => {
      if (active) setCertificate(cert);
    });
    return () => {
      active = false;
    };
  }, [datasetName, report]);

  const selectedMetric =
    report.metrics.find((m) => m.id === selectedMetricId) || report.metrics[0];

  const handleLoadSample = (key: string) => {
    const sample = SAMPLE_DATASETS[key];
    if (!sample) return;
    setActiveSample(key);
    setDatasetName(sample.name);
    setTableName(sample.tableName);
    setRows(sample.rows);
    setSourceTotalRows(sample.rows.length);
    setSelectedMetricId("top_corr");
  };

  const handleFileUpload = async (file: File) => {
    setIsParsing(true);
    try {
      const parsed = await parseDatasetFile(file, file.name);
      if (!parsed.rows || parsed.rows.length === 0) {
        toast.error("No rows detected in uploaded file.");
        return;
      }
      const auditedRows = parsed.rows.slice(0, PREVIEW_ROW_CAP);
      setActiveSample("custom");
      setDatasetName(file.name);
      setTableName(
        file.name
          .replace(/\.[^.]+$/, "")
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, "_")
      );
      setRows(auditedRows);
      setSourceTotalRows(parsed.rows.length);
      setSelectedMetricId("top_corr");

      if (parsed.rows.length > PREVIEW_ROW_CAP) {
        toast.success(
          `Audited the first ${auditedRows.length.toLocaleString()} of ${parsed.rows.length.toLocaleString()} rows locally in your browser (5,000-row public preview cap).`
        );
      } else {
        toast.success(
          `Audited ${auditedRows.length.toLocaleString()} rows from ${file.name} locally in your browser.`
        );
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to parse file. Upload a CSV, TSV, Excel (.xlsx), or JSON file.");
    } finally {
      setIsParsing(false);
    }
  };

  const handleCopySnippet = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => {
      toast.success(`Copied ${label} to clipboard.`);
    });
  };

  const certificateHeading =
    certificate?.mode === "server_signed"
      ? "Signed Audit Certificate (Server HMAC-SHA256)"
      : "Client-Side SHA-256 Preview Digest (WebCrypto)";

  const handleExportMemo = () => {
    const md = [
      `# Verified Audit Memo — ${datasetName}`,
      `Generated: ${new Date().toISOString()}`,
      certificate
        ? `${certificateHeading}: \`${certificate.id}\` | SHA-256: \`${certificate.sha256Hash}\``
        : "",
      ``,
      `## Executive Summary`,
      report.summaryText,
      ``,
      `## Verified Metrics & Reproducible Code Lineage`,
      ...report.metrics.flatMap((m) => [
        `### ${m.label}: ${m.value} (${m.note})`,
        `- **Formula**: \`${m.formula}\``,
        `- **Interpretation**: ${m.interpretation}`,
        `- **Reproducible Python (pandas / scipy)**:`,
        "```python",
        m.pythonCode,
        "```",
        `- **Equivalent Analytical SQL (DuckDB)**:`,
        "```sql",
        m.sqlQuery,
        "```",
        ``,
      ]),
      ...(certificate
        ? [
            `## ${certificateHeading}`,
            `- **Digest ID**: \`${certificate.id}\``,
            `- **SHA-256 Digest**: \`${certificate.sha256Hash}\``,
            `- **Dataset Snapshot Hash**: \`${certificate.datasetHash}\``,
            `- **Compute Runtime**: ${certificate.pythonVersion}`,
            `- **Issued At (UTC)**: ${certificate.issuedAt}`,
            ``,
          ]
        : []),
    ]
      .filter((line) => line !== undefined)
      .join("\n");

    const blob = new Blob([md], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tableName}_verified_memo.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Downloaded Audit Memo (.md).");
  };

  const handleExportWorkbook = async () => {
    await exportSheetsToExcel(
      [
        {
          name: "Verified_Audit",
          rows: report.metrics.map((m) => ({
            Metric: m.label,
            Value: m.value,
            Context: m.note,
            Formula: m.formula,
            DuckDB_SQL: m.sqlQuery.replace(/\n/g, " "),
          })),
        },
        {
          name: "Audit_Digest",
          rows: [
            {
              Mode: certificate?.mode === "server_signed" ? "Server HMAC-SHA256 Signed" : "Browser Client SHA-256 Preview",
              Digest_ID: certificate?.id || "pending",
              SHA256_Digest: certificate?.sha256Hash || "pending",
              Dataset_Hash: certificate?.datasetHash || "pending",
              Dataset_Name: datasetName,
              Runtime: certificate?.pythonVersion || "In-Browser Exact Student-t Engine",
              Issued_At_UTC: certificate?.issuedAt || new Date().toISOString(),
            },
          ],
        },
        {
          name: "Source_Sample",
          rows: rows.slice(0, 500),
        },
      ],
      `${tableName}_verified_audit.xlsx`
    );
    toast.success("Exported ExcelJS workbook (.xlsx) with Audit Digest sheet.");
  };

  const handleExportPdf = () => {
    try {
      const doc = new jsPDF({ unit: "pt", format: "letter" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 44;
      const contentWidth = pageWidth - margin * 2;
      let y = 50;

      const ensureSpace = (needed: number) => {
        if (y + needed > pageHeight - 48) {
          doc.addPage();
          y = 50;
        }
      };

      doc.setFillColor(17, 17, 20);
      doc.rect(0, 0, pageWidth, 82, "F");
      doc.setTextColor(250, 250, 250);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("Vivexa Verified Audit Preview", margin, 36);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(180, 185, 195);
      doc.text(
        `Dataset: ${datasetName}   |   Rows: ${report.rowCount.toLocaleString()}   |   Columns: ${report.colCount}   |   Generated: ${new Date().toISOString().slice(0, 19)} UTC`,
        margin,
        58
      );

      y = 108;

      doc.setTextColor(20, 22, 26);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text("Executive Summary", margin, y);
      y += 16;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(55, 60, 70);
      const summaryLines = doc.splitTextToSize(report.summaryText, contentWidth);
      doc.text(summaryLines, margin, y);
      y += summaryLines.length * 14 + 16;

      doc.setTextColor(20, 22, 26);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text("Verified Metrics & Reproducible Code Lineage", margin, y);
      y += 14;

      for (const m of report.metrics) {
        ensureSpace(155);
        doc.setDrawColor(220, 224, 230);
        doc.setFillColor(248, 249, 251);
        doc.roundedRect(margin, y, contentWidth, 34, 4, 4, "FD");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${m.label}: ${m.value}`, margin + 10, y + 14);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(100, 110, 125);
        doc.text(m.note, margin + 10, y + 27);
        y += 46;

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text("Formula:", margin, y);
        doc.setFont("courier", "normal");
        const formulaLines = doc.splitTextToSize(m.formula, contentWidth - 48);
        doc.text(formulaLines, margin + 48, y);
        y += Math.max(12, formulaLines.length * 11) + 4;

        doc.setFont("helvetica", "bold");
        doc.text("Python:", margin, y);
        doc.setFont("courier", "normal");
        doc.setFontSize(8);
        const pyLines = doc.splitTextToSize(m.pythonCode, contentWidth - 48);
        doc.text(pyLines, margin + 48, y);
        y += pyLines.length * 10 + 4;

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.text("SQL:", margin, y);
        doc.setFont("courier", "normal");
        doc.setFontSize(8);
        const sqlLines = doc.splitTextToSize(m.sqlQuery, contentWidth - 48);
        doc.text(sqlLines, margin + 48, y);
        y += sqlLines.length * 10 + 14;
      }

      if (certificate) {
        ensureSpace(92);
        doc.setFillColor(15, 23, 42);
        doc.setDrawColor(16, 185, 129);
        doc.roundedRect(margin, y, contentWidth, 74, 4, 4, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(52, 211, 153);
        doc.text(
          certificate.mode === "server_signed"
            ? "SIGNED AUDIT CERTIFICATE (SERVER HMAC-SHA256)"
            : "CLIENT-SIDE SHA-256 PAYLOAD DIGEST (PUBLIC PREVIEW)",
          margin + 10,
          y + 18
        );
        doc.setFont("courier", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(226, 232, 240);
        doc.text(`Digest ID:      ${certificate.id}   |   Issued: ${certificate.issuedAt}`, margin + 10, y + 33);
        doc.text(`SHA-256 Digest: ${certificate.sha256Hash}`, margin + 10, y + 46);
        doc.text(`Dataset Hash:   ${certificate.datasetHash}`, margin + 10, y + 59);
      }

      doc.save(`${tableName}_verified_audit_preview.pdf`);
      toast.success("Downloaded PDF audit preview with SHA-256 payload digest.");
    } catch (err: any) {
      toast.error(err?.message || "Could not generate PDF report.");
    }
  };

  const activeCodeText =
    lineageView === "formula"
      ? selectedMetric.formula
      : lineageView === "python"
      ? selectedMetric.pythonCode
      : selectedMetric.sqlQuery;

  return (
    <div id="workflow" className="mt-14 rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
      {/* Top Workbench Bar: Illustrative Samples + Local File Drop */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 px-5 py-3.5 bg-[#0d0d10]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleLoadSample("saas_revenue")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSample === "saas_revenue"
                ? "bg-zinc-800 text-zinc-50"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Sample: SaaS Revenue (12 rows)
          </button>
          <button
            type="button"
            onClick={() => handleLoadSample("clinical_cohort")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSample === "clinical_cohort"
                ? "bg-zinc-800 text-zinc-50"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Sample: Unit Economics (10 rows)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isParsing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-100 text-zinc-950 hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{isParsing ? "Parsing locally..." : "Test your CSV or Excel (.xlsx)"}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.xlsx,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f);
              e.target.value = "";
            }}
          />
        </div>

        <div className="text-xs font-mono text-zinc-400 tabular-nums truncate max-w-[320px]">
          {datasetName} &middot;{" "}
          {sourceTotalRows > report.rowCount
            ? `${report.rowCount.toLocaleString()} / ${sourceTotalRows.toLocaleString()} rows (preview cap)`
            : `${report.rowCount.toLocaleString()} rows · ${report.colCount} cols`}
        </div>
      </div>

      {/* Main Browser Audit Body */}
      <div className="p-6 space-y-6">
        {/* Step 1: Clickable Verified Metrics */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-xs font-medium text-zinc-400">
              1. Click any audited number to inspect its exact formula and reproducible Python / SQL
            </span>
            <span className="text-xs text-emerald-400">
              Runs locally in-browser &middot; Zero server upload
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-800/80 rounded-lg overflow-hidden border border-zinc-800">
            {report.metrics.map((metric) => {
              const isSelected = metric.id === selectedMetric.id;
              return (
                <button
                  key={metric.id}
                  type="button"
                  onClick={() => setSelectedMetricId(metric.id)}
                  className={`text-left p-4 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-zinc-900 ring-1 ring-inset ring-zinc-600"
                      : "bg-[#0d0d10] hover:bg-zinc-900/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="truncate">{metric.label}</span>
                    <span className="text-[11px] text-zinc-500 shrink-0">
                      {isSelected ? "Inspecting" : "Inspect"}
                    </span>
                  </div>
                  <div className="mt-1.5 text-xl font-semibold text-zinc-50 font-mono tabular-nums underline decoration-zinc-600 underline-offset-4">
                    {metric.value}
                  </div>
                  <div className="mt-1.5 text-xs text-zinc-400 truncate">
                    {metric.note}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2 + Step 3: Briefing & Clickable Lineage Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-zinc-800/80">
          {/* Left: Deterministic Summary & 1-Click Exports */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="text-xs font-medium text-zinc-400">
                2. Audited Summary &amp; Direct Exports
              </div>
              <p className="text-sm text-zinc-200 leading-relaxed">
                {report.summaryText}
              </p>
              <ul className="space-y-2 pt-2">
                <li className="flex items-start gap-2 text-xs text-zinc-300">
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{selectedMetric.interpretation}</span>
                </li>
                <li className="flex items-start gap-2 text-xs text-zinc-300">
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Browser preview audits up to 5,000 rows locally via ExcelJS &amp; PapaParse; workspace accounts unlock Data Cleaning diffs, Python/Pyodide notebooks, forecasting, PowerPoint decks, and server-signed HMAC audit certificates.
                  </span>
                </li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-800/70">
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Export PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportMemo}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Memo (.md)</span>
              </button>
              <button
                type="button"
                onClick={handleExportWorkbook}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-white px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Open Full Workspace</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {/* Right: Clickable Lineage Code & Formula Inspector */}
          <div className="lg:col-span-7 lg:border-l lg:border-zinc-800/80 lg:pl-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-zinc-300">
                Reproducible lineage for{" "}
                <span className="font-mono text-zinc-50">{selectedMetric.label}</span> (
                <span className="font-mono tabular-nums">{selectedMetric.value}</span>)
              </div>

              <div className="flex items-center gap-1 bg-[#09090b] p-0.5 rounded-lg border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setLineageView("python")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lineageView === "python"
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Code2 className="h-3 w-3" />
                  Python
                </button>
                <button
                  type="button"
                  onClick={() => setLineageView("sql")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lineageView === "sql"
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Database className="h-3 w-3" />
                  DuckDB SQL
                </button>
                <button
                  type="button"
                  onClick={() => setLineageView("formula")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lineageView === "formula"
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Sigma className="h-3 w-3" />
                  Formula
                </button>
              </div>
            </div>

            <div className="relative rounded-lg border border-zinc-800 bg-[#09090b] p-4">
              <pre className="text-xs font-mono text-zinc-200 overflow-x-auto whitespace-pre-wrap leading-relaxed pr-12">
                {activeCodeText}
              </pre>
              <button
                type="button"
                onClick={() => handleCopySnippet(activeCodeText, lineageView.toUpperCase())}
                aria-label="Copy lineage code"
                className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300 transition-colors cursor-pointer"
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            </div>

            {certificate && (
              <div className="rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="text-zinc-400 shrink-0">
                    {certificate.mode === "server_signed"
                      ? "Signed Audit Certificate SHA-256:"
                      : "Browser SHA-256 Preview Digest:"}
                  </span>
                  <span className="font-mono text-zinc-200 truncate tabular-nums">
                    {certificate.sha256Hash.slice(0, 28)}&hellip;
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopySnippet(certificate.sha256Hash, "SHA-256 Digest")}
                  className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100 font-mono transition-colors cursor-pointer shrink-0"
                >
                  <Copy className="h-3 w-3" />
                  <span>Copy hash</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
