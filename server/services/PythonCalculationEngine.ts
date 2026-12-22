import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import path from "path";
import readline from "readline";

export interface PythonForecastResult {
  model_name: string;
  forecast: Array<{
    date: string;
    value: number;
    lower: number;
    upper: number;
  }>;
  fitted: number[];
  mae: number;
  rmse: number;
  mape: number;
  smape: number;
  wape: number;
  r2: number;
  naiveBaselineMape?: number | null;
  naiveBaselineSmape?: number | null;
  naiveBaselineRmse?: number | null;
  beatsNaiveBaseline?: boolean | null;
  naiveBaselineWarning?: string | null;
  parameters?: Record<string, any>;
}

export interface PythonNumericStatsResult {
  count: number;
  min: number;
  max: number;
  mean: number;
  std: number;
  median: number;
  q25: number;
  q75: number;
  iqr: number;
  skewness: number;
  kurtosis: number;
  zeroCount: number;
  negativeCount: number;
  outlierCount: number;
  outlierPercentage: number;
  variance: number;
  standardError: number;
  ciLower95: number;
  ciUpper95: number;
  mad: number;
  modifiedZOutlierCount: number;
  normalityPValue: number;
  trimmedMean10: number;
}

export interface PythonCorrelationResult {
  col1: string;
  col2: string;
  correlation: number;
  spearmanCorrelation: number;
  tStatistic?: number;
  pValue: number;
  fdrAdjustedQValue?: number;
  significantFdr05?: boolean;
  sampleSize?: number;
  strength: 'Strong Positive' | 'Moderate Positive' | 'Weak' | 'Moderate Negative' | 'Strong Negative';
}

export interface PythonAnovaResult {
  fStatistic: number;
  pValue: number;
  dfBetween: number;
  dfWithin: number;
  significant: boolean;
}

export interface VerifiedFactLineage {
  label: string;
  value: string;
  rawValue?: number;
  column?: string;
  formula?: string;
  pythonCode?: string;
  sqlQuery?: string;
  pValue?: number;
  sampleSize?: number;
}

export interface PythonDatasetSummaryResult {
  datasetName: string;
  totalRows: number;
  totalCols: number;
  completenessPct: number;
  duplicateRows: number;
  duplicatePct: number;
  avgOutlierPct: number;
  qualityScore: number;
  numericSummaries: Record<string, any>;
  categoricalSummaries: Record<string, any>;
  correlations: Array<{
    col1: string;
    col2: string;
    r: number;
    pValue: number;
    fdrAdjustedQValue?: number;
    sampleSize?: number;
    strength: string;
  }>;
  anomalies: string[];
  verifiedFacts: VerifiedFactLineage[];
  pythonSummary: string;
  executionMs: number;
}

export interface PythonPredictionResult {
  taskMode: "regression" | "classification";
  modelEngine: string;
  targetColumn: string;
  metrics: Record<string, any>;
  featureImportance: Array<{ name: string; importance: number }>;
  inferencePrediction: any;
  pythonSummary: string;
  splitBeforePreprocessing?: boolean;
  blockedLeakageColumns?: string[];
  leakageWarnings?: string[];
  executionMs: number;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface WorkerSlot {
  id: number;
  process: ChildProcessWithoutNullStreams;
  pending: Map<string, PendingRequest>;
  alive: boolean;
}

interface QueuedTask {
  action: string;
  payload: any;
  retriesLeft: number;
  resolve: (value: any) => void;
  reject: (err: Error) => void;
}

/**
 * Persistent Python 3.11 Scientific Calculation Engine.
 * Maintains a bounded pool of long-lived Python worker processes communicating over JSON-Lines IPC
 * with least-busy dispatch, bounded queueing, and automatic single retry on unexpected worker crash.
 */
export class PythonCalculationEngine {
  private static readonly PYTHON_TIMEOUT_MS = 25000;
  private static readonly MAX_QUEUE_SIZE = 64;
  private static readonly MAX_IN_FLIGHT_PER_WORKER = 4;
  private static readonly POOL_SIZE = Math.max(
    1,
    Math.min(4, Number(process.env.PYTHON_WORKER_POOL_SIZE || 2) || 2)
  );
  private static slots: WorkerSlot[] = [];
  private static queue: QueuedTask[] = [];
  private static reqCounter = 0;
  private static slotCounter = 0;
  private static shutdownHooked = false;

