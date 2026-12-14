// Schema-Aware Language Service for Python & SQL Studio CodeMirror 6 Cells
// Provides live dataset column/table autocomplete, kernel variable suggestions,
// hover docs, and string/comment-safe syntax diagnostics.

export interface LSPDiagnostic {
  from: number;
  to: number;
  severity: "error" | "warning" | "info";
  message: string;
  source: string;
  actions?: { name: string; apply: (view: any, from: number, to: number) => void }[];
}

export interface LSPHoverInfo {
  word: string;
  type: string;
  docstring: string;
  signature: string;
}

export interface LSPCompletionItem {
  label: string;
  type: "function" | "keyword" | "variable" | "table" | "column";
  detail?: string;
  documentation?: string;
  boost?: number;
}

export interface StudioSchemaContext {
  columns: { name: string; type: string }[];
  tableNames: string[];
  variables: { name: string; type: string; summary?: string }[];
}

const PYTHON_DOCS: Record<string, LSPHoverInfo> = {
  df: {
    word: "df",
    type: "(variable) pandas.DataFrame",
    signature: "df: pd.DataFrame",
    docstring: "Active workspace dataset preloaded into the Pyodide WASM kernel with numeric coercion applied.",
  },
  raw_df: {
    word: "raw_df",
    type: "(variable) pandas.DataFrame",
    signature: "raw_df: pd.DataFrame",
    docstring: "Unmodified copy of the attached dataset so you can reset transformations without restarting the kernel.",
  },
  sql_df: {
    word: "sql_df",
    type: "(variable) pandas.DataFrame",
    signature: "sql_df: pd.DataFrame",
    docstring: "DataFrame populated automatically from the most recent SQL cell result.",
  },
  groupby: {
    word: "groupby",
    type: "(method) pandas.DataFrame.groupby",
    signature: "df.groupby(by=None, as_index=True, sort=True)",
    docstring: "Group DataFrame rows by one or more keys and apply aggregations like .agg(), .sum(), or .mean().",
  },
  describe: {
    word: "describe",
    type: "(method) pandas.DataFrame.describe",
    signature: "df.describe(percentiles=None, include=None)",
    docstring: "Generate descriptive statistics (count, mean, std, min, quartiles, max).",
  },
  merge: {
    word: "merge",
    type: "(method) pandas.DataFrame.merge",
    signature: "df.merge(right, how='inner', on=None, left_on=None, right_on=None)",
    docstring: "Merge two DataFrames using a SQL-style join.",
  },
  corr: {
    word: "corr",
    type: "(method) pandas.DataFrame.corr",
    signature: "df.corr(method='pearson', numeric_only=True)",
    docstring: "Compute pairwise correlation of numeric columns.",
  },
  agg: {
    word: "agg",
    type: "(method) pandas.DataFrame.agg",
    signature: "df.agg(func, axis=0)",
    docstring: "Aggregate using one or more operations over the specified axis.",
  },
  pivot_table: {
    word: "pivot_table",
    type: "(method) pandas.DataFrame.pivot_table",
    signature: "df.pivot_table(values=None, index=None, columns=None, aggfunc='mean')",
    docstring: "Create a spreadsheet-style pivot table as a DataFrame.",
  },
};

const SQL_DOCS: Record<string, LSPHoverInfo> = {
  dataset: {
    word: "dataset",
    type: "(table) Active Dataset",
    signature: "FROM dataset",
    docstring: "Primary table alias for the currently attached dataset in DuckDB-WASM (also aliased as df and data).",
  },
  date_trunc: {
    word: "DATE_TRUNC",
    type: "(function) DuckDB DATE_TRUNC",
    signature: "DATE_TRUNC('part', timestamp)",
    docstring: "Truncates timestamp to specified precision ('day', 'week', 'month', 'quarter', 'year').",
  },
  percentile_cont: {
    word: "PERCENTILE_CONT",
    type: "(aggregate) DuckDB PERCENTILE_CONT",
    signature: "PERCENTILE_CONT(fraction) WITHIN GROUP (ORDER BY column)",
    docstring: "Calculates continuous percentile value for a column across a partition or aggregation group.",
  },
  coalesce: {
    word: "COALESCE",
    type: "(function) SQL COALESCE",
    signature: "COALESCE(expr1, expr2, ...)",
    docstring: "Returns the first non-null expression among its arguments.",
  },
  row_number: {
    word: "ROW_NUMBER",
    type: "(window) SQL ROW_NUMBER",
    signature: "ROW_NUMBER() OVER (PARTITION BY col ORDER BY metric DESC)",
    docstring: "Assigns a sequential integer rank to each row within a partition.",
  },
  round: {
    word: "ROUND",
    type: "(function) SQL ROUND",
    signature: "ROUND(value, decimals)",
    docstring: "Rounds a numeric expression to the specified number of decimal places.",
  },
};

