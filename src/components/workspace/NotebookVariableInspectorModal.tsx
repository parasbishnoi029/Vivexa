import React, { useState, useMemo, useEffect } from "react";
import { Variable, X, Table, Copy } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { VariableInfo } from "@/stores/workspaceStore";

interface NotebookVariableInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  variables: Record<string, VariableInfo>;
  selectedDataset: any;
  activeDatasetRows?: Record<string, any>[];
  lastSqlRows?: Record<string, any>[];
}

interface ComputedColumnStat {
  name: string;
  inferredType: "NUMBER" | "BOOL" | "DATE" | "TEXT";
  nullCount: number;
  nullRatePct: number;
  distinctCount: number;
  sampleValue: string;
  numericRange?: string;
}

function computeColumnStats(rows: Record<string, any>[], fallbackColumns: any[]): ComputedColumnStat[] {
  const colNames: string[] =
    rows.length > 0
      ? Object.keys(rows[0])
      : fallbackColumns.map((c: any, idx: number) => (typeof c === "string" ? c : c.name || `col_${idx + 1}`));

  const total = rows.length;

  return colNames.map((name) => {
    let nullCount = 0;
    let numericCount = 0;
    let boolCount = 0;
    let dateCount = 0;
    let nonNullCount = 0;
    let minVal = Infinity;
    let maxVal = -Infinity;
    let firstSample: any = null;
    const distinct = new Set<string>();

    for (let i = 0; i < total; i++) {
      const val = rows[i]?.[name];
      if (val === null || val === undefined || val === "") {
        nullCount++;
        continue;
      }
      if (firstSample === null) firstSample = val;
      nonNullCount++;
      distinct.add(String(val));

      if (typeof val === "boolean") {
        boolCount++;
      } else if (typeof val === "number" && Number.isFinite(val)) {
        numericCount++;
        if (val < minVal) minVal = val;
        if (val > maxVal) maxVal = val;
      } else if (typeof val === "string") {
        const cleaned = val.replace(/[$,£€¥%\s,]/g, "");
        const parsed = Number(cleaned);
        if (cleaned !== "" && Number.isFinite(parsed) && /^[-+]?\d*\.?\d+$/.test(cleaned)) {
          numericCount++;
          if (parsed < minVal) minVal = parsed;
          if (parsed > maxVal) maxVal = parsed;
        } else if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
          dateCount++;
        }
      }
    }

    let inferredType: ComputedColumnStat["inferredType"] = "TEXT";
    if (nonNullCount > 0 && numericCount / nonNullCount >= 0.85) inferredType = "NUMBER";
    else if (nonNullCount > 0 && boolCount / nonNullCount >= 0.9) inferredType = "BOOL";
    else if (nonNullCount > 0 && dateCount / nonNullCount >= 0.85) inferredType = "DATE";

    const nullRatePct = total > 0 ? (nullCount / total) * 100 : 0;
    const numericRange =
      inferredType === "NUMBER" && Number.isFinite(minVal) && Number.isFinite(maxVal)
        ? `${Number(minVal.toFixed(2)).toLocaleString()} – ${Number(maxVal.toFixed(2)).toLocaleString()}`
        : undefined;

    return {
      name,
      inferredType,
      nullCount,
      nullRatePct,
      distinctCount: distinct.size,
      sampleValue: firstSample !== null && firstSample !== undefined ? String(firstSample) : "—",
      numericRange,
    };
  });
}

