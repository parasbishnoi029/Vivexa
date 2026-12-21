import { pgQuery, isPostgresConfigured } from "../../db/postgresPool";
import { logger } from "../../utils/logger";
import {
  PersistedState,
  StoredApiKey,
  StoredAuditCertificate,
  StoredBillingSubscription,
  StoredDataConnector,
  StoredSsoConfig,
  StoredUpgradeRequest,
  StoredUserOverride,
  StoredUserSettings,
} from "./types";

function logPgWriteError(operation: string, err: unknown, meta: Record<string, unknown> = {}): void {
  logger.error(
    {
      operation,
      err: err instanceof Error ? err.message : String(err),
      ...meta,
    },
    "postgres_state_write_failed"
  );
}

export async function loadNormalizedStateFromPostgres(): Promise<{
  totalRows: number;
  state: Partial<PersistedState>;
} | null> {
  if (!isPostgresConfigured()) return null;

  const [
    rolesRes,
    settingsRes,
    overridesRes,
    upgradesRes,
    keysRes,
    localUsersRes,
    connectorsRes,
    certsRes,
    ssoRes,
    billingRes,
  ] = await Promise.all([
    pgQuery<{ role_name: string; permissions: string[] }>("SELECT role_name, permissions FROM vivexa_role_policies"),
    pgQuery<{ user_id: string; theme: any; profile: any; preferences: any; plan: string | null; updated_at: string }>(
      "SELECT user_id, theme, profile, preferences, plan, updated_at FROM vivexa_user_settings"
    ),
    pgQuery<{ override_key: string; payload: StoredUserOverride }>("SELECT override_key, payload FROM vivexa_user_overrides"),
    pgQuery<any>(
      "SELECT id, user_id, user_email, user_name, current_plan, requested_plan, status, created_at, updated_at FROM vivexa_upgrade_requests ORDER BY created_at DESC LIMIT 500"
    ),
    pgQuery<any>(
      "SELECT id, user_id, name, prefix, key_hash, environment, status, is_active, created_at, last_used_at, expires_at FROM vivexa_api_keys ORDER BY created_at DESC LIMIT 1000"
    ),
    pgQuery<{ email: string; payload: any }>("SELECT email, payload FROM vivexa_local_users"),
    pgQuery<any>(
      "SELECT id, user_id, name, connector_type, config_json, encrypted_secret, schedule_cadence, created_at, last_synced_at FROM vivexa_data_connectors ORDER BY created_at DESC"
    ),
    pgQuery<any>(
      "SELECT id, user_id, dataset_name, dataset_hash, python_version, sha256_hash, signature, payload, created_at FROM vivexa_audit_certificates ORDER BY created_at DESC LIMIT 500"
    ),
    pgQuery<any>(
      "SELECT domain, organization_id, provider_type, display_name, issuer_url, client_id, encrypted_client_secret, sso_url, entity_id, certificate_pem, group_role_map, enabled, updated_at FROM vivexa_sso_configs"
    ),
    pgQuery<any>(
      "SELECT user_id, user_email, stripe_customer_id, stripe_subscription_id, plan, seats, status, current_period_end, updated_at FROM vivexa_billing_subscriptions"
    ),
  ]);

  const totalRows =
    (rolesRes?.rowCount || 0) +
    (settingsRes?.rowCount || 0) +
    (overridesRes?.rowCount || 0) +
    (upgradesRes?.rowCount || 0) +
    (keysRes?.rowCount || 0) +
    (localUsersRes?.rowCount || 0) +
    (connectorsRes?.rowCount || 0) +
    (certsRes?.rowCount || 0) +
    (ssoRes?.rowCount || 0) +
    (billingRes?.rowCount || 0);

  if (totalRows === 0) {
    return { totalRows: 0, state: {} };
  }

  const remote: Partial<PersistedState> = {
    rolePolicies: {},
    userSettings: {},
    userOverrides: {},
    upgradeRequests: [],
    apiKeys: [],
    localUsers: {},
    dataConnectors: [],
    auditCertificates: [],
    ssoConfigs: {},
    billingSubscriptions: {},
  };

  for (const row of rolesRes?.rows || []) {
    remote.rolePolicies![row.role_name] = Array.isArray(row.permissions) ? row.permissions : [];
  }
  for (const row of settingsRes?.rows || []) {
    remote.userSettings![row.user_id] = {
      theme: row.theme || undefined,
      profile: row.profile || {},
      preferences: row.preferences || {},
      plan: row.plan || undefined,
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }
  for (const row of overridesRes?.rows || []) {
    remote.userOverrides![row.override_key] = row.payload;
  }
  remote.upgradeRequests = (upgradesRes?.rows || []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    user_email: row.user_email,
    user_name: row.user_name,
    current_plan: row.current_plan,
    requested_plan: row.requested_plan,
    status: row.status,
    date: new Date(row.created_at).toISOString(),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
  }));
  remote.apiKeys = (keysRes?.rows || []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    prefix: row.prefix,
    key_hash: row.key_hash,
    environment: row.environment,
    status: row.status,
    is_active: Boolean(row.is_active),
    created_at: new Date(row.created_at).toISOString(),
    last_used_at: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    expires_at: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  }));
  for (const row of localUsersRes?.rows || []) {
    remote.localUsers![row.email.toLowerCase()] = row.payload;
  }
  remote.dataConnectors = (connectorsRes?.rows || []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    connector_type: row.connector_type,
    config: row.config_json || {},
    encrypted_secret: row.encrypted_secret || null,
    schedule_cadence: row.schedule_cadence || "manual",
    created_at: new Date(row.created_at).toISOString(),
    last_synced_at: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
  }));
  remote.auditCertificates = (certsRes?.rows || []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    dataset_name: row.dataset_name,
    dataset_hash: row.dataset_hash,
    python_version: row.python_version,
    sha256_hash: row.sha256_hash,
    signature: row.signature,
    payload: row.payload || {},
    created_at: new Date(row.created_at).toISOString(),
  }));
  for (const row of ssoRes?.rows || []) {
    remote.ssoConfigs![row.domain.toLowerCase()] = {
      domain: row.domain.toLowerCase(),
      organization_id: row.organization_id || "default_org",
      provider_type: row.provider_type === "saml" ? "saml" : "oidc",
      display_name: row.display_name,
      issuer_url: row.issuer_url,
      client_id: row.client_id,
      encrypted_client_secret: row.encrypted_client_secret,
      sso_url: row.sso_url,
      entity_id: row.entity_id,
      certificate_pem: row.certificate_pem,
      group_role_map: row.group_role_map && typeof row.group_role_map === "object" ? row.group_role_map : {},
      enabled: Boolean(row.enabled),
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }
  for (const row of billingRes?.rows || []) {
    remote.billingSubscriptions![row.user_id] = {
      user_id: row.user_id,
      user_email: row.user_email,
      stripe_customer_id: row.stripe_customer_id,
      stripe_subscription_id: row.stripe_subscription_id,
      plan: row.plan,
      seats: Number(row.seats || 1),
      status: row.status,
      current_period_end: row.current_period_end ? new Date(row.current_period_end).toISOString() : null,
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }

  return { totalRows, state: remote };
}

export async function backfillNormalizedTablesInPostgres(state: PersistedState): Promise<void> {
  if (!isPostgresConfigured()) return;
  try {
    for (const [roleName, perms] of Object.entries(state.rolePolicies)) {
      await pgQuery(
        `INSERT INTO vivexa_role_policies (role_name, permissions, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (role_name) DO NOTHING`,
        [roleName, JSON.stringify(perms)]
      );
    }
    for (const [userId, settings] of Object.entries(state.userSettings)) {
      await pgQuery(
        `INSERT INTO vivexa_user_settings (user_id, theme, profile, preferences, plan, updated_at)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6::timestamptz)
         ON CONFLICT (user_id) DO NOTHING`,
        [
          userId,
          settings.theme || null,
          JSON.stringify(settings.profile || {}),
          JSON.stringify(settings.preferences || {}),
          settings.plan || null,
          settings.updated_at || new Date().toISOString(),
        ]
      );
    }
    for (const [overrideKey, override] of Object.entries(state.userOverrides)) {
      await pgQuery(
        `INSERT INTO vivexa_user_overrides (override_key, email, payload, updated_at)
         VALUES ($1, $2, $3::jsonb, $4::timestamptz)
         ON CONFLICT (override_key) DO NOTHING`,
        [
          overrideKey,
          override.email ? override.email.toLowerCase() : null,
          JSON.stringify(override),
          override.updated_at || new Date().toISOString(),
        ]
      );
    }
    for (const req of state.upgradeRequests) {
      await pgQuery(
        `INSERT INTO vivexa_upgrade_requests (id, user_id, user_email, user_name, current_plan, requested_plan, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          req.id,
          req.user_id,
          req.user_email,
          req.user_name,
          req.current_plan,
          req.requested_plan,
          req.status,
          req.date || new Date().toISOString(),
          req.updated_at || req.date || new Date().toISOString(),
        ]
      );
    }
    for (const key of state.apiKeys) {
      await pgQuery(
        `INSERT INTO vivexa_api_keys (id, user_id, name, prefix, key_hash, environment, status, is_active, created_at, last_used_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz, $11::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          key.id,
          key.user_id,
          key.name,
          key.prefix,
          key.key_hash,
          key.environment || "live",
          key.status,
          key.is_active,
          key.created_at,
          key.last_used_at || null,
          key.expires_at || null,
        ]
      );
    }
    for (const [email, rec] of Object.entries(state.localUsers)) {
      if (!rec?.id) continue;
      await pgQuery(
        `INSERT INTO vivexa_local_users (email, id, payload, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW(), NOW())
         ON CONFLICT (email) DO NOTHING`,
        [email.toLowerCase(), rec.id, JSON.stringify(rec)]
      );
    }
  } catch (err) {
    logPgWriteError("backfillNormalizedTablesInPostgres", err);
  }
}

// ── Direct Row-Level Lookups for Multi-Replica Consistency ───────────────────

export async function pgFindActiveApiKeyByHash(keyHash: string): Promise<StoredApiKey | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT id, user_id, name, prefix, key_hash, environment, status, is_active, created_at, last_used_at, expires_at
     FROM vivexa_api_keys
     WHERE key_hash = $1 AND status = 'active' AND is_active = TRUE
     LIMIT 1`,
    [keyHash]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    prefix: row.prefix,
    key_hash: row.key_hash,
    environment: row.environment,
    status: row.status,
    is_active: Boolean(row.is_active),
    created_at: new Date(row.created_at).toISOString(),
    last_used_at: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    expires_at: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  };
}

export async function pgGetAuditCertificate(id: string): Promise<StoredAuditCertificate | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT id, user_id, dataset_name, dataset_hash, python_version, sha256_hash, signature, payload, created_at
     FROM vivexa_audit_certificates WHERE id = $1 LIMIT 1`,
    [id]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    dataset_name: row.dataset_name,
    dataset_hash: row.dataset_hash,
    python_version: row.python_version,
    sha256_hash: row.sha256_hash,
    signature: row.signature,
    payload: row.payload || {},
    created_at: new Date(row.created_at).toISOString(),
  };
}

