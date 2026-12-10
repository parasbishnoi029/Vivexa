import { Pool, QueryResult, QueryResultRow } from "pg";

let poolInstance: Pool | null = null;
let schemaBootstrapped = false;
let schemaBootstrapPromise: Promise<boolean> | null = null;

export function isPostgresConfigured(): boolean {
  const url = (process.env.DATABASE_URL || "").trim();
  return url.startsWith("postgres://") || url.startsWith("postgresql://");
}

export function getPostgresPool(): Pool | null {
  if (!isPostgresConfigured()) return null;
  if (!poolInstance) {
    const connectionString = (process.env.DATABASE_URL || "").trim();
    const useSsl =
      process.env.PGSSLMODE === "require" ||
      connectionString.includes("supabase.co") ||
      connectionString.includes("neon.tech") ||
      connectionString.includes("sslmode=require");

    poolInstance = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });

    poolInstance.on("error", (err) => {
      console.warn("[PostgresPool] Background client error:", err.message);
    });
  }
  return poolInstance;
}

const UNIFIED_DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS vivexa_runtime_state (
    state_key TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_background_jobs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    payload JSONB,
    result JSONB,
    error TEXT,
    timeout_ms INTEGER,
    claimed_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
  )`,
  `ALTER TABLE vivexa_background_jobs ADD COLUMN IF NOT EXISTS claimed_by TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_background_jobs_pending ON vivexa_background_jobs (status, created_at ASC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_session_tables (
    table_name TEXT NOT NULL,
    tenant_id TEXT NOT NULL DEFAULT 'default_tenant',
    row_count INTEGER NOT NULL DEFAULT 0,
    columns JSONB NOT NULL DEFAULT '[]'::jsonb,
    rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (table_name, tenant_id)
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_data_connectors (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    connector_type TEXT NOT NULL,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    encrypted_secret TEXT,
    schedule_cadence TEXT NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_synced_at TIMESTAMPTZ
  )`,
  `ALTER TABLE vivexa_data_connectors ADD COLUMN IF NOT EXISTS encrypted_secret TEXT`,
  `ALTER TABLE vivexa_data_connectors ADD COLUMN IF NOT EXISTS schedule_cadence TEXT NOT NULL DEFAULT 'manual'`,
];

export async function ensureUnifiedSchema(): Promise<boolean> {
  const pool = getPostgresPool();
  if (!pool) return false;
  if (schemaBootstrapped) return true;
  if (!schemaBootstrapPromise) {
    schemaBootstrapPromise = (async () => {
      try {
        for (const ddl of UNIFIED_DDL_STATEMENTS) {
          await pool.query(ddl);
        }
        schemaBootstrapped = true;
        return true;
      } catch (err: any) {
        console.warn("[PostgresPool] Unified schema bootstrap skipped:", err?.message || err);
        schemaBootstrapPromise = null;
        return false;
      }
    })();
  }
  return schemaBootstrapPromise;
}

export async function pgQuery<T extends QueryResultRow = any>(
  text: string,
  params?: any[]
): Promise<QueryResult<T> | null> {
  const pool = getPostgresPool();
  if (!pool) return null;
  const ready = await ensureUnifiedSchema();
  if (!ready) return null;
  return pool.query<T>(text, params);
}

export function getPersistenceBackendInfo(): {
  primary: "postgresql" | "supabase" | "local_dev_cache";
  postgresConfigured: boolean;
  supabaseConfigured: boolean;
} {
  const pgConfigured = isPostgresConfigured();
  const sbConfigured = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || process.env.VITE_SUPABASE_ANON_KEY)
  );
  return {
    primary: pgConfigured ? "postgresql" : sbConfigured ? "supabase" : "local_dev_cache",
    postgresConfigured: pgConfigured,
    supabaseConfigured: sbConfigured,
  };
}
