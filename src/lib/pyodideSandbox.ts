/**
 * Vivexa Pyodide Sandbox Client
 * Manages the isolated in-browser Pyodide worker, runtime status, dataset/SQL handoff,
 * variable inspection, and package installation.
 */

import { useAuthStore } from "@/stores/authStore";
import { clientLogger } from "@/lib/clientLogger";

export type PyodideRuntimeStatus = "uninitialized" | "loading" | "ready" | "error";

export interface PyodideVariableInfo {
  name: string;
  type: string;
  value: string;
  summary?: string;
  size?: any;
}

export interface PyodideExecutionResult {
  id: string;
  success: boolean;
  stdout?: string;
  stderr?: string;
  result?: string;
  tableData?: Record<string, any>[];
  columns?: string[];
  totalRows?: number;
  figures?: string[];
  variables?: Record<string, PyodideVariableInfo>;
  executionTime?: string;
  engine?: string;
  error?: string;
  securityBlocked?: boolean;
}

export interface PyodideExecuteOptions {
  datasetKey?: string;
  datasetName?: string;
  sqlRows?: Record<string, any>[];
  sqlKey?: string;
  params?: Record<string, string | number>;
}

export interface SandboxPolicyConfig {
  name: string;
  version: string;
  isolationLevel: "Zero-Trust WASM Sandbox" | "Process-Isolated Worker";
  allowedPackages: string[];
  blockedSyscalls: string[];
  maxExecutionTimeoutMs: number;
  coldBootTimeoutMs: number;
  memoryBoundaryMB: number;
}

export const PYODIDE_SANDBOX_POLICY: SandboxPolicyConfig = {
  name: "Vivexa Pyodide Zero-Trust Sandbox",
  version: "v0.25.0-WASM",
  isolationLevel: "Zero-Trust WASM Sandbox",
  allowedPackages: ["pandas", "numpy", "matplotlib", "scipy", "statistics", "math", "json", "datetime", "re"],
  blockedSyscalls: ["os.system", "os.popen", "subprocess", "socket", "urllib", "requests", "ctypes", "raw filesystem write"],
  maxExecutionTimeoutMs: 20000,
  coldBootTimeoutMs: 65000,
  memoryBoundaryMB: 512,
};

type StatusListener = (status: PyodideRuntimeStatus, detail?: string) => void;

class PyodideSandboxManager {
  private worker: Worker | null = null;
  private workerSpawned: boolean = false;
  private runtimeStatus: PyodideRuntimeStatus = "uninitialized";
  private runtimeDetail: string = "Initializing Python runtime";
  private installedPackages: string[] = ["pandas", "numpy", "matplotlib", "scipy"];
  private statusListeners: Set<StatusListener> = new Set();
  private activePendingCallbacks: Map<string, (result: any) => void> = new Map();
  private readyResolvers: Array<(ready: boolean) => void> = [];

  constructor() {
    if (typeof window !== "undefined") {
      this.initWorker();
    }
  }

  private setStatus(status: PyodideRuntimeStatus, detail?: string) {
    this.runtimeStatus = status;
    if (detail !== undefined) {
      this.runtimeDetail = detail;
    }
    this.statusListeners.forEach((listener) => {
      try {
        listener(status, this.runtimeDetail);
      } catch {
        // ignore listener errors
      }
    });
    if (status === "ready" || status === "error") {
      const resolvers = this.readyResolvers.splice(0, this.readyResolvers.length);
      resolvers.forEach((resolve) => resolve(status === "ready"));
    }
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.runtimeStatus, this.runtimeDetail);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public getRuntimeStatus(): { status: PyodideRuntimeStatus; detail: string } {
    return { status: this.runtimeStatus, detail: this.runtimeDetail };
  }

  public getInstalledPackages(): string[] {
    return [...this.installedPackages];
  }

  private initWorker() {
    try {
      if (this.worker) {
        this.worker.terminate();
      }
      this.worker = new Worker("/pythonWorker.js");
      this.workerSpawned = true;
      this.setStatus("loading", "Loading Python WASM runtime...");

      this.worker.onmessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data) return;

        if (data.type === "status") {
          if (Array.isArray(data.installedPackages)) {
            this.installedPackages = data.installedPackages;
          }
          if (data.status === "ready") {
            this.setStatus("ready", data.detail || "Python WASM kernel ready");
          } else if (data.status === "error") {
            this.setStatus("error", data.detail || "Python runtime error");
          } else {
            this.setStatus("loading", data.detail || "Loading Python runtime...");
          }
          return;
        }

        if (Array.isArray(data.installedPackages)) {
          this.installedPackages = data.installedPackages;
        }

        if (data.id && this.activePendingCallbacks.has(data.id)) {
          const cb = this.activePendingCallbacks.get(data.id);
          this.activePendingCallbacks.delete(data.id);
          cb?.(data);
        }
      };

