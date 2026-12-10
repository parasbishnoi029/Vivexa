import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";

export interface SandboxExecutionOptions {
  timeoutMs?: number;
  memoryLimitMb?: number;
  datasetPath?: string;
  datasetName?: string;
  cellType?: "python" | "sql" | "markdown";
  userId?: string;
  organizationId?: string;
}

export interface SandboxExecutionResult {
  success: boolean;
  outputType: "text" | "table" | "chart" | "error" | "markdown";
  stdout: string;
  stderr: string;
  data?: any;
  images?: string[];
  variables?: Record<string, any>;
  error?: {
    error_class: string;
    message: string;
    line_number?: number | null;
    suggested_fix?: string;
    security_violation?: boolean;
  };
  metrics: {
    executionTimeMs: number;
    memoryUsedMb: number;
    sandboxTier: "Python-AST-RLimit-Subprocess" | "E2B-Cloud-Sandbox" | "Pyodide-Browser-WASM-Required" | "SQLite-In-Memory-Engine" | "Markdown-Renderer";
    astSecurityPassed: boolean;
  };
}

/**
 * Pre-execution Static AST & Security Guard for Python & SQL execution.
 * Works alongside the in-kernel Python `ast.parse` inspector and POSIX `resource.setrlimit` enforcer.
 */
export class SecurityASTGuard {
  private static readonly FORBIDDEN_PYTHON_PATTERNS = [
    { pattern: /\b(os|subprocess|pty|fcntl|ctypes|win32api|posix|shutil|socket|urllib|http\.client|ftplib|importlib|builtins|pathlib|pickle|marshal)\b/, reason: "Restricted system, network, or reflection module import/reference is forbidden" },
    { pattern: /\b(eval|exec|compile|__import__|getattr|setattr|delattr|globals|locals|vars|open|breakpoint|input)\s*\(/, reason: "Dynamic code evaluation, reflection, or direct file opening is blocked in sandbox" },
    { pattern: /__(subclasses|bases|mro|globals|code|closure|builtins|dict|class|import)__/, reason: "Python dunder attribute traversal and sandbox escape primitives are strictly blocked" },
    { pattern: /\b(GROQ_API_KEY|OPENROUTER_API_KEY|HF_API_KEY|HUGGINGFACE_API_KEY|GEMINI_API_KEY|DATABASE_URL|SUPABASE_KEY|VITE_SUPABASE_ANON_KEY|PRIVATE_KEY|AWS_SECRET_ACCESS_KEY|SESSION_SECRET)\b/, reason: "Environment secret inspection is strictly prohibited" }
  ];

  private static readonly FORBIDDEN_SQL_PATTERNS = [
    { pattern: /\b(DROP|ALTER|TRUNCATE)\s+(TABLE|DATABASE|SCHEMA|VIEW|USER|ROLE)\b/i, reason: "Destructive DDL operations are not permitted in analytical queries" },
    { pattern: /\b(GRANT|REVOKE)\b/i, reason: "Permission modification is prohibited" },
    { pattern: /\b(ATTACH|DETACH)\s+DATABASE\b/i, reason: "Unauthorized database attachments are blocked" },
    { pattern: /\b(xp_cmdshell|pg_read_file|pg_ls_dir|load_extension|copy\s+.*to\s+program)\b/i, reason: "Host command execution or filesystem exfiltration via SQL is blocked" },
    { pattern: /\bINTO\s+OUTFILE\b/i, reason: "Disk exfiltration is blocked" }
  ];

  public static validate(code: string, type: "python" | "sql" | "markdown"): { valid: boolean; reason?: string } {
    if (type === "markdown") return { valid: true };

    if (type === "python") {
      for (const rule of this.FORBIDDEN_PYTHON_PATTERNS) {
        if (rule.pattern.test(code)) {
          return { valid: false, reason: `Security AST Violation: ${rule.reason}` };
        }
      }
    } else if (type === "sql") {
      for (const rule of this.FORBIDDEN_SQL_PATTERNS) {
        if (rule.pattern.test(code)) {
          return { valid: false, reason: `SQL Security Violation: ${rule.reason}` };
        }
      }
    }

    return { valid: true };
  }
}

/**
 * Python & SQL Subprocess Execution Engine with real Python `ast.parse` validation,
 * environment secret stripping, POSIX `resource.setrlimit` caps, and honest telemetry.
 */
export class SandboxExecutionEngine {
  private static readonly DEFAULT_TIMEOUT_MS = 15000;
  private static readonly MAX_BUFFER_BYTES = 5 * 1024 * 1024;

