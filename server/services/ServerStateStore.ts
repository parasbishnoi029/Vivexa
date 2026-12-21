import fs from "fs";
import path from "path";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { pgQuery, isPostgresConfigured, getPersistenceBackendInfo } from "../db/postgresPool";
import { isStrictPostgresOnly } from "../db/strictMode";
import { logger } from "../utils/logger";
import {
  ConnectorScheduleCadence,
  DEFAULT_ROLE_POLICIES,
  defaultState,
  getBootstrapAdminEmailsFromEnv,
  PersistedState,
  SanitizedDataConnector,
  SanitizedSsoConfig,
  StoredApiKey,
  StoredAuditCertificate,
  StoredBillingSubscription,
  StoredDataConnector,
  StoredSsoConfig,
  StoredUpgradeRequest,
  StoredUserOverride,
  StoredUserSettings,
} from "./state/types";
import {
  backfillNormalizedTablesInPostgres,
  loadNormalizedStateFromPostgres,
  pgDeleteApiKey,
  pgDeleteDataConnector,
  pgDeleteLocalUser,
  pgDeleteUserOverrideAndSettings,
  pgFindActiveApiKeyByHash,
  pgGetApiKeyById,
  pgGetApiKeysForUser,
  pgGetAuditCertificate,
  pgGetBillingSubscription,
  pgGetBillingSubscriptionByCustomer,
  pgGetSsoConfigByDomain,
  pgGetUserOverridesForPrincipal,
  pgGetUserSettings,
  pgInsertApiKey,
  pgInsertAuditCertificate,
  pgListSsoConfigs,
  pgRevokeApiKey,
  pgTouchApiKeyLastUsed,
  pgUpdateApiKey,
  pgUpdateDataConnectorSchedule,
  pgUpdateUpgradeRequestStatus,
  pgUpsertBillingSubscription,
  pgUpsertDataConnector,
  pgUpsertLocalUser,
  pgUpsertRolePolicy,
  pgUpsertSsoConfig,
  pgUpsertUpgradeRequest,
  pgUpsertUserOverride,
  pgUpsertUserSettings,
} from "./state/postgresStateAdapter";

export type {
  ConnectorScheduleCadence,
  StoredDataConnector,
  SanitizedDataConnector,
  StoredUpgradeRequest,
  StoredApiKey,
  StoredUserSettings,
  StoredUserOverride,
  StoredAuditCertificate,
  StoredSsoConfig,
  SanitizedSsoConfig,
  StoredBillingSubscription,
} from "./state/types";

const DATA_DIR = path.join(process.cwd(), ".vivexa_data");
const STATE_FILE = path.join(DATA_DIR, "vivexa_runtime_state.json");
const DB_STATE_KEY = "vivexa_runtime_state_v1";
const MULTI_REPLICA_TTL_MS = Number(process.env.STATE_TTL_MS || 5000);

function createAdminSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

class ServerStateStoreImpl {
  private state: PersistedState;
  private dbClient: SupabaseClient | null;
  private supabaseSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private dbSyncedOnce = false;
  private lastPostgresRefreshAt = 0;
  private hydrationPromise: Promise<boolean> | null = null;
  private refreshPromise: Promise<boolean> | null = null;

  private legacySupabaseWarned = false;

  constructor() {
    const pgReady = isPostgresConfigured();
    // Only pre-load legacy local JSON state when PostgreSQL is not configured (local dev/tests)
    this.dbClient = !pgReady && process.env.NODE_ENV !== "production" ? createAdminSupabaseClient() : null;
    this.state = pgReady ? defaultState() : this.loadFromDisk();
    this.hydrationPromise = this.hydrateFromDatabase().catch((err) => {
      logger.error({ err: (err as Error)?.message || String(err) }, "server_state_hydration_failed");
      return false;
    });
  }

