-- Vivexa Unified PostgreSQL State Schema
-- Eliminates single-node /tmp JSON files and ephemeral in-memory worker/table state
-- Safe to run multiple times (idempotent CREATE TABLE IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS vivexa_runtime_state (
  state_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vivexa_background_jobs (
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
);

ALTER TABLE vivexa_background_jobs ADD COLUMN IF NOT EXISTS claimed_by TEXT;

CREATE INDEX IF NOT EXISTS idx_vivexa_jobs_created_at
  ON vivexa_background_jobs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vivexa_background_jobs_pending
  ON vivexa_background_jobs (status, created_at ASC);

CREATE TABLE IF NOT EXISTS vivexa_session_tables (
  table_name TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT 'default_tenant',
  row_count INTEGER NOT NULL DEFAULT 0,
  columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (table_name, tenant_id)
);

CREATE INDEX IF NOT EXISTS idx_vivexa_session_tables_updated_at
  ON vivexa_session_tables (updated_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_data_connectors (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  connector_type TEXT NOT NULL,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  encrypted_secret TEXT,
  schedule_cadence TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_synced_at TIMESTAMPTZ
);

ALTER TABLE vivexa_data_connectors ADD COLUMN IF NOT EXISTS encrypted_secret TEXT;
ALTER TABLE vivexa_data_connectors ADD COLUMN IF NOT EXISTS schedule_cadence TEXT NOT NULL DEFAULT 'manual';

CREATE INDEX IF NOT EXISTS idx_vivexa_connectors_user_id
  ON vivexa_data_connectors (user_id);
