import type { Notebook } from "@/stores/workspaceStore";

export const STARTER_TEMPLATES = [
  {
    id: "eda-template",
    name: "📊 Exploratory Data Analysis (EDA)",
    desc: "Complete dataset audit: summary statistics, missing values & correlation analysis.",
    cells: [
      {
        id: "c-eda-1",
        type: "markdown" as const,
        code: "# 📊 Exploratory Data Analysis & Data Quality Audit\n*Generates statistical summaries, checks missing values, and analyzes numeric distributions.*",
      },
      {
        id: "c-eda-2",
        type: "python" as const,
        code: `# 1. Statistical Overview & Structure
import pandas as pd
import numpy as np

if df is not None:
    print("=== DATASET SHAPE ===")
    print(f"Rows: {df.shape[0]}, Columns: {df.shape[1]}")
    print("\\n=== COLUMN TYPES & INFO ===")
    print(df.info())
    print("\\n=== STATISTICAL DESCRIPTIONS ===")
    print(df.describe())
else:
    print("No active dataset loaded in memory.")`,
      },
      {
        id: "c-eda-3",
        type: "python" as const,
        code: `# 2. Plotting Numeric Column Distribution
import matplotlib.pyplot as plt

if df is not None:
    num_cols = df.select_dtypes(include='number').columns
    if len(num_cols) > 0:
        col = num_cols[0]
        plt.figure(figsize=(10, 4))
        plt.title(f"Distribution of {col}", fontsize=12, fontweight='bold')
        plt.grid(True, linestyle='--', alpha=0.5)
        plt.plot(df[col].head(50).values, marker='o', color='#6366f1', linewidth=2)
        plt.ylabel(col)
        plt.xlabel("Row Index")
        plt.show()
    else:
        print("No numeric columns available to plot.")
else:
    print("Dataset unavailable.")`,
      },
      {
        id: "c-eda-4",
        type: "sql" as const,
        code: `SELECT *\nFROM dataset\nLIMIT 25;`,
      },
    ],
  },
  {
    id: "forecasting-template",
    name: "📈 Sales & Revenue Growth Forecasting",
    desc: "Rolling average calculation, period-over-period growth %, and trajectory charting.",
    cells: [
      {
        id: "c-fc-1",
        type: "markdown" as const,
        code: "# 📈 Revenue Trend & Moving Average Growth Model\n*Calculates 3-period moving averages and period-over-period growth percentages from your active dataset.*",
      },
      {
        id: "c-fc-2",
        type: "python" as const,
        code: `# Calculate Rolling Growth Metrics on Active Dataset
import pandas as pd

if df is not None:
    num_cols = df.select_dtypes(include='number').columns
    if len(num_cols) > 0:
        metric_col = num_cols[0]
        trend_df = df[[metric_col]].copy().head(24)
        trend_df["3P_Moving_Avg"] = trend_df[metric_col].rolling(window=3).mean()
        trend_df["Growth_%"] = trend_df[metric_col].pct_change() * 100
        print(trend_df)
    else:
        print("No numeric column detected for forecasting.")
else:
    print("Attach a dataset first to compute trend metrics.")`,
      },
      {
        id: "c-fc-3",
        type: "python" as const,
        code: `# Plot Metric Trajectory
import matplotlib.pyplot as plt

if df is not None:
    num_cols = df.select_dtypes(include='number').columns
    if len(num_cols) > 0:
        metric_col = num_cols[0]
        plt.figure(figsize=(9, 4))
        plt.plot(df[metric_col].head(24).values, marker='s', color='#10b981', linewidth=2.5, label=metric_col)
        plt.title(f"{metric_col} Trajectory", fontsize=12)
        plt.xlabel("Period Index")
        plt.ylabel(metric_col)
        plt.grid(True, alpha=0.3)
        plt.legend()
        plt.show()`,
      },
    ],
  },
  {
    id: "cleaning-template",
    name: "🔍 Data Cleaning & Outlier Detection",
    desc: "Detect missing values, inspect duplicates, and audit feature distributions.",
    cells: [
      {
        id: "c-cl-1",
        type: "markdown" as const,
        code: "# 🔍 Data Cleaning & Imputation Pipeline\n*Identifies null values, detects exact duplicates, and inspects numeric outliers.*",
      },
      {
        id: "c-cl-2",
        type: "python" as const,
        code: `# Data Hygiene Check
if df is not None:
    print("Null Count per Column:")
    print(df.isnull().sum())
    print("\\nDuplicate Rows:", df.duplicated().sum())
else:
    print("Dataset not loaded.")`,
      },
    ],
  },
];