/**
 * Strips single/double-quoted string contents and line comments while keeping character offsets intact
 * so bracket & keyword checks never fire false positives on comments or string literals.
 */
function maskStringsAndComments(code: string, language: "python" | "sql"): string {
  const chars = code.split("");
  const n = chars.length;
  let i = 0;
  while (i < n) {
    const ch = chars[i];
    const next = i + 1 < n ? chars[i + 1] : "";

    // Python line comments
    if (language === "python" && ch === "#") {
      while (i < n && chars[i] !== "\n") {
        chars[i] = " ";
        i++;
      }
      continue;
    }

    // SQL line comments --
    if (language === "sql" && ch === "-" && next === "-") {
      while (i < n && chars[i] !== "\n") {
        chars[i] = " ";
        i++;
      }
      continue;
    }

    // SQL block comments /* ... */
    if (language === "sql" && ch === "/" && next === "*") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < n && !(chars[i] === "*" && chars[i + 1] === "/")) {
        if (chars[i] !== "\n") chars[i] = " ";
        i++;
      }
      if (i + 1 < n) {
        chars[i] = " ";
        chars[i + 1] = " ";
        i += 2;
      }
      continue;
    }

    // Python triple-quoted strings
    if (
      language === "python" &&
      (ch === "'" || ch === '"') &&
      chars[i + 1] === ch &&
      chars[i + 2] === ch
    ) {
      const quote = ch;
      chars[i] = " ";
      chars[i + 1] = " ";
      chars[i + 2] = " ";
      i += 3;
      while (i < n && !(chars[i] === quote && chars[i + 1] === quote && chars[i + 2] === quote)) {
        if (chars[i] !== "\n") chars[i] = " ";
        i++;
      }
      if (i + 2 < n) {
        chars[i] = " ";
        chars[i + 1] = " ";
        chars[i + 2] = " ";
        i += 3;
      }
      continue;
    }

    // Single or double-quoted strings (SQL double quotes are identifiers, keep SQL single quotes masked)
    if (ch === "'" || (language === "python" && ch === '"')) {
      const quote = ch;
      chars[i] = " ";
      i++;
      while (i < n && chars[i] !== "\n") {
        if (chars[i] === "\\" && i + 1 < n) {
          chars[i] = " ";
          chars[i + 1] = " ";
          i += 2;
          continue;
        }
        const cur = chars[i];
        chars[i] = " ";
        i++;
        if (cur === quote) break;
      }
      continue;
    }

    i++;
  }
  return chars.join("");
}

class LSPClientService {
  private schemaContext: StudioSchemaContext = {
    columns: [],
    tableNames: ["dataset", "df", "data"],
    variables: [],
  };

  /**
   * Updates the active dataset schema and kernel variables so every CodeMirror cell
   * gets real-time autocomplete and hover tooltips for actual columns and variables.
   */
  public setSchemaContext(ctx: Partial<StudioSchemaContext>) {
    this.schemaContext = {
      columns: ctx.columns ?? this.schemaContext.columns,
      tableNames: ctx.tableNames ?? this.schemaContext.tableNames,
      variables: ctx.variables ?? this.schemaContext.variables,
    };
  }

  public getDiagnostics(code: string, language: "python" | "sql" | "markdown"): LSPDiagnostic[] {
    if (language === "markdown" || !code.trim()) return [];

    const diagnostics: LSPDiagnostic[] = [];
    const masked = maskStringsAndComments(code, language);

    if (language === "python") {
      const maskedLines = masked.split("\n");
      const rawLines = code.split("\n");
      let charOffset = 0;
      const stack: { char: string; index: number }[] = [];
      const matchingClose: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

      maskedLines.forEach((line, idx) => {
        const lineTrim = line.trim();

        // Check missing colon on single-line block headers (ignore multiline parenthesized headers)
        if (
          /^(if|elif|else|for|while|def|class|try|except|finally|with)\b/.test(lineTrim) &&
          !lineTrim.endsWith(":") &&
          !lineTrim.endsWith("\\") &&
          stack.length === 0
        ) {
          // Only flag if brackets on this line are balanced (not a multi-line def/if)
          const opens = (lineTrim.match(/[([{]/g) || []).length;
          const closes = (lineTrim.match(/[)\]}]/g) || []).length;
          if (opens === closes) {
            const rawLine = rawLines[idx] || line;
            const startInLine = Math.max(0, rawLine.search(/\S/));
            diagnostics.push({
              from: charOffset + startInLine,
              to: charOffset + rawLine.length,
              severity: "error",
              message: "SyntaxError: expected ':' at end of block statement",
              source: "Python Check",
            });
          }
        }

        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === "(" || ch === "[" || ch === "{") {
            stack.push({ char: ch, index: charOffset + i });
          } else if (ch === ")" || ch === "]" || ch === "}") {
            const last = stack.pop();
            if (!last) {
              diagnostics.push({
                from: charOffset + i,
                to: charOffset + i + 1,
                severity: "error",
                message: `SyntaxError: unmatched closing '${ch}'`,
                source: "Python Check",
              });
            } else if (matchingClose[last.char] !== ch) {
              diagnostics.push({
                from: charOffset + i,
                to: charOffset + i + 1,
                severity: "error",
                message: `SyntaxError: closing '${ch}' does not match opening '${last.char}'`,
                source: "Python Check",
              });
            }
          }
        }

        charOffset += (rawLines[idx]?.length ?? line.length) + 1;
      });

