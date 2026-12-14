import type { Notebook } from "@/stores/workspaceStore";

export const STARTER_TEMPLATES = [
  {
    id: "eda-template",
    name: "Exploratory Data Analysis",
    desc: "Dataset shape, missing-value audit, distribution plot, and SQL preview.",
    cells: [
      {
        id: "c-eda-1",
        type: "markdown" as const,
        code: "# Exploratory Data Analysis & Data Quality Audit\nGenerates statistical summaries, audits missing values, and profiles numeric distributions.",
      },
      {
        id: "c-eda-2",
        type: "python" as const,
        code: `# 1. Statistical Overview & Structure
import pandas as pd
import numpy as np

if len(df) > 0:
    print(f"Dataset shape: {df.shape[0]:,} rows x {df.shape[1]} columns")
    print("\\nMissing values per column:")
    print(df.isnull().sum()[df.isnull().sum() > 0] if df.isnull().sum().sum() > 0 else "None")
    df.describe().round(2)
else:
    print("Attach a dataset from the Schema panel to begin.")`,
      },
      {
        id: "c-eda-3",
        type: "python" as const,
        code: `# 2. Numeric Distribution Plot
import matplotlib.pyplot as plt

num_cols = df.select_dtypes(include="number").columns
if len(num_cols) > 0:
    col = num_cols[0]
    plt.figure(figsize=(10, 4))
    plt.plot(df[col].head(50).values, marker="o", color="#f59e0b", linewidth=2)
    plt.title(f"{col} (first 50 rows)", fontsize=12, fontweight="bold")
    plt.ylabel(col)
    plt.xlabel("Row Index")
    plt.grid(True, linestyle="--", alpha=0.35)
    plt.show()
else:
    print("No numeric columns available to plot.")`,
      },
      {
        id: "c-eda-4",
        type: "sql" as const,
        code: `SELECT *\nFROM dataset\nLIMIT 25;`,
      },
    ],
  },
  {
    id: "sql-to-python-template",
    name: "SQL to Python Pipeline",
    desc: "Aggregate in DuckDB SQL, then automatically pass sql_df into Python for modeling.",
    cells: [
      {
        id: "c-s2p-1",
        type: "markdown" as const,
        code: "# SQL to Python Pipeline\nRun the SQL cell first; its result table is automatically bound as `sql_df` inside Python.",
      },
      {
        id: "c-s2p-2",
        type: "sql" as const,
        code: `-- Inspect top 25 rows (output automatically binds to Python as sql_df)\nSELECT *\nFROM dataset\nLIMIT 25;`,
      },
      {
        id: "c-s2p-3",
        type: "python" as const,
        code: `# Analyze SQL output directly via sql_df
target = sql_df if len(sql_df) > 0 else df
print(f"Loaded {len(target):,} rows x {target.shape[1]} columns from SQL")
target.describe(include="all").T`,
      },
    ],
  },
  {
    id: "forecasting-template",
    name: "Trend & Rolling Growth Model",
    desc: "Rolling 3-period moving average, period-over-period growth %, and trajectory chart.",
    cells: [
      {
        id: "c-fc-1",
        type: "markdown" as const,
        code: "# Trend & Rolling Growth Model\nComputes 3-period moving averages and period-over-period growth rates from the active dataset.",
      },
      {
        id: "c-fc-2",
        type: "python" as const,
        code: `# Compute Rolling Growth Metrics
num_cols = df.select_dtypes(include="number").columns
if len(num_cols) > 0:
    metric_col = num_cols[0]
    trend_df = df[[metric_col]].copy().head(24)
    trend_df["MA_3"] = trend_df[metric_col].rolling(window=3).mean().round(2)
    trend_df["Growth_Pct"] = (trend_df[metric_col].pct_change() * 100).round(2)
    trend_df
else:
    print("No numeric column detected for trend analysis.")`,
      },
      {
        id: "c-fc-3",
        type: "python" as const,
        code: `# Plot Metric vs Moving Average
import matplotlib.pyplot as plt

num_cols = df.select_dtypes(include="number").columns
if len(num_cols) > 0:
    metric_col = num_cols[0]
    series = df[metric_col].head(24)
    plt.figure(figsize=(9, 4))
    plt.plot(series.values, marker="o", color="#f59e0b", linewidth=2, label=metric_col)
    plt.plot(series.rolling(3).mean().values, linestyle="--", color="#10b981", linewidth=2, label="3-Period MA")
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
    name: "Data Hygiene & Outlier Audit",
    desc: "Inspect missing values, exact duplicates, and IQR outliers across numeric columns.",
    cells: [
      {
        id: "c-cl-1",
        type: "markdown" as const,
        code: "# Data Hygiene & Outlier Audit\nFlags nulls, duplicate rows, and 1.5x IQR numeric outliers.",
      },
      {
        id: "c-cl-2",
        type: "python" as const,
        code: `# Nulls, Duplicates & IQR Outliers
import pandas as pd

audit_rows = []
for col in df.columns:
    s = df[col]
    outliers = 0
    if pd.api.types.is_numeric_dtype(s) and s.notna().sum() > 3:
        q1, q3 = s.quantile(0.25), s.quantile(0.75)
        iqr = q3 - q1
        outliers = int(((s < q1 - 1.5 * iqr) | (s > q3 + 1.5 * iqr)).sum())
    audit_rows.append({
        "column": col,
        "dtype": str(s.dtype),
        "nulls": int(s.isna().sum()),
        "unique": int(s.nunique(dropna=True)),
        "iqr_outliers": outliers,
    })

print(f"Exact duplicate rows: {int(df.duplicated().sum()):,}")
pd.DataFrame(audit_rows)`,
      },
    ],
  },
];

export const CODE_SNIPPETS = [
  { label: "Head (10)", code: "df.head(10)", type: "python" },
  { label: "Summary Stats", code: "df.describe().round(2)", type: "python" },
  { label: "Null Audit", code: "df.isnull().sum().to_frame('null_count')", type: "python" },
  { label: "Correlations", code: "df.select_dtypes(include='number').corr().round(3)", type: "python" },
  { label: "Use sql_df", code: "sql_df.head(20)", type: "python" },
  {
    label: "Histogram",
    code: "import matplotlib.pyplot as plt\nnum_cols = df.select_dtypes(include='number').columns\nif len(num_cols) > 0:\n    plt.figure(figsize=(8, 4))\n    df[num_cols[0]].hist(bins=20, color='#f59e0b', edgecolor='#18181b')\n    plt.title(f'Distribution: {num_cols[0]}')\n    plt.show()",
    type: "python",
  },
  { label: "Top 15", code: "SELECT *\nFROM dataset\nLIMIT 15;", type: "sql" },
  { label: "Row Count", code: "SELECT COUNT(*) AS total_rows\nFROM dataset;", type: "sql" },
  {
    label: "Group & Count",
    code: "-- Replace column_name with a column from the Schema Explorer\nSELECT *\nFROM dataset\nLIMIT 25;",
    type: "sql",
  },
  {
    label: "CTE Template",
    code: "WITH base AS (\n  SELECT *\n  FROM dataset\n)\nSELECT COUNT(*) AS row_count\nFROM base;",
    type: "sql",
  },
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
  const safeBaseName = activeNb.name.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "notebook";
  let content = "";
  let mimeType = "text/plain";
  let fileName = `${safeBaseName}.${format}`;

  if (format === "ipynb") {
    mimeType = "application/json";
    const ipynbJson = {
      cells: activeNb.cells.map((c) => ({
        cell_type: c.type === "markdown" ? "markdown" : "code",
        execution_count: c.type === "markdown" ? null : 1,
        metadata: { vivexa_cell_type: c.type },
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
          display_name: "Python 3 (Pyodide)",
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
      `# Exported from Vivexa Python & SQL Studio\n# Active Dataset: ${datasetName || "None"}\n\n` +
      activeNb.cells
        .map((c) => {
          if (c.type === "markdown") return `"""\n${c.code}\n"""`;
          if (c.type === "sql") return `# SQL QUERY:\n# """\n# ${c.code.replace(/\n/g, "\n# ")}\n# """`;
          return c.code;
        })
        .join("\n\n");
  } else if (format === "sql") {
    fileName = `${safeBaseName}.sql`;
    const sqlCells = activeNb.cells.filter((c) => c.type === "sql");
    content =
      `-- Exported from Vivexa Python & SQL Studio\n-- Active Dataset: ${datasetName || "None"}\n\n` +
      (sqlCells.length > 0
        ? sqlCells.map((c, idx) => `-- Query ${idx + 1}\n${c.code.trim()}`).join("\n\n")
        : "-- No SQL cells in this notebook.\n");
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
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(activeNb.name)}</title>` +
      `<style>body{font-family:system-ui,-apple-system,sans-serif;padding:32px;background:#09090b;color:#f4f4f5;max-width:960px;margin:0 auto;}pre{background:#111114;border:1px solid #27272a;padding:16px;border-radius:10px;overflow-x:auto;font-size:13px;}h3{font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#a1a1aa;margin-top:24px;}</style>` +
      `</head><body><h1>${escapeHtml(activeNb.name)}</h1>` +
      activeNb.cells.map((c) => `<h3>${escapeHtml(c.type)} cell</h3><pre>${escapeHtml(c.code)}</pre>`).join("") +
      `</body></html>`;
  }

  return { content, mimeType, fileName };
}