  public async ensureHydrated(): Promise<void> {
    if (!this.dbSyncedOnce) {
      if (!this.hydrationPromise) {
        this.hydrationPromise = this.hydrateFromDatabase().catch((err) => {
          logger.error({ err: (err as Error)?.message || String(err) }, "server_state_hydration_retry_failed");
          return false;
        });
      }
      await this.hydrationPromise;
      return;
    }
    await this.refreshFromPostgresIfStale();
  }

  public async refreshFromPostgresIfStale(ttlMs: number = MULTI_REPLICA_TTL_MS): Promise<void> {
    if (!isPostgresConfigured()) return;
    if (Date.now() - this.lastPostgresRefreshAt <= ttlMs) return;
    if (!this.refreshPromise) {
      this.refreshPromise = this.pullFromPostgres().finally(() => {
        this.refreshPromise = null;
      });
    }
    await this.refreshPromise;
  }

  private triggerBackgroundRefreshIfStale(): void {
    if (!isPostgresConfigured() || !this.dbSyncedOnce) return;
    if (Date.now() - this.lastPostgresRefreshAt <= MULTI_REPLICA_TTL_MS) return;
    if (!this.refreshPromise) {
      this.refreshPromise = this.pullFromPostgres()
        .catch((err) => {
          logger.warn({ err: (err as Error)?.message || String(err) }, "postgres_background_refresh_failed");
          return false;
        })
        .finally(() => {
          this.refreshPromise = null;
        });
    }
  }

  private async pullFromPostgres(): Promise<boolean> {
    const loaded = await loadNormalizedStateFromPostgres();
    if (!loaded || loaded.totalRows === 0) return false;
    this.applyAuthoritativeRemoteState(loaded.state);
    this.lastPostgresRefreshAt = Date.now();
    this.writeLocalCache();
    return true;
  }

  public getBackendStatus() {
    return {
      ...getPersistenceBackendInfo(),
      normalizedRelationalTables: isPostgresConfigured(),
      multiReplicaTtlMs: MULTI_REPLICA_TTL_MS,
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
          userOverrides: parsed.userOverrides || {},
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
      logger.warn({ err }, "Failed to load local cache state; starting fresh");
    }
    return defaultState();
  }

  private applyAuthoritativeRemoteState(remote: Partial<PersistedState>): void {
    this.state = {
      rolePolicies: { ...DEFAULT_ROLE_POLICIES, ...(remote.rolePolicies || {}) },
      userSettings: remote.userSettings || {},
      userOverrides: remote.userOverrides || {},
      upgradeRequests: Array.isArray(remote.upgradeRequests) ? remote.upgradeRequests : [],
      apiKeys: Array.isArray(remote.apiKeys) ? remote.apiKeys : [],
      localUsers: remote.localUsers || {},
      dataConnectors: Array.isArray(remote.dataConnectors) ? remote.dataConnectors : [],
      auditCertificates: Array.isArray(remote.auditCertificates) ? remote.auditCertificates : [],
      ssoConfigs: remote.ssoConfigs || {},
      billingSubscriptions: remote.billingSubscriptions || {},
    };
  }