      if (stack.length > 0) {
        const unclosed = stack[stack.length - 1];
        diagnostics.push({
          from: unclosed.index,
          to: unclosed.index + 1,
          severity: "error",
          message: `SyntaxError: unclosed '${unclosed.char}'`,
          source: "Python Check",
        });
      }
    } else if (language === "sql") {
      const upperCode = masked.toUpperCase();

      // Detect read-only violations before running
      const writeMatch = upperCode.match(/\b(DROP|DELETE|TRUNCATE|INSERT|UPDATE|ALTER)\b/);
      if (writeMatch && writeMatch.index !== undefined) {
        diagnostics.push({
          from: writeMatch.index,
          to: writeMatch.index + writeMatch[0].length,
          severity: "warning",
          message: `Read-only SQL guard: ${writeMatch[0]} statements are blocked on server SQL fallback. Use SELECT or WITH queries.`,
          source: "SQL Guard",
        });
      }

      // Check WHERE after GROUP BY (when not inside a CTE/subquery)
      const whereIdx = upperCode.search(/\bWHERE\b/);
      const groupIdx = upperCode.search(/\bGROUP\s+BY\b/);
      if (whereIdx !== -1 && groupIdx !== -1 && whereIdx > groupIdx && !upperCode.includes("(")) {
        diagnostics.push({
          from: whereIdx,
          to: whereIdx + 5,
          severity: "error",
          message: "SQL SyntaxError: WHERE clause cannot appear after GROUP BY (use HAVING instead)",
          source: "DuckDB SQL",
        });
      }

      const typos = [
        { typo: "SELECK", fix: "SELECT" },
        { typo: "FORM", fix: "FROM" },
        { typo: "WERHE", fix: "WHERE" },
      ];
      typos.forEach(({ typo, fix }) => {
        const match = upperCode.match(new RegExp(`\\b${typo}\\b`));
        if (match && match.index !== undefined) {
          diagnostics.push({
            from: match.index,
            to: match.index + typo.length,
            severity: "error",
            message: `SQL SyntaxError: unknown keyword '${typo}'. Did you mean '${fix}'?`,
            source: "DuckDB SQL",
          });
        }
      });
    }

    return diagnostics;
  }

  public getHoverTooltip(code: string, pos: number, language: "python" | "sql"): LSPHoverInfo | null {
    const word = this.getWordAtPos(code, pos);
    if (!word) return null;

    const key = word.toLowerCase();

    if (language === "python" && PYTHON_DOCS[key]) {
      return PYTHON_DOCS[key];
    }
    if (language === "sql" && SQL_DOCS[key]) {
      return SQL_DOCS[key];
    }

    // Check active dataset columns
    const matchedCol = this.schemaContext.columns.find((c) => c.name.toLowerCase() === key);
    if (matchedCol) {
      return {
        word: matchedCol.name,
        type: `(column) ${matchedCol.type}`,
        signature: language === "sql" ? `"${matchedCol.name}" (${matchedCol.type})` : `df["${matchedCol.name}"]`,
        docstring: `Column in the active attached dataset (inferred type: ${matchedCol.type}).`,
      };
    }

    // Check active Python kernel variables
    if (language === "python") {
      const matchedVar = this.schemaContext.variables.find((v) => v.name.toLowerCase() === key);
      if (matchedVar) {
        return {
          word: matchedVar.name,
          type: `(variable) ${matchedVar.type}`,
          signature: `${matchedVar.name}: ${matchedVar.type}`,
          docstring: matchedVar.summary || `Active variable in Python WASM kernel.`,
        };
      }
    }

    return null;
  }

  public getCompletions(language: "python" | "sql"): LSPCompletionItem[] {
    const columnItems: LSPCompletionItem[] = this.schemaContext.columns.map((col) => ({
      label: language === "sql" ? col.name : `"${col.name}"`,
      type: "column",
      detail: `${col.type} column`,
      boost: 98,
    }));

    if (language === "python") {
      const varItems: LSPCompletionItem[] = this.schemaContext.variables.map((v) => ({
        label: v.name,
        type: "variable",
        detail: v.summary || v.type,
        boost: 96,
      }));

      const dfColHelpers: LSPCompletionItem[] = this.schemaContext.columns.slice(0, 25).map((col) => ({
        label: `df["${col.name}"]`,
        type: "column",
        detail: `Series (${col.type})`,
        boost: 94,
      }));

      return [
        ...varItems,
        ...dfColHelpers,
        ...columnItems,
        { label: "df", type: "variable", detail: "Active dataset DataFrame", boost: 95 },
        { label: "sql_df", type: "variable", detail: "Latest SQL query result DataFrame", boost: 93 },
        { label: "raw_df", type: "variable", detail: "Unmodified dataset copy", boost: 86 },
        { label: "df.head(10)", type: "function", detail: "Preview first 10 rows", boost: 88 },
        { label: "df.describe()", type: "function", detail: "Summary statistics", boost: 87 },
        { label: "df.groupby(", type: "function", detail: "Group & aggregate", boost: 86 },
        { label: "df.select_dtypes(include='number')", type: "function", detail: "Numeric columns only", boost: 84 },
        { label: "df.isnull().sum()", type: "function", detail: "Count missing values", boost: 83 },
        { label: "df.corr(numeric_only=True)", type: "function", detail: "Correlation matrix", boost: 82 },
        { label: "plt.figure(figsize=(10, 4))", type: "function", detail: "Create Matplotlib chart", boost: 80 },
        { label: "import pandas as pd", type: "keyword", detail: "Pandas", boost: 75 },
        { label: "import numpy as np", type: "keyword", detail: "NumPy", boost: 75 },
        { label: "import matplotlib.pyplot as plt", type: "keyword", detail: "Matplotlib", boost: 74 },
      ];
    }

    const tableItems: LSPCompletionItem[] = this.schemaContext.tableNames.map((t) => ({
      label: t,
      type: "table",
      detail: "Attached DuckDB table",
      boost: 99,
    }));

    return [
      ...tableItems,
      ...columnItems,
      { label: "SELECT", type: "keyword", detail: "Query columns", boost: 92 },
      { label: "FROM dataset", type: "keyword", detail: "Active table", boost: 91 },
      { label: "WHERE", type: "keyword", detail: "Filter rows", boost: 88 },
      { label: "GROUP BY", type: "keyword", detail: "Aggregate groups", boost: 88 },
      { label: "ORDER BY", type: "keyword", detail: "Sort results", boost: 87 },
      { label: "HAVING", type: "keyword", detail: "Filter aggregated groups", boost: 85 },
      { label: "LIMIT", type: "keyword", detail: "Cap returned rows", boost: 85 },
      { label: "WITH cte AS (\n  SELECT * FROM dataset\n)\nSELECT * FROM cte;", type: "keyword", detail: "Common Table Expression", boost: 84 },
      { label: "COUNT(*)", type: "function", detail: "Row count", boost: 84 },
      { label: "SUM(", type: "function", detail: "Sum numeric column", boost: 83 },
      { label: "AVG(", type: "function", detail: "Average numeric column", boost: 83 },
      { label: "ROUND(", type: "function", detail: "Round to N decimals", boost: 82 },
      { label: "COALESCE(", type: "function", detail: "Fallback for NULL", boost: 82 },
      { label: "DATE_TRUNC('month', )", type: "function", detail: "Truncate timestamp", boost: 81 },
      { label: "ROW_NUMBER() OVER (ORDER BY )", type: "function", detail: "Window ranking", boost: 80 },
      { label: "PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY )", type: "function", detail: "P95 percentile", boost: 79 },
    ];
  }

  private getWordAtPos(code: string, pos: number): string {
    let left = pos;
    let right = pos;
    while (left > 0 && /[a-zA-Z0-9_]/.test(code[left - 1])) left--;
    while (right < code.length && /[a-zA-Z0-9_]/.test(code[right])) right++;
    return code.slice(left, right);
  }
}

export const lspClient = new LSPClientService();
