import fs from "fs";
import path from "path";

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

const STATE_FILE = path.join("/tmp", "vivexa_runtime_state.json");

function defaultState(): PersistedState {
  return {
    rolePolicies: JSON.parse(JSON.stringify(DEFAULT_ROLE_POLICIES)),
    userSettings: {},
    userOverrides: {},
    upgradeRequests: [],
    apiKeys: [],
  };
}

class ServerStateStoreImpl {
  private state: PersistedState;

  constructor() {
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return {
          rolePolicies: { ...DEFAULT_ROLE_POLICIES, ...(parsed.rolePolicies || {}) },
          userSettings: parsed.userSettings || {},
          userOverrides: parsed.userOverrides || {},
          upgradeRequests: Array.isArray(parsed.upgradeRequests) ? parsed.upgradeRequests : [],
          apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
        };
      }
    } catch (err) {
      console.warn("[ServerStateStore] Failed to load disk state, starting fresh:", err);
    }
    return defaultState();
  }

  private persist(): void {
    try {
      fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    } catch (err) {
      console.warn("[ServerStateStore] Failed to persist state:", err);
    }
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

  public getUserOverride(userId: string): StoredUserOverride | null {
    return this.state.userOverrides[userId] || null;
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
}

export const ServerStateStore = new ServerStateStoreImpl();
