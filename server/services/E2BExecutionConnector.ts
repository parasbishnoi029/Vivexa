import crypto from "crypto";
import { SandboxExecutionResult, SecurityASTGuard } from "./SandboxExecutionEngine";
import { logger } from "../utils/logger";

export interface E2BSandboxConfig {
  apiKey?: string;
  template?: "python3-datascience" | "python3-gpu" | "standard-microvm";
  timeoutSeconds?: number;
  memoryLimitMb?: number;
  cpuCount?: number;
  userId?: string;
  datasetPath?: string;
  datasetName?: string;
}

export interface E2BMicroVMPod {
  podId: string;
  status: "STARTING" | "READY" | "BUSY" | "TERMINATED";
  template: string;
  createdAt: string;
  allocatedMemoryMb: number;
  cpuCount: number;
  uptimeSeconds: number;
  isolationLevel: "Pyodide-Browser-WASM" | "E2B-Cloud-Sandbox";
}

/**
 * Isolated Remote MicroVM Python Execution Connector.
 *
 * Host-side Python subprocess spawning has been permanently removed from this module.
 * Untrusted user Python executes only in:
 *  1) Client-side browser Pyodide WebAssembly (default when E2B_API_KEY is unset), or
 *  2) Ephemeral remote E2B Firecracker MicroVMs via HTTPS REST API (when E2B_API_KEY is set).
 */
export class E2BExecutionConnector {
  private static readonly activePods: Map<string, E2BMicroVMPod> = new Map();
  private static readonly MAX_ACTIVE_PODS = 250;
  private static e2bApiKey: string = process.env.E2B_API_KEY || "";

  public static isHostSubprocessAllowed(): boolean {
    return false;
  }

  public static async getOrCreatePod(
    userId: string = "default_user",
    config?: E2BSandboxConfig
  ): Promise<E2BMicroVMPod> {
    const existingPod = this.activePods.get(userId);
    if (existingPod && existingPod.status === "READY") {
      this.activePods.delete(userId);
      this.activePods.set(userId, existingPod);
      return existingPod;
    }

    if (this.activePods.size >= this.MAX_ACTIVE_PODS) {
      const oldestKey = this.activePods.keys().next().value;
      if (oldestKey) this.activePods.delete(oldestKey);
    }

    const podId = `py-worker-${crypto.randomBytes(6).toString("hex")}`;
    const newPod: E2BMicroVMPod = {
      podId,
      status: "READY",
      template: config?.template || "python3-datascience",
      createdAt: new Date().toISOString(),
      allocatedMemoryMb: config?.memoryLimitMb || 512,
      cpuCount: config?.cpuCount || 2,
      uptimeSeconds: 0,
      isolationLevel: this.e2bApiKey ? "E2B-Cloud-Sandbox" : "Pyodide-Browser-WASM",
    };

    this.activePods.set(userId, newPod);
    return newPod;
  }

  /**
   * Executes Python inside an isolated remote E2B Firecracker MicroVM when E2B_API_KEY
   * is configured. Otherwise returns a directive to execute client-side in Pyodide WASM.
   */
  public static async executePython(
    code: string,
    options: E2BSandboxConfig = {}
  ): Promise<SandboxExecutionResult> {
    const startTime = performance.now();
    const timeoutMs = (options.timeoutSeconds || 20) * 1000;
    const userId = options.userId || "anonymous_user";

    const astValidation = SecurityASTGuard.validate(code, "python");
    if (!astValidation.valid) {
      return {
        success: false,
        outputType: "error",
        stdout: "",
        stderr:
          astValidation.reason ||
          "Security AST Guard Violation: Prohibited system call or unsafe primitive.",
        error: {
          error_class: "SecurityPolicyViolation",
          message: astValidation.reason || "Forbidden operation in Python sandbox",
          security_violation: true,
        },
        metrics: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
          memoryUsedMb: 0,
          sandboxTier: this.e2bApiKey ? "E2B-Cloud-Sandbox" : "Pyodide-Browser-WASM-Required",
          astSecurityPassed: false,
        },
      };
    }

    const pod = await this.getOrCreatePod(userId, options);
    pod.status = "BUSY";