export async function pgGetSsoConfigByDomain(domain: string): Promise<StoredSsoConfig | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT domain, organization_id, provider_type, display_name, issuer_url, client_id, encrypted_client_secret, sso_url, entity_id, certificate_pem, group_role_map, enabled, updated_at
     FROM vivexa_sso_configs WHERE domain = $1 LIMIT 1`,
    [domain.trim().toLowerCase()]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    domain: row.domain.toLowerCase(),
    organization_id: row.organization_id || "default_org",
    provider_type: row.provider_type === "saml" ? "saml" : "oidc",
    display_name: row.display_name,
    issuer_url: row.issuer_url,
    client_id: row.client_id,
    encrypted_client_secret: row.encrypted_client_secret,
    sso_url: row.sso_url,
    entity_id: row.entity_id,
    certificate_pem: row.certificate_pem,
    group_role_map: row.group_role_map && typeof row.group_role_map === "object" ? row.group_role_map : {},
    enabled: Boolean(row.enabled),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export async function pgGetBillingSubscription(userId: string): Promise<StoredBillingSubscription | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT user_id, user_email, stripe_customer_id, stripe_subscription_id, plan, seats, status, current_period_end, updated_at
     FROM vivexa_billing_subscriptions WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    user_id: row.user_id,
    user_email: row.user_email,
    stripe_customer_id: row.stripe_customer_id,
    stripe_subscription_id: row.stripe_subscription_id,
    plan: row.plan,
    seats: Number(row.seats || 1),
    status: row.status,
    current_period_end: row.current_period_end ? new Date(row.current_period_end).toISOString() : null,
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export async function pgGetUserOverridesForPrincipal(
  userId?: string | null,
  email?: string | null
): Promise<{ byId: StoredUserOverride | null; byEmail: StoredUserOverride | null }> {
  if (!isPostgresConfigured()) return { byId: null, byEmail: null };
  const cleanEmail = email ? email.trim().toLowerCase() : null;
  const res = await pgQuery<{ override_key: string; email: string | null; payload: StoredUserOverride }>(
    `SELECT override_key, email, payload
     FROM vivexa_user_overrides
     WHERE ($1::text IS NOT NULL AND override_key = $1)
        OR ($2::text IS NOT NULL AND (override_key = 'email:' || $2 OR LOWER(email) = $2))`,
    [userId || null, cleanEmail]
  );
  let byId: StoredUserOverride | null = null;
  let byEmail: StoredUserOverride | null = null;
  for (const row of res?.rows || []) {
    if (userId && row.override_key === userId) {
      byId = row.payload;
    } else if (cleanEmail) {
      byEmail = row.payload;
    }
  }
  return { byId, byEmail };
}

export async function pgGetApiKeysForUser(userId: string): Promise<Omit<StoredApiKey, "key_hash">[] | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT id, user_id, name, prefix, environment, status, is_active, created_at, last_used_at, expires_at
     FROM vivexa_api_keys
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId]
  );
  return (res?.rows || []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    prefix: row.prefix,
    environment: row.environment,
    status: row.status,
    is_active: Boolean(row.is_active),
    created_at: new Date(row.created_at).toISOString(),
    last_used_at: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    expires_at: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  }));
}

export async function pgGetApiKeyById(
  userId: string,
  keyId: string
): Promise<Omit<StoredApiKey, "key_hash"> | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT id, user_id, name, prefix, environment, status, is_active, created_at, last_used_at, expires_at
     FROM vivexa_api_keys
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [keyId, userId]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    prefix: row.prefix,
    environment: row.environment,
    status: row.status,
    is_active: Boolean(row.is_active),
    created_at: new Date(row.created_at).toISOString(),
    last_used_at: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    expires_at: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  };
}

export async function pgGetUserSettings(userId: string): Promise<StoredUserSettings | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<{
    user_id: string;
    theme: any;
    profile: any;
    preferences: any;
    plan: string | null;
    updated_at: string;
  }>(
    `SELECT user_id, theme, profile, preferences, plan, updated_at
     FROM vivexa_user_settings
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    theme: row.theme || undefined,
    profile: row.profile || {},
    preferences: row.preferences || {},
    plan: row.plan || undefined,
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export async function pgGetBillingSubscriptionByCustomer(
  stripeCustomerId: string
): Promise<StoredBillingSubscription | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT user_id, user_email, stripe_customer_id, stripe_subscription_id, plan, seats, status, current_period_end, updated_at
     FROM vivexa_billing_subscriptions
     WHERE stripe_customer_id = $1
     LIMIT 1`,
    [stripeCustomerId]
  );
  const row = res?.rows?.[0];
  if (!row) return null;
  return {
    user_id: row.user_id,
    user_email: row.user_email,
    stripe_customer_id: row.stripe_customer_id,
    stripe_subscription_id: row.stripe_subscription_id,
    plan: row.plan,
    seats: Number(row.seats || 1),
    status: row.status,
    current_period_end: row.current_period_end ? new Date(row.current_period_end).toISOString() : null,
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export async function pgListSsoConfigs(): Promise<StoredSsoConfig[] | null> {
  if (!isPostgresConfigured()) return null;
  const res = await pgQuery<any>(
    `SELECT domain, organization_id, provider_type, display_name, issuer_url, client_id, encrypted_client_secret, sso_url, entity_id, certificate_pem, group_role_map, enabled, updated_at
     FROM vivexa_sso_configs`
  );
  return (res?.rows || []).map((row) => ({
    domain: row.domain.toLowerCase(),
    organization_id: row.organization_id || "default_org",
    provider_type: row.provider_type === "saml" ? "saml" : "oidc",
    display_name: row.display_name,
    issuer_url: row.issuer_url,
    client_id: row.client_id,
    encrypted_client_secret: row.encrypted_client_secret,
    sso_url: row.sso_url,
    entity_id: row.entity_id,
    certificate_pem: row.certificate_pem,
    group_role_map: row.group_role_map && typeof row.group_role_map === "object" ? row.group_role_map : {},
    enabled: Boolean(row.enabled),
    updated_at: new Date(row.updated_at).toISOString(),
  }));
}

// ── Row-Level Normalized Upserts & Deletes ───────────────────────────────────

export function pgUpsertLocalUser(email: string, record: any): void {
  if (!isPostgresConfigured() || !record?.id) return;
  pgQuery(
    `INSERT INTO vivexa_local_users (email, id, payload, created_at, updated_at)
     VALUES ($1, $2, $3::jsonb, NOW(), NOW())
     ON CONFLICT (email) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [email.toLowerCase(), record.id, JSON.stringify(record)]
  ).catch((err) => logPgWriteError("pgUpsertLocalUser", err, { email: email.toLowerCase() }));
}

