import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Database,
  Play,
  Zap,
  Cpu,
  HardDrive,
  Download,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Table as TableIcon,
  Search,
  Code2,
  Sparkles,
  BarChart3,
  Sliders,
  UploadCloud,
  Trash2,
  ShieldCheck,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  duckdbEngine,
  DuckDBQueryResult,
  DuckDBTableInfo,
  DuckDBTableQuality,
  quoteIdent,
  sanitizeIdentifier,
} from "@/lib/duckdbEngine";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

interface PrebuiltQuery {
  id: string;
  name: string;
  category: "Aggregations" | "Window Functions" | "Anomaly Detection" | "Data Quality";
  sql: string;
  description: string;
}

const CHART_PALETTE = [
  "#f59e0b",
  "#6366f1",
  "#10b981",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#3b82f6",
];

function isNumericColType(type: string): boolean {
  const t = String(type || "").toUpperCase();
  return (
    t.includes("INT") ||
    t.includes("DOUBLE") ||
    t.includes("FLOAT") ||
    t.includes("DECIMAL") ||
    t.includes("NUMERIC") ||
    t.includes("REAL") ||
    t.includes("HUGEINT")
  );
}

function buildTemplatesForTable(table: DuckDBTableInfo | null): PrebuiltQuery[] {
  if (!table || table.columns.length === 0) return [];

  const qTable = quoteIdent(table.name);
  const numericCols = table.columns.filter((c) => isNumericColType(c.type));
  const nonNumericCols = table.columns.filter((c) => !isNumericColType(c.type));

  const dimCol = nonNumericCols[0] || table.columns[0];
  const secondDimCol = nonNumericCols.find((c) => c.name !== dimCol.name) || null;
  const numCol = numericCols[0] || null;
  const labelCol =
    table.columns.find((c) => /(^id$|_id$|name|title|user|client|customer|key)/i.test(c.name)) ||
    dimCol;

  const qDim = quoteIdent(dimCol.name);
  const qLabel = quoteIdent(labelCol.name);

  if (numCol) {
    const qNum = quoteIdent(numCol.name);
    const secondGroupSql = secondDimCol
      ? `SELECT
  COALESCE(CAST(${qDim} AS VARCHAR), 'ALL') AS ${quoteIdent(dimCol.name)},
  COALESCE(CAST(${quoteIdent(secondDimCol.name)} AS VARCHAR), 'ALL') AS ${quoteIdent(secondDimCol.name)},
  COUNT(*) AS total_records,
  ROUND(SUM(CAST(${qNum} AS DOUBLE)), 2) AS total_${sanitizeIdentifier(numCol.name)},
  ROUND(AVG(CAST(${qNum} AS DOUBLE)), 2) AS avg_${sanitizeIdentifier(numCol.name)}
FROM ${qTable}
GROUP BY ROLLUP(${qDim}, ${quoteIdent(secondDimCol.name)})
ORDER BY 1, 2
LIMIT 100;`
      : `SELECT
  COUNT(*) AS total_rows,
  COUNT(${qNum}) AS non_null_count,
  ROUND(MIN(CAST(${qNum} AS DOUBLE)), 2) AS min_val,
  ROUND(QUANTILE_CONT(CAST(${qNum} AS DOUBLE), 0.25), 2) AS q1_p25,
  ROUND(MEDIAN(CAST(${qNum} AS DOUBLE)), 2) AS median_p50,
  ROUND(QUANTILE_CONT(CAST(${qNum} AS DOUBLE), 0.75), 2) AS q3_p75,
  ROUND(MAX(CAST(${qNum} AS DOUBLE)), 2) AS max_val,
  ROUND(STDDEV_SAMP(CAST(${qNum} AS DOUBLE)), 2) AS stddev_samp
FROM ${qTable};`;

    return [
      {
        id: "pq-share",
        name: `${numCol.name} by ${dimCol.name} (% Share)`,
        category: "Window Functions",
        description: `Aggregates ${numCol.name} across ${dimCol.name} with windowed share of total.`,
        sql: `SELECT
  ${qDim},
  COUNT(*) AS row_count,
  ROUND(SUM(CAST(${qNum} AS DOUBLE)), 2) AS total_${sanitizeIdentifier(numCol.name)},
  ROUND(AVG(CAST(${qNum} AS DOUBLE)), 2) AS avg_${sanitizeIdentifier(numCol.name)},
  ROUND(SUM(CAST(${qNum} AS DOUBLE)) * 100.0 / NULLIF(SUM(SUM(CAST(${qNum} AS DOUBLE))) OVER(), 0), 2) AS share_pct
FROM ${qTable}
GROUP BY ${qDim}
ORDER BY total_${sanitizeIdentifier(numCol.name)} DESC NULLS LAST
LIMIT 50;`,
      },
      {
        id: "pq-anomaly",
        name: `Z-Score & Robust MAD Anomalies`,
        category: "Anomaly Detection",
        description: `Flags outliers on ${numCol.name} using both Parametric Z and Robust MAD Modified Z-scores.`,
        sql: `WITH base AS (
  SELECT
    ${qLabel !== qDim ? `${qLabel}, ` : ""}${qDim},
    CAST(${qNum} AS DOUBLE) AS val
  FROM ${qTable}
  WHERE ${qNum} IS NOT NULL
),
stats AS (
  SELECT
    AVG(val) AS mean_val,
    STDDEV_SAMP(val) AS std_val,
    MEDIAN(val) AS med_val
  FROM base
),
mad_calc AS (
  SELECT MEDIAN(ABS(b.val - s.med_val)) AS mad_val
  FROM base b, stats s
),
scored AS (
  SELECT
    b.*,
    ROUND((b.val - s.mean_val) / NULLIF(s.std_val, 0), 2) AS z_score,
    ROUND(0.6745 * (b.val - s.med_val) / NULLIF(m.mad_val, 0), 2) AS modified_z
  FROM base b, stats s, mad_calc m
)
SELECT
  *,
  CASE
    WHEN GREATEST(ABS(COALESCE(z_score, 0)), ABS(COALESCE(modified_z, 0))) >= 3.5 THEN 'EXTREME_OUTLIER'
    WHEN GREATEST(ABS(COALESCE(z_score, 0)), ABS(COALESCE(modified_z, 0))) >= 3.0 THEN 'HIGH_OUTLIER'
    WHEN GREATEST(ABS(COALESCE(z_score, 0)), ABS(COALESCE(modified_z, 0))) >= 2.0 THEN 'MODERATE_VARIANCE'
    ELSE 'NORMAL'
  END AS anomaly_flag
FROM scored
WHERE ABS(COALESCE(z_score, 0)) >= 2.0 OR ABS(COALESCE(modified_z, 0)) >= 2.0
ORDER BY GREATEST(ABS(COALESCE(z_score, 0)), ABS(COALESCE(modified_z, 0))) DESC
LIMIT 50;`,
      },
      {
        id: "pq-decile",
        name: `Decile Rank & Cumulative Dist`,
        category: "Aggregations",
        description: `Ranks ${numCol.name} into deciles with cumulative distribution using vectorized windows.`,
        sql: `SELECT
  ${qLabel !== qDim ? `${qLabel}, ` : ""}${qDim},
  ${qNum},
  NTILE(10) OVER (ORDER BY CAST(${qNum} AS DOUBLE) DESC NULLS LAST) AS decile_rank,
  ROUND(CUME_DIST() OVER (ORDER BY CAST(${qNum} AS DOUBLE) NULLS FIRST), 4) AS cume_dist
FROM ${qTable}
LIMIT 50;`,
      },
      {
        id: "pq-rollup",
        name: secondDimCol ? `ROLLUP (${dimCol.name} × ${secondDimCol.name})` : `${numCol.name} Quartile Profile`,
        category: secondDimCol ? "Aggregations" : "Data Quality",
        description: secondDimCol
          ? `Generates multi-level subtotals and grand totals in a single vectorized pass.`
          : `Computes exact quartiles, min/max, and sample standard deviation for ${numCol.name}.`,
        sql: secondGroupSql,
      },
    ];
  }

  // Fallback templates for tables with no numeric columns
  return [
    {
      id: "pq-freq",
      name: `${dimCol.name} Distribution`,
      category: "Aggregations",
      description: `Counts frequency and percentage share across distinct values of ${dimCol.name}.`,
      sql: `SELECT
  ${qDim},
  COUNT(*) AS record_count,
  ROUND(COUNT(*) * 100.0 / NULLIF(SUM(COUNT(*)) OVER(), 0), 2) AS share_pct
FROM ${qTable}
GROUP BY ${qDim}
ORDER BY record_count DESC
LIMIT 50;`,
    },
    {
      id: "pq-dup",
      name: "Exact Duplicate Row Check",
      category: "Data Quality",
      description: "Finds rows that appear more than once across every column in the table.",
      sql: `SELECT
  COUNT(*) AS total_rows,
  (SELECT COUNT(*) FROM (SELECT DISTINCT * FROM ${qTable})) AS distinct_rows,
  COUNT(*) - (SELECT COUNT(*) FROM (SELECT DISTINCT * FROM ${qTable})) AS duplicate_rows
FROM ${qTable};`,
    },
    {
      id: "pq-describe",
      name: "Schema & Type Inspection",
      category: "Data Quality",
      description: "Displays inferred DuckDB column names, types, and nullability.",
      sql: `DESCRIBE ${qTable};`,
    },
  ];
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function scoreColorClass(score: number): string {
  if (score >= 85) return "text-emerald-400";
  if (score >= 70) return "text-amber-400";
  return "text-rose-400";
}

function buildDemoRows() {
  const segments = ["Enterprise", "Mid-Market", "SMB", "Strategic", "Government"];
  const regions = ["US-East", "US-West", "EU-Central", "APAC-South", "LATAM"];
  return Array.from({ length: 2500 }, (_, i) => {
    const seg = segments[i % segments.length];
    const reg = regions[(i * 3) % regions.length];
    const baseRev =
      seg === "Enterprise" ? 12000 : seg === "Strategic" ? 24000 : seg === "Mid-Market" ? 4500 : 850;
    const variance = Math.sin(i) * (baseRev * 0.45) + (i % 37 === 0 ? baseRev * 2.8 : 0);
    return {
      id: `TXN-${10000 + i}`,
      user_name: `Client_${100 + (i % 250)}`,
      segment: seg,
      region: reg,
      revenue: Math.max(120, Math.round((baseRev + variance) * 100) / 100),
      orders_count: (i % 14) + 1,
      quality_score: Math.min(100, Math.max(65, Math.round(88 + Math.cos(i) * 10))),
      created_at: new Date(Date.now() - i * 3600 * 1000 * 2).toISOString().split("T")[0],
    };
  });
}

export function EmbeddedDuckDBWorkbench({
  onClose,
  initialSql,
  initialQuery,
  datasetSource,
  datasetName,
}: {
  onClose?: () => void;
  initialSql?: string;
  initialQuery?: string;
  datasetSource?: { name?: string; rows?: Record<string, any>[] };
  datasetName?: string;
}) {
  const [isEngineReady, setIsEngineReady] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [sqlQuery, setSqlQuery] = useState<string>(initialSql || initialQuery || "");
  const [activeTables, setActiveTables] = useState<DuckDBTableInfo[]>([]);
  const [selectedTableName, setSelectedTableName] = useState<string>("");
  const [queryResult, setQueryResult] = useState<DuckDBQueryResult | null>(null);
  const [queryPlan, setQueryPlan] = useState<string | null>(null);
  const [isRunningQuery, setIsRunningQuery] = useState(false);
  const [selectedTab, setSelectedTab] = useState<"results" | "chart" | "pivot" | "plan">("results");
  const [searchFilter, setSearchFilter] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Real SQL-computed Table Quality Metrics
  const [tableQuality, setTableQuality] = useState<DuckDBTableQuality | null>(null);
  const [isComputingQuality, setIsComputingQuality] = useState(false);

  // Pivot Builder State (dynamic from active table schema)
  const [pivotGroupBy, setPivotGroupBy] = useState<string>("");
  const [pivotMetric, setPivotMetric] = useState<string>("");
  const [pivotAgg, setPivotAgg] = useState<string>("SUM");

  // Chart State
  const [chartType, setChartType] = useState<"bar" | "line" | "area" | "pie">("bar");
  const [chartLabelCol, setChartLabelCol] = useState<string>("");
  const [chartMetricCol, setChartMetricCol] = useState<string>("");

  const activeTable = useMemo(
    () => activeTables.find((t) => t.name === selectedTableName) || null,
    [activeTables, selectedTableName]
  );

  const templates = useMemo(() => buildTemplatesForTable(activeTable), [activeTable]);

  const activeNumericCols = useMemo(
    () => (activeTable ? activeTable.columns.filter((c) => isNumericColType(c.type)) : []),
    [activeTable]
  );

  const runQuery = useCallback(async (queryToRun?: string) => {
    const q = (queryToRun ?? sqlQuery).trim();
    if (!q) return;

    try {
      setIsRunningQuery(true);
      const res = await duckdbEngine.query(q);
      setQueryResult(res);

      try {
        const plan = await duckdbEngine.explain(q);
        setQueryPlan(plan);
      } catch {
        setQueryPlan(null);
      }
    } catch (err: any) {
      toast.error(`Query Error: ${err?.message || "SQL execution failed"}`);
    } finally {
      setIsRunningQuery(false);
    }
  }, [sqlQuery]);

  const refreshTableQuality = useCallback(async (tableName: string) => {
    if (!tableName) {
      setTableQuality(null);
      return;
    }
    try {
      setIsComputingQuality(true);
      const q = await duckdbEngine.computeTableQuality(tableName);
      setTableQuality(q);
    } catch {
      setTableQuality(null);
    } finally {
      setIsComputingQuality(false);
    }
  }, []);

  // Initialize DuckDB WASM Engine & register datasetSource or demo table
  useEffect(() => {
    let mounted = true;
    const initEngine = async () => {
      try {
        setIsInitializing(true);
        setInitError(null);

        const ready = await duckdbEngine.init();
        if (!mounted) return;
        setIsEngineReady(ready);

        if (!ready) {
          const status = duckdbEngine.getStatus();
          setInitError(
            status.lastInitError || "DuckDB-WASM could not initialize in this browser context."
          );
          setActiveTables(duckdbEngine.getRegisteredTables());
          return;
        }

        let targetTableName = "";

        if (datasetSource && Array.isArray(datasetSource.rows) && datasetSource.rows.length > 0) {
          const cleanName = sanitizeIdentifier(datasetSource.name || datasetName || "workspace_dataset");
          await duckdbEngine.registerTableFromJson(cleanName, datasetSource.rows, {
            sourceType: "InMemory",
            skipOpfsPersist: true,
          });
          targetTableName = cleanName;
        }

        let currentTables = duckdbEngine.getRegisteredTables();
        if (currentTables.length === 0) {
          await duckdbEngine.registerTableFromJson("client_analytics_demo", buildDemoRows(), {
            sourceType: "InMemory",
            skipOpfsPersist: true,
            isDemo: true,
          });
          currentTables = duckdbEngine.getRegisteredTables();
        }

        if (!mounted) return;
        setActiveTables(currentTables);

        const chosenName = targetTableName || currentTables[0]?.name || "";
        setSelectedTableName(chosenName);

        const chosenTable = currentTables.find((t) => t.name === chosenName) || null;
        const explicitSql = (initialSql || initialQuery || "").trim();
        const defaultSql =
          buildTemplatesForTable(chosenTable)[0]?.sql ||
          (chosenTable ? `SELECT * FROM ${quoteIdent(chosenTable.name)} LIMIT 50;` : "");
        const startupSql = explicitSql || defaultSql;

        if (startupSql) {
          setSqlQuery(startupSql);
          await runQuery(startupSql);
        }
      } catch (err: any) {
        if (mounted) {
          setIsEngineReady(false);
          setInitError(err?.message || "DuckDB-WASM initialization failed.");
        }
      } finally {
        if (mounted) setIsInitializing(false);
      }
    };

    initEngine();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetSource?.name, datasetSource?.rows, retryCount]);

  // Compute SQL-verified quality score whenever active table changes
  useEffect(() => {
    if (isEngineReady && selectedTableName) {
      refreshTableQuality(selectedTableName);
    } else {
      setTableQuality(null);
    }
  }, [isEngineReady, selectedTableName, refreshTableQuality]);

  // Keep Pivot Builder selectors synced to the active table's real columns
  useEffect(() => {
    if (!activeTable || activeTable.columns.length === 0) {
      setPivotGroupBy("");
      setPivotMetric("");
      return;
    }
    const cols = activeTable.columns;
    const nonNum = cols.filter((c) => !isNumericColType(c.type));
    const num = cols.filter((c) => isNumericColType(c.type));

    setPivotGroupBy((prev) =>
      cols.some((c) => c.name === prev) ? prev : nonNum[0]?.name || cols[0].name
    );
    setPivotMetric((prev) =>
      num.some((c) => c.name === prev) ? prev : num[0]?.name || ""
    );
    if (num.length === 0) {
      setPivotAgg("COUNT");
    }
  }, [activeTable]);

  // Keep Chart column selectors synced to query result columns
  const resultNumericCols = useMemo(() => {
    if (!queryResult || queryResult.rows.length === 0) return [];
    return queryResult.columns.filter((c) =>
      queryResult.rows.some((r) => typeof r[c] === "number" && Number.isFinite(r[c]))
    );
  }, [queryResult]);

  useEffect(() => {
    if (!queryResult || queryResult.columns.length === 0) {
      setChartLabelCol("");
      setChartMetricCol("");
      return;
    }
    setChartLabelCol((prev) =>
      queryResult.columns.includes(prev) ? prev : queryResult.columns[0]
    );
    setChartMetricCol((prev) =>
      resultNumericCols.includes(prev) ? prev : resultNumericCols[0] || ""
    );
  }, [queryResult, resultNumericCols]);

  const processFileIngestion = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const tableName = sanitizeIdentifier(file.name);

    try {
      toast.loading(`Ingesting ${file.name} into in-browser DuckDB-Wasm...`, {
        id: "duckdb-upload",
      });

      let tableInfo: DuckDBTableInfo;

      if (ext === "parquet") {
        const buffer = new Uint8Array(await file.arrayBuffer());
        tableInfo = await duckdbEngine.registerTableFromParquet(tableName, buffer);
      } else if (ext === "csv" || ext === "tsv") {
        const text = await file.text();
        tableInfo = await duckdbEngine.registerTableFromCsv(tableName, text);
      } else if (ext === "json") {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const rows = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.rows)
            ? parsed.rows
            : [];
        if (rows.length === 0) {
          throw new Error("No JSON row array found in uploaded file.");
        }
        tableInfo = await duckdbEngine.registerTableFromJson(tableName, rows, {
          sourceType: "JSON",
        });
      } else if (ext === "jsonl" || ext === "ndjson") {
        const text = await file.text();
        const rows = text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => JSON.parse(line));
        if (rows.length === 0) {
          throw new Error("No records found in NDJSON/JSONL file.");
        }
        tableInfo = await duckdbEngine.registerTableFromJson(tableName, rows, {
          sourceType: "JSON",
        });
      } else {
        throw new Error(`Unsupported file format '.${ext}'. Use CSV, TSV, JSON, JSONL, or Parquet.`);
      }

      setIsEngineReady(true);
      setInitError(null);
      const tables = duckdbEngine.getRegisteredTables();
      setActiveTables(tables);
      setSelectedTableName(tableInfo.name);

      const newQuery = `SELECT * FROM ${quoteIdent(tableInfo.name)} LIMIT 50;`;
      setSqlQuery(newQuery);
      await runQuery(newQuery);
      await refreshTableQuality(tableInfo.name);

      toast.success(
        `Ingested ${tableInfo.rowCount.toLocaleString()} rows × ${tableInfo.columnCount} cols into '${tableInfo.name}' (${tableInfo.sourceType}).`,
        { id: "duckdb-upload" }
      );
    } catch (err: any) {
      toast.error(`Ingestion failed: ${err?.message || "Unknown error"}`, {
        id: "duckdb-upload",
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await processFileIngestion(file);
  };

  const handleDropTable = async (tableName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await duckdbEngine.dropTable(tableName);
      const remaining = duckdbEngine.getRegisteredTables();
      setActiveTables(remaining);
      if (selectedTableName === tableName) {
        const next = remaining[0]?.name || "";
        setSelectedTableName(next);
        if (next) {
          const q = `SELECT * FROM ${quoteIdent(next)} LIMIT 50;`;
          setSqlQuery(q);
          await runQuery(q);
        } else {
          setQueryResult(null);
          setQueryPlan(null);
          setTableQuality(null);
        }
      }
      toast.success(`Dropped table '${tableName}'.`);
    } catch (err: any) {
      toast.error(`Failed to drop '${tableName}': ${err?.message || "Unknown error"}`);
    }
  };

  const handleApplyPivot = () => {
    if (!activeTable || !pivotGroupBy) {
      toast.error("Select an active table and Group By column.");
      return;
    }

    const qTable = quoteIdent(activeTable.name);
    const qGroup = quoteIdent(pivotGroupBy);
    const agg = pivotAgg || "COUNT";

    let generated = "";
    if (agg === "COUNT") {
      generated = `SELECT
  ${qGroup},
  COUNT(*) AS record_count,
  ROUND(COUNT(*) * 100.0 / NULLIF(SUM(COUNT(*)) OVER(), 0), 2) AS share_pct
FROM ${qTable}
GROUP BY ${qGroup}
ORDER BY record_count DESC
LIMIT 100;`;
    } else {
      if (!pivotMetric) {
        toast.error("Select a numeric target metric column for this aggregation.");
        return;
      }
      const qMetric = quoteIdent(pivotMetric);
      const alias = `${agg.toLowerCase()}_${sanitizeIdentifier(pivotMetric)}`;
      generated = `SELECT
  ${qGroup},
  COUNT(*) AS record_count,
  ROUND(${agg}(CAST(${qMetric} AS DOUBLE)), 2) AS ${quoteIdent(alias)}
FROM ${qTable}
GROUP BY ${qGroup}
ORDER BY 3 DESC NULLS LAST
LIMIT 100;`;
    }

    setSqlQuery(generated);
    runQuery(generated);
    setSelectedTab("results");
  };

  const handleExportCSV = () => {
    if (!queryResult || queryResult.rows.length === 0) return;
    const headers = queryResult.columns.map(escapeCsvCell).join(",");
    const csvContent = [
      headers,
      ...queryResult.rows.map((row) =>
        queryResult.columns.map((c) => escapeCsvCell(row[c])).join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `duckdb_wasm_export_${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Query results exported to CSV");
  };

  const filteredRows = useMemo(() => {
    if (!queryResult || !queryResult.rows) return [];
    if (!searchFilter.trim()) return queryResult.rows;
    const s = searchFilter.toLowerCase();
    return queryResult.rows.filter((r) =>
      Object.values(r).some((v) => String(v ?? "").toLowerCase().includes(s))
    );
  }, [queryResult, searchFilter]);

  const chartData = useMemo(() => {
    if (!queryResult || queryResult.rows.length === 0 || !chartMetricCol) return [];
    const labelKey = chartLabelCol || queryResult.columns[0];
    return queryResult.rows
      .slice(0, 25)
      .map((r, i) => {
        const rawNum = r[chartMetricCol];
        const parsed = typeof rawNum === "number" ? rawNum : Number(rawNum);
        return {
          name: String(r[labelKey] ?? `Row ${i + 1}`),
          value: Number.isFinite(parsed) ? parsed : null,
        };
      })
      .filter((d): d is { name: string; value: number } => d.value !== null);
  }, [queryResult, chartLabelCol, chartMetricCol]);

  return (
    <Card className="bg-[#111114] border-zinc-800 shadow-2xl rounded-2xl overflow-hidden flex flex-col h-full">
      {/* Top Banner / Engine Status Bar */}
      <div className="p-4 border-b border-zinc-800 bg-[#09090b]/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Zap className={`h-5 w-5 ${isInitializing ? "animate-pulse" : ""}`} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-zinc-50 tracking-tight">
                Embedded In-Browser DuckDB-Wasm Engine
              </h2>
              {isInitializing ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  <RefreshCw className="h-3 w-3 animate-spin" /> Initializing WASM...
                </span>
              ) : isEngineReady ? (
                <>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <CheckCircle2 className="h-3 w-3" /> Zero Cloud Egress
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700">
                    <Cpu className="h-3 w-3" /> SIMD Vectorized
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/30">
                  <AlertCircle className="h-3 w-3" /> WASM Unavailable
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {datasetName
                ? `Active context: ${datasetName} — local ANSI SQL executed inside WebAssembly`
                : "Zero-egress ANSI SQL aggregations executed locally in WebAssembly memory buffers"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept=".csv,.tsv,.json,.jsonl,.ndjson,.parquet"
            className="hidden"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isInitializing}
            className="border-amber-500/30 bg-amber-950/20 hover:bg-amber-900/40 text-xs text-amber-300 font-semibold"
          >
            <HardDrive className="h-3.5 w-3.5 mr-1.5 text-amber-400" /> Ingest CSV / JSON / Parquet
          </Button>

          {onClose && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="text-zinc-400 hover:text-zinc-50"
            >
              Close
            </Button>
          )}
        </div>
      </div>

      {/* Honest Init Error Banner */}
      {!isInitializing && !isEngineReady && initError && (
        <div className="px-4 py-3 bg-rose-950/30 border-b border-rose-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-rose-300">DuckDB-WASM failed to start: </span>
              <span className="text-rose-200/90">{initError}</span>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRetryCount((c) => c + 1)}
            className="border-rose-500/40 text-rose-200 hover:bg-rose-900/40 text-xs h-7"
          >
            <RefreshCw className="h-3 w-3 mr-1" /> Retry Engine
          </Button>
        </div>
      )}

      {/* SQL-Verified Table Quality Score Strip */}
      {isEngineReady && activeTable && (
        <div className="px-4 py-2.5 border-b border-zinc-800 bg-[#09090b]/50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2 pr-3 border-r border-zinc-800">
              <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                  SQL Quality Score
                </div>
                {tableQuality ? (
                  <div className="flex items-baseline gap-1.5 font-mono">
                    <span className={`text-sm font-bold ${scoreColorClass(tableQuality.qualityScore)}`}>
                      {tableQuality.qualityScore}/100
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      Conf. {tableQuality.confidenceScore}%
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-mono text-zinc-500">
                    {isComputingQuality ? "Scanning..." : "—"}
                  </span>
                )}
              </div>
            </div>

            {tableQuality && (
              <>
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Completeness</div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {tableQuality.completenessScore.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Uniqueness</div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {tableQuality.uniquenessScore.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Null Cells</div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {tableQuality.nullCells.toLocaleString()}{" "}
                    <span className="text-[10px] text-zinc-400">({tableQuality.nullPct}%)</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Duplicates</div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {tableQuality.duplicateRows.toLocaleString()}{" "}
                    <span className="text-[10px] text-zinc-400">({tableQuality.duplicatePct}%)</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Outliers (IQR)</div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {tableQuality.numericCols.length > 0 && tableQuality.totalRows >= 8 ? (
                      <>
                        {tableQuality.outlierCount.toLocaleString()}{" "}
                        <span className="text-[10px] text-zinc-400">({tableQuality.outlierPct}%)</span>
                      </>
                    ) : (
                      <span className="text-zinc-500">N/A</span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => refreshTableQuality(activeTable.name)}
            disabled={isComputingQuality}
            className="h-7 px-2 text-[11px] text-zinc-400 hover:text-zinc-100"
          >
            <RefreshCw className={`h-3 w-3 mr-1 ${isComputingQuality ? "animate-spin" : ""}`} />
            Verify
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Tables & Dynamic SQL Templates */}
        <div className="lg:col-span-3 border-r border-zinc-800 bg-[#09090b]/40 p-4 flex flex-col gap-4 overflow-y-auto max-h-[680px]">
          <div>
            <div className="flex items-center justify-between text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
              <span className="flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-amber-400" /> Tables ({activeTables.length})
              </span>
              <span
                className={`text-[10px] font-mono ${
                  isInitializing
                    ? "text-amber-400"
                    : isEngineReady
                      ? "text-emerald-400"
                      : "text-rose-400"
                }`}
              >
                {isInitializing ? "Loading..." : isEngineReady ? "Ready" : "Offline"}
              </span>
            </div>

            {activeTables.length === 0 ? (
              <div className="p-3 rounded-xl border border-zinc-800 bg-[#111114] text-[11px] text-zinc-500">
                No tables registered yet. Ingest a CSV, JSON, or Parquet file to begin.
              </div>
            ) : (
              <div className="space-y-1.5">
                {activeTables.map((tbl) => (
                  <div
                    key={tbl.name}
                    onClick={() => {
                      setSelectedTableName(tbl.name);
                      const q = `SELECT * FROM ${quoteIdent(tbl.name)} LIMIT 50;`;
                      setSqlQuery(q);
                      runQuery(q);
                    }}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer group ${
                      selectedTableName === tbl.name
                        ? "bg-amber-500/10 border-amber-500/40 text-amber-300"
                        : "bg-[#111114] border-zinc-800 hover:border-zinc-700 text-zinc-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold font-mono truncate flex items-center gap-1.5">
                        {tbl.name}
                        {tbl.isDemo && (
                          <span className="text-[9px] font-sans font-medium px-1 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                            demo
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleDropTable(tbl.name, e)}
                        title={`Drop ${tbl.name}`}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-400 transition-opacity shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="text-[10px] text-zinc-400 mt-1 flex items-center justify-between font-mono">
                      <span>
                        {tbl.rowCount.toLocaleString()} rows × {tbl.columnCount} cols
                      </span>
                      <span className="text-zinc-500">
                        {tbl.sourceType} · {tbl.sizeEstimate}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) await processFileIngestion(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`p-3 rounded-xl border-2 border-dashed text-center cursor-pointer transition-all ${
              isDragging
                ? "border-amber-400 bg-amber-500/10"
                : "border-zinc-800 hover:border-zinc-700 bg-[#111114]"
            }`}
          >
            <UploadCloud className="h-5 w-5 mx-auto text-amber-400 mb-1" />
            <span className="text-[11px] font-semibold text-zinc-300 block">
              Drop CSV / JSON / Parquet
            </span>
            <span className="text-[9px] text-zinc-500">Parsed locally in WebAssembly</span>
          </div>

          {/* Schema-Aware Templates */}
          {templates.length > 0 && (
            <div>
              <div className="text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-cyan-400" /> Schema Templates
              </div>
              <div className="space-y-2">
                {templates.map((pq) => (
                  <button
                    key={pq.id}
                    type="button"
                    onClick={() => {
                      setSqlQuery(pq.sql);
                      runQuery(pq.sql);
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-[#111114] border border-zinc-800/80 hover:border-cyan-500/40 hover:bg-zinc-800/60 transition-all text-xs"
                  >
                    <div className="font-semibold text-zinc-200 flex items-center justify-between gap-2">
                      <span className="truncate">{pq.name}</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shrink-0">
                        {pq.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
                      {pq.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Center & Right: SQL Editor + Query Output */}
        <div className="lg:col-span-9 flex flex-col h-full overflow-hidden bg-[#111114]">
          {/* SQL Editor Toolbar */}
          <div className="p-4 border-b border-zinc-800 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-bold text-zinc-50 uppercase tracking-wider">
                  Vectorized SQL Query Editor
                </span>
              </div>
              <Button
                size="sm"
                onClick={() => runQuery()}
                disabled={isRunningQuery || isInitializing || !isEngineReady}
                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/20"
              >
                {isRunningQuery ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Executing...
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 mr-1.5 fill-current" /> Run Vectorized SQL
                  </>
                )}
              </Button>
            </div>

            <textarea
              value={sqlQuery}
              onChange={(e) => setSqlQuery(e.target.value)}
              rows={5}
              placeholder='SELECT * FROM "table_name" LIMIT 50;'
              className="w-full bg-[#09090b] border border-zinc-800 rounded-xl p-3 font-mono text-xs text-amber-200 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none resize-y leading-relaxed"
            />
          </div>

          {/* Execution Metrics & Tabs Bar */}
          {queryResult && (
            <div className="px-4 py-2 border-b border-zinc-800 bg-[#09090b]/60 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex items-center gap-1 text-emerald-400 font-semibold font-mono">
                  <Clock className="h-3.5 w-3.5" /> {queryResult.executionTimeMs.toFixed(2)} ms
                </span>
                <span className="text-zinc-200 font-mono">
                  {queryResult.rowCount.toLocaleString()} returned
                </span>
                <span className="text-zinc-400 font-mono">
                  · {queryResult.scannedRows.toLocaleString()} scanned
                </span>
                <span className="text-amber-400 text-[11px] bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20 font-mono">
                  {queryResult.engine}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-lg bg-[#111114] border border-zinc-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTab("results")}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                      selectedTab === "results"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                        : "text-zinc-400 hover:text-zinc-50"
                    }`}
                  >
                    <TableIcon className="h-3 w-3 inline mr-1" /> Grid ({queryResult.rowCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTab("chart")}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                      selectedTab === "chart"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                        : "text-zinc-400 hover:text-zinc-50"
                    }`}
                  >
                    <BarChart3 className="h-3 w-3 inline mr-1" /> Chart
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTab("pivot")}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                      selectedTab === "pivot"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                        : "text-zinc-400 hover:text-zinc-50"
                    }`}
                  >
                    <Sliders className="h-3 w-3 inline mr-1" /> Pivot Builder
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTab("plan")}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                      selectedTab === "plan"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                        : "text-zinc-400 hover:text-zinc-50"
                    }`}
                  >
                    EXPLAIN
                  </button>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportCSV}
                  className="h-7 text-xs border-zinc-700 bg-[#111114] hover:bg-zinc-800 text-zinc-300"
                >
                  <Download className="h-3 w-3 mr-1" /> Export CSV
                </Button>
              </div>
            </div>
          )}

          {/* Results Views */}
          <div className="flex-1 overflow-auto p-4 max-h-[440px]">
            {selectedTab === "results" && queryResult && (
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="relative w-64">
                    <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      placeholder="Filter returned rows..."
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      className="w-full bg-[#09090b] border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-50 placeholder-zinc-500 outline-none focus:border-amber-500"
                    />
                  </div>
                  <span className="text-[11px] text-zinc-500 font-mono">
                    Showing {Math.min(filteredRows.length, 100)} of {filteredRows.length} rows
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-[#09090b]">
                  <table className="w-full text-left text-xs border-collapse font-mono">
                    <thead>
                      <tr className="border-b border-zinc-800 bg-[#111114] text-zinc-400 font-bold">
                        <th className="py-2.5 px-3 w-12 text-zinc-600 text-center">#</th>
                        {queryResult.columns.map((col) => (
                          <th
                            key={col}
                            className="py-2.5 px-3 text-zinc-300 font-bold border-r border-zinc-800/40 last:border-0"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {filteredRows.slice(0, 100).map((row, idx) => (
                        <tr key={idx} className="hover:bg-[#111114] transition-colors">
                          <td className="py-2 px-3 text-zinc-600 text-center select-none text-[11px]">
                            {idx + 1}
                          </td>
                          {queryResult.columns.map((col) => (
                            <td
                              key={col}
                              className="py-2 px-3 text-zinc-200 border-r border-zinc-800/30 last:border-0 truncate max-w-[220px]"
                            >
                              {row[col] === null || row[col] === undefined ? (
                                <span className="text-zinc-600 italic">null</span>
                              ) : typeof row[col] === "number" ? (
                                <span className="text-cyan-300 font-semibold">
                                  {row[col].toLocaleString()}
                                </span>
                              ) : (
                                String(row[col])
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {selectedTab === "chart" && (
              <div className="h-full flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center rounded-lg bg-[#09090b] border border-zinc-800 p-0.5">
                      {(["bar", "line", "area", "pie"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setChartType(t)}
                          className={`px-2 py-1 text-xs rounded font-medium capitalize ${
                            chartType === t ? "bg-amber-500/20 text-amber-300" : "text-zinc-400"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>

                    {queryResult && (
                      <>
                        <select
                          value={chartLabelCol}
                          onChange={(e) => setChartLabelCol(e.target.value)}
                          aria-label="Label column"
                          className="bg-[#09090b] border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200 outline-none focus:border-amber-500"
                        >
                          {queryResult.columns.map((c) => (
                            <option key={c} value={c}>
                              X: {c}
                            </option>
                          ))}
                        </select>
                        <select
                          value={chartMetricCol}
                          onChange={(e) => setChartMetricCol(e.target.value)}
                          aria-label="Metric column"
                          className="bg-[#09090b] border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200 outline-none focus:border-amber-500"
                        >
                          {resultNumericCols.length === 0 ? (
                            <option value="">No numeric columns</option>
                          ) : (
                            resultNumericCols.map((c) => (
                              <option key={c} value={c}>
                                Y: {c}
                              </option>
                            ))
                          )}
                        </select>
                      </>
                    )}
                  </div>
                  <span className="text-[10px] text-zinc-500 font-mono">
                    Top {chartData.length} finite rows
                  </span>
                </div>

                <div className="h-[300px] w-full bg-[#09090b] p-4 rounded-xl border border-zinc-800 flex items-center justify-center">
                  {chartData.length === 0 ? (
                    <span className="text-xs text-zinc-500">
                      Run a query returning at least one finite numeric column to visualize results.
                    </span>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      {chartType === "bar" ? (
                        <BarChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                          <YAxis stroke="#64748b" fontSize={11} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#0f172a",
                              borderColor: "#334155",
                              borderRadius: "8px",
                            }}
                          />
                          <Bar dataKey="value" fill="#f59e0b" radius={[4, 4, 0, 0]}>
                            {chartData.map((_, index) => (
                              <Cell
                                key={`cell-${index}`}
                                fill={CHART_PALETTE[index % CHART_PALETTE.length]}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      ) : chartType === "line" ? (
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                          <YAxis stroke="#64748b" fontSize={11} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#0f172a",
                              borderColor: "#334155",
                              borderRadius: "8px",
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="value"
                            stroke="#f59e0b"
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                          />
                        </LineChart>
                      ) : chartType === "area" ? (
                        <AreaChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                          <YAxis stroke="#64748b" fontSize={11} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#0f172a",
                              borderColor: "#334155",
                              borderRadius: "8px",
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="value"
                            stroke="#f59e0b"
                            fill="#f59e0b"
                            fillOpacity={0.2}
                          />
                        </AreaChart>
                      ) : (
                        <PieChart>
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#0f172a",
                              borderColor: "#334155",
                              borderRadius: "8px",
                            }}
                          />
                          <Pie
                            data={chartData.slice(0, 12)}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            outerRadius={100}
                            label
                          >
                            {chartData.slice(0, 12).map((_, index) => (
                              <Cell
                                key={`slice-${index}`}
                                fill={CHART_PALETTE[index % CHART_PALETTE.length]}
                              />
                            ))}
                          </Pie>
                        </PieChart>
                      )}
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            )}

            {selectedTab === "pivot" && (
              <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-400 uppercase tracking-wider">
                    <Sliders className="h-4 w-4" /> Schema-Driven Pivot Builder
                  </div>
                  {activeTable && (
                    <span className="text-[11px] font-mono text-zinc-400">
                      Table: {activeTable.name} ({activeTable.columnCount} cols)
                    </span>
                  )}
                </div>

                {!activeTable || activeTable.columns.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    Select an active table to build a vectorized aggregation.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                      <div>
                        <label className="text-zinc-400 font-medium block mb-1.5">
                          Group By Dimension
                        </label>
                        <select
                          value={pivotGroupBy}
                          onChange={(e) => setPivotGroupBy(e.target.value)}
                          className="w-full bg-[#111114] border border-zinc-800 rounded-lg p-2 text-zinc-200 outline-none focus:border-amber-500"
                        >
                          {activeTable.columns.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name} ({c.type})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-zinc-400 font-medium block mb-1.5">
                          Aggregation Function
                        </label>
                        <select
                          value={pivotAgg}
                          onChange={(e) => setPivotAgg(e.target.value)}
                          className="w-full bg-[#111114] border border-zinc-800 rounded-lg p-2 text-zinc-200 outline-none focus:border-amber-500"
                        >
                          <option value="COUNT">COUNT (Frequency)</option>
                          {activeNumericCols.length > 0 && (
                            <>
                              <option value="SUM">SUM (Total)</option>
                              <option value="AVG">AVG (Mean)</option>
                              <option value="MIN">MIN (Minimum)</option>
                              <option value="MAX">MAX (Maximum)</option>
                              <option value="MEDIAN">MEDIAN (50th Percentile)</option>
                              <option value="STDDEV_SAMP">STDDEV (Sample Std Dev)</option>
                            </>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="text-zinc-400 font-medium block mb-1.5">
                          Target Metric Column
                        </label>
                        <select
                          value={pivotMetric}
                          onChange={(e) => setPivotMetric(e.target.value)}
                          disabled={pivotAgg === "COUNT" || activeNumericCols.length === 0}
                          className="w-full bg-[#111114] border border-zinc-800 rounded-lg p-2 text-zinc-200 outline-none focus:border-amber-500 disabled:opacity-50"
                        >
                          {pivotAgg === "COUNT" ? (
                            <option value="">All Rows (*)</option>
                          ) : activeNumericCols.length === 0 ? (
                            <option value="">No numeric columns</option>
                          ) : (
                            activeNumericCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name} ({c.type})
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <Button
                        onClick={handleApplyPivot}
                        className="bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs"
                      >
                        <Zap className="h-3.5 w-3.5 mr-1 text-slate-950" /> Generate & Execute in DuckDB
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            {selectedTab === "plan" && (
              <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-800 font-mono text-xs text-cyan-300 whitespace-pre-wrap leading-relaxed">
                {queryPlan || "No EXPLAIN plan available for this query statement."}
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
