import { pyodideSandbox } from "@/lib/pyodideSandbox";
import { duckdbEngine } from "@/lib/duckdbEngine";
import { AdaptiveQueryRouter } from "@/lib/adaptiveQueryRouter";
import type { KernelStatus, Notebook, NotebookParameter, VariableInfo } from "@/stores/workspaceStore";
import { buildPythonParamsMap, interpolateSqlParams } from "./NotebookParametersBar";

export interface CellExecutionMeta {
  durationMs: number;
  timestamp: string;
  executionCount: number;
  lastExecutedCode: string;
}

export interface ExecutionHistoryEntry {
  id: string;
  cellId: string;
  cellType: "python" | "sql";
  snippet: string;
  code: string;
  durationMs: number;
  rowCount?: number;
  status: "success" | "error";
  engine?: string;
  timestamp: string;
}

export interface RunCellParams {
  cellId: string;
  activeNb: Notebook;
  activeNbId: string;
  selectedDatasetId: string;
  selectedDataset: any;
  datasetRows?: Record<string, any>[];
  lastSqlRows?: Record<string, any>[];
  lastSqlKey?: string;
  parameters?: NotebookParameter[];
  executionCount?: number;
  accessToken?: string;
  controller: AbortController;
  setNotebooks: (updater: Notebook[] | ((prev: Notebook[]) => Notebook[])) => void;
  setMarkdownEditModes: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setCellExecutionMeta: React.Dispatch<React.SetStateAction<Record<string, CellExecutionMeta>>>;
  setKernelVariables: (vars: Record<string, VariableInfo>) => void;
  setKernelStatus: (status: KernelStatus) => void;
  onSqlResultRows?: (rows: Record<string, any>[], columns: string[]) => void;
  onRecordHistory?: (entry: ExecutionHistoryEntry) => void;
  onToastError: (msg: string) => void;
  onCleanupController: () => void;
}