export function pgDeleteLocalUser(email: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("DELETE FROM vivexa_local_users WHERE email = $1", [email.toLowerCase()]).catch((err) =>
    logPgWriteError("pgDeleteLocalUser", err, { email: email.toLowerCase() })
  );
}

export function pgUpsertRolePolicy(roleName: string, permissions: string[]): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_role_policies (role_name, permissions, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (role_name) DO UPDATE SET permissions = EXCLUDED.permissions, updated_at = NOW()`,
    [roleName, JSON.stringify(permissions)]
  ).catch((err) => logPgWriteError("pgUpsertRolePolicy", err, { roleName }));
}

export function pgUpsertUserSettings(userId: string, merged: StoredUserSettings): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_user_settings (user_id, theme, profile, preferences, plan, updated_at)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6::timestamptz)
     ON CONFLICT (user_id) DO UPDATE SET
       theme = EXCLUDED.theme,
       profile = EXCLUDED.profile,
       preferences = EXCLUDED.preferences,
       plan = EXCLUDED.plan,
       updated_at = EXCLUDED.updated_at`,
    [
      userId,
      merged.theme || null,
      JSON.stringify(merged.profile || {}),
      JSON.stringify(merged.preferences || {}),
      merged.plan || null,
      merged.updated_at,
    ]
  ).catch((err) => logPgWriteError("pgUpsertUserSettings", err, { userId }));
}

