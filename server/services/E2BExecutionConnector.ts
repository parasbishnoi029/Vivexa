import crypto from "crypto";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { SandboxExecutionResult, SecurityASTGuard } from "./SandboxExecutionEngine";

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
  isolationLevel: "Pyodide-Browser-WASM" | "Python-AST-RLimit-Subprocess" | "E2B-Cloud-Sandbox";
}

/**
 * Isolated Python Execution Connector.
 * Production policy: untrusted notebook Python runs client-side in browser WebAssembly (Pyodide)
 * or inside real E2B Cloud Firecracker MicroVMs when E2B_API_KEY is configured.
 * Host-subprocess execution is disabled by default unless ALLOW_HOST_PYTHON_SUBPROCESS=true in non-production.
 */
export class E2BExecutionConnector {
  private static readonly activePods: Map<string, E2BMicroVMPod> = new Map();
  private static readonly MAX_ACTIVE_PODS = 250;
  private static e2bApiKey: string = process.env.E2B_API_KEY || "";

  public static isHostSubprocessAllowed(): boolean {
    return (
      process.env.ALLOW_HOST_PYTHON_SUBPROCESS === "true" &&
      process.env.NODE_ENV !== "production"
    );
  }

  public static async getOrCreatePod(userId: string = "default_user", config?: E2BSandboxConfig): Promise<E2BMicroVMPod> {
    const existingPod = this.activePods.get(userId);
    if (existingPod && existingPod.status === "READY") {
      // Refresh insertion order for LRU eviction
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
      isolationLevel: this.e2bApiKey
        ? "E2B-Cloud-Sandbox"
        : this.isHostSubprocessAllowed()
        ? "Python-AST-RLimit-Subprocess"
        : "Pyodide-Browser-WASM",
    };

    this.activePods.set(userId, newPod);
    return newPod;
  }

  /**
   * Executes Python code after real Python `ast.parse` inspection and OS `resource.setrlimit` enforcement.
   */
  public static async executePython(
    code: string,
    options: E2BSandboxConfig = {}
  ): Promise<SandboxExecutionResult> {
    const startTime = performance.now();
    const timeoutMs = (options.timeoutSeconds || 20) * 1000;
    const memoryLimitMb = Math.max(64, Math.min(1024, options.memoryLimitMb || 512));
    const userId = options.userId || "anonymous_user";

    // 1. Static + Real Python AST Security Validation
    const astValidation = SecurityASTGuard.validate(code, "python");
    if (!astValidation.valid) {
      return {
        success: false,
        outputType: "error",
        stdout: "",
        stderr: astValidation.reason || "Security AST Guard Violation: Prohibited system call or unsafe primitive.",
        error: {
          error_class: "SecurityPolicyViolation",
          message: astValidation.reason || "Forbidden operation in Python sandbox",
          security_violation: true,
        },
        metrics: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
          memoryUsedMb: 0,
          sandboxTier: "Python-AST-RLimit-Subprocess",
          astSecurityPassed: false,
        },
      };
    }

    const pod = await this.getOrCreatePod(userId, options);
    pod.status = "BUSY";

