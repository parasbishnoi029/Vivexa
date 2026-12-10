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
  executionMs: number;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Persistent Python 3.11 Scientific Calculation Engine.
 * Maintains a long-lived Python worker process communicating over JSON-Lines IPC
 * to eliminate per-request subprocess spawn and /tmp disk overhead while supporting 100,000+ rows.
 */
export class PythonCalculationEngine {
  private static readonly PYTHON_TIMEOUT_MS = 25000;
  private static worker: ChildProcessWithoutNullStreams | null = null;
  private static pending = new Map<string, PendingRequest>();
  private static reqCounter = 0;

  private static ensureWorker(): ChildProcessWithoutNullStreams {
    if (this.worker && !this.worker.killed && this.worker.exitCode === null) {
      return this.worker;
    }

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

    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        const reqId = String(msg.id || "");
        const entry = this.pending.get(reqId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(reqId);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error || "Python worker computation error"));
        }
      } catch {
        // ignore non-JSON lines
      }
    });

    child.on("close", () => {
      this.worker = null;
      for (const [, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error("Python scientific worker process exited unexpectedly."));
      }
      this.pending.clear();
    });

    child.on("error", (err) => {
      this.worker = null;
      for (const [, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(err);
      }
      this.pending.clear();
    });

    this.worker = child;
    return child;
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
        // Fallback seamlessly to local persistent Python worker if FastAPI container is booting
      }
    }

    const worker = this.ensureWorker();
    const id = `req_${++this.reqCounter}_${Date.now()}`;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Python worker action '${action}' timed out after ${this.PYTHON_TIMEOUT_MS}ms.`));
      }, this.PYTHON_TIMEOUT_MS);

      this.pending.set(id, { resolve, reject, timer });

      try {
        worker.stdin.write(JSON.stringify({ id, action, payload }) + "\n");
      } catch (err: any) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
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