export function pgUpsertUserOverride(userId: string, merged: StoredUserOverride): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_user_overrides (override_key, email, payload, updated_at)
     VALUES ($1, $2, $3::jsonb, $4::timestamptz)
     ON CONFLICT (override_key) DO UPDATE SET
       email = COALESCE(EXCLUDED.email, vivexa_user_overrides.email),
       payload = EXCLUDED.payload,
       updated_at = EXCLUDED.updated_at`,
    [userId, merged.email ? merged.email.toLowerCase() : null, JSON.stringify(merged), merged.updated_at]
  ).catch((err) => logPgWriteError("pgUpsertUserOverride", err, { userId }));
}

export function pgDeleteUserOverrideAndSettings(userId: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("DELETE FROM vivexa_user_overrides WHERE override_key = $1", [userId]).catch((err) =>
    logPgWriteError("pgDeleteUserOverride", err, { userId })
  );
  pgQuery("DELETE FROM vivexa_user_settings WHERE user_id = $1", [userId]).catch((err) =>
    logPgWriteError("pgDeleteUserSettings", err, { userId })
  );
}

export function pgUpsertUpgradeRequest(req: StoredUpgradeRequest): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_upgrade_requests (id, user_id, user_email, user_name, current_plan, requested_plan, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, NOW())
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, requested_plan = EXCLUDED.requested_plan, updated_at = NOW()`,
    [req.id, req.user_id, req.user_email, req.user_name, req.current_plan, req.requested_plan, req.status, req.date]
  ).catch((err) => logPgWriteError("pgUpsertUpgradeRequest", err, { requestId: req.id }));
}