export async function runNotebookCell({
  cellId,
  activeNb,
  activeNbId,
  selectedDatasetId,
  selectedDataset,
  datasetRows,
  lastSqlRows,
  lastSqlKey,
  parameters = [],
  executionCount = 1,
  accessToken,
  controller,
  setNotebooks,
  setMarkdownEditModes,
  setCellExecutionMeta,
  setKernelVariables,
  setKernelStatus,
  onSqlResultRows,
  onRecordHistory,
  onToastError,
  onCleanupController,
}: RunCellParams): Promise<void> {
  const startTime = performance.now();
  setKernelStatus("Busy");

  setNotebooks((prev) =>
    prev.map((nb) =>
      nb.id !== activeNbId
        ? nb
        : {
            ...nb,
            cells: nb.cells.map((c) => (c.id === cellId ? { ...c, isExecuting: true } : c)),
          }
    )
  );

  const cell = activeNb.cells.find((c) => c.id === cellId);
  if (!cell) {
    onCleanupController();
    setKernelStatus("Idle");
    return;
  }

  // Resolve rows from explicit activeDatasetRows first, then dataset object fields
  const resolvedRows: Record<string, any>[] | undefined =
    datasetRows && datasetRows.length > 0
      ? datasetRows
      : (selectedDataset as any)?.sample_rows ||
        (selectedDataset as any)?.preview_data ||
        (selectedDataset as any)?.rows ||
        undefined;

  // Markdown cell render toggle
  if (cell.type === "markdown") {
    onCleanupController();
    setMarkdownEditModes((prev) => {
      const isCurrentlyEditing = prev[cellId] ?? !cell.output;
      return { ...prev, [cellId]: !isCurrentlyEditing };
    });
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id !== activeNbId
          ? nb
          : {
              ...nb,
              cells: nb.cells.map((c) =>
                c.id === cellId
                  ? { ...c, isExecuting: false, output: { type: "markdown", text: c.code } }
                  : c
              ),
            }
      )
    );
    setKernelStatus("Idle");
    return;
  }

  // Python execution in browser Pyodide WASM sandbox
  if (cell.type === "python") {
    try {
      const datasetKey = selectedDatasetId
        ? `${selectedDatasetId}:${resolvedRows?.length || 0}`
        : `rows:${resolvedRows?.length || 0}`;

      const pyResult = await pyodideSandbox.execute(cellId, cell.code, resolvedRows, {
        datasetKey,
        datasetName: selectedDataset?.name || "dataset",
        sqlRows: lastSqlRows,
        sqlKey: lastSqlKey,
        params: buildPythonParamsMap(parameters),
      });

      if (controller.signal.aborted) {
        onCleanupController();
        setKernelStatus("Idle");
        return;
      }

      const endTime = performance.now();
      const durationMs = Math.round(endTime - startTime);
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

      setCellExecutionMeta((prev) => ({
        ...prev,
        [cellId]: {
          durationMs,
          timestamp,
          executionCount,
          lastExecutedCode: cell.code,
        },
      }));

      onRecordHistory?.({
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        cellId,
        cellType: "python",
        snippet:
          cell.code
            .split("\n")
            .find((l) => l.trim() && !l.trim().startsWith("#"))
            ?.trim()
            .slice(0, 72) || cell.code.trim().slice(0, 72) || "(empty)",
        code: cell.code,
        durationMs,
        rowCount: pyResult.totalRows ?? pyResult.tableData?.length,
        status: pyResult.success && !pyResult.securityBlocked ? "success" : "error",
        engine: pyResult.engine || "Pyodide WASM",
        timestamp,
      });

      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : {
                ...nb,
                cells: nb.cells.map((c) => {
                  if (c.id !== cellId) return c;

                  if (pyResult.securityBlocked) {
                    return {
                      ...c,
                      isExecuting: false,
                      output: {
                        type: "error" as const,
                        engine: pyResult.engine || "Pyodide WASM",
                        error: {
                          error_class: "SecuritySandboxViolation",
                          message: pyResult.error || "Blocked system access attempt.",
                          line_number: null,
                          suggested_fix:
                            "System syscalls (os, subprocess, socket, ctypes) are blocked in the browser Python sandbox. Use pandas, numpy, scipy, and matplotlib.",
                        },
                      },
                    };
                  }

                  if (!pyResult.success) {
                    return {
                      ...c,
                      isExecuting: false,
                      output: {
                        type: "error" as const,
                        engine: pyResult.engine || "Pyodide WASM",
                        error: {
                          error_class: "PythonRuntimeError",
                          message: pyResult.error || "Python execution failed.",
                          line_number: null,
                          suggested_fix: "Check your Python syntax, column names, and DataFrame references.",
                          traceback: pyResult.stderr || pyResult.error,
                        },
                      },
                    };
                  }

                  if (pyResult.figures && pyResult.figures.length > 0) {
                    const cleanFigures = pyResult.figures.map((fig) =>
                      fig.startsWith("data:") ? fig.split(",")[1] : fig
                    );
                    const hasTable = Array.isArray(pyResult.tableData) && pyResult.tableData.length > 0;
                    return {
                      ...c,
                      isExecuting: false,
                      output: {
                        type: "chart" as const,
                        images: cleanFigures,
                        data: hasTable ? pyResult.tableData : undefined,
                        rows: hasTable ? pyResult.tableData : undefined,
                        columns: hasTable ? pyResult.columns || Object.keys(pyResult.tableData![0] || {}) : undefined,
                        rowCount: hasTable ? pyResult.totalRows ?? pyResult.tableData!.length : undefined,
                        text: [pyResult.stdout, pyResult.result].filter(Boolean).join("\n").trim(),
                        engine: pyResult.engine || "Pyodide WASM",
                      },
                    };
                  }

                  if (Array.isArray(pyResult.tableData) && pyResult.tableData.length > 0) {
                    return {
                      ...c,
                      isExecuting: false,
                      output: {
                        type: "table" as const,
                        data: pyResult.tableData,
                        rows: pyResult.tableData,
                        columns: pyResult.columns || Object.keys(pyResult.tableData[0] || {}),
                        rowCount: pyResult.totalRows ?? pyResult.tableData.length,
                        text: pyResult.stdout?.trim() || undefined,
                        engine: pyResult.engine || "Pyodide WASM",
                      },
                    };
                  }

                  const combinedText = [pyResult.stdout, pyResult.result]
                    .filter((part) => Boolean(part && String(part).trim()))
                    .join("\n")
                    .trim();

                  return {
                    ...c,
                    isExecuting: false,
                    output: {
                      type: "text" as const,
                      text: combinedText || "Executed cleanly (no stdout produced).",
                      engine: pyResult.engine || "Pyodide WASM",
                    },
                  };
                }),
              }
        )
      );

      if (pyResult.variables && Object.keys(pyResult.variables).length > 0) {
        const formattedVars: Record<string, VariableInfo> = {};
        for (const [k, v] of Object.entries(pyResult.variables)) {
          formattedVars[k] = {
            type: v.type || "object",
            summary: v.summary || v.value || v.type || "object",
            value: v.value,
            size: v.size,
          };
        }
        setKernelVariables(formattedVars);
      }

      setKernelStatus("Idle");
      onCleanupController();
      return;
    } catch (err: any) {
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : {
                ...nb,
                cells: nb.cells.map((c) =>
                  c.id === cellId
                    ? {
                        ...c,
                        isExecuting: false,
                        output: {
                          type: "error" as const,
                          error: {
                            error_class: "PyodideSandboxException",
                            message: err?.message || "Failed to execute in browser Python sandbox.",
                            line_number: null,
                            suggested_fix: "Restart the Python kernel or verify your dataset is loaded.",
                          },
                        },
                      }
                    : c
                ),
              }
        )
      );
      setKernelStatus("Idle");
      onCleanupController();
      return;
    }
  }

  // SQL execution via real DuckDB-WASM with clean server SQL failover
  if (cell.type === "sql") {
    try {
      const interpolated = interpolateSqlParams(cell.code, parameters);
      if (interpolated.missingParams.length > 0) {
        const missingList = interpolated.missingParams.map((m) => `{{${m}}}`).join(", ");
        setNotebooks((prev) =>
          prev.map((nb) =>
            nb.id !== activeNbId
              ? nb
              : {
                  ...nb,
                  cells: nb.cells.map((c) =>
                    c.id === cellId
                      ? {
                          ...c,
                          isExecuting: false,
                          output: {
                            type: "error" as const,
                            engine: "DuckDB-WASM",
                            error: {
                              error_class: "MissingParameterError",
                              message: `Undefined notebook parameter(s): ${missingList}`,
                              suggested_fix:
                                "Open the Parameters bar above and define a value for each {{parameter}} referenced in this query.",
                              line_number: null,
                            },
                          },
                        }
                      : c
                  ),
                }
          )
        );
        setKernelStatus("Idle");
        onCleanupController();
        return;
      }

      const datasetInfo = selectedDataset
        ? {
            id: selectedDataset.id,
            name: selectedDataset.name,
            rowCount:
              (selectedDataset as any).row_count ||
              (selectedDataset as any).rows ||
              resolvedRows?.length ||
              0,
            sizeBytes:
              (selectedDataset as any).size_bytes ||
              Math.max(1024, (resolvedRows?.length || 1) * 256),
            storageType: (selectedDataset as any).storage_type || "local_wasm",
            remoteWarehouseUrl: (selectedDataset as any).remote_warehouse_url,
          }
        : undefined;

      const routerResult = await AdaptiveQueryRouter.execute(interpolated.sql, datasetInfo, resolvedRows);

      if (controller.signal.aborted) {
        onCleanupController();
        setKernelStatus("Idle");
        return;
      }

      const durationMs = Math.round(routerResult.durationMs || performance.now() - startTime);
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

      setCellExecutionMeta((prev) => ({
        ...prev,
        [cellId]: {
          durationMs,
          timestamp,
          executionCount,
          lastExecutedCode: cell.code,
        },
      }));

      const engineLabel =
        routerResult.engine === "DuckDB-WASM-Vectorized"
          ? "DuckDB-WASM"
          : routerResult.engine === "Server-OLAP-Streaming"
            ? "Server SQL"
            : routerResult.engine;

      onRecordHistory?.({
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        cellId,
        cellType: "sql",
        snippet:
          interpolated.sql
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 72) || "(empty SQL)",
        code: cell.code,
        durationMs,
        rowCount: routerResult.success ? routerResult.rowCount ?? routerResult.rows?.length ?? 0 : undefined,
        status: routerResult.success ? "success" : "error",
        engine: engineLabel,
        timestamp,
      });

      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : {
                ...nb,
                cells: nb.cells.map((c) => {
                  if (c.id !== cellId) return c;

                  if (!routerResult.success) {
                    return {
                      ...c,
                      isExecuting: false,
                      output: {
                        type: "error" as const,
                        engine: engineLabel,
                        error: {
                          error_class: "SQLQueryError",
                          message: routerResult.error || "SQL query execution failed.",
                          suggested_fix:
                            "Query against table `dataset` (or any mounted table listed in Schema Explorer) and verify column names.",
                          line_number: null,
                        },
                      },
                    };
                  }

                  const rows = Array.isArray(routerResult.rows) ? routerResult.rows : [];
                  const columns =
                    routerResult.columns && routerResult.columns.length > 0
                      ? routerResult.columns
                      : rows.length > 0
                        ? Object.keys(rows[0])
                        : [];

                  const paramSuffix =
                    interpolated.appliedCount > 0 ? ` · ${interpolated.appliedCount} param(s) applied` : "";

                  return {
                    ...c,
                    isExecuting: false,
                    output: {
                      type: "table" as const,
                      data: rows,
                      rows,
                      columns,
                      rowCount: routerResult.rowCount ?? rows.length,
                      engine: engineLabel,
                      text: `${rows.length.toLocaleString()} rows in ${durationMs}ms (${engineLabel})${paramSuffix} — bound in Python as sql_df`,
                    },
                  };
                }),
              }
        )
      );

      if (routerResult.success && Array.isArray(routerResult.rows)) {
        const cols =
          routerResult.columns && routerResult.columns.length > 0
            ? routerResult.columns
            : routerResult.rows.length > 0
              ? Object.keys(routerResult.rows[0])
              : [];
        onSqlResultRows?.(routerResult.rows, cols);
      }

      setKernelStatus("Idle");
      onCleanupController();
      return;
    } catch (sqlErr: any) {
      onToastError(sqlErr?.message || "SQL execution failed.");
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id !== activeNbId
            ? nb
            : {
                ...nb,
                cells: nb.cells.map((c) =>
                  c.id === cellId
                    ? {
                        ...c,
                        isExecuting: false,
                        output: {
                          type: "error" as const,
                          error: {
                            error_class: "SQLQueryError",
                            message: sqlErr?.message || "SQL execution failed.",
                            line_number: null,
                            suggested_fix: "Check SQL syntax and verify a dataset is attached.",
                          },
                        },
                      }
                    : c
                ),
              }
        )
      );
      setKernelStatus("Idle");
      onCleanupController();
      return;
    }
  }

  // Fallback for any unhandled cell type via authenticated backend route
  try {
    const response = await fetch("/api/v1/notebook/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({
        code: cell.code,
        type: cell.type,
        datasetId: selectedDatasetId || "none",
        datasetName: selectedDataset?.name || "dataset",
        datasetRows: resolvedRows?.slice(0, 5000),
      }),
    });

    const result = await response.json();
    if (!result.success || !result.data) {
      throw new Error(result.error || "Cell execution failed.");
    }

    const kernelPayload = result.data;
    const durationMs = Math.round(performance.now() - startTime);
    setCellExecutionMeta((prev) => ({
      ...prev,
      [cellId]: {
        durationMs,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        executionCount,
        lastExecutedCode: cell.code,
      },
    }));

    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id !== activeNbId
          ? nb
          : {
              ...nb,
              cells: nb.cells.map((c) => {
                if (c.id !== cellId) return c;
                if (kernelPayload.outputType === "error") {
                  return {
                    ...c,
                    isExecuting: false,
                    output: {
                      type: "error" as const,
                      error: kernelPayload.error,
                      text: kernelPayload.text || kernelPayload.error?.message,
                    },
                  };
                }
                if (kernelPayload.outputType === "table") {
                  const rows = Array.isArray(kernelPayload.data) ? kernelPayload.data : [];
                  return {
                    ...c,
                    isExecuting: false,
                    output: {
                      type: "table" as const,
                      data: rows,
                      rows,
                      columns: result.columns || Object.keys(rows[0] || {}),
                      rowCount: rows.length,
                      engine: "Server Kernel",
                    },
                  };
                }
                return {
                  ...c,
                  isExecuting: false,
                  output: {
                    type: "text" as const,
                    text: kernelPayload.text || "",
                    engine: "Server Kernel",
                  },
                };
              }),
            }
      )
    );
  } catch (err: any) {
    if (err?.name !== "AbortError") {
      onToastError(err?.message || "Execution error.");
    }
  } finally {
    onCleanupController();
    setKernelStatus("Idle");
  }
}

