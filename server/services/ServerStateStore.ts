import fs from "fs";
import path from "path";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { pgQuery, isPostgresConfigured, getPersistenceBackendInfo } from "../db/postgresPool";

export type ConnectorScheduleCadence = "manual" | "daily" | "weekly";

export interface StoredDataConnector {
  id: string;
  user_id: string;
  name: string;
  connector_type: "postgres" | "google_sheets" | "snowflake" | "bigquery";
  config: Record<string, any>;
  encrypted_secret?: string | null;
  schedule_cadence?: ConnectorScheduleCadence;
  created_at: string;
  last_synced_at?: string | null;
  last_row_count?: number;
}

export interface SanitizedDataConnector extends Omit<StoredDataConnector, "encrypted_secret"> {
  hasEncryptedCredentials: boolean;
  schedule_cadence: ConnectorScheduleCadence;
}

export interface StoredUpgradeRequest {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  current_plan: string;
  requested_plan: string;
  status: "pending" | "approved" | "rejected";
  date: string;
  updated_at?: string;
}

export interface StoredApiKey {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  key_hash: string;
  environment: string;
  status: "active" | "revoked";
  is_active: boolean;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

export interface StoredUserSettings {
  theme?: "dark" | "light" | "system";
  profile?: {
    full_name?: string;
    username?: string;
    company?: string;
    department?: string;
    role?: string;
    designation?: string;
    phone?: string;
    location?: string;
    website?: string;
    portfolio?: string;
    bio?: string;
    avatar_url?: string;
  };
  preferences?: Record<string, any>;
  plan?: string;
  updated_at: string;
}

export interface StoredUserOverride {
  full_name?: string;
  email?: string;
  phone?: string;
  department?: string;
  designation?: string;
  organization?: string;
  role?: string;
  plan?: string;
  status?: "active" | "suspended" | "invited" | "inactive";
  permissions?: Record<string, string>;
  feature_flags?: Record<string, boolean>;
  updated_at: string;
}

export interface StoredAuditCertificate {
  id: string;
  user_id: string;
  dataset_name: string;
  dataset_hash: string;
  python_version: string;
  sha256_hash: string;
  signature: string;
  payload: Record<string, any>;
  created_at: string;
}

export interface StoredSsoConfig {
  domain: string;
  organization_id: string;
  provider_type: "oidc" | "saml";
  display_name: string;
  issuer_url?: string | null;
  client_id?: string | null;
  encrypted_client_secret?: string | null;
  sso_url?: string | null;
  entity_id?: string | null;
  certificate_pem?: string | null;
  enabled: boolean;
  updated_at: string;
}

export interface SanitizedSsoConfig extends Omit<StoredSsoConfig, "encrypted_client_secret"> {
  hasClientSecret: boolean;
}

export interface StoredBillingSubscription {
  user_id: string;
  user_email?: string | null;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
  plan: string;
  seats: number;
  status: string;
  current_period_end?: string | null;
  updated_at: string;
}

interface PersistedState {
  rolePolicies: Record<string, string[]>;
  userSettings: Record<string, StoredUserSettings>;
  userOverrides: Record<string, StoredUserOverride>;
  upgradeRequests: StoredUpgradeRequest[];
  apiKeys: StoredApiKey[];
  localUsers: Record<string, any>;
  dataConnectors: StoredDataConnector[];
  auditCertificates: StoredAuditCertificate[];
  ssoConfigs: Record<string, StoredSsoConfig>;
  billingSubscriptions: Record<string, StoredBillingSubscription>;
}

const DEFAULT_ROLE_POLICIES: Record<string, string[]> = {
  "Super Admin": [
    "admin_console", "user_management", "role_management", "billing_management",
    "api_platform", "audit_logs", "feature_flags", "workspace_settings",
    "projects_manage", "datasets_manage", "notebooks_execute", "forecasting_run",
    "reports_create", "ai_chat"
  ],
  "Admin": [
    "admin_console", "user_management", "role_management", "billing_management",
    "api_platform", "audit_logs", "feature_flags", "workspace_settings",
    "projects_manage", "datasets_manage", "notebooks_execute", "forecasting_run",
    "reports_create", "ai_chat"
  ],
  "Owner": [
    "admin_console", "user_management", "role_management", "billing_management",
    "api_platform", "audit_logs", "feature_flags", "workspace_settings",
    "projects_manage", "datasets_manage", "notebooks_execute", "forecasting_run",
    "reports_create", "ai_chat"
  ],
  "Manager": [
    "workspace_settings", "projects_manage", "datasets_manage", "notebooks_execute",
    "forecasting_run", "reports_create", "ai_chat"
  ],
  "Data Scientist": [
    "projects_manage", "datasets_manage", "notebooks_execute", "forecasting_run",
    "reports_create", "ai_chat"
  ],
  "Analyst": [
    "projects_manage", "datasets_manage", "reports_create", "ai_chat"
  ],
  "Member": [
    "projects_manage", "datasets_manage", "reports_create", "ai_chat"
  ],
  "Viewer": [
    "reports_create", "ai_chat"
  ],
  "Guest": []
};

const DATA_DIR = path.join(process.cwd(), ".vivexa_data");
const STATE_FILE = path.join(DATA_DIR, "vivexa_runtime_state.json");
const DB_STATE_KEY = "vivexa_runtime_state_v1";

function createAdminSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const DEFAULT_EMAIL_ROLE_OVERRIDES: Record<string, StoredUserOverride> = {
  "email:parasbishnoi012@gmail.com": {
    email: "parasbishnoi012@gmail.com",
    role: "Super Admin",
    plan: "Enterprise",
    status: "active",
    updated_at: "2026-12-10T00:00:00.000Z",
  },
};

function defaultState(): PersistedState {
  return {
    rolePolicies: JSON.parse(JSON.stringify(DEFAULT_ROLE_POLICIES)),
    userSettings: {},
    userOverrides: JSON.parse(JSON.stringify(DEFAULT_EMAIL_ROLE_OVERRIDES)),
    upgradeRequests: [],
    apiKeys: [],
    localUsers: {},
    dataConnectors: [],
    auditCertificates: [],
    ssoConfigs: {},
    billingSubscriptions: {},
  };
}

class ServerStateStoreImpl {
  private state: PersistedState;
  private dbClient: SupabaseClient | null;
  private supabaseSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private dbSyncedOnce = false;
  private hydrationPromise: Promise<boolean> | null = null;