export function pgUpdateUpgradeRequestStatus(id: string, status: "approved" | "rejected", updatedAt: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("UPDATE vivexa_upgrade_requests SET status = $1, updated_at = $2::timestamptz WHERE id = $3", [
    status,
    updatedAt,
    id,
  ]).catch((err) => logPgWriteError("pgUpdateUpgradeRequestStatus", err, { requestId: id }));
}

export function pgInsertApiKey(record: StoredApiKey): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_api_keys (id, user_id, name, prefix, key_hash, environment, status, is_active, created_at, last_used_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz, $11::timestamptz)
     ON CONFLICT (id) DO NOTHING`,
    [
      record.id,
      record.user_id,
      record.name,
      record.prefix,
      record.key_hash,
      record.environment || "live",
      record.status,
      record.is_active,
      record.created_at,
      record.last_used_at || null,
      record.expires_at || null,
    ]
  ).catch((err) => logPgWriteError("pgInsertApiKey", err, { keyId: record.id }));
}

export function pgUpdateApiKey(userId: string, keyId: string, target: StoredApiKey): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    "UPDATE vivexa_api_keys SET name = $1, status = $2, is_active = $3 WHERE id = $4 AND user_id = $5",
    [target.name, target.status, target.is_active, keyId, userId]
  ).catch((err) => logPgWriteError("pgUpdateApiKey", err, { keyId, userId }));
}

export function pgTouchApiKeyLastUsed(keyId: string, timestamp: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("UPDATE vivexa_api_keys SET last_used_at = $1::timestamptz WHERE id = $2", [timestamp, keyId]).catch((err) =>
    logPgWriteError("pgTouchApiKeyLastUsed", err, { keyId })
  );
}

export function pgRevokeApiKey(userId: string, keyId: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("UPDATE vivexa_api_keys SET status = 'revoked', is_active = FALSE WHERE id = $1 AND user_id = $2", [
    keyId,
    userId,
  ]).catch((err) => logPgWriteError("pgRevokeApiKey", err, { keyId, userId }));
}

export function pgDeleteApiKey(userId: string, keyId: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("DELETE FROM vivexa_api_keys WHERE id = $1 AND user_id = $2", [keyId, userId]).catch((err) =>
    logPgWriteError("pgDeleteApiKey", err, { keyId, userId })
  );
}

export function pgUpsertDataConnector(normalized: StoredDataConnector): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_data_connectors (id, user_id, name, connector_type, config_json, encrypted_secret, schedule_cadence, created_at, last_synced_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::timestamptz, $9::timestamptz)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       config_json = EXCLUDED.config_json,
       encrypted_secret = COALESCE(EXCLUDED.encrypted_secret, vivexa_data_connectors.encrypted_secret),
       schedule_cadence = EXCLUDED.schedule_cadence,
       last_synced_at = EXCLUDED.last_synced_at`,
    [
      normalized.id,
      normalized.user_id,
      normalized.name,
      normalized.connector_type,
      JSON.stringify(normalized.config),
      normalized.encrypted_secret || null,
      normalized.schedule_cadence || "manual",
      normalized.created_at,
      normalized.last_synced_at || null,
    ]
  ).catch((err) => logPgWriteError("pgUpsertDataConnector", err, { connectorId: normalized.id }));
}