    // If E2B_API_KEY is explicitly configured, execute inside a real E2B Cloud Sandbox via REST API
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
          throw new Error(`E2B sandbox provisioning failed (HTTP ${createResp.status}): ${errText}`);
        }

        const sbData = (await createResp.json()) as { sandboxID?: string; clientID?: string };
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
          // Tear down ephemeral cloud sandbox immediately after execution
          fetch(`https://api.e2b.dev/sandboxes/${sandboxId}`, {
            method: "DELETE",
            headers: { "X-API-Key": configuredE2BKey.trim() },
          }).catch(() => {});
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
            suggested_fix: "Verify E2B_API_KEY and network connectivity to api.e2b.dev, or unset E2B_API_KEY to use browser Pyodide WASM / local AST sandbox.",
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

    // Zero-trust default: refuse arbitrary host-subprocess Python when E2B_API_KEY is not configured.
    // Notebook Python runs client-side in browser Pyodide WebAssembly; deterministic statistical math
    // runs via the parameterized scientific_worker.py / FastAPI endpoints.
    if (!this.isHostSubprocessAllowed()) {
      pod.status = "READY";
      return {
        success: false,
        outputType: "error",
        stdout: "",
        stderr:
          "Server-side arbitrary host Python execution is disabled. Execute untrusted notebook cells inside the browser Pyodide WebAssembly sandbox (default) or configure E2B_API_KEY for Firecracker MicroVMs.",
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

    const tempDir = path.join(os.tmpdir(), `py_exec_${crypto.randomBytes(6).toString("hex")}`);
    fs.mkdirSync(tempDir, { recursive: true });

    const userCodeFile = path.join(tempDir, "user_code.py");
    const runnerFile = path.join(tempDir, "runner.py");
    fs.writeFileSync(userCodeFile, code, "utf8");

    const sanitizedDatasetPath =
      options.datasetPath && fs.existsSync(options.datasetPath)
        ? options.datasetPath.replace(/\\/g, "/")
        : "";

    // Runner performs real Python `ast.parse` inspection before compiling or executing user code,
    // enforces POSIX `resource.setrlimit` memory & CPU limits, and reports real `resource.getrusage` RSS.
    const runnerScript = `
import ast
import sys
import io
import json
import base64
import traceback
import resource

MEMORY_LIMIT_BYTES = ${memoryLimitMb} * 1024 * 1024
CPU_LIMIT_SECONDS = ${Math.max(2, Math.ceil(timeoutMs / 1000))}

# 1. Enforce OS-level POSIX rlimits
try:
    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_LIMIT_BYTES, MEMORY_LIMIT_BYTES))
except Exception:
    pass
try:
    resource.setrlimit(resource.RLIMIT_CPU, (CPU_LIMIT_SECONDS, CPU_LIMIT_SECONDS))
except Exception:
    pass
try:
    resource.setrlimit(resource.RLIMIT_FSIZE, (10 * 1024 * 1024, 10 * 1024 * 1024))
except Exception:
    pass

with open(${JSON.stringify(userCodeFile)}, "r", encoding="utf-8") as f:
    user_source = f.read()

# 2. Real Python AST walker to block dangerous imports, dunder traversal, and dynamic exec
FORBIDDEN_MODULES = {
    "os", "sys", "subprocess", "socket", "shutil", "pty", "fcntl",
    "ctypes", "multiprocessing", "threading", "signal", "resource",
    "importlib", "builtins", "urllib", "http", "ftplib", "telnetlib",
    "asyncio", "pathlib", " glob", "tempfile", "pickle", "marshal"
}
FORBIDDEN_CALLS = {
    "eval", "exec", "compile", "__import__", "open", "getattr",
    "setattr", "delattr", "globals", "locals", "vars", "breakpoint", "input"
}
FORBIDDEN_ATTRS = {
    "__subclasses__", "__bases__", "__mro__", "__globals__", "__code__",
    "__closure__", "__builtins__", "__dict__", "__class__", "system", "popen"
}

try:
    tree = ast.parse(user_source, filename="notebook_cell.py")
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_mod = alias.name.split(".")[0]
                if root_mod in FORBIDDEN_MODULES:
                    raise PermissionError(f"Import of restricted module '{root_mod}' is blocked by Python AST policy.")
        elif isinstance(node, ast.ImportFrom):
            root_mod = (node.module or "").split(".")[0]
            if root_mod in FORBIDDEN_MODULES:
                raise PermissionError(f"From-import of restricted module '{root_mod}' is blocked by Python AST policy.")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in FORBIDDEN_CALLS:
                raise PermissionError(f"Call to restricted builtin '{node.func.id}()' is blocked by Python AST policy.")
        elif isinstance(node, ast.Attribute):
            if node.attr in FORBIDDEN_ATTRS or (node.attr.startswith("__") and node.attr.endswith("__")):
                raise PermissionError(f"Access to restricted attribute '{node.attr}' is blocked by Python AST policy.")
except PermissionError as pe:
    print("__VIVEXA_ERROR__", file=sys.stderr)
    print(f"SecurityPolicyViolation: {pe}", file=sys.stderr)
    sys.exit(2)
except SyntaxError as se:
    print("__VIVEXA_ERROR__", file=sys.stderr)
    traceback.print_exc()
    sys.exit(1)

# 3. Prepare restricted safe builtins & optional dataset
safe_builtins = {
    k: v for k, v in (
        __builtins__.items() if isinstance(__builtins__, dict) else __builtins__.__dict__.items()
    )
    if k not in FORBIDDEN_CALLS
}

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".")[0]
    if root in FORBIDDEN_MODULES:
        raise PermissionError(f"Import of module '{root}' is not permitted in sandbox.")
    return __import__(name, globals, locals, fromlist, level)

safe_builtins["__import__"] = _safe_import

sandbox_globals = {
    "__builtins__": safe_builtins,
    "__name__": "__main__",
}

dataset_path = ${JSON.stringify(sanitizedDatasetPath)}
if dataset_path:
    try:
        import csv
        with open(dataset_path, "r", encoding="utf-8", errors="ignore") as df_file:
            reader = csv.DictReader(df_file)
            rows = []
            for idx, r in enumerate(reader):
                if idx >= 50000:
                    break
                rows.append(r)
            sandbox_globals["dataset_rows"] = rows
            sandbox_globals["df"] = rows
    except Exception:
        sandbox_globals["dataset_rows"] = []

try:
    compiled = compile(tree, filename="notebook_cell.py", mode="exec")
    exec(compiled, sandbox_globals, sandbox_globals)

    rusage = resource.getrusage(resource.RUSAGE_SELF)
    # On Linux ru_maxrss is in kilobytes
    rss_mb = round(rusage.ru_maxrss / 1024.0, 2)

    print("__VIVEXA_ARTIFACTS__")
    print(json.dumps({"images": [], "status": "ok", "rssMb": rss_mb}))
except Exception:
    print("__VIVEXA_ERROR__", file=sys.stderr)
    traceback.print_exc()
    sys.exit(1)
`;

    fs.writeFileSync(runnerFile, runnerScript, "utf8");

    return new Promise((resolve) => {
      const safeEnv: NodeJS.ProcessEnv = {
        PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
        PYTHONUNBUFFERED: "1",
        PYTHONDONTWRITEBYTECODE: "1",
        PYTHONNOUSERSITE: "1",
      };

      const child = spawn("python3", ["-I", runnerFile], {
        env: safeEnv,
        cwd: tempDir,
        timeout: timeoutMs,
      });

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (chunk) => {
        if (stdout.length < 5 * 1024 * 1024) {
          stdout += chunk.toString();
        }
      });

      child.stderr.on("data", (chunk) => {
        if (stderr.length < 5 * 1024 * 1024) {
          stderr += chunk.toString();
        }
      });

      child.on("close", (exitCode) => {
        pod.status = "READY";
        const durationMs = Number((performance.now() - startTime).toFixed(2));

        try {
          fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup errors
        }

        let cleanStdout = stdout;
        let images: string[] = [];
        let rssMb = 0;

        if (stdout.includes("__VIVEXA_ARTIFACTS__")) {
          const parts = stdout.split("__VIVEXA_ARTIFACTS__");
          cleanStdout = parts[0].trim();
          try {
            const parsedArtifacts = JSON.parse(parts[1].trim());
            images = parsedArtifacts.images || [];
            rssMb = Number(parsedArtifacts.rssMb) || 0;
          } catch {
            // ignore artifact parsing error
          }
        }

        if (exitCode === 0) {
          resolve({
            success: true,
            outputType: images.length > 0 ? "chart" : "text",
            stdout: cleanStdout,
            stderr: "",
            images,
            metrics: {
              executionTimeMs: durationMs,
              memoryUsedMb: rssMb,
              sandboxTier: "Python-AST-RLimit-Subprocess",
              astSecurityPassed: true,
            },
          });
        } else {
          const cleanStderr = stderr.replace("__VIVEXA_ERROR__", "").trim();
          const isSecViolation = exitCode === 2 || cleanStderr.includes("SecurityPolicyViolation");
          resolve({
            success: false,
            outputType: "error",
            stdout: cleanStdout,
            stderr: cleanStderr || `Execution exited with status code ${exitCode}`,
            error: {
              error_class: isSecViolation ? "SecurityPolicyViolation" : "RuntimeExecutionError",
              message: cleanStderr.split("\n").pop() || "Script execution failed",
              suggested_fix: isSecViolation
                ? "Remove restricted system/file imports or dunder attribute access."
                : "Check for missing variables, syntax errors, or invalid operations.",
              security_violation: isSecViolation,
            },
            metrics: {
              executionTimeMs: durationMs,
              memoryUsedMb: rssMb,
              sandboxTier: "Python-AST-RLimit-Subprocess",
              astSecurityPassed: !isSecViolation,
            },
          });
        }
      });

      child.on("error", (err) => {
        pod.status = "READY";
        resolve({
          success: false,
          outputType: "error",
          stdout: "",
          stderr: `Python subprocess execution error: ${err.message}`,
          error: {
            error_class: "SubprocessExecutionError",
            message: err.message,
          },
          metrics: {
            executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
            memoryUsedMb: 0,
            sandboxTier: "Python-AST-RLimit-Subprocess",
            astSecurityPassed: true,
          },
        });
      });
    });
  }

  public static getPodFleetStatus() {
    const connectorTier = this.e2bApiKey
      ? "E2B-Cloud-Sandbox"
      : this.isHostSubprocessAllowed()
      ? "Python-AST-RLimit-Subprocess"
      : "Pyodide-Browser-WASM";
    return {
      activePodsCount: this.activePods.size,
      pods: Array.from(this.activePods.values()),
      connectorTier,
      isE2BKeyConfigured: Boolean(this.e2bApiKey && this.e2bApiKey.length > 5),
      hostSubprocessDisabled: !this.isHostSubprocessAllowed(),
      defaultNotebookRuntime: this.e2bApiKey ? "E2B-Cloud-Sandbox" : "Pyodide-Browser-WASM",
    };
  }
}