export const CODE_SNIPPETS = [
  { label: "Head Preview", code: "df.head(10)", type: "python" },
  { label: "Dataset Info", code: "df.info()", type: "python" },
  { label: "Summary Stats", code: "df.describe()", type: "python" },
  { label: "Check Nulls", code: "df.isnull().sum()", type: "python" },
  { label: "Numeric Corr", code: "df.select_dtypes(include='number').corr()", type: "python" },
  {
    label: "Histogram Plot",
    code: "import matplotlib.pyplot as plt\nnum_cols = df.select_dtypes(include='number').columns\nif len(num_cols) > 0:\n    plt.figure(figsize=(8,4))\n    df[num_cols[0]].hist(bins=20)\n    plt.title(f'Histogram: {num_cols[0]}')\n    plt.show()",
    type: "python",
  },
  { label: "SQL Top 10", code: "SELECT * FROM dataset LIMIT 10;", type: "sql" },
  { label: "SQL Row Count", code: "SELECT COUNT(*) AS total_rows FROM dataset;", type: "sql" },
];

export function extractCodeFromMarkdown(text: string): string {
  if (!text) return "";
  if (text.includes("```python")) {
    return text.split("```python")[1].split("```")[0].trim();
  }
  if (text.includes("```sql")) {
    return text.split("```sql")[1].split("```")[0].trim();
  }
  if (text.includes("```")) {
    return text.split("```")[1].split("```")[0].trim();
  }
  return text;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildNotebookExportPayload(
  activeNb: Notebook,
  format: string,
  datasetName?: string
): { content: string; mimeType: string; fileName: string } {
  const safeBaseName = activeNb.name.replace(/\s+/g, "_");
  let content = "";
  let mimeType = "text/plain";
  let fileName = `${safeBaseName}.${format}`;

  if (format === "ipynb") {
    mimeType = "application/json";
    const ipynbJson = {
      cells: activeNb.cells.map((c) => ({
        cell_type: c.type === "markdown" ? "markdown" : "code",
        execution_count: c.type === "markdown" ? null : 1,
        metadata: {},
        outputs: c.output
          ? [
              {
                output_type: "stream",
                name: "stdout",
                text: [c.output.text || ""],
              },
            ]
          : [],
        source: c.code.split("\n").map((l) => l + "\n"),
      })),
      metadata: {
        kernelspec: {
          display_name: "Python 3",
          language: "python",
          name: "python3",
        },
      },
      nbformat: 4,
      nbformat_minor: 2,
    };
    content = JSON.stringify(ipynbJson, null, 2);
  } else if (format === "py") {
    fileName = `${safeBaseName}.py`;
    content =
      `# Exported from Vivexa Data Science IDE\n# Active Dataset: ${datasetName || "None"}\n\n` +
      activeNb.cells
        .map((c) => {
          if (c.type === "markdown") return `"""\n${c.code}\n"""`;
          if (c.type === "sql") return `# SQL QUERY:\n# """\n# ${c.code}\n# """`;
          return c.code;
        })
        .join("\n\n");
  } else if (format === "md") {
    fileName = `${safeBaseName}.md`;
    content =
      `# ${activeNb.name}\n\n` +
      activeNb.cells
        .map((c) => (c.type === "markdown" ? c.code : `\`\`\`${c.type}\n${c.code}\n\`\`\``))
        .join("\n\n");
  } else if (format === "html") {
    fileName = `${safeBaseName}.html`;
    content =
      `<!DOCTYPE html><html><head><title>${escapeHtml(activeNb.name)}</title>` +
      `<style>body{font-family:sans-serif;padding:30px;background:#0f172a;color:#f8fafc;}pre{background:#1e293b;padding:15px;border-radius:8px;overflow-x:auto;}</style>` +
      `</head><body><h1>${escapeHtml(activeNb.name)}</h1>` +
      activeNb.cells.map((c) => `<h3>[${c.type.toUpperCase()}] Cell</h3><pre>${escapeHtml(c.code)}</pre>`).join("") +
      `</body></html>`;
  }

  return { content, mimeType, fileName };
}