    const configuredE2BKey = options.apiKey || this.e2bApiKey;
    if (configuredE2BKey && configuredE2BKey.trim().length > 5) {
      try {
        const createResp = await fetch("https://api.e2b.dev/sandboxes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": configuredE2BKey.trim(),
          },
          body: JSON.stringify({
            templateID: "code-interpreter-v1",
            timeout: Math.max(30, Math.min(300, Math.ceil(timeoutMs / 1000) + 15)),
          }),
          signal: AbortSignal.timeout(15000),
        });

        if (!createResp.ok) {
          const errText = await createResp.text();
          throw new Error(
            `E2B sandbox provisioning failed (HTTP ${createResp.status}): ${errText}`
          );
        }

        const sbData = (await createResp.json()) as {
          sandboxID?: string;
          clientID?: string;
        };
        const sandboxId = sbData.sandboxID;
        if (!sandboxId) {
          throw new Error("E2B sandbox API did not return a valid sandboxID.");
        }

        try {
          const execResp = await fetch(`https://49999-${sandboxId}.e2b.dev/execute`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, language: "python" }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          const execBody = (await execResp.json()) as any;
          const durationMs = Number((performance.now() - startTime).toFixed(2));
          pod.status = "READY";
          return {
            success: execResp.ok && !execBody.error,
            outputType: execBody.error ? "error" : "text",
            stdout: Array.isArray(execBody.logs?.stdout)
              ? execBody.logs.stdout.join("")
              : String(execBody.stdout || ""),
            stderr: Array.isArray(execBody.logs?.stderr)
              ? execBody.logs.stderr.join("")
              : String(execBody.stderr || ""),
            error: execBody.error
              ? {
                  error_class: execBody.error.name || "E2BExecutionError",
                  message: execBody.error.value || String(execBody.error),
                }
              : undefined,
            metrics: {
              executionTimeMs: durationMs,
              memoryUsedMb: 0,
              sandboxTier: "E2B-Cloud-Sandbox",
              astSecurityPassed: true,
            },
          };
        } finally {
          fetch(`https://api.e2b.dev/sandboxes/${sandboxId}`, {
            method: "DELETE",
            headers: { "X-API-Key": configuredE2BKey.trim() },
          }).catch((err) => {
            logger.warn({ err: err?.message || err, sandboxId }, "e2b_sandbox_cleanup_failed");
          });
        }
      } catch (e2bErr: any) {
        pod.status = "READY";
        return {
          success: false,
          outputType: "error",
          stdout: "",
          stderr: e2bErr?.message || "E2B Cloud Sandbox execution failed",
          error: {
            error_class: "E2BCloudSandboxError",
            message: e2bErr?.message || "E2B Cloud Sandbox execution failed",
            suggested_fix:
              "Verify E2B_API_KEY and network connectivity to api.e2b.dev, or unset E2B_API_KEY to run client-side in browser Pyodide WASM.",
          },
          metrics: {
            executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
            memoryUsedMb: 0,
            sandboxTier: "E2B-Cloud-Sandbox",
            astSecurityPassed: true,
          },
        };
      }
    }

    pod.status = "READY";
    return {
      success: false,
      outputType: "error",
      stdout: "",
      stderr:
        "Server-side arbitrary host Python execution is permanently disabled. Execute notebook cells inside the browser Pyodide WebAssembly sandbox (default) or configure E2B_API_KEY for isolated Firecracker MicroVMs.",
      error: {
        error_class: "PyodideBrowserSandboxRequired",
        message:
          "Arbitrary notebook Python runs in browser Pyodide WebAssembly by default. Configure E2B_API_KEY for isolated cloud MicroVM execution.",
        suggested_fix:
          "Run Python cells in the browser Pyodide WASM runtime or configure E2B_API_KEY in server environment variables.",
        security_violation: false,
      },
      metrics: {
        executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
        memoryUsedMb: 0,
        sandboxTier: "Pyodide-Browser-WASM-Required",
        astSecurityPassed: true,
      },
    };
  }

  public static getPodFleetStatus() {
    const isE2BConfigured = Boolean(this.e2bApiKey && this.e2bApiKey.length > 5);
    const connectorTier = isE2BConfigured ? "E2B-Cloud-Sandbox" : "Pyodide-Browser-WASM";
    return {
      activePodsCount: this.activePods.size,
      pods: Array.from(this.activePods.values()),
      connectorTier,
      isE2BKeyConfigured: isE2BConfigured,
      hostSubprocessDisabled: true,
      defaultNotebookRuntime: connectorTier,
    };
  }
}