  private static readonly APPROVED_PACKAGES = new Set([
    "pandas", "numpy", "scipy", "scikit-learn", "statsmodels", "duckdb",
    "polars", "matplotlib", "seaborn", "plotly", "sympy", "networkx",
    "openpyxl", "xlsxwriter", "pyarrow", "fastparquet", "altair",
    "tabulate", "tqdm", "pydantic"
  ]);

  public static isHostPythonSubprocessAllowed(): boolean {
    return (
      process.env.ALLOW_HOST_PYTHON_SUBPROCESS === "true" &&
      process.env.NODE_ENV !== "production"
    );
  }

  public static async installPackage(
    packageName: string
  ): Promise<{ success: boolean; message: string; packageName: string; durationMs: number }> {
    const startTime = Date.now();
    const cleanPkg = (packageName || "").trim().toLowerCase();

    if (!this.isHostPythonSubprocessAllowed()) {
      return {
        success: false,
        message: "Server-side pip installation is disabled for security. Use browser Pyodide micropip inside notebook cells or build packages into the production Docker scientific image.",
        packageName: cleanPkg,
        durationMs: Date.now() - startTime,
      };
    }

    const packageRegex = /^[a-zA-Z0-9_-]+(?:(==|>=|<=|~=|>|<)[a-zA-Z0-9._-]+)?$/;
    if (!packageRegex.test(cleanPkg)) {
      return {
        success: false,
        message: "Invalid package name format. Shell characters and command injections are blocked.",
        packageName: cleanPkg,
        durationMs: Date.now() - startTime,
      };
    }

    const basePkgName = cleanPkg.split(/[=<>~]/)[0].toLowerCase();
    if (!this.APPROVED_PACKAGES.has(basePkgName)) {
      return {
        success: false,
        message: `Package '${basePkgName}' is not in the approved list.`,
        packageName: cleanPkg,
        durationMs: Date.now() - startTime,
      };
    }

    return new Promise((resolve) => {
      const safeEnv = this.getSanitizedEnv();
      const child = spawn("python3", ["-m", "pip", "install", "--no-cache-dir", cleanPkg], {
        env: safeEnv,
        cwd: os.tmpdir(),
        timeout: 45000,
      });

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (data) => {
        stdout += data.toString();
      });

      child.stderr.on("data", (data) => {
        stderr += data.toString();
      });

      child.on("close", (code) => {
        const durationMs = Date.now() - startTime;
        if (code === 0) {
          resolve({
            success: true,
            message: `Successfully installed ${cleanPkg}.`,
            packageName: cleanPkg,
            durationMs,
          });
        } else {
          resolve({
            success: false,
            message: stderr || stdout || `pip exited with code ${code}`,
            packageName: cleanPkg,
            durationMs,
          });
        }
      });

      child.on("error", (err) => {
        resolve({
          success: false,
          message: `Package installer error: ${err.message}`,
          packageName: cleanPkg,
          durationMs: Date.now() - startTime,
        });
      });
    });
  }

  private static getSanitizedEnv(): NodeJS.ProcessEnv {
    const safeEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
      PYTHONUNBUFFERED: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONNOUSERSITE: "1",
      MPLBACKEND: "Agg",
      VIVEXA_SANDBOX_TIER: "PYTHON_AST_RLIMIT_SUBPROCESS",
    };

    const blockedPrefixes = ["VITE_", "GEMINI_", "SUPABASE_", "DATABASE_", "AWS_", "SECRET_", "KEY_", "TOKEN_", "SESSION_"];
    for (const key of Object.keys(process.env)) {
      if (blockedPrefixes.some((prefix) => key.toUpperCase().startsWith(prefix))) {
        continue;
      }
      if (["NODE_ENV", "TMPDIR"].includes(key)) {
        safeEnv[key] = process.env[key];
      }
    }

