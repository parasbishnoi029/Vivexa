import { Pool, QueryResult, QueryResultRow } from "pg";
import { logger } from "../utils/logger";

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

    const caCertRaw = (process.env.DATABASE_CA_CERT || process.env.PGSSLROOTCERT || "").trim();
    const allowInsecureTls = process.env.PGSSL_REJECT_UNAUTHORIZED === "false";
    if (useSsl && allowInsecureTls) {
      logger.warn("PGSSL_REJECT_UNAUTHORIZED=false disables PostgreSQL TLS certificate verification; avoid in production.");
    }

    const sslConfig = useSsl
      ? {
          rejectUnauthorized: !allowInsecureTls,
          ...(caCertRaw ? { ca: caCertRaw.replace(/\\n/g, "\n") } : {}),
        }
      : undefined;

    poolInstance = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: sslConfig,
    });

    poolInstance.on("error", (err) => {
      logger.warn({ err: err?.message }, "PostgresPool background client error");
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
  `ALTER TABLE vivexa_session_tables ADD COLUMN IF NOT EXISTS parquet_uri TEXT`,
  `ALTER TABLE vivexa_session_tables ADD COLUMN IF NOT EXISTS dataset_hash TEXT`,
  `CREATE TABLE IF NOT EXISTS vivexa_role_policies (
    role_name TEXT PRIMARY KEY,
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_user_settings (
    user_id TEXT PRIMARY KEY,
    theme TEXT,
    profile JSONB NOT NULL DEFAULT '{}'::jsonb,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    plan TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_user_overrides (
    override_key TEXT PRIMARY KEY,
    email TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_user_overrides_email ON vivexa_user_overrides (email)`,
  `CREATE TABLE IF NOT EXISTS vivexa_upgrade_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    user_name TEXT NOT NULL,
    current_plan TEXT NOT NULL,
    requested_plan TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_upgrade_requests_user ON vivexa_upgrade_requests (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    environment TEXT NOT NULL DEFAULT 'live',
    status TEXT NOT NULL DEFAULT 'active',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_api_keys_user ON vivexa_api_keys (user_id)`,
  `CREATE TABLE IF NOT EXISTS vivexa_local_users (
    email TEXT PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_audit_certificates (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    dataset_name TEXT NOT NULL,
    dataset_hash TEXT NOT NULL,
    python_version TEXT NOT NULL,
    sha256_hash TEXT NOT NULL,
    signature TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_audit_certs_user ON vivexa_audit_certificates (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_sso_configs (
    domain TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL DEFAULT 'default_org',
    provider_type TEXT NOT NULL,
    display_name TEXT NOT NULL,
    issuer_url TEXT,
    client_id TEXT,
    encrypted_client_secret TEXT,
    sso_url TEXT,
    entity_id TEXT,
    certificate_pem TEXT,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_billing_subscriptions (
    user_id TEXT PRIMARY KEY,
    user_email TEXT,
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    plan TEXT NOT NULL DEFAULT 'free',
    seats INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active',
    current_period_end TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_billing_customer ON vivexa_billing_subscriptions (stripe_customer_id)`,
  `ALTER TABLE vivexa_sso_configs ADD COLUMN IF NOT EXISTS group_role_map JSONB NOT NULL DEFAULT '{}'::jsonb`,
  `CREATE TABLE IF NOT EXISTS vivexa_sso_codes (
    code TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_sso_codes_exp ON vivexa_sso_codes (expires_at)`,
  `CREATE TABLE IF NOT EXISTS vivexa_projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_projects_user ON vivexa_projects (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_datasets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    project_id TEXT,
    name TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL DEFAULT 'csv',
    row_count INTEGER NOT NULL DEFAULT 0,
    column_count INTEGER NOT NULL DEFAULT 0,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    columns_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    sample_rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    parquet_uri TEXT,
    dataset_hash TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_datasets_user ON vivexa_datasets (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_email TEXT,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    status TEXT NOT NULL DEFAULT 'success',
    ip_address TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_audit_logs_created ON vivexa_audit_logs (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_scheduled_briefings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    connector_id TEXT,
    name TEXT NOT NULL,
    schedule_cadence TEXT NOT NULL DEFAULT 'weekly',
    dataset_table TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    webhook_url TEXT,
    recipient_email TEXT,
    last_run_at TIMESTAMPTZ,
    last_certificate_id TEXT,
    last_summary TEXT,
    last_status TEXT NOT NULL DEFAULT 'idle',
    last_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE vivexa_scheduled_briefings ADD COLUMN IF NOT EXISTS recipient_email TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_scheduled_briefings_user ON vivexa_scheduled_briefings (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_reports (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    dataset_id TEXT,
    title TEXT NOT NULL,
    format TEXT NOT NULL DEFAULT 'Senior Data Scientist C-Suite Briefing',
    report_type TEXT NOT NULL DEFAULT 'AI C-Suite Strategy Report',
    content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    certificate_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_reports_user ON vivexa_reports (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_compliance_settings (
    organization_id TEXT PRIMARY KEY,
    retention_days INTEGER NOT NULL DEFAULT 365,
    siem_webhook_url TEXT,
    siem_provider TEXT,
    siem_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    encrypted_siem_token TEXT,
    scim_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    encrypted_scim_token TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE vivexa_scheduled_briefings ADD COLUMN IF NOT EXISTS cron_expression TEXT`,
  `ALTER TABLE vivexa_scheduled_briefings ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC'`,
  `CREATE TABLE IF NOT EXISTS vivexa_distributed_locks (
    lock_key TEXT PRIMARY KEY,
    owner_token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_distributed_locks_exp ON vivexa_distributed_locks (expires_at)`,
  `CREATE TABLE IF NOT EXISTS vivexa_notebooks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    dataset_id TEXT,
    title TEXT NOT NULL,
    cells_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_notebooks_user ON vivexa_notebooks (user_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_forecasts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    dataset_id TEXT NOT NULL,
    dataset_name TEXT NOT NULL,
    target_column TEXT NOT NULL,
    date_column TEXT NOT NULL,
    horizon INTEGER NOT NULL,
    frequency TEXT NOT NULL,
    model_name TEXT NOT NULL,
    confidence_interval REAL NOT NULL DEFAULT 0.95,
    mape_error REAL,
    rmse_error REAL,
    mae_error REAL,
    forecast_values JSONB NOT NULL DEFAULT '[]'::jsonb,
    historical_values JSONB NOT NULL DEFAULT '[]'::jsonb,
    notebook_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_forecasts_user ON vivexa_forecasts (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_org_workspaces (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    industry TEXT DEFAULT 'Enterprise Analytics',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_org_members (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES vivexa_org_workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'analyst',
    department TEXT DEFAULT 'Analytics',
    status TEXT NOT NULL DEFAULT 'active',
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_vivexa_org_members_ws_user ON vivexa_org_members (workspace_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS vivexa_org_invitations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES vivexa_org_workspaces(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'analyst',
    department TEXT DEFAULT 'Analytics',
    invited_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE vivexa_org_workspaces ADD COLUMN IF NOT EXISTS is_personal BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE vivexa_projects ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_projects_ws ON vivexa_projects (workspace_id, updated_at DESC)`,
  `ALTER TABLE vivexa_datasets ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_datasets_ws ON vivexa_datasets (workspace_id, created_at DESC)`,
  `ALTER TABLE vivexa_reports ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_reports_ws ON vivexa_reports (workspace_id, created_at DESC)`,
  `ALTER TABLE vivexa_notebooks ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_notebooks_ws ON vivexa_notebooks (workspace_id, updated_at DESC)`,
  `ALTER TABLE vivexa_forecasts ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_forecasts_ws ON vivexa_forecasts (workspace_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_dashboard_widgets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT,
    title TEXT NOT NULL,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_dashboard_widgets_ws ON vivexa_dashboard_widgets (workspace_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_dashboard_widgets_user ON vivexa_dashboard_widgets (user_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_report_collab_state (
    report_id TEXT NOT NULL,
    workspace_scope TEXT NOT NULL,
    executive_notes TEXT NOT NULL DEFAULT '',
    action_statuses_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (report_id, workspace_scope)
  )`,
  `CREATE TABLE IF NOT EXISTS vivexa_metric_definitions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT,
    name TEXT NOT NULL,
    label TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sql_expression TEXT NOT NULL,
    yaml_spec TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT '',
    assertion_rule TEXT NOT NULL DEFAULT 'non_negative',
    status TEXT NOT NULL DEFAULT 'verified',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_metric_defs_ws ON vivexa_metric_definitions (workspace_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_metric_defs_user ON vivexa_metric_definitions (user_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS vivexa_decision_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT,
    title TEXT NOT NULL,
    decision_date TEXT NOT NULL,
    metric_name TEXT NOT NULL,
    expected_lift_pct NUMERIC NOT NULL DEFAULT 0,
    owner TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'tracking',
    notes TEXT NOT NULL DEFAULT '',
    baseline_value NUMERIC,
    current_value NUMERIC,
    p_value NUMERIC,
    certificate_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_decision_ledger_ws ON vivexa_decision_ledger (workspace_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_vivexa_decision_ledger_user ON vivexa_decision_ledger (user_id, created_at DESC)`,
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
        logger.warn({ err: err?.message || err }, "PostgresPool unified schema bootstrap skipped");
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
