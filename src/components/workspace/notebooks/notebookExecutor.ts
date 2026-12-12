import { pyodideSandbox } from "@/lib/pyodideSandbox";
import { AdaptiveQueryRouter } from "@/lib/adaptiveQueryRouter";
import type { KernelStatus, Notebook, VariableInfo } from "@/stores/workspaceStore";

export interface RunCellParams {
  cellId: string;
  activeNb: Notebook;
  activeNbId: string;
  selectedDatasetId: string;
  selectedDataset: any;
  datasetRows?: Record<string, any>[];
  lastSqlRows?: Record<string, any>[];
  lastSqlKey?: string;
  accessToken?: string;
  controller: AbortController;
  setNotebooks: (updater: Notebook[] | ((prev: Notebook[]) => Notebook[])) => void;
  setMarkdownEditModes: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setCellExecutionMeta: React.Dispatch<
    React.SetStateAction<Record<string, { durationMs: number; timestamp: string }>>
  >;
  setKernelVariables: (vars: Record<string, VariableInfo>) => void;
  setKernelStatus: (status: KernelStatus) => void;
  onSqlResultRows?: (rows: Record<string, any>[], columns: string[]) => void;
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
  accessToken,
  controller,
  setNotebooks,
  setMarkdownEditModes,
  setCellExecutionMeta,
  setKernelVariables,
  setKernelStatus,
  onSqlResultRows,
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
      });

      if (controller.signal.aborted) {
        onCleanupController();
        setKernelStatus("Idle");
        return;
      }

      const endTime = performance.now();
      const durationMs = Math.round(endTime - startTime);

      setCellExecutionMeta((prev) => ({
        ...prev,
        [cellId]: { durationMs, timestamp: new Date().toLocaleTimeString() },
      }));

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
                    return {
                      ...c,
                      isExecuting: false,
                      output: {
                        type: "chart" as const,
                        images: cleanFigures,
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

      const routerResult = await AdaptiveQueryRouter.execute(cell.code, datasetInfo, resolvedRows);

      if (controller.signal.aborted) {
        onCleanupController();
        setKernelStatus("Idle");
        return;
      }

      const durationMs = Math.round(routerResult.durationMs || performance.now() - startTime);
      setCellExecutionMeta((prev) => ({
        ...prev,
        [cellId]: { durationMs, timestamp: new Date().toLocaleTimeString() },
      }));

      const engineLabel =
        routerResult.engine === "DuckDB-WASM-Vectorized"
          ? "DuckDB-WASM"
          : routerResult.engine === "Server-OLAP-Streaming"
            ? "Server SQL"
            : routerResult.engine;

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
                            "Query against table `dataset` (or `df` / `data`) and verify column names in the Schema Explorer.",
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
                      text: `${rows.length.toLocaleString()} rows in ${durationMs}ms (${engineLabel}) — available in Python as sql_df`,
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
      [cellId]: { durationMs, timestamp: new Date().toLocaleTimeString() },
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
