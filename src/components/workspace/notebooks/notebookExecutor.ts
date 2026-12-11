import { pyodideSandbox } from "@/lib/pyodideSandbox";
import { AdaptiveQueryRouter } from "@/lib/adaptiveQueryRouter";
import type { Cell, Notebook } from "@/stores/workspaceStore";

export interface RunCellParams {
  cellId: string;
  activeNb: Notebook;
  activeNbId: string;
  selectedDatasetId: string;
  selectedDataset: any;
  accessToken?: string;
  controller: AbortController;
  setNotebooks: (updater: Notebook[] | ((prev: Notebook[]) => Notebook[])) => void;
  setMarkdownEditModes: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setCellExecutionMeta: React.Dispatch<
    React.SetStateAction<Record<string, { durationMs: number; timestamp: string }>>
  >;
  setKernelVariables: (vars: any) => void;
  setKernelStatus: (status: "Idle" | "Busy" | "Restarting" | "Error") => void;
  onToastError: (msg: string) => void;
  onCleanupController: () => void;
}

export async function runNotebookCell({
  cellId,
  activeNb,
  activeNbId,
  selectedDatasetId,
  selectedDataset,
  accessToken,
  controller,
  setNotebooks,
  setMarkdownEditModes,
  setCellExecutionMeta,
  setKernelVariables,
  setKernelStatus,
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

  // Toggle markdown to rendered view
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
      const datasetRows =
        (selectedDataset as any)?.sample_rows || (selectedDataset as any)?.preview_data || undefined;
      const pyResult = await pyodideSandbox.execute(cellId, cell.code, datasetRows);

      const endTime = performance.now();
      const execTime = ((endTime - startTime) / 1000).toFixed(2);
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
                      executionTime: execTime + "s",
                      output: {
                        type: "error" as const,
                        error: {
                          error_class: "SecuritySandboxViolation",
                          message: pyResult.error || "Blocked dangerous system access attempt.",
                          line_number: null,
                          suggested_fix:
                            "System syscalls (os, sys, subprocess, socket, ctypes, raw I/O) are blocked by the Zero-Trust Pyodide sandbox. Use pandas, numpy, scipy, and matplotlib for data science computations.",
                        },
                      },
                    };
                  }

                  if (!pyResult.success) {
                    return {
                      ...c,
                      isExecuting: false,
                      executionTime: execTime + "s",
                      output: {
                        type: "error" as const,
                        error: {
                          error_class: "PythonRuntimeError",
                          message: pyResult.error || "Runtime execution failed",
                          line_number: null,
                          suggested_fix: "Check your Python syntax, variable names, and dataset references.",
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
                      executionTime: execTime + "s",
                      output: {
                        type: "chart" as const,
                        images: cleanFigures,
                        text: pyResult.stdout || "",
                      },
                    };
                  }

                  return {
                    ...c,
                    isExecuting: false,
                    executionTime: execTime + "s",
                    output: {
                      type: "text" as const,
                      text:
                        (pyResult.stdout + "\n" + (pyResult.result || "")).trim() ||
                        "Executed successfully in browser WASM sandbox.",
                    },
                  };
                }),
              }
        )
      );

      if (pyResult.variables) {
        setKernelVariables(pyResult.variables as any);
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
                            message: err.message || "Failed to execute in isolated sandbox.",
                            line_number: null,
                            suggested_fix: "Verify dataset structure and ensure code completes within sandbox timeout.",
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

  // SQL execution via Adaptive Query Pushdown Router
  if (cell.type === "sql") {
    try {
      const datasetRows =
        (selectedDataset as any)?.sample_rows ||
        (selectedDataset as any)?.preview_data ||
        (selectedDataset as any)?.rows ||
        undefined;
      const datasetInfo = selectedDataset
        ? {
            id: selectedDataset.id,
            name: selectedDataset.name,
            rowCount: (selectedDataset as any).row_count || datasetRows?.length || 10000,
            sizeBytes: (selectedDataset as any).size_bytes || 5000000,
            storageType: (selectedDataset as any).storage_type || "local_wasm",
            remoteWarehouseUrl: (selectedDataset as any).remote_warehouse_url,
          }
        : undefined;

      const routerResult = await AdaptiveQueryRouter.execute(cell.code, datasetInfo, datasetRows);
      const durationMs = routerResult.durationMs || Math.round(performance.now() - startTime);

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

                  if (!routerResult.success) {
                    return {
                      ...c,
                      isExecuting: false,
                      executionTime: `${(durationMs / 1000).toFixed(2)}s`,
                      output: {
                        type: "error" as const,
                        error: {
                          error_class: "SQLQueryError",
                          message: routerResult.error || "Query execution failed.",
                          suggested_fix: "Check your SQL table alias and clause syntax.",
                          line_number: null,
                        },
                      },
                    };
                  }

                  if (routerResult.columns && routerResult.rows) {
                    return {
                      ...c,
                      isExecuting: false,
                      executionTime: `${(durationMs / 1000).toFixed(2)}s`,
                      output: {
                        type: "table" as const,
                        columns: routerResult.columns,
                        rows: routerResult.rows,
                        text: `[${
                          routerResult.engine === "remote_pushdown"
                            ? "⚡ Remote Warehouse Pushdown"
                            : "🦆 DuckDB-WASM Local"
                        }] ${routerResult.rowCount} rows retrieved in ${durationMs}ms.`,
                      },
                    };
                  }

                  return {
                    ...c,
                    isExecuting: false,
                    executionTime: `${(durationMs / 1000).toFixed(2)}s`,
                    output: {
                      type: "text" as const,
                      text: `Executed successfully via ${routerResult.engine}.`,
                    },
                  };
                }),
              }
        )
      );

      setKernelStatus("Idle");
      onCleanupController();
      return;
    } catch (sqlErr: any) {
      console.warn("Adaptive router fallback to backend kernel:", sqlErr);
    }
  }

  // Fallback: Backend execution engine
  try {
    const response = await fetch("/api/v1/notebook/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken || ""}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        code: cell.code,
        type: cell.type,
        datasetId: selectedDatasetId,
      }),
    });

    const result = await response.json();
    if (!result.success || !result.data) {
      throw new Error(result.error || "Failed to execute cell inside active Python kernel.");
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
                let finalOutput: any = null;

                if (kernelPayload.outputType === "error") {
                  finalOutput = {
                    type: "error",
                    error: kernelPayload.error,
                    text: kernelPayload.text || kernelPayload.error?.message,
                  };
                  onToastError(`Cell execution failed with Python ${kernelPayload.error?.error_class || "Exception"}`);
                } else if (kernelPayload.outputType === "chart") {
                  finalOutput = {
                    type: "chart",
                    images: kernelPayload.images,
                    text: kernelPayload.text,
                  };
                } else if (kernelPayload.outputType === "table") {
                  finalOutput = {
                    type: "table",
                    data: kernelPayload.data,
                  };
                } else {
                  finalOutput = {
                    type: "text",
                    text: kernelPayload.text,
                  };
                }

                return { ...c, isExecuting: false, output: finalOutput };
              }),
            }
      )
    );

    if (kernelPayload.variables && Object.keys(kernelPayload.variables).length > 0) {
      setKernelVariables(kernelPayload.variables);
    }
  } catch (err: any) {
    if (err.name === "AbortError") {
      return;
    }
    console.error(err);
    onToastError(err.message || "Execution process encountered a connection error.");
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
                        type: "error",
                        error: {
                          error_class: "NetworkConnectionError",
                          message: err.message || "Failed to contact the backend Python kernel wrapper service.",
                          line_number: null,
                          suggested_fix: "Ensure your dev server is running and database configuration is set.",
                        },
                      },
                    }
                  : c
              ),
            }
      )
    );
  } finally {
    onCleanupController();
    const stillExecuting = activeNb.cells.some((c) => c.id !== cellId && c.isExecuting);
    if (!stillExecuting) {
      setKernelStatus("Idle");
    }
  }
}
