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
    sandboxTier:
      | "Python-AST-RLimit-Subprocess"
      | "E2B-Cloud-Sandbox"
      | "Pyodide-Browser-WASM-Required"
      | "SQLite-In-Memory-Engine"
      | "Markdown-Renderer";
    astSecurityPassed: boolean;
  };
}

/**
 * Pre-execution Static Security Guard for Python & SQL notebook cells.
 * Server-side host subprocess execution is completely removed; this guard
 * validates cell content before forwarding to isolated runtimes (browser Pyodide WASM
 * or external E2B Firecracker MicroVMs).
 */
export class SecurityASTGuard {
  private static readonly FORBIDDEN_PYTHON_PATTERNS = [
    {
      pattern:
        /\b(os|subprocess|pty|fcntl|ctypes|win32api|posix|shutil|socket|urllib|http\.client|ftplib|importlib|builtins|pathlib|pickle|marshal)\b/,
      reason: "Restricted system, network, or reflection module import/reference is forbidden",
    },
    {
      pattern:
        /\b(eval|exec|compile|__import__|getattr|setattr|delattr|globals|locals|vars|open|breakpoint|input)\s*\(/,
      reason: "Dynamic code evaluation, reflection, or direct file opening is blocked in sandbox",
    },
    {
      pattern:
        /__(subclasses|bases|mro|globals|code|closure|builtins|dict|class|import)__/,
      reason: "Python dunder attribute traversal and sandbox escape primitives are strictly blocked",
    },
    {
      pattern:
        /\b(GROQ_API_KEY|OPENROUTER_API_KEY|HF_API_KEY|HUGGINGFACE_API_KEY|GEMINI_API_KEY|DATABASE_URL|SUPABASE_KEY|VITE_SUPABASE_ANON_KEY|PRIVATE_KEY|AWS_SECRET_ACCESS_KEY|SESSION_SECRET)\b/,
      reason: "Environment secret inspection is strictly prohibited",
    },
  ];

  private static readonly FORBIDDEN_SQL_PATTERNS = [
    {
      pattern: /\b(DROP|ALTER|TRUNCATE)\s+(TABLE|DATABASE|SCHEMA|VIEW|USER|ROLE)\b/i,
      reason: "Destructive DDL operations are not permitted in analytical queries",
    },
    {
      pattern: /\b(GRANT|REVOKE)\b/i,
      reason: "Permission modification is prohibited",
    },
    {
      pattern: /\b(ATTACH|DETACH)\s+DATABASE\b/i,
      reason: "Unauthorized database attachments are blocked",
    },
    {
      pattern:
        /\b(xp_cmdshell|pg_read_file|pg_ls_dir|load_extension|copy\s+.*to\s+program)\b/i,
      reason: "Host command execution or filesystem exfiltration via SQL is blocked",
    },
    {
      pattern: /\bINTO\s+OUTFILE\b/i,
      reason: "Disk exfiltration is blocked",
    },
  ];

  public static validate(
    code: string,
    type: "python" | "sql" | "markdown"
  ): { valid: boolean; reason?: string } {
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
 * Zero-Trust Notebook Sandbox Policy Gate.
 *
 * All host-side Python subprocess spawning, pip installs, and notebook_kernel_master.py
 * execution have been permanently removed from this server module so untrusted user code
 * can never run alongside application files, credentials, or internal networks.
 *
 * - Markdown cells render safely as text.
 * - Python notebook cells must execute in browser Pyodide WASM (client-side) or inside
 *   an isolated external E2B Firecracker MicroVM via E2BExecutionConnector.
 * - SQL notebook cells must run via the browser/read-only parameterized SQL endpoint,
 *   never through an ad-hoc host Python kernel subprocess.
 */
export class SandboxExecutionEngine {
  public static isHostPythonSubprocessAllowed(): boolean {
    return false;
  }

  public static async installPackage(
    packageName: string
  ): Promise<{ success: boolean; message: string; packageName: string; durationMs: number }> {
    const startTime = Date.now();
    const cleanPkg = (packageName || "").trim().toLowerCase();

    return {
      success: false,
      message:
        "Server-side pip installation is permanently disabled. Install packages inside the browser Pyodide WebAssembly runtime (micropip) or bake them into an isolated container image.",
      packageName: cleanPkg,
      durationMs: Date.now() - startTime,
    };
  }

  public static async execute(
    code: string,
    options: SandboxExecutionOptions = {}
  ): Promise<SandboxExecutionResult> {
    const startTime = performance.now();
    const cellType = options.cellType || "python";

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
          message: securityCheck.reason || "Execution blocked by Security Guard.",
          suggested_fix:
            "Remove restricted system modules, file operations, or destructive keywords.",
          security_violation: true,
        },
        metrics: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
          memoryUsedMb: 0,
          sandboxTier:
            cellType === "sql" ? "SQLite-In-Memory-Engine" : "Pyodide-Browser-WASM-Required",
          astSecurityPassed: false,
        },
      };
    }

    if (cellType === "sql") {
      return {
        success: false,
        outputType: "error",
        stdout: "",
        stderr:
          "Server-side notebook Python/SQL subprocess execution is disabled. Use the read-only parameterized SQL endpoint or an isolated container runtime.",
        error: {
          error_class: "HostSqlKernelDisabled",
          message:
            "Ad-hoc host Python SQL kernel execution has been removed so untrusted queries cannot touch host files or processes.",
          suggested_fix:
            "Run analytical SQL through the parameterized read-only query API (/api/v1/sql) or client-side browser SQL.",
          security_violation: false,
        },
        metrics: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(2)),
          memoryUsedMb: 0,
          sandboxTier: "SQLite-In-Memory-Engine",
          astSecurityPassed: true,
        },
      };
    }

    return {
      success: false,
      outputType: "error",
      stdout: "",
      stderr:
        "Server-side arbitrary Python execution is permanently disabled. Run notebook Python in your browser via Pyodide WebAssembly or configure E2B_API_KEY for isolated Firecracker MicroVMs.",
      error: {
        error_class: "PyodideBrowserSandboxRequired",
        message:
          "Untrusted user Python must execute client-side in browser Pyodide WebAssembly or inside an isolated E2B Cloud MicroVM (set E2B_API_KEY).",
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
}
