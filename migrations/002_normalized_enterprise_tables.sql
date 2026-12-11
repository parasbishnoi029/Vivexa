-- 002_normalized_enterprise_tables.sql
-- Breaks up the single-row vivexa_runtime_state JSONB blob into row-level
-- normalized PostgreSQL tables for multi-replica concurrency safety, plus
-- enterprise tables for Signed Audit Certificates, SSO (SAML/OIDC), and Stripe Billing.

CREATE TABLE IF NOT EXISTS vivexa_role_policies (
  role_name TEXT PRIMARY KEY,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vivexa_user_settings (
  user_id TEXT PRIMARY KEY,
  theme TEXT,
  profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  plan TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vivexa_user_overrides (
  override_key TEXT PRIMARY KEY,
  email TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_user_overrides_email ON vivexa_user_overrides (email);

CREATE TABLE IF NOT EXISTS vivexa_upgrade_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  user_name TEXT NOT NULL,
  current_plan TEXT NOT NULL,
  requested_plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_upgrade_requests_user ON vivexa_upgrade_requests (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_api_keys (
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
);
CREATE INDEX IF NOT EXISTS idx_vivexa_api_keys_user ON vivexa_api_keys (user_id);

CREATE TABLE IF NOT EXISTS vivexa_local_users (
  email TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vivexa_audit_certificates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  dataset_name TEXT NOT NULL,
  dataset_hash TEXT NOT NULL,
  python_version TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  signature TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_audit_certs_user ON vivexa_audit_certificates (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vivexa_sso_configs (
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
);

CREATE TABLE IF NOT EXISTS vivexa_billing_subscriptions (
  user_id TEXT PRIMARY KEY,
  user_email TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  plan TEXT NOT NULL DEFAULT 'free',
  seats INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  current_period_end TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vivexa_billing_customer ON vivexa_billing_subscriptions (stripe_customer_id);

-- Parquet lakehouse metadata columns on session tables
ALTER TABLE vivexa_session_tables ADD COLUMN IF NOT EXISTS parquet_uri TEXT;
ALTER TABLE vivexa_session_tables ADD COLUMN IF NOT EXISTS dataset_hash TEXT;