  private mergeRemoteState(remote: Partial<PersistedState>): void {
    this.state = {
      rolePolicies: { ...DEFAULT_ROLE_POLICIES, ...(remote.rolePolicies || {}), ...this.state.rolePolicies },
      userSettings: { ...(remote.userSettings || {}), ...this.state.userSettings },
      userOverrides: { ...(remote.userOverrides || {}), ...this.state.userOverrides },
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

  public async hydrateFromDatabase(): Promise<boolean> {
    if (this.dbSyncedOnce) return false;

    if (isPostgresConfigured()) {
      try {
        const loaded = await loadNormalizedStateFromPostgres();
        if (loaded && loaded.totalRows > 0) {
          this.mergeRemoteState(loaded.state);
          this.dbSyncedOnce = true;
          this.lastPostgresRefreshAt = Date.now();
          this.writeLocalCache();
          return true;
        }

        const legacyRes = await pgQuery<{ payload: Partial<PersistedState> }>(
          "SELECT payload FROM vivexa_runtime_state WHERE state_key = $1 LIMIT 1",
          [DB_STATE_KEY]
        );
        const legacyPayload = legacyRes?.rows?.[0]?.payload;
        if (legacyPayload && typeof legacyPayload === "object") {
          this.mergeRemoteState(legacyPayload);
          this.dbSyncedOnce = true;
          this.lastPostgresRefreshAt = Date.now();
          this.writeLocalCache();
          await backfillNormalizedTablesInPostgres(this.state);
          return true;
        }

        await backfillNormalizedTablesInPostgres(this.state);
        this.dbSyncedOnce = true;
        this.lastPostgresRefreshAt = Date.now();
        return true;
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL state hydration failed; falling back");
      }
    }

    if (!this.dbClient) return false;
    if (!this.legacySupabaseWarned) {
      this.legacySupabaseWarned = true;
      logger.warn("legacy_supabase_runtime_state_deprecated: configure DATABASE_URL for authoritative PostgreSQL persistence");
    }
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
    } catch (err) {
      logger.warn({ err: (err as Error)?.message || err }, "Deprecated Supabase state hydration failed; using local dev cache");
    }
    return false;
  }

  private writeLocalCache(): void {
    // PostgreSQL is the single source of truth whenever configured (and always in strict mode).
    if (isPostgresConfigured() && (isStrictPostgresOnly() || process.env.ALLOW_JSON_STATE_CACHE !== "true")) {
      return;
    }
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    } catch (err) {
      logger.warn({ err }, "Failed to write local dev state cache");
    }
  }