/**
 * Computes a real DuckDB EXPLAIN physical query plan for a SQL cell (with parameter interpolation).
 */
export async function explainSqlCell(
  sqlQuery: string,
  datasetRows?: Record<string, any>[],
  datasetName?: string,
  parameters: NotebookParameter[] = []
): Promise<{ success: boolean; plan?: string; error?: string }> {
  const { sql: interpolatedSql, missingParams } = interpolateSqlParams(sqlQuery, parameters);
  if (missingParams.length > 0) {
    return {
      success: false,
      error: `Define parameter(s) ${missingParams.map((m) => `{{${m}}}`).join(", ")} before running EXPLAIN.`,
    };
  }
  const cleanSql = interpolatedSql.trim().replace(/;+$/, "");
  if (!cleanSql) {
    return { success: false, error: "Write a SQL query before running EXPLAIN." };
  }
  try {
    if (datasetRows && datasetRows.length > 0) {
      await duckdbEngine.registerDatasetAliases(datasetRows, datasetName);
    }
    const plan = await duckdbEngine.explain(cleanSql);
    return { success: true, plan };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to generate DuckDB EXPLAIN plan." };
  }
}

/**
 * Lightweight RFC-4180 compliant CSV parser for instant local CSV loading inside Python & SQL Studio.
 */
