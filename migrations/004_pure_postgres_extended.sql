-- Vivexa Enterprise Migration 004:
-- Distributed Locks, Timezone-Aware Cron Briefings, and Full Pure-Postgres Parity
-- (Notebooks, Forecasts, Workspaces, Organization Members & Invitations)

ALTER TABLE vivexa_scheduled_briefings
  ADD COLUMN IF NOT EXISTS cron_expression TEXT;

ALTER TABLE vivexa_scheduled_briefings
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC';

-- Multi-replica distributed lease locks (fallback when Redis is unavailable)
CREATE TABLE IF NOT EXISTS vivexa_distributed_locks (
  lock_key TEXT PRIMARY KEY,
  owner_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_distributed_locks_exp
  ON vivexa_distributed_locks (expires_at);

-- Saved Interactive Notebooks (Pure-Postgres)
CREATE TABLE IF NOT EXISTS vivexa_notebooks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  dataset_id TEXT,
  title TEXT NOT NULL,
  cells_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_notebooks_user
  ON vivexa_notebooks (user_id, updated_at DESC);

-- Time-Series Forecasts (Pure-Postgres)
CREATE TABLE IF NOT EXISTS vivexa_forecasts (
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
);
CREATE INDEX IF NOT EXISTS idx_vivexa_forecasts_user
  ON vivexa_forecasts (user_id, created_at DESC);

-- Organizations / Workspaces (Pure-Postgres)
CREATE TABLE IF NOT EXISTS vivexa_org_workspaces (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  industry TEXT DEFAULT 'Enterprise Analytics',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_org_workspaces_owner
  ON vivexa_org_workspaces (owner_id, created_at DESC);

-- Organization Members (Pure-Postgres)
CREATE TABLE IF NOT EXISTS vivexa_org_members (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES vivexa_org_workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'analyst',
  department TEXT DEFAULT 'Analytics',
  status TEXT NOT NULL DEFAULT 'active',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vivexa_org_members_ws_user
  ON vivexa_org_members (workspace_id, user_id);

-- Organization Invitations (Pure-Postgres)
CREATE TABLE IF NOT EXISTS vivexa_org_invitations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES vivexa_org_workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'analyst',
  department TEXT DEFAULT 'Analytics',
  invited_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_org_invitations_email
  ON vivexa_org_invitations (LOWER(email), status);
