type LogLevel = "debug" | "info" | "warn" | "error";

interface ClientLogEntry {
  level: LogLevel;
  event: string;
  data?: Record<string, unknown>;
  ts: string;
  path?: string;
}

const MAX_BUFFER = 100;
const logBuffer: ClientLogEntry[] = [];

function emit(level: LogLevel, event: string, data?: Record<string, unknown>) {
  const entry: ClientLogEntry = {
    level,
    event,
    data,
    ts: new Date().toISOString(),
    path: typeof window !== "undefined" ? window.location.pathname : undefined,
  };
  logBuffer.push(entry);
  if (logBuffer.length > MAX_BUFFER) logBuffer.shift();

  if (typeof window !== "undefined" && import.meta.env.DEV) {
    // Only emit to browser console in development; production keeps logs structured in memory / telemetry sink
    const prefix = `[vivexa:${level}]`;
    if (level === "error") console.error(prefix, event, data ?? "");
    else if (level === "warn") console.warn(prefix, event, data ?? "");
    else console.info(prefix, event, data ?? "");
  }
}

export const clientLogger = {
  debug: (event: string, data?: Record<string, unknown>) => emit("debug", event, data),
  info: (event: string, data?: Record<string, unknown>) => emit("info", event, data),
  warn: (event: string, data?: Record<string, unknown>) => emit("warn", event, data),
  error: (event: string, data?: Record<string, unknown>) => emit("error", event, data),
  getRecentLogs: (): readonly ClientLogEntry[] => logBuffer.slice(),
};