    return safeEnv;
  }

  public static async execute(
    code: string,
    options: SandboxExecutionOptions = {}
  ): Promise<SandboxExecutionResult> {
    const startTime = performance.now();
    const cellType = options.cellType || "python";
    const timeoutMs = options.timeoutMs || this.DEFAULT_TIMEOUT_MS;
    const memoryLimitMb = Math.max(64, Math.min(1024, options.memoryLimitMb || 512));

    if (cellType === "markdown") {
      return {
        success: true,
        outputType: "markdown",
        stdout: code,
        stderr: "",
        metrics: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
          memoryUsedMb: 0,
          sandboxTier: "Markdown-Renderer",
          astSecurityPassed: true,
        },
      };
    }

    const securityCheck = SecurityASTGuard.validate(code, cellType);
    if (!securityCheck.valid) {
      return {
        success: false,
        outputType: "error",
        stdout: "",
        stderr: securityCheck.reason || "Security policy violation.",
        error: {
          error_class: "SecuritySandboxViolation",
          message: securityCheck.reason || "Execution blocked by Python AST Security Guard.",
          suggested_fix: "Remove restricted system modules, file operations, or destructive keywords.",
          security_violation: true,
        },
        metrics: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
          memoryUsedMb: 0,
          sandboxTier: cellType === "sql" ? "SQLite-In-Memory-Engine" : "Pyodide-Browser-WASM-Required",
          astSecurityPassed: false,
        },
      };
    }

    if (cellType === "python" && !this.isHostPythonSubprocessAllowed()) {
      return {
        success: false,
        outputType: "error",
        stdout: "",
        stderr:
          "Arbitrary host-subprocess Python execution is disabled by Vivexa zero-trust policy. Notebook Python runs in your browser via Pyodide WebAssembly by default, or inside isolated E2B Firecracker MicroVMs when E2B_API_KEY is configured.",
        error: {
          error_class: "PyodideBrowserSandboxRequired",
          message:
            "Untrusted user Python must execute client-side in browser Pyodide WebAssembly or inside an E2B Cloud MicroVM (set E2B_API_KEY).",
          suggested_fix:
            "Run notebook cells in the default in-browser Pyodide WASM kernel, or configure E2B_API_KEY for server-side Firecracker MicroVMs.",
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

    const runnerId = `sbx_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const tempDir = path.join(os.tmpdir(), "vivexa_sandboxes", runnerId);
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const codePath = path.join(tempDir, `script_${runnerId}.py`);
    const configPath = path.join(tempDir, `config_${runnerId}.json`);
    const masterScriptPath = path.join(process.cwd(), "server", "notebook_kernel_master.py");

    try {
      fs.writeFileSync(codePath, code || "# Empty cell", "utf-8");
      fs.writeFileSync(
        configPath,
        JSON.stringify({
          datasetPath: options.datasetPath || "",
          datasetName: options.datasetName || "active_dataset.csv",
          cellType,
          codePath,
          memoryLimitMb,
        }),
        "utf-8"
      );

      const child = spawn("python3", ["-I", masterScriptPath, configPath], {
        cwd: tempDir,
        env: this.getSanitizedEnv(),
        stdio: ["ignore", "pipe", "pipe"],
        detached: false,
      });

      let stdout = "";
      let stderr = "";
      let isTimedOut = false;

      const timeoutWatchdog = setTimeout(() => {
        isTimedOut = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        if (stdout.length < this.MAX_BUFFER_BYTES) {
          stdout += chunk.toString("utf-8");
        }
      });

      child.stderr.on("data", (chunk: Buffer) => {
        if (stderr.length < this.MAX_BUFFER_BYTES) {
          stderr += chunk.toString("utf-8");
        }
      });

      await new Promise<number>((resolve) => {
        child.on("close", (c) => resolve(c ?? 0));
        child.on("error", () => resolve(1));
      });

      clearTimeout(timeoutWatchdog);

      const executionTimeMs = Number((performance.now() - startTime).toFixed(2));

      if (isTimedOut) {
        return {
          success: false,
          outputType: "error",
          stdout: "",
          stderr: `Execution exceeded maximum execution limit of ${timeoutMs / 1000}s.`,
          error: {
            error_class: "SandboxTimeoutExceeded",
            message: `Process was terminated by watchdog after ${timeoutMs / 1000} seconds.`,
            suggested_fix: "Optimize loops or reduce query dataset slice.",
          },
          metrics: {
            executionTimeMs,
            memoryUsedMb: 0,
            sandboxTier: cellType === "sql" ? "SQLite-In-Memory-Engine" : "Python-AST-RLimit-Subprocess",
            astSecurityPassed: true,
          },
        };
      }

      if (cellType === "sql") {
        return this.parseSqlOutput(stdout, stderr, executionTimeMs);
      } else {
        return this.parsePythonOutput(stdout, stderr, executionTimeMs);
      }
    } finally {
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch {
        // ignore cleanup errors
      }
    }
  }

  private static parseSqlOutput(
    stdout: string,
    stderr: string,
    executionTimeMs: number
  ): SandboxExecutionResult {
    const sqlStart = stdout.indexOf("VIVEXA_SQL_OUTPUT_START");
    const sqlEnd = stdout.indexOf("VIVEXA_SQL_OUTPUT_END");

    if (sqlStart !== -1 && sqlEnd !== -1) {
      const jsonText = stdout.substring(sqlStart + "VIVEXA_SQL_OUTPUT_START".length, sqlEnd).trim();
      try {
        const tableRows = JSON.parse(jsonText);
        return {
          success: true,
          outputType: "table",
          stdout: "",
          stderr: "",
          data: tableRows,
          variables: {},
          metrics: {
            executionTimeMs,
            memoryUsedMb: 0,
            sandboxTier: "SQLite-In-Memory-Engine",
            astSecurityPassed: true,
          },
        };
      } catch (e) {
        return {
          success: false,
          outputType: "error",
          stdout,
          stderr: String(e),
          error: {
            error_class: "JSONParseError",
            message: "Failed to parse SQL table result buffer.",
          },
          metrics: {
            executionTimeMs,
            memoryUsedMb: 0,
            sandboxTier: "SQLite-In-Memory-Engine",
            astSecurityPassed: true,
          },
        };
      }
    }

    const sqlErrStart = stdout.indexOf("VIVEXA_PYTHON_ERROR_START");
    const sqlErrEnd = stdout.indexOf("VIVEXA_PYTHON_ERROR_END");
    if (sqlErrStart !== -1 && sqlErrEnd !== -1) {
      const errJson = stdout.substring(sqlErrStart + "VIVEXA_PYTHON_ERROR_START".length, sqlErrEnd).trim();
      try {
        const errPayload = JSON.parse(errJson);
        return {
          success: false,
          outputType: "error",
          stdout: "",
          stderr: errPayload.message || "SQL Execution Error",
          error: errPayload,
          metrics: {
            executionTimeMs,
            memoryUsedMb: 0,
            sandboxTier: "SQLite-In-Memory-Engine",
            astSecurityPassed: true,
          },
        };
      } catch {
        // fall through
      }
    }

    return {
      success: true,
      outputType: "text",
      stdout: stdout || "SQL query executed successfully with zero rows returned.",
      stderr,
      metrics: {
        executionTimeMs,
        memoryUsedMb: 0,
        sandboxTier: "SQLite-In-Memory-Engine",
        astSecurityPassed: true,
      },
    };
  }

  private static parsePythonOutput(
    stdout: string,
    stderr: string,
    executionTimeMs: number
  ): SandboxExecutionResult {
    const pyStart = stdout.indexOf("VIVEXA_PYTHON_OUTPUT_START");
    const pyEnd = stdout.indexOf("VIVEXA_PYTHON_OUTPUT_END");

    if (pyStart !== -1 && pyEnd !== -1) {
      const jsonText = stdout.substring(pyStart + "VIVEXA_PYTHON_OUTPUT_START".length, pyEnd).trim();
      try {
        const payload = JSON.parse(jsonText);
        let outputType: "text" | "table" | "chart" = "text";
        if (payload.images && payload.images.length > 0) {
          outputType = "chart";
        } else if (payload.table_data && payload.table_data.length > 0) {
          outputType = "table";
        }

        return {
          success: true,
          outputType,
          stdout: payload.stdout || (outputType === "text" ? "Cell executed cleanly." : ""),
          stderr: "",
          data: payload.table_data || null,
          images: payload.images || [],
          variables: payload.variables || {},
          metrics: {
            executionTimeMs,
            memoryUsedMb: Number(payload.rss_mb) || 0,
            sandboxTier: "Python-AST-RLimit-Subprocess",
            astSecurityPassed: true,
          },
        };
      } catch {
        // Fallback to raw text output
      }
    }

    const pyErrStart = stdout.indexOf("VIVEXA_PYTHON_ERROR_START");
    const pyErrEnd = stdout.indexOf("VIVEXA_PYTHON_ERROR_END");
    if (pyErrStart !== -1 && pyErrEnd !== -1) {
      const jsonText = stdout.substring(pyErrStart + "VIVEXA_PYTHON_ERROR_START".length, pyErrEnd).trim();
      try {
        const errPayload = JSON.parse(jsonText);
        const isSec = Boolean(errPayload.security_violation);
        return {
          success: false,
          outputType: "error",
          stdout: stdout.substring(0, pyErrStart).trim(),
          stderr: errPayload.message || "Execution exception",
          error: errPayload,
          metrics: {
            executionTimeMs,
            memoryUsedMb: 0,
            sandboxTier: "Python-AST-RLimit-Subprocess",
            astSecurityPassed: !isSec,
          },
        };
      } catch {
        // fall through
      }
    }

    return {
      success: stderr.length === 0,
      outputType: stderr.length > 0 ? "error" : "text",
      stdout: stdout || "Kernel finished execution.",
      stderr,
      error:
        stderr.length > 0
          ? {
              error_class: "ExecutionError",
              message: stderr,
            }
          : undefined,
      metrics: {
        executionTimeMs,
        memoryUsedMb: 0,
        sandboxTier: "Python-AST-RLimit-Subprocess",
        astSecurityPassed: true,
      },
    };
  }
}