const NotebookVariableInspectorModalComponent: React.FC<NotebookVariableInspectorModalProps> = ({
  isOpen,
  onClose,
  variables,
  selectedDataset,
  activeDatasetRows = [],
  lastSqlRows = [],
}) => {
  const varNames = useMemo(() => Object.keys(variables), [variables]);
  const [selectedVarName, setSelectedVarName] = useState<string>(() => varNames[0] || "df");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    if (varNames.length > 0 && !variables[selectedVarName]) {
      setSelectedVarName(varNames[0]);
    }
  }, [varNames, variables, selectedVarName]);

  const currentVar = useMemo(() => {
    return (
      variables[selectedVarName] || {
        type: "DataFrame",
        summary: "Active Dataset Reference",
      }
    );
  }, [variables, selectedVarName]);

  // Select the real backing rows for `sql_df` vs `df`/`raw_df`
  const backingRows = useMemo(() => {
    if (selectedVarName === "sql_df") {
      return lastSqlRows;
    }
    if (selectedVarName === "df" || selectedVarName === "raw_df") {
      if (activeDatasetRows.length > 0) return activeDatasetRows;
      return selectedDataset?.sample_rows || selectedDataset?.preview_data || [];
    }
    return [];
  }, [selectedVarName, lastSqlRows, activeDatasetRows, selectedDataset]);

  const fallbackCols = useMemo(() => {
    if (selectedVarName === "df" || selectedVarName === "raw_df") {
      return selectedDataset?.columns || [];
    }
    return [];
  }, [selectedVarName, selectedDataset]);

  const columnStats = useMemo(
    () => computeColumnStats(backingRows, fallbackCols),
    [backingRows, fallbackCols]
  );

  const filteredColumnStats = useMemo(() => {
    if (!searchTerm.trim()) return columnStats;
    const q = searchTerm.toLowerCase();
    return columnStats.filter((c) => c.name.toLowerCase().includes(q));
  }, [columnStats, searchTerm]);

  const isInspectableDataFrame =
    selectedVarName === "df" ||
    selectedVarName === "raw_df" ||
    selectedVarName === "sql_df" ||
    currentVar.type.toLowerCase().includes("dataframe");

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="bg-[#111114] border border-zinc-800 rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between bg-[#0d0d10]">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <Variable className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-50">Kernel Variable Inspector</h3>
              <p className="text-xs text-zinc-400">
                Real column types, null rates, distinct counts, and sample values for live Python &amp; SQL frames.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-50 rounded-lg hover:bg-zinc-800 transition-colors"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
          {/* Variable List */}
          <div className="w-full md:w-64 border-r border-zinc-800 p-4 space-y-1.5 bg-[#09090b]/40 overflow-y-auto custom-scrollbar">
            <div className="text-[11px] font-mono text-zinc-500 mb-2 tabular-nums">
              Variables ({varNames.length})
            </div>
            {varNames.length === 0 ? (
              <div className="p-2 text-xs text-zinc-500">No variables in memory yet.</div>
            ) : (
              Object.entries(variables).map(([name, info]) => {
                const isSelected = selectedVarName === name;
                return (
                  <button
                    key={name}
                    onClick={() => setSelectedVarName(name)}
                    className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors space-y-1 ${
                      isSelected
                        ? "bg-zinc-800/90 border-zinc-700 text-zinc-50"
                        : "bg-[#111114] border-zinc-800/80 text-zinc-300 hover:bg-zinc-800/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold font-mono text-amber-300 truncate">{name}</span>
                      <span className="text-[10px] font-mono text-zinc-500 shrink-0">{info.type}</span>
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate tabular-nums">{info.summary}</div>
                  </button>
                );
              })
            )}
          </div>

          {/* Detail View */}
          <div className="flex-1 p-5 overflow-y-auto custom-scrollbar space-y-5">
            <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h4 className="text-base font-bold text-zinc-50 font-mono">{selectedVarName}</h4>
                  <span className="text-xs font-mono text-blue-400">{currentVar.type}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(selectedVarName).catch(() => {});
                    toast.success(`Copied "${selectedVarName}"`);
                  }}
                  className="text-xs text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy name
                </button>
              </div>
              <div className="text-xs text-zinc-300 font-mono bg-[#111114] px-3 py-2 rounded-lg border border-zinc-800/80 tabular-nums">
                {currentVar.summary}
                {currentVar.value && currentVar.value !== currentVar.summary ? ` — ${currentVar.value}` : ""}
              </div>
            </div>

            {isInspectableDataFrame && columnStats.length > 0 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-zinc-300 flex items-center gap-2 tabular-nums">
                    <Table className="h-3.5 w-3.5 text-amber-400" />
                    Schema Profile ({columnStats.length} cols · {backingRows.length.toLocaleString()} rows)
                  </h4>
                  <div className="w-52">
                    <Input
                      placeholder="Filter columns..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="h-7 text-xs bg-[#09090b] border-zinc-800 rounded-lg"
                    />
                  </div>
                </div>

                <div className="border border-zinc-800 rounded-xl overflow-x-auto bg-[#09090b]">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="bg-[#111114] border-b border-zinc-800 text-zinc-400">
                        <th className="p-2.5 font-semibold">#</th>
                        <th className="p-2.5 font-semibold">Column</th>
                        <th className="p-2.5 font-semibold">Type</th>
                        <th className="p-2.5 font-semibold text-right">Null %</th>
                        <th className="p-2.5 font-semibold text-right">Distinct</th>
                        <th className="p-2.5 font-semibold">Range / Sample</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredColumnStats.map((col, idx) => (
                        <tr
                          key={col.name}
                          className="border-b border-zinc-800/60 last:border-0 hover:bg-[#111114]"
                        >
                          <td className="p-2.5 text-zinc-500">{idx + 1}</td>
                          <td className="p-2.5 font-semibold text-zinc-100">{col.name}</td>
                          <td
                            className={`p-2.5 text-[11px] ${
                              col.inferredType === "NUMBER"
                                ? "text-blue-400"
                                : col.inferredType === "BOOL"
                                  ? "text-emerald-400"
                                  : col.inferredType === "DATE"
                                    ? "text-amber-300"
                                    : "text-zinc-400"
                            }`}
                          >
                            {col.inferredType}
                          </td>
                          <td
                            className={`p-2.5 text-right ${
                              col.nullRatePct > 10
                                ? "text-rose-400"
                                : col.nullRatePct > 0
                                  ? "text-amber-300"
                                  : "text-emerald-400"
                            }`}
                          >
                            {col.nullRatePct.toFixed(1)}%
                          </td>
                          <td className="p-2.5 text-right text-zinc-300">
                            {col.distinctCount.toLocaleString()}
                          </td>
                          <td className="p-2.5 text-zinc-400 truncate max-w-[180px]">
                            {col.numericRange || col.sampleValue}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {backingRows.length > 0 && (
                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold text-zinc-400">
                      Preview (First {Math.min(5, backingRows.length)} rows)
                    </h5>
                    <div className="overflow-x-auto border border-zinc-800 rounded-xl bg-[#09090b] max-h-48 custom-scrollbar">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="bg-[#111114] border-b border-zinc-800 text-zinc-400">
                            {columnStats.slice(0, 6).map((c) => (
                              <th key={c.name} className="p-2 font-semibold whitespace-nowrap">
                                {c.name}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {backingRows.slice(0, 5).map((row, rIdx) => (
                            <tr key={rIdx} className="border-b border-zinc-800/60 last:border-0">
                              {columnStats.slice(0, 6).map((c) => (
                                <td key={c.name} className="p-2 text-zinc-300 whitespace-nowrap">
                                  {row[c.name] === null || row[c.name] === undefined ? "—" : String(row[c.name])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ) : isInspectableDataFrame ? (
              <div className="p-6 rounded-xl bg-[#09090b] border border-zinc-800 text-xs text-zinc-400">
                {selectedVarName === "sql_df"
                  ? "Run any SQL cell to populate sql_df and inspect its live schema here."
                  : "This DataFrame lives inside the Python WASM runtime. Print or evaluate it as the last expression in a Python cell to preview its rows."}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export const NotebookVariableInspectorModal = React.memo(NotebookVariableInspectorModalComponent);
export default NotebookVariableInspectorModal;