  constructor() {
    this.dbClient = createAdminSupabaseClient();
    this.state = this.loadFromDisk();
    this.hydrationPromise = this.hydrateFromDatabase().catch(() => false);
  }

  public async ensureHydrated(): Promise<void> {
    if (this.dbSyncedOnce) return;
    if (!this.hydrationPromise) {
      this.hydrationPromise = this.hydrateFromDatabase().catch(() => false);
    }
    await this.hydrationPromise;
  }

  public getBackendStatus() {
    return {
      ...getPersistenceBackendInfo(),
      normalizedRelationalTables: isPostgresConfigured(),
    };
  }

  private loadFromDisk(): PersistedState {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return {
          rolePolicies: { ...DEFAULT_ROLE_POLICIES, ...(parsed.rolePolicies || {}) },
          userSettings: parsed.userSettings || {},
          userOverrides: { ...DEFAULT_EMAIL_ROLE_OVERRIDES, ...(parsed.userOverrides || {}) },
          upgradeRequests: Array.isArray(parsed.upgradeRequests) ? parsed.upgradeRequests : [],
          apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
          localUsers: parsed.localUsers || {},
          dataConnectors: Array.isArray(parsed.dataConnectors) ? parsed.dataConnectors : [],
          auditCertificates: Array.isArray(parsed.auditCertificates) ? parsed.auditCertificates : [],
          ssoConfigs: parsed.ssoConfigs || {},
          billingSubscriptions: parsed.billingSubscriptions || {},
        };
      }
    } catch (err) {
      console.warn("[ServerStateStore] Failed to load local cache state, starting fresh:", err);
    }
    return defaultState();
  }

  private mergeRemoteState(remote: Partial<PersistedState>): void {
    const mergedOverrides: Record<string, StoredUserOverride> = {
      ...DEFAULT_EMAIL_ROLE_OVERRIDES,
      ...(remote.userOverrides || {}),
      ...this.state.userOverrides,
    };

    for (const [key, defaultOverride] of Object.entries(DEFAULT_EMAIL_ROLE_OVERRIDES)) {
      const current = mergedOverrides[key];
      const currentRole = String(current?.role || "").trim().toLowerCase();
      const isCurrentlyAdmin = ["admin", "super admin", "superadmin", "owner"].includes(currentRole);
      mergedOverrides[key] = {
        ...defaultOverride,
        ...(current || {}),
        email: defaultOverride.email,
        role: isCurrentlyAdmin ? current!.role : defaultOverride.role,
        plan:
          current?.plan && !["free", "starter"].includes(String(current.plan).trim().toLowerCase())
            ? current.plan
            : defaultOverride.plan,
        status: current?.status || defaultOverride.status,
      };
    }

    this.state = {
      rolePolicies: { ...DEFAULT_ROLE_POLICIES, ...(remote.rolePolicies || {}), ...this.state.rolePolicies },
      userSettings: { ...(remote.userSettings || {}), ...this.state.userSettings },
      userOverrides: mergedOverrides,
      upgradeRequests:
        this.state.upgradeRequests.length > 0
          ? this.state.upgradeRequests
          : Array.isArray(remote.upgradeRequests)
          ? remote.upgradeRequests
          : [],
      apiKeys:
        this.state.apiKeys.length > 0
          ? this.state.apiKeys
          : Array.isArray(remote.apiKeys)
          ? remote.apiKeys
          : [],
      localUsers: { ...(remote.localUsers || {}), ...this.state.localUsers },
      dataConnectors:
        this.state.dataConnectors.length > 0
          ? this.state.dataConnectors
          : Array.isArray(remote.dataConnectors)
          ? remote.dataConnectors
          : [],
      auditCertificates:
        this.state.auditCertificates.length > 0
          ? this.state.auditCertificates
          : Array.isArray(remote.auditCertificates)
          ? remote.auditCertificates
          : [],
      ssoConfigs: { ...(remote.ssoConfigs || {}), ...this.state.ssoConfigs },
      billingSubscriptions: { ...(remote.billingSubscriptions || {}), ...this.state.billingSubscriptions },
    };
  }

  private async backfillNormalizedTablesFromState(): Promise<void> {
    if (!isPostgresConfigured()) return;
    try {
      for (const [roleName, perms] of Object.entries(this.state.rolePolicies)) {
        await pgQuery(
          `INSERT INTO vivexa_role_policies (role_name, permissions, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (role_name) DO NOTHING`,
          [roleName, JSON.stringify(perms)]
        );
      }
      for (const [userId, settings] of Object.entries(this.state.userSettings)) {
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
      for (const [overrideKey, override] of Object.entries(this.state.userOverrides)) {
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
      for (const req of this.state.upgradeRequests) {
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
      for (const key of this.state.apiKeys) {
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
      for (const [email, rec] of Object.entries(this.state.localUsers)) {
        if (!rec?.id) continue;
        await pgQuery(
          `INSERT INTO vivexa_local_users (email, id, payload, created_at, updated_at)
           VALUES ($1, $2, $3::jsonb, NOW(), NOW())
           ON CONFLICT (email) DO NOTHING`,
          [email.toLowerCase(), rec.id, JSON.stringify(rec)]
        );
      }
    } catch {
      // Non-fatal backfill
    }
  }

  public async hydrateFromDatabase(): Promise<boolean> {
    if (this.dbSyncedOnce) return false;

    // 1. Primary: Normalized PostgreSQL tables (row-level concurrency safe)
    if (isPostgresConfigured()) {
      try {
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
          pgQuery<{ override_key: string; payload: StoredUserOverride }>(
            "SELECT override_key, payload FROM vivexa_user_overrides"
          ),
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
            "SELECT domain, organization_id, provider_type, display_name, issuer_url, client_id, encrypted_client_secret, sso_url, entity_id, certificate_pem, enabled, updated_at FROM vivexa_sso_configs"
          ),
          pgQuery<any>(
            "SELECT user_id, user_email, stripe_customer_id, stripe_subscription_id, plan, seats, status, current_period_end, updated_at FROM vivexa_billing_subscriptions"
          ),
        ]);

        const totalNormalizedRows =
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

        if (totalNormalizedRows > 0) {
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

          this.mergeRemoteState(remote);
          this.dbSyncedOnce = true;
          this.writeLocalCache();
          return true;
        }

        // One-time legacy migration from single-row vivexa_runtime_state blob if normalized tables are empty
        const legacyRes = await pgQuery<{ payload: Partial<PersistedState> }>(
          "SELECT payload FROM vivexa_runtime_state WHERE state_key = $1 LIMIT 1",
          [DB_STATE_KEY]
        );
        const legacyPayload = legacyRes?.rows?.[0]?.payload;
        if (legacyPayload && typeof legacyPayload === "object") {
          this.mergeRemoteState(legacyPayload);
          this.dbSyncedOnce = true;
          this.writeLocalCache();
          await this.backfillNormalizedTablesFromState();
          return true;
        }

        // Seed default normalized rows for fresh Postgres deployments
        await this.backfillNormalizedTablesFromState();
        this.dbSyncedOnce = true;
        return true;
      } catch {
        // Fall through to Supabase or local dev cache
      }
    }

    // 2. Secondary: Supabase Postgres REST (`app_runtime_state`) when DATABASE_URL is unset
    if (!this.dbClient) return false;
    try {
      const { data, error } = await this.dbClient
        .from("app_runtime_state")
        .select("payload")
        .eq("state_key", DB_STATE_KEY)
        .maybeSingle();

      if (!error && data?.payload && typeof data.payload === "object") {
        this.mergeRemoteState(data.payload as Partial<PersistedState>);
        this.dbSyncedOnce = true;
        this.writeLocalCache();
        return true;
      }
    } catch {
      // Local cache remains active
    }
    return false;
  }

  private writeLocalCache(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    } catch (err) {
      console.warn("[ServerStateStore] Failed to write local cache:", err);
    }
  }

  private scheduleLegacySupabaseBackup(): void {
    // Only sync legacy Supabase JSONB table when direct Postgres isn't configured
    if (isPostgresConfigured() || !this.dbClient) return;
    if (this.supabaseSyncTimer) clearTimeout(this.supabaseSyncTimer);
    this.supabaseSyncTimer = setTimeout(async () => {
      if (!this.dbClient) return;
      try {
        await this.dbClient.from("app_runtime_state").upsert(
          {
            state_key: DB_STATE_KEY,
            payload: this.state,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "state_key" }
        );
      } catch {
        // Non-fatal
      }
    }, 300);
  }

  private persistLocalAndFallback(): void {
    this.writeLocalCache();
    this.scheduleLegacySupabaseBackup();
  }

  // ── Local Users (row-level normalized table: vivexa_local_users) ─────────────

  public getLocalUsers(): Record<string, any> {
    return { ...(this.state.localUsers || {}) };
  }

  public upsertLocalUser(email: string, record: any): void {
    if (!this.state.localUsers) this.state.localUsers = {};
    const normalized = email.toLowerCase();
    this.state.localUsers[normalized] = record;
    this.persistLocalAndFallback();
    if (isPostgresConfigured() && record?.id) {
      pgQuery(
        `INSERT INTO vivexa_local_users (email, id, payload, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW(), NOW())
         ON CONFLICT (email) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [normalized, record.id, JSON.stringify(record)]
      ).catch(() => {});
    }
  }

  public deleteLocalUser(email: string): boolean {
    const key = email.trim().toLowerCase();
    if (this.state.localUsers && this.state.localUsers[key]) {
      delete this.state.localUsers[key];
      this.persistLocalAndFallback();
      if (isPostgresConfigured()) {
        pgQuery("DELETE FROM vivexa_local_users WHERE email = $1", [key]).catch(() => {});
      }
      return true;
    }
    return false;
  }

  // ── Role Policies (row-level normalized table: vivexa_role_policies) ─────────

  public getRolePolicies(): Record<string, string[]> {
    return { ...this.state.rolePolicies };
  }

  public updateRolePolicy(roleName: string, permissions: string[]): Record<string, string[]> {
    const deduped = Array.from(new Set(permissions));
    this.state.rolePolicies[roleName] = deduped;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        `INSERT INTO vivexa_role_policies (role_name, permissions, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (role_name) DO UPDATE SET permissions = EXCLUDED.permissions, updated_at = NOW()`,
        [roleName, JSON.stringify(deduped)]
      ).catch(() => {});
    }
    return this.getRolePolicies();
  }

  // ── User Settings (row-level normalized table: vivexa_user_settings) ─────────

  public getUserSettings(userId: string): StoredUserSettings | null {
    return this.state.userSettings[userId] || null;
  }

  public upsertUserSettings(userId: string, patch: Partial<StoredUserSettings>): StoredUserSettings {
    const existing = this.state.userSettings[userId] || { updated_at: new Date().toISOString() };
    const merged: StoredUserSettings = {
      ...existing,
      ...patch,
      profile: patch.profile ? { ...(existing.profile || {}), ...patch.profile } : existing.profile,
      preferences: patch.preferences ? { ...(existing.preferences || {}), ...patch.preferences } : existing.preferences,
      updated_at: new Date().toISOString(),
    };
    this.state.userSettings[userId] = merged;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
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
      ).catch(() => {});
    }
    return merged;
  }

  // ── User Overrides (row-level normalized table: vivexa_user_overrides) ───────

  public getAllUserOverrides(): Record<string, StoredUserOverride> {
    return { ...(this.state.userOverrides || {}) };
  }

  public getDefaultAdminEmails(): string[] {
    const adminRoles = new Set(["admin", "super admin", "superadmin", "owner"]);
    const emails: string[] = [];
    for (const override of Object.values(DEFAULT_EMAIL_ROLE_OVERRIDES)) {
      if (override?.email && override?.role && adminRoles.has(override.role.trim().toLowerCase())) {
        emails.push(override.email.trim().toLowerCase());
      }
    }
    return emails;
  }

  public getUserOverride(userId: string): StoredUserOverride | null {
    return this.state.userOverrides[userId] || null;
  }

  public getUserOverrideByEmail(email?: string | null): StoredUserOverride | null {
    if (!email) return null;
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    const direct = this.state.userOverrides[`email:${normalized}`];
    if (direct) return direct;
    for (const override of Object.values(this.state.userOverrides)) {
      if (override?.email && override.email.trim().toLowerCase() === normalized) {
        return override;
      }
    }
    return null;
  }

  public getEffectiveUserOverride(userId?: string | null, email?: string | null): StoredUserOverride | null {
    const byId = userId ? this.getUserOverride(userId) : null;
    const normalizedEmail = email
      ? email.trim().toLowerCase()
      : byId?.email
      ? byId.email.trim().toLowerCase()
      : "";
    const byEmail = normalizedEmail ? this.getUserOverrideByEmail(normalizedEmail) : null;
    const defaultAdminOverride = normalizedEmail
      ? DEFAULT_EMAIL_ROLE_OVERRIDES[`email:${normalizedEmail}`] || null
      : null;

    if (!byId && !byEmail && !defaultAdminOverride) {
      return null;
    }

    const merged: StoredUserOverride = {
      ...(defaultAdminOverride || {}),
      ...(byEmail || {}),
      ...(byId || {}),
      updated_at:
        byId?.updated_at ||
        byEmail?.updated_at ||
        defaultAdminOverride?.updated_at ||
        new Date().toISOString(),
    };

    if (defaultAdminOverride) {
      const adminRoles = new Set(["admin", "super admin", "superadmin", "owner"]);
      const currentRole = String(merged.role || "").trim().toLowerCase();
      if (!adminRoles.has(currentRole)) {
        merged.role = defaultAdminOverride.role;
      }
      const currentPlan = String(merged.plan || "").trim().toLowerCase();
      if (!currentPlan || currentPlan === "free" || currentPlan === "starter") {
        merged.plan = defaultAdminOverride.plan;
      }
      if (!merged.status) {
        merged.status = defaultAdminOverride.status;
      }
    }

    return merged;
  }

  public upsertUserOverride(userId: string, patch: Partial<StoredUserOverride>): StoredUserOverride {
    const existing = this.state.userOverrides[userId] || { updated_at: new Date().toISOString() };
    const merged: StoredUserOverride = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    this.state.userOverrides[userId] = merged;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        `INSERT INTO vivexa_user_overrides (override_key, email, payload, updated_at)
         VALUES ($1, $2, $3::jsonb, $4::timestamptz)
         ON CONFLICT (override_key) DO UPDATE SET
           email = COALESCE(EXCLUDED.email, vivexa_user_overrides.email),
           payload = EXCLUDED.payload,
           updated_at = EXCLUDED.updated_at`,
        [userId, merged.email ? merged.email.toLowerCase() : null, JSON.stringify(merged), merged.updated_at]
      ).catch(() => {});
    }
    return merged;
  }

  public upsertUserOverrideByEmail(email: string, patch: Partial<StoredUserOverride>): StoredUserOverride {
    const normalized = email.trim().toLowerCase();
    return this.upsertUserOverride(`email:${normalized}`, {
      ...patch,
      email: normalized,
    });
  }

  public deleteUserOverride(userId: string): void {
    delete this.state.userOverrides[userId];
    delete this.state.userSettings[userId];
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery("DELETE FROM vivexa_user_overrides WHERE override_key = $1", [userId]).catch(() => {});
      pgQuery("DELETE FROM vivexa_user_settings WHERE user_id = $1", [userId]).catch(() => {});
    }
  }

  // ── Upgrade Requests (row-level normalized table: vivexa_upgrade_requests) ───

  public getUpgradeRequests(): StoredUpgradeRequest[] {
    return [...this.state.upgradeRequests];
  }

  public getUpgradeRequestsForUser(userId: string, email?: string): StoredUpgradeRequest[] {
    const cleanEmail = (email || "").toLowerCase();
    return this.state.upgradeRequests.filter(
      (r) => r.user_id === userId || (cleanEmail && r.user_email.toLowerCase() === cleanEmail)
    );
  }

  public addUpgradeRequest(req: StoredUpgradeRequest): StoredUpgradeRequest {
    this.state.upgradeRequests = [req, ...this.state.upgradeRequests.filter((r) => r.id !== req.id)];
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        `INSERT INTO vivexa_upgrade_requests (id, user_id, user_email, user_name, current_plan, requested_plan, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, NOW())
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, requested_plan = EXCLUDED.requested_plan, updated_at = NOW()`,
        [req.id, req.user_id, req.user_email, req.user_name, req.current_plan, req.requested_plan, req.status, req.date]
      ).catch(() => {});
    }
    return req;
  }

  public updateUpgradeRequestStatus(id: string, status: "approved" | "rejected"): StoredUpgradeRequest | null {
    const target = this.state.upgradeRequests.find((r) => r.id === id);
    if (!target) return null;
    target.status = status;
    target.updated_at = new Date().toISOString();
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        "UPDATE vivexa_upgrade_requests SET status = $1, updated_at = $2::timestamptz WHERE id = $3",
        [status, target.updated_at, id]
      ).catch(() => {});
    }
    return target;
  }

  // ── API Keys (row-level normalized table: vivexa_api_keys) ───────────────────

  public getApiKeys(userId: string): Omit<StoredApiKey, "key_hash">[] {
    return this.state.apiKeys
      .filter((k) => k.user_id === userId)
      .map(({ key_hash: _hash, ...rest }) => rest);
  }

  public addApiKey(record: StoredApiKey): Omit<StoredApiKey, "key_hash"> {
    this.state.apiKeys.unshift(record);
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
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
      ).catch(() => {});
    }
    const { key_hash: _hash, ...rest } = record;
    return rest;
  }

  public getApiKeyById(userId: string, keyId: string): Omit<StoredApiKey, "key_hash"> | null {
    const found = this.state.apiKeys.find((k) => k.id === keyId && k.user_id === userId);
    if (!found) return null;
    const { key_hash: _hash, ...rest } = found;
    return rest;
  }

  public updateApiKey(
    userId: string,
    keyId: string,
    patch: { name?: string; status?: "active" | "revoked" }
  ): Omit<StoredApiKey, "key_hash"> | null {
    const target = this.state.apiKeys.find((k) => k.id === keyId && k.user_id === userId);
    if (!target) return null;
    if (patch.name) target.name = patch.name;
    if (patch.status) {
      target.status = patch.status;
      target.is_active = patch.status === "active";
    }
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        "UPDATE vivexa_api_keys SET name = $1, status = $2, is_active = $3 WHERE id = $4 AND user_id = $5",
        [target.name, target.status, target.is_active, keyId, userId]
      ).catch(() => {});
    }
    const { key_hash: _hash, ...rest } = target;
    return rest;
  }

  public findActiveApiKeyByHash(keyHash: string): Omit<StoredApiKey, "key_hash"> | null {
    const target = this.state.apiKeys.find((k) => k.key_hash === keyHash && k.status === "active");
    if (!target) return null;
    if (target.expires_at && new Date(target.expires_at) < new Date()) return null;
    target.last_used_at = new Date().toISOString();
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery("UPDATE vivexa_api_keys SET last_used_at = $1::timestamptz WHERE id = $2", [
        target.last_used_at,
        target.id,
      ]).catch(() => {});
    }
    const { key_hash: _hash, ...rest } = target;
    return rest;
  }

  public revokeApiKey(userId: string, keyId: string): boolean {
    const target = this.state.apiKeys.find((k) => k.id === keyId && k.user_id === userId);
    if (!target) return false;
    target.status = "revoked";
    target.is_active = false;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        "UPDATE vivexa_api_keys SET status = 'revoked', is_active = FALSE WHERE id = $1 AND user_id = $2",
        [keyId, userId]
      ).catch(() => {});
    }
    return true;
  }

  public deleteApiKey(userId: string, keyId: string): boolean {
    const before = this.state.apiKeys.length;
    this.state.apiKeys = this.state.apiKeys.filter((k) => !(k.id === keyId && k.user_id === userId));
    if (this.state.apiKeys.length !== before) {
      this.persistLocalAndFallback();
      if (isPostgresConfigured()) {
        pgQuery("DELETE FROM vivexa_api_keys WHERE id = $1 AND user_id = $2", [keyId, userId]).catch(() => {});
      }
      return true;
    }
    return false;
  }

  // ── Data Connectors (row-level normalized table: vivexa_data_connectors) ─────

  public sanitizeDataConnector(connector: StoredDataConnector): SanitizedDataConnector {
    const { encrypted_secret, ...rest } = connector;
    return {
      ...rest,
      schedule_cadence: connector.schedule_cadence || "manual",
      hasEncryptedCredentials: Boolean(encrypted_secret && encrypted_secret.length > 0),
    };
  }

  public getDataConnectors(userId: string): SanitizedDataConnector[] {
    return (this.state.dataConnectors || [])
      .filter((c) => c.user_id === userId)
      .map((c) => this.sanitizeDataConnector(c));
  }

  public getAllScheduledConnectors(): StoredDataConnector[] {
    return (this.state.dataConnectors || []).filter(
      (c) => c.schedule_cadence === "daily" || c.schedule_cadence === "weekly"
    );
  }

  public getDataConnectorWithSecret(userId: string, connectorId: string): StoredDataConnector | null {
    const found = (this.state.dataConnectors || []).find(
      (c) => c.id === connectorId && c.user_id === userId
    );
    return found ? { ...found } : null;
  }

  public saveDataConnector(connector: StoredDataConnector): SanitizedDataConnector {
    const normalized: StoredDataConnector = {
      ...connector,
      schedule_cadence: connector.schedule_cadence || "manual",
      encrypted_secret: connector.encrypted_secret ?? null,
    };
    const list = this.state.dataConnectors || [];
    this.state.dataConnectors = [normalized, ...list.filter((c) => c.id !== normalized.id)];
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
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
      ).catch(() => {});
    }
    return this.sanitizeDataConnector(normalized);
  }

  public updateDataConnectorSchedule(
    userId: string,
    connectorId: string,
    scheduleCadence: ConnectorScheduleCadence
  ): SanitizedDataConnector | null {
    const list = this.state.dataConnectors || [];
    const target = list.find((c) => c.id === connectorId && c.user_id === userId);
    if (!target) return null;
    target.schedule_cadence = scheduleCadence;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        "UPDATE vivexa_data_connectors SET schedule_cadence = $1 WHERE id = $2 AND user_id = $3",
        [scheduleCadence, connectorId, userId]
      ).catch(() => {});
    }
    return this.sanitizeDataConnector(target);
  }

  public deleteDataConnector(userId: string, connectorId: string): boolean {
    const list = this.state.dataConnectors || [];
    const before = list.length;
    this.state.dataConnectors = list.filter((c) => !(c.id === connectorId && c.user_id === userId));
    if (this.state.dataConnectors.length !== before) {
      this.persistLocalAndFallback();
      if (isPostgresConfigured()) {
        pgQuery("DELETE FROM vivexa_data_connectors WHERE id = $1 AND user_id = $2", [connectorId, userId]).catch(() => {});
      }
      return true;
    }
    return false;
  }

  // ── Signed Audit Certificates (vivexa_audit_certificates) ────────────────────

  public saveAuditCertificate(cert: StoredAuditCertificate): StoredAuditCertificate {
    this.state.auditCertificates = [
      cert,
      ...(this.state.auditCertificates || []).filter((c) => c.id !== cert.id),
    ].slice(0, 500);
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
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
      ).catch(() => {});
    }
    return cert;
  }

  public getAuditCertificate(id: string): StoredAuditCertificate | null {
    return (this.state.auditCertificates || []).find((c) => c.id === id) || null;
  }

  public getAuditCertificatesForUser(userId: string): StoredAuditCertificate[] {
    return (this.state.auditCertificates || []).filter((c) => c.user_id === userId);
  }

  // ── Enterprise SSO Configs (vivexa_sso_configs) ──────────────────────────────

  public sanitizeSsoConfig(cfg: StoredSsoConfig): SanitizedSsoConfig {
    const { encrypted_client_secret, ...rest } = cfg;
    return {
      ...rest,
      hasClientSecret: Boolean(encrypted_client_secret && encrypted_client_secret.length > 0),
    };
  }

  public getSsoConfigByDomain(domain: string): StoredSsoConfig | null {
    const key = domain.trim().toLowerCase();
    return this.state.ssoConfigs?.[key] || null;
  }

  public listSsoConfigs(): SanitizedSsoConfig[] {
    return Object.values(this.state.ssoConfigs || {}).map((c) => this.sanitizeSsoConfig(c));
  }

  public upsertSsoConfig(cfg: StoredSsoConfig): SanitizedSsoConfig {
    const key = cfg.domain.trim().toLowerCase();
    const existing = this.state.ssoConfigs?.[key];
    const merged: StoredSsoConfig = {
      ...cfg,
      domain: key,
      encrypted_client_secret:
        cfg.encrypted_client_secret !== undefined
          ? cfg.encrypted_client_secret
          : existing?.encrypted_client_secret ?? null,
      updated_at: new Date().toISOString(),
    };
    if (!this.state.ssoConfigs) this.state.ssoConfigs = {};
    this.state.ssoConfigs[key] = merged;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
      pgQuery(
        `INSERT INTO vivexa_sso_configs
         (domain, organization_id, provider_type, display_name, issuer_url, client_id, encrypted_client_secret, sso_url, entity_id, certificate_pem, enabled, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz)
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
          merged.enabled,
          merged.updated_at,
        ]
      ).catch(() => {});
    }
    return this.sanitizeSsoConfig(merged);
  }

  // ── Stripe Billing Subscriptions (vivexa_billing_subscriptions) ──────────────

  public getBillingSubscription(userId: string): StoredBillingSubscription | null {
    return this.state.billingSubscriptions?.[userId] || null;
  }

  public findBillingSubscriptionByCustomer(stripeCustomerId: string): StoredBillingSubscription | null {
    return (
      Object.values(this.state.billingSubscriptions || {}).find(
        (sub) => sub.stripe_customer_id === stripeCustomerId
      ) || null
    );
  }

  public upsertBillingSubscription(sub: StoredBillingSubscription): StoredBillingSubscription {
    if (!this.state.billingSubscriptions) this.state.billingSubscriptions = {};
    const record: StoredBillingSubscription = {
      ...sub,
      updated_at: new Date().toISOString(),
    };
    this.state.billingSubscriptions[record.user_id] = record;
    this.persistLocalAndFallback();
    if (isPostgresConfigured()) {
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
      ).catch(() => {});
    }
    return record;
  }

  public getPersistenceInfo() {
    return this.getBackendStatus();
  }
}

export const ServerStateStore = new ServerStateStoreImpl();
