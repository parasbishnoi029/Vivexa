-- Migration 003: Pure-Postgres Workspace Tables, Shared SSO Codes, Scheduled Board Briefings, and Enterprise Compliance Bundle
-- Enables zero-Supabase pure-PostgreSQL deployments (DATABASE_URL + S3/R2 + Redis)

ALTER TABLE vivexa_sso_configs
  ADD COLUMN IF NOT EXISTS group_role_map JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS vivexa_sso_codes (
  code TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vivexa_sso_codes_exp
  ON vivexa_sso_codes (expires_at);

CREATE TABLE IF NOT EXISTS vivexa_projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vivexa_projects_user
  ON vivexa_projects (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_datasets (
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
);

CREATE INDEX IF NOT EXISTS idx_vivexa_datasets_user
  ON vivexa_datasets (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_audit_logs (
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
);

CREATE INDEX IF NOT EXISTS idx_vivexa_audit_logs_created
  ON vivexa_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_scheduled_briefings (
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
);

ALTER TABLE vivexa_scheduled_briefings
  ADD COLUMN IF NOT EXISTS recipient_email TEXT;

CREATE INDEX IF NOT EXISTS idx_vivexa_scheduled_briefings_user
  ON vivexa_scheduled_briefings (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_reports (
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
);

CREATE INDEX IF NOT EXISTS idx_vivexa_reports_user
  ON vivexa_reports (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_compliance_settings (
  organization_id TEXT PRIMARY KEY,
  retention_days INTEGER NOT NULL DEFAULT 365,
  siem_webhook_url TEXT,
  siem_provider TEXT,
  siem_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  encrypted_siem_token TEXT,
  scim_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  encrypted_scim_token TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