export function pgUpdateDataConnectorSchedule(userId: string, connectorId: string, scheduleCadence: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("UPDATE vivexa_data_connectors SET schedule_cadence = $1 WHERE id = $2 AND user_id = $3", [
    scheduleCadence,
    connectorId,
    userId,
  ]).catch((err) => logPgWriteError("pgUpdateDataConnectorSchedule", err, { connectorId, userId }));
}

export function pgDeleteDataConnector(userId: string, connectorId: string): void {
  if (!isPostgresConfigured()) return;
  pgQuery("DELETE FROM vivexa_data_connectors WHERE id = $1 AND user_id = $2", [connectorId, userId]).catch((err) =>
    logPgWriteError("pgDeleteDataConnector", err, { connectorId, userId })
  );
}

export function pgInsertAuditCertificate(cert: StoredAuditCertificate): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_audit_certificates (id, user_id, dataset_name, dataset_hash, python_version, sha256_hash, signature, payload, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz)
     ON CONFLICT (id) DO NOTHING`,
    [
      cert.id,
      cert.user_id,
      cert.dataset_name,
      cert.dataset_hash,
      cert.python_version,
      cert.sha256_hash,
      cert.signature,
      JSON.stringify(cert.payload),
      cert.created_at,
    ]
  ).catch((err) => logPgWriteError("pgInsertAuditCertificate", err, { certificateId: cert.id }));
}

export function pgUpsertSsoConfig(merged: StoredSsoConfig): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_sso_configs
     (domain, organization_id, provider_type, display_name, issuer_url, client_id, encrypted_client_secret, sso_url, entity_id, certificate_pem, group_role_map, enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13::timestamptz)
     ON CONFLICT (domain) DO UPDATE SET
       organization_id = EXCLUDED.organization_id,
       provider_type = EXCLUDED.provider_type,
       display_name = EXCLUDED.display_name,
       issuer_url = EXCLUDED.issuer_url,
       client_id = EXCLUDED.client_id,
       encrypted_client_secret = COALESCE(EXCLUDED.encrypted_client_secret, vivexa_sso_configs.encrypted_client_secret),
       sso_url = EXCLUDED.sso_url,
       entity_id = EXCLUDED.entity_id,
       certificate_pem = EXCLUDED.certificate_pem,
       group_role_map = EXCLUDED.group_role_map,
       enabled = EXCLUDED.enabled,
       updated_at = EXCLUDED.updated_at`,
    [
      merged.domain,
      merged.organization_id || "default_org",
      merged.provider_type,
      merged.display_name,
      merged.issuer_url || null,
      merged.client_id || null,
      merged.encrypted_client_secret || null,
      merged.sso_url || null,
      merged.entity_id || null,
      merged.certificate_pem || null,
      JSON.stringify(merged.group_role_map || {}),
      merged.enabled,
      merged.updated_at,
    ]
  ).catch((err) => logPgWriteError("pgUpsertSsoConfig", err, { domain: merged.domain }));
}

export function pgUpsertBillingSubscription(record: StoredBillingSubscription): void {
  if (!isPostgresConfigured()) return;
  pgQuery(
    `INSERT INTO vivexa_billing_subscriptions
     (user_id, user_email, stripe_customer_id, stripe_subscription_id, plan, seats, status, current_period_end, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz)
     ON CONFLICT (user_id) DO UPDATE SET
       user_email = COALESCE(EXCLUDED.user_email, vivexa_billing_subscriptions.user_email),
       stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, vivexa_billing_subscriptions.stripe_customer_id),
       stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, vivexa_billing_subscriptions.stripe_subscription_id),
       plan = EXCLUDED.plan,
       seats = EXCLUDED.seats,
       status = EXCLUDED.status,
       current_period_end = EXCLUDED.current_period_end,
       updated_at = EXCLUDED.updated_at`,
    [
      record.user_id,
      record.user_email || null,
      record.stripe_customer_id || null,
      record.stripe_subscription_id || null,
      record.plan,
      record.seats,
      record.status,
      record.current_period_end || null,
      record.updated_at,
    ]
  ).catch((err) => logPgWriteError("pgUpsertBillingSubscription", err, { userId: record.user_id }));
}