  private static ensureShutdownHook(): void {
    if (this.shutdownHooked) return;
    this.shutdownHooked = true;
    const cleanup = () => {
      for (const slot of this.slots) {
        slot.alive = false;
        try {
          slot.process.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
      this.slots = [];
    };
    process.once("SIGTERM", cleanup);
    process.once("SIGINT", cleanup);
    process.once("exit", cleanup);
  }

  private static spawnSlot(): WorkerSlot {
    this.ensureShutdownHook();
    const workerScript = path.join(process.cwd(), "server", "services", "scientific_worker.py");
    const child = spawn("python3", ["-u", workerScript], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
        LANG: "C.UTF-8",
        PYTHONUNBUFFERED: "1",
        PYTHONDONTWRITEBYTECODE: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const slot: WorkerSlot = {
      id: ++this.slotCounter,
      process: child,
      pending: new Map(),
      alive: true,
    };

    const failSlot = (reason: Error) => {
      if (!slot.alive) return;
      slot.alive = false;
      this.slots = this.slots.filter((s) => s.id !== slot.id);
      for (const [, entry] of slot.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(reason);
      }
      slot.pending.clear();
      this.drainQueue();
    };

    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        const reqId = String(msg.id || "");
        const entry = slot.pending.get(reqId);
        if (!entry) return;
        clearTimeout(entry.timer);
        slot.pending.delete(reqId);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error || "Python worker computation error"));
        }
      } catch {
        // ignore non-JSON lines
      } finally {
        this.drainQueue();
      }
    });

    child.on("close", () => {
      failSlot(new Error("Python scientific worker process exited unexpectedly."));
    });

    child.on("error", (err) => {
      failSlot(err instanceof Error ? err : new Error(String(err)));
    });

    this.slots.push(slot);
    return slot;
  }

  private static getAvailableSlot(): WorkerSlot | null {
    this.slots = this.slots.filter(
      (s) => s.alive && !s.process.killed && s.process.exitCode === null
    );
    if (this.slots.length < this.POOL_SIZE) {
      return this.spawnSlot();
    }
    let best: WorkerSlot | null = null;
    for (const slot of this.slots) {
      if (slot.pending.size >= this.MAX_IN_FLIGHT_PER_WORKER) continue;
      if (!best || slot.pending.size < best.pending.size) {
        best = slot;
      }
    }
    return best;
  }

  private static dispatchToSlot(slot: WorkerSlot, task: QueuedTask): void {
    const id = `req_${++this.reqCounter}_${Date.now()}`;
    const timer = setTimeout(() => {
      if (!slot.pending.has(id)) return;
      slot.pending.delete(id);
      task.reject(new Error(`Python worker action '${task.action}' timed out after ${this.PYTHON_TIMEOUT_MS}ms.`));

      // Terminate stuck worker process so runaway Python computations cannot starve CPU/memory
      if (slot.alive) {
        slot.alive = false;
        this.slots = this.slots.filter((s) => s.id !== slot.id);
        for (const [, pendingEntry] of slot.pending.entries()) {
          clearTimeout(pendingEntry.timer);
          pendingEntry.reject(new Error("Python scientific worker process exited unexpectedly."));
        }
        slot.pending.clear();
        try {
          slot.process.kill("SIGTERM");
          const killTimer = setTimeout(() => {
            try {
              if (slot.process.exitCode === null) slot.process.kill("SIGKILL");
            } catch {
              // ignore
            }
          }, 1500);
          if (typeof killTimer.unref === "function") killTimer.unref();
        } catch {
          // ignore
        }
      }
      this.drainQueue();
    }, this.PYTHON_TIMEOUT_MS);

    slot.pending.set(id, {
      resolve: task.resolve,
      reject: (err) => {
        const isWorkerCrash =
          err?.message?.includes("exited unexpectedly") && task.retriesLeft > 0;
        if (isWorkerCrash) {
          this.queue.unshift({
            ...task,
            retriesLeft: task.retriesLeft - 1,
          });
          this.drainQueue();
          return;
        }
        task.reject(err);
      },
      timer,
    });

    try {
      slot.process.stdin.write(JSON.stringify({ id, action: task.action, payload: task.payload }) + "\n");
    } catch (err: any) {
      clearTimeout(timer);
      slot.pending.delete(id);
      if (task.retriesLeft > 0) {
        this.queue.unshift({ ...task, retriesLeft: task.retriesLeft - 1 });
        this.drainQueue();
      } else {
        task.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  private static drainQueue(): void {
    while (this.queue.length > 0) {
      const slot = this.getAvailableSlot();
      if (!slot) return;
      const next = this.queue.shift();
      if (next) {
        this.dispatchToSlot(slot, next);
      }
    }
  }

  public static getPoolStats() {
    return {
      poolSize: this.POOL_SIZE,
      activeWorkers: this.slots.length,
      queuedTasks: this.queue.length,
      inFlightTasks: this.slots.reduce((sum, s) => sum + s.pending.size, 0),
    };
  }

  private static getRemoteWorkerUrl(): string | null {
    const raw = (process.env.SCIENTIFIC_WORKER_URL || "").trim().replace(/\/+$/, "");
    return raw.startsWith("http://") || raw.startsWith("https://") ? raw : null;
  }

  private static async callWorker<T>(action: string, payload: any): Promise<T> {
    const remoteUrl = this.getRemoteWorkerUrl();
    if (remoteUrl) {
      try {
        const resp = await fetch(`${remoteUrl}/compute/dispatch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, payload }),
          signal: AbortSignal.timeout(this.PYTHON_TIMEOUT_MS),
        });
        const json: any = await resp.json().catch(() => ({}));
        if (resp.ok && json?.ok) {
          return json.result as T;
        }
        if (resp.status >= 400 && resp.status < 500) {
          throw new Error(json?.detail || json?.error || `Scientific worker rejected action '${action}'`);
        }
      } catch (remoteErr: any) {
        if (remoteErr?.message?.includes("rejected action")) {
          throw remoteErr;
        }
        // Fallback cleanly to local bounded Python worker pool if FastAPI container is booting
      }
    }

    return new Promise<T>((resolve, reject) => {
      const task: QueuedTask = { action, payload, retriesLeft: 1, resolve, reject };
      const slot = this.getAvailableSlot();
      if (slot) {
        this.dispatchToSlot(slot, task);
        return;
      }
      if (this.queue.length >= this.MAX_QUEUE_SIZE) {
        reject(new Error(`Python worker pool queue is full (${this.MAX_QUEUE_SIZE}). Please retry shortly.`));
        return;
      }
      this.queue.push(task);
    });
  }

  public static async calculateForecast(
    dates: string[],
    values: number[],
    horizon: number,
    freq: string,
    confidenceInterval: number,
    modelPreference: string = "Auto Model Selector"
  ): Promise<PythonForecastResult> {
    return this.callWorker<PythonForecastResult>("forecast", {
      dates,
      values,
      horizon,
      freq,
      confidenceInterval,
      modelPreference,
    });
  }

  public static async calculateNumericStats(values: number[]): Promise<PythonNumericStatsResult> {
    return this.callWorker<PythonNumericStatsResult>("numeric_stats", { values });
  }

  public static async calculateCorrelations(
    columns: Record<string, number[]>
  ): Promise<PythonCorrelationResult[]> {
    return this.callWorker<PythonCorrelationResult[]>("correlations", columns);
  }

  public static async calculateANOVA(
    categories: string[],
    values: number[]
  ): Promise<PythonAnovaResult> {
    return this.callWorker<PythonAnovaResult>("anova", { categories, values });
  }

  public static async computeDatasetSummary(input: {
    datasetName?: string;
    rows?: Record<string, any>[];
    profile?: any;
    focusQuestion?: string;
  }): Promise<PythonDatasetSummaryResult> {
    const startMs = Date.now();
    // Scale up to 500,000 rows via compiled FastAPI Docker worker (or 100,000 via local daemon)
    const rowCap = this.getRemoteWorkerUrl() ? 500000 : 100000;
    const boundedRows = Array.isArray(input.rows) ? input.rows.slice(0, rowCap) : [];
    const res = await this.callWorker<Omit<PythonDatasetSummaryResult, "executionMs">>("dataset_summary", {
      datasetName: input.datasetName || input.profile?.datasetName || "Active Dataset",
      rows: boundedRows,
      profile: input.profile || null,
    });

    return {
      ...res,
      executionMs: Math.max(1, Date.now() - startMs),
    };
  }

  public static async computePredictionModel(input: {
    rows: Record<string, any>[];
    targetColumn: string;
    featureColumns: string[];
    modelType: string;
    inferenceInput?: Record<string, any>;
  }): Promise<PythonPredictionResult> {
    const startMs = Date.now();
    const rowCap = this.getRemoteWorkerUrl() ? 250000 : 50000;
    const boundedRows = Array.isArray(input.rows) ? input.rows.slice(0, rowCap) : [];
    const res = await this.callWorker<Omit<PythonPredictionResult, "executionMs">>("prediction_model", {
      rows: boundedRows,
      targetColumn: input.targetColumn,
      featureColumns: input.featureColumns,
      modelType: input.modelType,
      inferenceInput: input.inferenceInput || null,
    });

    return {
      ...res,
      executionMs: Math.max(1, Date.now() - startMs),
    };
  }
}