  private scheduleLegacySupabaseBackup(): void {
    if (isPostgresConfigured() || process.env.NODE_ENV === "production" || !this.dbClient) return;
    if (!this.legacySupabaseWarned) {
      this.legacySupabaseWarned = true;
      logger.warn("legacy_supabase_runtime_state_deprecated: configure DATABASE_URL for PostgreSQL persistence");
    }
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
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "Deprecated Supabase backup upsert failed");
      }
    }, 300);
  }

  private persistLocalAndFallback(): void {
    this.writeLocalCache();
    this.scheduleLegacySupabaseBackup();
  }

  // ── Local Users ──────────────────────────────────────────────────────────────

  public getLocalUsers(): Record<string, any> {
    this.triggerBackgroundRefreshIfStale();
    return { ...(this.state.localUsers || {}) };
  }

  public upsertLocalUser(email: string, record: any): void {
    if (!this.state.localUsers) this.state.localUsers = {};
    const normalized = email.toLowerCase();
    this.state.localUsers[normalized] = record;
    this.persistLocalAndFallback();
    pgUpsertLocalUser(normalized, record);
  }

  public deleteLocalUser(email: string): boolean {
    const key = email.trim().toLowerCase();
    if (this.state.localUsers && this.state.localUsers[key]) {
      delete this.state.localUsers[key];
      this.persistLocalAndFallback();
      pgDeleteLocalUser(key);
      return true;
    }
    return false;
  }

  // ── Role Policies ────────────────────────────────────────────────────────────

  public getRolePolicies(): Record<string, string[]> {
    this.triggerBackgroundRefreshIfStale();
    return { ...this.state.rolePolicies };
  }

  public updateRolePolicy(roleName: string, permissions: string[]): Record<string, string[]> {
    const deduped = Array.from(new Set(permissions));
    this.state.rolePolicies[roleName] = deduped;
    this.persistLocalAndFallback();
    pgUpsertRolePolicy(roleName, deduped);
    return this.getRolePolicies();
  }

  // ── User Settings ────────────────────────────────────────────────────────────

  public getUserSettings(userId: string): StoredUserSettings | null {
    this.triggerBackgroundRefreshIfStale();
    return this.state.userSettings[userId] || null;
  }

  public async getUserSettingsAsync(userId: string): Promise<StoredUserSettings | null> {
    if (isPostgresConfigured()) {
      try {
        const pgSettings = await pgGetUserSettings(userId);
        if (pgSettings) {
          this.state.userSettings[userId] = pgSettings;
          return pgSettings;
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getUserSettings failed; using local cache");
      }
    }
    return this.getUserSettings(userId);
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
    pgUpsertUserSettings(userId, merged);
    return merged;
  }

  // ── User Overrides (Bootstrap Admin Emails resolved strictly via ADMIN_EMAILS)

  public getAllUserOverrides(): Record<string, StoredUserOverride> {
    this.triggerBackgroundRefreshIfStale();
    return { ...(this.state.userOverrides || {}) };
  }

  public getDefaultAdminEmails(): string[] {
    return getBootstrapAdminEmailsFromEnv();
  }

  public getUserOverride(userId: string): StoredUserOverride | null {
    this.triggerBackgroundRefreshIfStale();
    return this.state.userOverrides[userId] || null;
  }

  public getUserOverrideByEmail(email?: string | null): StoredUserOverride | null {
    if (!email) return null;
    this.triggerBackgroundRefreshIfStale();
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

  private resolveEffectiveOverrideFromParts(
    byId: StoredUserOverride | null,
    byEmail: StoredUserOverride | null,
    normalizedEmail: string
  ): StoredUserOverride | null {
    const isBootstrapAdmin =
      Boolean(normalizedEmail) && getBootstrapAdminEmailsFromEnv().includes(normalizedEmail);
    const defaultAdminOverride: StoredUserOverride | null = isBootstrapAdmin
      ? {
          email: normalizedEmail,
          role: "Super Admin",
          plan: "Enterprise",
          status: "active",
          updated_at: new Date().toISOString(),
        }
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

  public getEffectiveUserOverride(userId?: string | null, email?: string | null): StoredUserOverride | null {
    const byId = userId ? this.getUserOverride(userId) : null;
    const normalizedEmail = email
      ? email.trim().toLowerCase()
      : byId?.email
      ? byId.email.trim().toLowerCase()
      : "";
    const byEmail = normalizedEmail ? this.getUserOverrideByEmail(normalizedEmail) : null;
    return this.resolveEffectiveOverrideFromParts(byId, byEmail, normalizedEmail);
  }

  public async getEffectiveUserOverrideAsync(
    userId?: string | null,
    email?: string | null
  ): Promise<StoredUserOverride | null> {
    if (isPostgresConfigured()) {
      try {
        const { byId, byEmail } = await pgGetUserOverridesForPrincipal(userId, email);
        const normalizedEmail = email
          ? email.trim().toLowerCase()
          : byId?.email
          ? byId.email.trim().toLowerCase()
          : "";
        if (byId && userId) this.state.userOverrides[userId] = byId;
        if (byEmail && normalizedEmail) this.state.userOverrides[`email:${normalizedEmail}`] = byEmail;
        return this.resolveEffectiveOverrideFromParts(byId, byEmail, normalizedEmail);
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getEffectiveUserOverride failed; using local cache");
      }
    }
    return this.getEffectiveUserOverride(userId, email);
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
    pgUpsertUserOverride(userId, merged);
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
    pgDeleteUserOverrideAndSettings(userId);
  }

  // ── Upgrade Requests ─────────────────────────────────────────────────────────

  public getUpgradeRequests(): StoredUpgradeRequest[] {
    this.triggerBackgroundRefreshIfStale();
    return [...this.state.upgradeRequests];
  }

  public getUpgradeRequestsForUser(userId: string, email?: string): StoredUpgradeRequest[] {
    this.triggerBackgroundRefreshIfStale();
    const cleanEmail = (email || "").toLowerCase();
    return this.state.upgradeRequests.filter(
      (r) => r.user_id === userId || (cleanEmail && r.user_email.toLowerCase() === cleanEmail)
    );
  }

  public addUpgradeRequest(req: StoredUpgradeRequest): StoredUpgradeRequest {
    this.state.upgradeRequests = [req, ...this.state.upgradeRequests.filter((r) => r.id !== req.id)];
    this.persistLocalAndFallback();
    pgUpsertUpgradeRequest(req);
    return req;
  }

  public updateUpgradeRequestStatus(id: string, status: "approved" | "rejected"): StoredUpgradeRequest | null {
    const target = this.state.upgradeRequests.find((r) => r.id === id);
    if (!target) return null;
    target.status = status;
    target.updated_at = new Date().toISOString();
    this.persistLocalAndFallback();
    pgUpdateUpgradeRequestStatus(id, status, target.updated_at);
    return target;
  }

  // ── API Keys ─────────────────────────────────────────────────────────────────

  public getApiKeys(userId: string): Omit<StoredApiKey, "key_hash">[] {
    this.triggerBackgroundRefreshIfStale();
    return this.state.apiKeys
      .filter((k) => k.user_id === userId)
      .map(({ key_hash: _hash, ...rest }) => rest);
  }

  public async getApiKeysAsync(userId: string): Promise<Omit<StoredApiKey, "key_hash">[]> {
    if (isPostgresConfigured()) {
      try {
        const pgKeys = await pgGetApiKeysForUser(userId);
        if (pgKeys) {
          return pgKeys;
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getApiKeysForUser failed; using local cache");
      }
    }
    return this.getApiKeys(userId);
  }

  public addApiKey(record: StoredApiKey): Omit<StoredApiKey, "key_hash"> {
    this.state.apiKeys.unshift(record);
    this.persistLocalAndFallback();
    pgInsertApiKey(record);
    const { key_hash: _hash, ...rest } = record;
    return rest;
  }

  public getApiKeyById(userId: string, keyId: string): Omit<StoredApiKey, "key_hash"> | null {
    const found = this.state.apiKeys.find((k) => k.id === keyId && k.user_id === userId);
    if (!found) return null;
    const { key_hash: _hash, ...rest } = found;
    return rest;
  }

  public async getApiKeyByIdAsync(userId: string, keyId: string): Promise<Omit<StoredApiKey, "key_hash"> | null> {
    if (isPostgresConfigured()) {
      try {
        const pgKey = await pgGetApiKeyById(userId, keyId);
        if (pgKey) return pgKey;
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getApiKeyById failed; using local cache");
      }
    }
    return this.getApiKeyById(userId, keyId);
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
    pgUpdateApiKey(userId, keyId, target);
    const { key_hash: _hash, ...rest } = target;
    return rest;
  }

  public findActiveApiKeyByHash(keyHash: string): Omit<StoredApiKey, "key_hash"> | null {
    const target = this.state.apiKeys.find((k) => k.key_hash === keyHash && k.status === "active");
    if (!target) return null;
    if (target.expires_at && new Date(target.expires_at) < new Date()) return null;
    target.last_used_at = new Date().toISOString();
    this.persistLocalAndFallback();
    pgTouchApiKeyLastUsed(target.id, target.last_used_at);
    const { key_hash: _hash, ...rest } = target;
    return rest;
  }

  public async findActiveApiKeyByHashAsync(keyHash: string): Promise<Omit<StoredApiKey, "key_hash"> | null> {
    if (isPostgresConfigured()) {
      try {
        const pgKey = await pgFindActiveApiKeyByHash(keyHash);
        if (!pgKey) return null;
        if (pgKey.expires_at && new Date(pgKey.expires_at) < new Date()) return null;
        pgKey.last_used_at = new Date().toISOString();
        pgTouchApiKeyLastUsed(pgKey.id, pgKey.last_used_at);
        const { key_hash: _hash, ...rest } = pgKey;
        return rest;
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL findActiveApiKeyByHash failed; using local cache");
      }
    }
    return this.findActiveApiKeyByHash(keyHash);
  }

  public revokeApiKey(userId: string, keyId: string): boolean {
    const target = this.state.apiKeys.find((k) => k.id === keyId && k.user_id === userId);
    if (!target) return false;
    target.status = "revoked";
    target.is_active = false;
    this.persistLocalAndFallback();
    pgRevokeApiKey(userId, keyId);
    return true;
  }

  public deleteApiKey(userId: string, keyId: string): boolean {
    const before = this.state.apiKeys.length;
    this.state.apiKeys = this.state.apiKeys.filter((k) => !(k.id === keyId && k.user_id === userId));
    if (this.state.apiKeys.length !== before) {
      this.persistLocalAndFallback();
      pgDeleteApiKey(userId, keyId);
      return true;
    }
    return false;
  }

  // ── Data Connectors ──────────────────────────────────────────────────────────

  public sanitizeDataConnector(connector: StoredDataConnector): SanitizedDataConnector {
    const { encrypted_secret, ...rest } = connector;
    return {
      ...rest,
      schedule_cadence: connector.schedule_cadence || "manual",
      hasEncryptedCredentials: Boolean(encrypted_secret && encrypted_secret.length > 0),
    };
  }

  public getDataConnectors(userId: string): SanitizedDataConnector[] {
    this.triggerBackgroundRefreshIfStale();
    return (this.state.dataConnectors || [])
      .filter((c) => c.user_id === userId)
      .map((c) => this.sanitizeDataConnector(c));
  }

  public getAllScheduledConnectors(): StoredDataConnector[] {
    this.triggerBackgroundRefreshIfStale();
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
    pgUpsertDataConnector(normalized);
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
    pgUpdateDataConnectorSchedule(userId, connectorId, scheduleCadence);
    return this.sanitizeDataConnector(target);
  }

  public deleteDataConnector(userId: string, connectorId: string): boolean {
    const list = this.state.dataConnectors || [];
    const before = list.length;
    this.state.dataConnectors = list.filter((c) => !(c.id === connectorId && c.user_id === userId));
    if (this.state.dataConnectors.length !== before) {
      this.persistLocalAndFallback();
      pgDeleteDataConnector(userId, connectorId);
      return true;
    }
    return false;
  }

  // ── Signed Audit Certificates ────────────────────────────────────────────────

  public saveAuditCertificate(cert: StoredAuditCertificate): StoredAuditCertificate {
    this.state.auditCertificates = [
      cert,
      ...(this.state.auditCertificates || []).filter((c) => c.id !== cert.id),
    ].slice(0, 500);
    this.persistLocalAndFallback();
    pgInsertAuditCertificate(cert);
    return cert;
  }

  public getAuditCertificate(id: string): StoredAuditCertificate | null {
    this.triggerBackgroundRefreshIfStale();
    return (this.state.auditCertificates || []).find((c) => c.id === id) || null;
  }

  public async getAuditCertificateAsync(id: string): Promise<StoredAuditCertificate | null> {
    if (isPostgresConfigured()) {
      try {
        const pgCert = await pgGetAuditCertificate(id);
        if (pgCert) return pgCert;
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getAuditCertificate failed; using local cache");
      }
    }
    return this.getAuditCertificate(id);
  }

  public getAuditCertificatesForUser(userId: string): StoredAuditCertificate[] {
    this.triggerBackgroundRefreshIfStale();
    return (this.state.auditCertificates || []).filter((c) => c.user_id === userId);
  }

  // ── Enterprise SSO Configs ───────────────────────────────────────────────────

  public sanitizeSsoConfig(cfg: StoredSsoConfig): SanitizedSsoConfig {
    const { encrypted_client_secret, ...rest } = cfg;
    return {
      ...rest,
      hasClientSecret: Boolean(encrypted_client_secret && encrypted_client_secret.length > 0),
    };
  }

  public getSsoConfigByDomain(domain: string): StoredSsoConfig | null {
    this.triggerBackgroundRefreshIfStale();
    const key = domain.trim().toLowerCase();
    return this.state.ssoConfigs?.[key] || null;
  }

  public async getSsoConfigByDomainAsync(domain: string): Promise<StoredSsoConfig | null> {
    if (isPostgresConfigured()) {
      try {
        const pgCfg = await pgGetSsoConfigByDomain(domain);
        if (pgCfg) {
          if (!this.state.ssoConfigs) this.state.ssoConfigs = {};
          this.state.ssoConfigs[pgCfg.domain] = pgCfg;
          return pgCfg;
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getSsoConfigByDomain failed; using local cache");
      }
    }
    return this.getSsoConfigByDomain(domain);
  }

  public listSsoConfigs(): SanitizedSsoConfig[] {
    this.triggerBackgroundRefreshIfStale();
    return Object.values(this.state.ssoConfigs || {}).map((c) => this.sanitizeSsoConfig(c));
  }

  public async listSsoConfigsAsync(): Promise<SanitizedSsoConfig[]> {
    const raw = await this.listRawSsoConfigsAsync();
    return raw.map((c) => this.sanitizeSsoConfig(c));
  }

  public listRawSsoConfigs(): StoredSsoConfig[] {
    this.triggerBackgroundRefreshIfStale();
    return Object.values(this.state.ssoConfigs || {});
  }

  public async listRawSsoConfigsAsync(): Promise<StoredSsoConfig[]> {
    if (isPostgresConfigured()) {
      try {
        const pgList = await pgListSsoConfigs();
        if (pgList) {
          if (!this.state.ssoConfigs) this.state.ssoConfigs = {};
          for (const cfg of pgList) {
            this.state.ssoConfigs[cfg.domain] = cfg;
          }
          return pgList;
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL listSsoConfigs failed; using local cache");
      }
    }
    return this.listRawSsoConfigs();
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
    pgUpsertSsoConfig(merged);
    return this.sanitizeSsoConfig(merged);
  }

  // ── Stripe Billing Subscriptions ─────────────────────────────────────────────

  public getBillingSubscription(userId: string): StoredBillingSubscription | null {
    this.triggerBackgroundRefreshIfStale();
    return this.state.billingSubscriptions?.[userId] || null;
  }

  public async getBillingSubscriptionAsync(userId: string): Promise<StoredBillingSubscription | null> {
    if (isPostgresConfigured()) {
      try {
        const pgSub = await pgGetBillingSubscription(userId);
        if (pgSub) {
          if (!this.state.billingSubscriptions) this.state.billingSubscriptions = {};
          this.state.billingSubscriptions[userId] = pgSub;
          return pgSub;
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL getBillingSubscription failed; using local cache");
      }
    }
    return this.getBillingSubscription(userId);
  }

  public findBillingSubscriptionByCustomer(stripeCustomerId: string): StoredBillingSubscription | null {
    this.triggerBackgroundRefreshIfStale();
    return (
      Object.values(this.state.billingSubscriptions || {}).find(
        (sub) => sub.stripe_customer_id === stripeCustomerId
      ) || null
    );
  }

  public async findBillingSubscriptionByCustomerAsync(
    stripeCustomerId: string
  ): Promise<StoredBillingSubscription | null> {
    if (isPostgresConfigured()) {
      try {
        const pgSub = await pgGetBillingSubscriptionByCustomer(stripeCustomerId);
        if (pgSub) {
          if (!this.state.billingSubscriptions) this.state.billingSubscriptions = {};
          this.state.billingSubscriptions[pgSub.user_id] = pgSub;
          return pgSub;
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || err }, "PostgreSQL findBillingSubscriptionByCustomer failed; using local cache");
      }
    }
    return this.findBillingSubscriptionByCustomer(stripeCustomerId);
  }

  public upsertBillingSubscription(sub: StoredBillingSubscription): StoredBillingSubscription {
    if (!this.state.billingSubscriptions) this.state.billingSubscriptions = {};
    const record: StoredBillingSubscription = {
      ...sub,
      updated_at: new Date().toISOString(),
    };
    this.state.billingSubscriptions[record.user_id] = record;
    this.persistLocalAndFallback();
    pgUpsertBillingSubscription(record);
    return record;
  }

  public getPersistenceInfo() {
    return this.getBackendStatus();
  }
}

export const ServerStateStore = new ServerStateStoreImpl();