export function parseStudioCsvText(csvText: string, maxRows = 15000): Record<string, any>[] {
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curField = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          curField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        curField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      curRow.push(curField);
      curField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && csvText[i + 1] === "\n") i++;
      curRow.push(curField);
      curField = "";
      if (curRow.some((cell) => cell.trim() !== "")) {
        rows.push(curRow);
        if (rows.length > maxRows) break;
      }
      curRow = [];
    } else {
      curField += ch;
    }
  }
  if (curField.length > 0 || curRow.length > 0) {
    curRow.push(curField);
    if (curRow.some((cell) => cell.trim() !== "")) {
      rows.push(curRow);
    }
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h, idx) => h.trim() || `column_${idx + 1}`);
  return rows.slice(1).map((vals) => {
    const obj: Record<string, any> = {};
    headers.forEach((h, idx) => {
      const raw = (vals[idx] ?? "").trim();
      if (raw === "") {
        obj[h] = null;
      } else if (raw === "true" || raw === "false") {
        obj[h] = raw === "true";
      } else {
        const cleaned = raw.replace(/[$,£€¥%\s,]/g, "");
        const num = Number(cleaned);
        obj[h] = cleaned !== "" && !Number.isNaN(num) && /^[-+]?\d*\.?\d+$/.test(cleaned) ? num : raw;
      }
    });
    return obj;
  });
}