      this.worker.onerror = (err) => {
        clientLogger.error("pyodide.worker_error", { error: err?.message || "Python worker crashed" });
        this.setStatus("error", err?.message || "Python worker crashed");
      };
    } catch (e: any) {
      clientLogger.warn("pyodide.worker_spawn_failed", { error: e?.message || String(e) });
      this.worker = null;
      this.workerSpawned = false;
      this.setStatus("error", e?.message || "Web Workers unavailable");
    }
  }

  public isWorkerReady(): boolean {
    return this.workerSpawned && this.runtimeStatus === "ready";
  }

  /**
   * Ensures the worker has finished cold-booting Pyodide before cell execution timeout begins.
   */
  public async waitUntilReady(): Promise<boolean> {
    if (!this.worker || !this.workerSpawned) {
      this.initWorker();
    }
    if (!this.worker || !this.workerSpawned) return false;
    if (this.runtimeStatus === "ready") return true;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, PYODIDE_SANDBOX_POLICY.coldBootTimeoutMs);

      const finish = (ok: boolean) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(ok);
        }
      };

      this.readyResolvers.push(finish);

      // Ping worker in case it became ready before listener attached
      const pingId = `ping-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      this.activePendingCallbacks.set(pingId, (res) => {
        if (res?.ready) {
          this.setStatus("ready", "Python WASM kernel ready");
          finish(true);
        }
      });
      try {
        this.worker?.postMessage({ id: pingId, action: "ping" });
      } catch {
        finish(false);
      }
    });
  }

  /**
   * Runs Python code inside the isolated browser Pyodide WASM sandbox.
   * Waits for cold boot separately so first execution never times out while downloading Pyodide.
   */
  public async execute(
    cellId: string,
    code: string,
    dataset?: Record<string, any>[],
    options?: PyodideExecuteOptions
  ): Promise<PyodideExecutionResult> {
    if (!this.worker || !this.workerSpawned) {
      this.initWorker();
    }

    if (!this.worker || !this.workerSpawned) {
      return this.executeServerContainer(cellId, code, dataset);
    }

    // Wait for cold Pyodide boot before starting the 20s per-cell timer
    if (this.runtimeStatus !== "ready") {
      const booted = await this.waitUntilReady();
      if (!booted) {
        return {
          id: cellId,
          success: false,
          error:
            "Python WASM runtime took too long to initialize (check network access to jsdelivr CDN). Click Restart Kernel to retry.",
          executionTime: "0.00s",
          engine: "Pyodide WASM",
        };
      }
    }

    const requestId = `${cellId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    return new Promise<PyodideExecutionResult>((resolve) => {
      let isTimedOut = false;
      const timeoutId = setTimeout(() => {
        isTimedOut = true;
        this.activePendingCallbacks.delete(requestId);
        // Recycle hung worker (e.g. infinite loop) cleanly
        this.initWorker();
        resolve({
          id: cellId,
          success: false,
          error: `Execution timed out after ${PYODIDE_SANDBOX_POLICY.maxExecutionTimeoutMs / 1000}s. The browser Python sandbox was recycled to protect memory.`,
          executionTime: `${PYODIDE_SANDBOX_POLICY.maxExecutionTimeoutMs / 1000}s`,
          engine: "Pyodide WASM",
        });
      }, PYODIDE_SANDBOX_POLICY.maxExecutionTimeoutMs);

      this.activePendingCallbacks.set(requestId, (result: PyodideExecutionResult) => {
        if (isTimedOut) return;
        clearTimeout(timeoutId);

        if (result.securityBlocked) {
          resolve({ ...result, id: cellId });
          return;
        }

        // Only fail over to optional E2B server container if browser WASM/Worker itself errored
        if (!result.success && result.error && /worker|wasm|csp|script-src|loadpyodide/i.test(result.error)) {
          this.executeServerContainer(cellId, code, dataset)
            .then(resolve)
            .catch(() => resolve({ ...result, id: cellId }));
          return;
        }

        resolve({ ...result, id: cellId });
      });

      try {
        this.worker!.postMessage({
          id: requestId,
          code,
          dataset: dataset?.slice(0, 5000),
          datasetKey: options?.datasetKey,
          datasetName: options?.datasetName,
          sqlRows: options?.sqlRows?.slice(0, 5000),
          sqlKey: options?.sqlKey,
          params: options?.params,
        });
      } catch (postErr) {
        clearTimeout(timeoutId);
        this.activePendingCallbacks.delete(requestId);
        clientLogger.warn("pyodide.post_message_failed", { error: postErr instanceof Error ? postErr.message : String(postErr) });
        this.executeServerContainer(cellId, code, dataset).then(resolve);
      }
    });
  }

  /**
   * Installs a Python package directly into the in-browser Pyodide WASM runtime via loadPackage / micropip.
   */
  public async installPackage(
    packageName: string
  ): Promise<{ success: boolean; packageName: string; installedPackages: string[]; error?: string }> {
    const cleanPkg = packageName.trim();
    if (!cleanPkg) {
      return { success: false, packageName: cleanPkg, installedPackages: this.getInstalledPackages(), error: "Package name is required." };
    }

    const booted = await this.waitUntilReady();
    if (!booted || !this.worker) {
      return {
        success: false,
        packageName: cleanPkg,
        installedPackages: this.getInstalledPackages(),
        error: "Python runtime is not ready yet. Please wait for initialization to finish.",
      };
    }

    const reqId = `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.activePendingCallbacks.delete(reqId);
        resolve({
          success: false,
          packageName: cleanPkg,
          installedPackages: this.getInstalledPackages(),
          error: `Timed out while installing "${cleanPkg}".`,
        });
      }, 45000);

      this.activePendingCallbacks.set(reqId, (res) => {
        clearTimeout(timer);
        if (Array.isArray(res.installedPackages)) {
          this.installedPackages = res.installedPackages;
        }
        resolve({
          success: Boolean(res.success),
          packageName: cleanPkg,
          installedPackages: this.getInstalledPackages(),
          error: res.error,
        });
      });

      this.worker!.postMessage({
        id: reqId,
        action: "install_package",
        packageName: cleanPkg,
      });
    });
  }

  /**
   * Optional enterprise cloud failover: executes Python in an isolated E2B Firecracker MicroVM
   * only if E2B_API_KEY is configured on the server and client browser blocks WebAssembly/Workers.
   */
  public async executeServerContainer(
    cellId: string,
    code: string,
    dataset?: Record<string, any>[]
  ): Promise<PyodideExecutionResult> {
    const startTime = performance.now();
    try {
      const token = useAuthStore.getState().session?.access_token;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const resp = await fetch("/api/v1/enterprise-compute/python/execute", {
        method: "POST",
        headers,
        body: JSON.stringify({ code, dataset: dataset?.slice(0, 1000) }),
      });

      const resData = await resp.json().catch(() => ({}));
      const duration = ((performance.now() - startTime) / 1000).toFixed(2);

      if (resp.ok && resData.success !== false) {
        return {
          id: cellId,
          success: true,
          stdout: resData.stdout || "",
          stderr: resData.stderr,
          result: resData.data ? JSON.stringify(resData.data) : undefined,
          figures: resData.images || [],
          variables: resData.variables || {},
          executionTime: `${duration}s`,
          engine: resData.engine || "E2B Cloud Sandbox",
          securityBlocked: Boolean(resData.metrics?.astSecurityPassed === false),
        };
      }

      return {
        id: cellId,
        success: false,
        error:
          resData.error ||
          "Browser Pyodide WebAssembly worker could not initialize and server E2B MicroVM is not configured.",
        executionTime: `${duration}s`,
        engine: resData.engine || "Pyodide WASM",
        securityBlocked: Boolean(resData.metrics?.astSecurityPassed === false),
      };
    } catch (err: any) {
      clientLogger.warn("pyodide.e2b_failover_unavailable", { error: err?.message || String(err) });
    }

    const duration = ((performance.now() - startTime) / 1000).toFixed(2);
    return {
      id: cellId,
      success: false,
      error: "Client Pyodide WebAssembly worker was unavailable and no cloud sandbox is configured.",
      executionTime: `${duration}s`,
    };
  }

  /**
   * Resets Python user variables cleanly without terminating the loaded WASM packages.
   */
  public async resetSandbox(): Promise<boolean> {
    if (!this.worker) {
      this.initWorker();
      return true;
    }
    return new Promise<boolean>((resolve) => {
      const resetId = `reset-${Date.now()}`;
      const timer = setTimeout(() => {
        this.activePendingCallbacks.delete(resetId);
        this.initWorker();
        resolve(true);
      }, 5000);

      this.activePendingCallbacks.set(resetId, (res) => {
        clearTimeout(timer);
        resolve(Boolean(res?.success));
      });
      this.worker?.postMessage({
        id: resetId,
        action: "reset",
      });
    });
  }
}

export const pyodideSandbox = new PyodideSandboxManager();
