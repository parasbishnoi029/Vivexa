import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  Table as TableIcon,
  BarChart3,
  Search,
  Download,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
} from "lucide-react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell as RechartsCell,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  ZAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

const CHART_COLORS = [
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#f97316",
  "#14b8a6",
];

interface NotebookTableOutputProps {
  data: any[];
}

const NotebookTableOutputComponent: React.FC<NotebookTableOutputProps> = ({ data }) => {
  const [viewMode, setViewMode] = useState<"table" | "chart" | "profiler">("table");
  const [chartType, setChartType] = useState<"bar" | "line" | "area" | "pie" | "scatter">("bar");
  const [xAxisKey, setXAxisKey] = useState<string>("");
  const [yAxisKey, setYAxisKey] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState("");

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Sorting State
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const columns = useMemo(() => {
    if (!data || data.length === 0) return [];
    return Object.keys(data[0]);
  }, [data]);

  // Reset pagination & chart axes cleanly whenever the query result schema changes
  useEffect(() => {
    setCurrentPage(1);
    if (columns.length === 0) return;

    if (!xAxisKey || !columns.includes(xAxisKey)) {
      const catCol = columns.find((c) => typeof data[0]?.[c] !== "number") || columns[0];
      setXAxisKey(catCol);
    }
    if (!yAxisKey || !columns.includes(yAxisKey)) {
      const numCol = columns.find((c) => typeof data[0]?.[c] === "number") || columns[1] || columns[0];
      setYAxisKey(numCol);
    }
    if (sortColumn && !columns.includes(sortColumn)) {
      setSortColumn(null);
    }
  }, [columns, data]);

  // Column Profiler & Statistics
  const columnStats = useMemo(() => {
    if (!data || data.length === 0) return {};
    const stats: Record<
      string,
      {
        type: "number" | "string" | "boolean";
        nulls: number;
        distinct: number;
        min?: number;
        max?: number;
        avg?: number;
      }
    > = {};

    columns.forEach((col) => {
      const values = data.map((d) => d[col]);
      const nonNulls = values.filter((v) => v !== null && v !== undefined && v !== "");
      const nullsCount = values.length - nonNulls.length;
      const distinctCount = new Set(nonNulls).size;

      const isNumeric =
        nonNulls.length > 0 &&
        nonNulls.every((v) => typeof v === "number" || (!Number.isNaN(Number(v)) && String(v).trim() !== ""));
      const isBool =
        nonNulls.length > 0 &&
        nonNulls.every((v) => typeof v === "boolean" || v === "true" || v === "false");

      if (isNumeric) {
        const numVals = nonNulls.map((v) => Number(v));
        const minVal = Math.min(...numVals);
        const maxVal = Math.max(...numVals);
        const avgVal = numVals.reduce((a, b) => a + b, 0) / numVals.length;
        stats[col] = {
          type: "number",
          nulls: nullsCount,
          distinct: distinctCount,
          min: minVal,
          max: maxVal,
          avg: Math.round(avgVal * 100) / 100,
        };
      } else if (isBool) {
        stats[col] = { type: "boolean", nulls: nullsCount, distinct: distinctCount };
      } else {
        stats[col] = { type: "string", nulls: nullsCount, distinct: distinctCount };
      }
    });

    return stats;
  }, [data, columns]);

  // Filtered & Sorted Rows
  const processedData = useMemo(() => {
    let result = [...data];

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      result = result.filter((row) =>
        Object.values(row).some((v) => String(v ?? "").toLowerCase().includes(term))
      );
    }

    if (sortColumn) {
      result.sort((a, b) => {
        const valA = a[sortColumn];
        const valB = b[sortColumn];
        if (valA === valB) return 0;
        if (valA === null || valA === undefined) return 1;
        if (valB === null || valB === undefined) return -1;

        if (typeof valA === "number" && typeof valB === "number") {
          return sortDirection === "asc" ? valA - valB : valB - valA;
        }

        const strA = String(valA).toLowerCase();
        const strB = String(valB).toLowerCase();
        return sortDirection === "asc" ? strA.localeCompare(strB) : strB.localeCompare(strA);
      });
    }

    return result;
  }, [data, searchTerm, sortColumn, sortDirection]);

  const totalPages = Math.max(1, Math.ceil(processedData.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedData = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return processedData.slice(start, start + pageSize);
  }, [processedData, safePage, pageSize]);

  const handleSort = useCallback((col: string) => {
    setSortColumn((prevCol) => {
      if (prevCol === col) {
        setSortDirection((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
        return prevCol;
      }
      setSortDirection("asc");
      return col;
    });
  }, []);

  const chartData = useMemo(() => {
    return processedData.slice(0, 100).map((row, idx) => ({
      ...row,
      xVal: String(row[xAxisKey] ?? `Row ${idx + 1}`),
      yVal: Number(row[yAxisKey]) || 0,
    }));
  }, [processedData, xAxisKey, yAxisKey]);

  const buildCsvString = useCallback(() => {
    const headers = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(",");
    const rows = processedData.map((r) =>
      columns.map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(",")
    );
    return [headers, ...rows].join("\n");
  }, [processedData, columns]);

  const downloadCsv = useCallback(() => {
    if (!processedData.length) return;
    const blob = new Blob([buildCsvString()], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `query_result_${processedData.length}_rows.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${processedData.length.toLocaleString()} rows as CSV.`);
  }, [processedData.length, buildCsvString]);

  const copyAsCsv = useCallback(() => {
    if (!processedData.length) return;
    navigator.clipboard.writeText(buildCsvString()).then(() => {
      toast.success(`Copied ${processedData.length.toLocaleString()} rows as CSV.`);
    });
  }, [processedData.length, buildCsvString]);

  const copyAsJson = useCallback(() => {
    if (!processedData.length) return;
    navigator.clipboard.writeText(JSON.stringify(processedData, null, 2)).then(() => {
      toast.success(`Copied ${processedData.length.toLocaleString()} rows as JSON.`);
    });
  }, [processedData]);

  const copyAsMarkdown = useCallback(() => {
    if (!processedData.length) return;
    const headerRow = `| ${columns.join(" | ")} |`;
    const separatorRow = `| ${columns.map(() => "---").join(" | ")} |`;
    const bodyRows = processedData
      .slice(0, 50)
      .map((r) => `| ${columns.map((c) => String(r[c] ?? "—")).join(" | ")} |`);
    const md = [headerRow, separatorRow, ...bodyRows].join("\n");
    navigator.clipboard.writeText(md).then(() => {
      toast.success("Copied Markdown table.");
    });
  }, [processedData, columns]);

  return (
    <div className="space-y-3 font-sans">
      {/* Top Output Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#111114] p-2 rounded-xl border border-zinc-800/90">
        <div className="flex items-center gap-1 bg-[#09090b] p-0.5 rounded-lg border border-zinc-800">
          <button
            onClick={() => setViewMode("table")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              viewMode === "table" ? "bg-amber-500 text-zinc-950 font-semibold" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <TableIcon className="h-3.5 w-3.5" /> Grid
          </button>
          <button
            onClick={() => setViewMode("chart")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              viewMode === "chart" ? "bg-amber-500 text-zinc-950 font-semibold" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Chart
          </button>
          <button
            onClick={() => setViewMode("profiler")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              viewMode === "profiler" ? "bg-amber-500 text-zinc-950 font-semibold" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> Profile
          </button>
        </div>

        {viewMode === "table" ? (
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
              <Input
                placeholder="Filter rows..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-7 text-xs pl-8 w-36 sm:w-44 bg-[#09090b] border-zinc-800 rounded-lg text-zinc-200"
              />
            </div>

            <div className="flex items-center border border-zinc-800 rounded-lg bg-[#09090b] p-0.5 text-[11px]">
              <button
                onClick={downloadCsv}
                className="px-2 py-1 text-amber-300 hover:text-amber-200 hover:bg-zinc-800 rounded font-medium flex items-center gap-1 whitespace-nowrap"
                title="Download filtered rows as CSV file"
              >
                <Download className="h-3 w-3" /> CSV
              </button>
              <button
                onClick={copyAsCsv}
                className="px-2 py-1 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-medium whitespace-nowrap"
                title="Copy as CSV"
              >
                Copy
              </button>
              <button
                onClick={copyAsJson}
                className="px-2 py-1 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-medium whitespace-nowrap"
                title="Copy as JSON"
              >
                JSON
              </button>
              <button
                onClick={copyAsMarkdown}
                className="px-2 py-1 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded font-medium whitespace-nowrap"
                title="Copy as Markdown table"
              >
                MD
              </button>
            </div>
          </div>
        ) : viewMode === "chart" ? (
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <div className="flex items-center gap-1">
              <span className="text-zinc-500 text-[11px]">Type</span>
              <select
                value={chartType}
                onChange={(e) => setChartType(e.target.value as any)}
                className="bg-[#09090b] border border-zinc-800 text-zinc-200 rounded-lg px-2 py-1 text-xs"
              >
                <option value="bar">Bar</option>
                <option value="line">Line</option>
                <option value="area">Area</option>
                <option value="pie">Pie</option>
                <option value="scatter">Scatter</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-zinc-500 text-[11px]">X</span>
              <select
                value={xAxisKey}
                onChange={(e) => setXAxisKey(e.target.value)}
                className="bg-[#09090b] border border-zinc-800 text-zinc-200 rounded-lg px-2 py-1 text-xs max-w-[130px] truncate"
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-zinc-500 text-[11px]">Y</span>
              <select
                value={yAxisKey}
                onChange={(e) => setYAxisKey(e.target.value)}
                className="bg-[#09090b] border border-zinc-800 text-zinc-200 rounded-lg px-2 py-1 text-xs max-w-[130px] truncate"
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {/* TABLE VIEW */}
      {viewMode === "table" && (
        <div className="space-y-2">
          <div className="overflow-x-auto border border-zinc-800 rounded-xl bg-[#09090b] max-h-96 custom-scrollbar select-text">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#111114] text-zinc-400 sticky top-0 z-10">
                  <th className="px-3 py-2.5 font-semibold border-r border-zinc-800/80 w-11 text-zinc-500 text-center">
                    #
                  </th>
                  {columns.map((col) => {
                    const stats = columnStats[col];
                    const isSorted = sortColumn === col;
                    const isNum = stats?.type === "number";
                    return (
                      <th
                        key={col}
                        onClick={() => handleSort(col)}
                        className={`px-3 py-2.5 font-semibold border-r border-zinc-800/80 last:border-r-0 whitespace-nowrap cursor-pointer hover:text-zinc-50 hover:bg-zinc-800/40 transition-colors group select-none ${
                          isNum ? "text-right" : "text-left"
                        }`}
                      >
                        <div className={`flex items-center gap-2 ${isNum ? "justify-end" : "justify-between"}`}>
                          <div className="flex items-center gap-1.5">
                            <span>{col}</span>
                            {stats && (
                              <span className="text-[10px] font-normal text-zinc-500">
                                {stats.type === "number" ? "num" : stats.type === "boolean" ? "bool" : "str"}
                              </span>
                            )}
                          </div>
                          {isSorted ? (
                            sortDirection === "asc" ? (
                              <ArrowUp className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 text-zinc-600 opacity-0 group-hover:opacity-100 shrink-0" />
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {paginatedData.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length + 1} className="p-8 text-center text-zinc-500 text-xs font-sans">
                      No matching rows found.
                    </td>
                  </tr>
                ) : (
                  paginatedData.map((row: any, r: number) => {
                    const globalIdx = (safePage - 1) * pageSize + r + 1;
                    return (
                      <tr key={r} className="border-b border-zinc-800/50 last:border-0 hover:bg-[#111114]/90">
                        <td className="px-3 py-2 text-zinc-600 border-r border-zinc-800/50 text-center">
                          {globalIdx}
                        </td>
                        {columns.map((col: string, c: number) => {
                          const val = row[col];
                          const isNull = val === null || val === undefined;
                          const isNum = typeof val === "number";
                          return (
                            <td
                              key={c}
                              className={`px-3 py-2 text-zinc-200 border-r border-zinc-800/50 last:border-r-0 whitespace-nowrap ${
                                isNum ? "text-right" : "text-left"
                              }`}
                            >
                              {isNull ? (
                                <span className="text-zinc-600 italic">null</span>
                              ) : isNum ? (
                                <span className="text-amber-300">{val.toLocaleString()}</span>
                              ) : (
                                String(val)
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-zinc-400">
            <div className="flex items-center gap-2">
              <span className="text-zinc-500">Rows:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-[#09090b] border border-zinc-800 text-zinc-200 rounded-md px-2 py-0.5 text-xs"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                {processedData.length === 0
                  ? "0 records"
                  : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, processedData.length)} of ${processedData.length.toLocaleString()}`}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage === 1}
                size="sm"
                variant="outline"
                className="h-7 w-7 p-0 bg-[#09090b] border-zinc-800 text-zinc-300 rounded-md disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="font-mono text-[11px] px-1.5 text-zinc-300 tabular-nums">
                {safePage} / {totalPages}
              </span>
              <Button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
                size="sm"
                variant="outline"
                className="h-7 w-7 p-0 bg-[#09090b] border-zinc-800 text-zinc-300 rounded-md disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CHART VIEW */}
      {viewMode === "chart" && (
        <div className="w-full h-[280px] min-h-[280px] bg-[#09090b] p-4 rounded-xl border border-zinc-800">
          <ResponsiveContainer width="100%" height={250}>
            {chartType === "line" ? (
              <LineChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.6} />
                <XAxis dataKey="xVal" stroke="#a1a1aa" fontSize={11} />
                <YAxis stroke="#a1a1aa" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "10px", color: "#f4f4f5" }} />
                <Line type="monotone" dataKey="yVal" name={yAxisKey} stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            ) : chartType === "area" ? (
              <AreaChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.6} />
                <XAxis dataKey="xVal" stroke="#a1a1aa" fontSize={11} />
                <YAxis stroke="#a1a1aa" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "10px", color: "#f4f4f5" }} />
                <Area type="monotone" dataKey="yVal" name={yAxisKey} stroke="#10b981" fill="#10b981" fillOpacity={0.22} />
              </AreaChart>
            ) : chartType === "pie" ? (
              <PieChart>
                <Tooltip contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "10px", color: "#f4f4f5" }} />
                <Pie data={chartData} dataKey="yVal" nameKey="xVal" cx="50%" cy="50%" outerRadius={85} label={(e: any) => e.xVal}>
                  {chartData.map((_, index) => (
                    <RechartsCell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
              </PieChart>
            ) : chartType === "scatter" ? (
              <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.6} />
                <XAxis dataKey="xVal" name={xAxisKey} stroke="#a1a1aa" fontSize={11} />
                <YAxis dataKey="yVal" name={yAxisKey} stroke="#a1a1aa" fontSize={11} />
                <ZAxis range={[55, 55]} />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "10px", color: "#f4f4f5" }} />
                <Scatter name="Data Points" data={chartData} fill="#f59e0b" />
              </ScatterChart>
            ) : (
              <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.6} />
                <XAxis dataKey="xVal" stroke="#a1a1aa" fontSize={11} />
                <YAxis stroke="#a1a1aa" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#111114", borderColor: "#27272a", borderRadius: "10px", color: "#f4f4f5" }} />
                <Bar dataKey="yVal" name={yAxisKey} fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      {/* PROFILER VIEW */}
      {viewMode === "profiler" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {columns.map((col) => {
            const st = columnStats[col];
            if (!st) return null;
            return (
              <div key={col} className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-100 font-mono text-xs truncate">{col}</span>
                  <span className="text-[10px] font-mono text-zinc-500 shrink-0">{st.type}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-zinc-400 pt-1 border-t border-zinc-800/70">
                  <div>
                    <span className="text-zinc-500 block text-[10px]">Distinct</span>
                    <span className="text-zinc-100 font-semibold">{st.distinct.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block text-[10px]">Nulls</span>
                    <span className={st.nulls > 0 ? "text-rose-400 font-semibold" : "text-emerald-400"}>
                      {st.nulls.toLocaleString()} ({((st.nulls / Math.max(1, data.length)) * 100).toFixed(1)}%)
                    </span>
                  </div>
                  {st.type === "number" && (
                    <>
                      <div>
                        <span className="text-zinc-500 block text-[10px]">Min / Max</span>
                        <span className="text-zinc-100 font-semibold">
                          {st.min?.toLocaleString()} / {st.max?.toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block text-[10px]">Mean</span>
                        <span className="text-amber-300 font-semibold">{st.avg?.toLocaleString()}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const NotebookTableOutput = React.memo(NotebookTableOutputComponent);
export default NotebookTableOutput;
