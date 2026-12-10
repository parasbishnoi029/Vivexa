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

interface PersistedState {
  rolePolicies: Record<string, string[]>;
  userSettings: Record<string, StoredUserSettings>;
  userOverrides: Record<string, StoredUserOverride>;
  upgradeRequests: StoredUpgradeRequest[];
  apiKeys: StoredApiKey[];
  localUsers: Record<string, any>;
  dataConnectors: StoredDataConnector[];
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
  };
}

class ServerStateStoreImpl {
  private state: PersistedState;
  private dbClient: SupabaseClient | null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private dbSyncedOnce = false;
  private hydrationPromise: Promise<boolean> | null = null;

  constructor() {
    this.dbClient = createAdminSupabaseClient();
    this.state = this.loadFromDisk();
    // Non-blocking hydration from PostgreSQL (primary) or Supabase on startup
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
    return getPersistenceBackendInfo();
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

    // Ensure bootstrap Super Admin / Enterprise overrides cannot be downgraded by stale remote snapshots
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
      upgradeRequests: this.state.upgradeRequests.length > 0
        ? this.state.upgradeRequests
        : Array.isArray(remote.upgradeRequests) ? remote.upgradeRequests : [],
      apiKeys: this.state.apiKeys.length > 0
        ? this.state.apiKeys
        : Array.isArray(remote.apiKeys) ? remote.apiKeys : [],
      localUsers: { ...(remote.localUsers || {}), ...this.state.localUsers },
      dataConnectors: this.state.dataConnectors.length > 0
        ? this.state.dataConnectors
        : Array.isArray(remote.dataConnectors) ? remote.dataConnectors : [],
    };
  }

  public async hydrateFromDatabase(): Promise<boolean> {
    if (this.dbSyncedOnce) return false;

    // 1. Primary: Direct PostgreSQL via pg.Pool (`vivexa_runtime_state`)
    if (isPostgresConfigured()) {
      try {
        const pgRes = await pgQuery<{ payload: Partial<PersistedState> }>(
          "SELECT payload FROM vivexa_runtime_state WHERE state_key = $1 LIMIT 1",
          [DB_STATE_KEY]
        );
        const payload = pgRes?.rows?.[0]?.payload;
        if (payload && typeof payload === "object") {
          this.mergeRemoteState(payload);
          this.dbSyncedOnce = true;
          this.writeLocalCache();
          return true;
        }
      } catch {
        // Fall through to Supabase or local dev cache
      }
    }

    // 2. Secondary: Supabase Postgres REST (`app_runtime_state`)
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
      // Table may not exist yet or Supabase host unreachable — local cache remains active
    }
    return false;
  }

  private writeLocalCache(): void {
    // Only maintain local disk cache in dev/single-node when Postgres isn't the sole source
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    } catch (err) {
      console.warn("[ServerStateStore] Failed to write local cache:", err);
    }
  }

  private scheduleDatabaseSync(): void {
    if (!isPostgresConfigured() && !this.dbClient) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(async () => {
      if (isPostgresConfigured()) {
        try {
          await pgQuery(
            `INSERT INTO vivexa_runtime_state (state_key, payload, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (state_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
            [DB_STATE_KEY, JSON.stringify(this.state)]
          );
        } catch {
          // Non-fatal if Postgres is momentarily unreachable
        }
      }
      if (this.dbClient) {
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
          // Non-fatal if Supabase table hasn't been migrated yet
        }
      }
    }, 250);
  }

  private persist(): void {
    this.writeLocalCache();
    this.scheduleDatabaseSync();
  }

  public getLocalUsers(): Record<string, any> {
    return { ...(this.state.localUsers || {}) };
  }

  public upsertLocalUser(email: string, record: any): void {
    if (!this.state.localUsers) this.state.localUsers = {};
    this.state.localUsers[email.toLowerCase()] = record;
    this.persist();
  }

  public deleteLocalUser(email: string): boolean {
    const key = email.trim().toLowerCase();
    if (this.state.localUsers && this.state.localUsers[key]) {
      delete this.state.localUsers[key];
      this.persist();
      return true;
    }
    return false;
  }

  public getAllUserOverrides(): Record<string, StoredUserOverride> {
    return { ...(this.state.userOverrides || {}) };
  }

  public getRolePolicies(): Record<string, string[]> {
    return { ...this.state.rolePolicies };
  }

  public updateRolePolicy(roleName: string, permissions: string[]): Record<string, string[]> {
    this.state.rolePolicies[roleName] = Array.from(new Set(permissions));
    this.persist();
    return this.getRolePolicies();
  }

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
    this.persist();
    return merged;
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

  /**
   * Resolves the authoritative override for a user by merging email-keyed and ID-keyed overrides.
   * Ensures bootstrap Super Admin / Enterprise defaults cannot be shadowed by a stale UUID record.
   */
  public getEffectiveUserOverride(userId?: string | null, email?: string | null): StoredUserOverride | null {
    const byId = userId ? this.getUserOverride(userId) : null;
    const normalizedEmail = email ? email.trim().toLowerCase() : (byId?.email ? byId.email.trim().toLowerCase() : "");
    const byEmail = normalizedEmail ? this.getUserOverrideByEmail(normalizedEmail) : null;
    const defaultAdminOverride = normalizedEmail ? DEFAULT_EMAIL_ROLE_OVERRIDES[`email:${normalizedEmail}`] || null : null;

    if (!byId && !byEmail && !defaultAdminOverride) {
      return null;
    }

    const merged: StoredUserOverride = {
      ...(defaultAdminOverride || {}),
      ...(byEmail || {}),
      ...(byId || {}),
      updated_at: byId?.updated_at || byEmail?.updated_at || defaultAdminOverride?.updated_at || new Date().toISOString(),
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
    this.persist();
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
    this.persist();
  }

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
    this.persist();
    return req;
  }

  public updateUpgradeRequestStatus(id: string, status: "approved" | "rejected"): StoredUpgradeRequest | null {
    const target = this.state.upgradeRequests.find((r) => r.id === id);
    if (!target) return null;
    target.status = status;
    target.updated_at = new Date().toISOString();
    this.persist();
    return target;
  }

  public getApiKeys(userId: string): Omit<StoredApiKey, "key_hash">[] {
    return this.state.apiKeys
      .filter((k) => k.user_id === userId)
      .map(({ key_hash: _hash, ...rest }) => rest);
  }

  public addApiKey(record: StoredApiKey): Omit<StoredApiKey, "key_hash"> {
    this.state.apiKeys.unshift(record);
    this.persist();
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
    this.persist();
    const { key_hash: _hash, ...rest } = target;
    return rest;
  }

  public findActiveApiKeyByHash(keyHash: string): Omit<StoredApiKey, "key_hash"> | null {
    const target = this.state.apiKeys.find((k) => k.key_hash === keyHash && k.status === "active");
    if (!target) return null;
    if (target.expires_at && new Date(target.expires_at) < new Date()) return null;
    target.last_used_at = new Date().toISOString();
    this.persist();
    const { key_hash: _hash, ...rest } = target;
    return rest;
  }

  public revokeApiKey(userId: string, keyId: string): boolean {
    const target = this.state.apiKeys.find((k) => k.id === keyId && k.user_id === userId);
    if (!target) return false;
    target.status = "revoked";
    target.is_active = false;
    this.persist();
    return true;
  }

  public deleteApiKey(userId: string, keyId: string): boolean {
    const before = this.state.apiKeys.length;
    this.state.apiKeys = this.state.apiKeys.filter((k) => !(k.id === keyId && k.user_id === userId));
    if (this.state.apiKeys.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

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
    this.persist();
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
    this.persist();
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
      this.persist();
      if (isPostgresConfigured()) {
        pgQuery("DELETE FROM vivexa_data_connectors WHERE id = $1 AND user_id = $2", [connectorId, userId]).catch(() => {});
      }
      return true;
    }
    return false;
  }

  public getPersistenceInfo() {
    return getPersistenceBackendInfo();
  }
}

export const ServerStateStore = new ServerStateStoreImpl();
