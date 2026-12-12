export type ConnectorScheduleCadence = "manual" | "daily" | "weekly";

export type DataConnectorType =
  | "postgres"
  | "google_sheets"
  | "snowflake"
  | "bigquery"
  | "databricks"
  | "redshift"
  | "mysql"
  | "mssql";

export interface StoredDataConnector {
  id: string;
  user_id: string;
  name: string;
  connector_type: DataConnectorType;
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
  group_role_map?: Record<string, string>;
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

export interface PersistedState {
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

export const DEFAULT_ROLE_POLICIES: Record<string, string[]> = {
  "Super Admin": [
    "admin_console",
    "user_management",
    "role_management",
    "billing_management",
    "api_platform",
    "audit_logs",
    "feature_flags",
    "workspace_settings",
    "projects_manage",
    "datasets_manage",
    "notebooks_execute",
    "forecasting_run",
    "reports_create",
    "ai_chat",
  ],
  Admin: [
    "admin_console",
    "user_management",
    "role_management",
    "billing_management",
    "api_platform",
    "audit_logs",
    "feature_flags",
    "workspace_settings",
    "projects_manage",
    "datasets_manage",
    "notebooks_execute",
    "forecasting_run",
    "reports_create",
    "ai_chat",
  ],
  Owner: [
    "admin_console",
    "user_management",
    "role_management",
    "billing_management",
    "api_platform",
    "audit_logs",
    "feature_flags",
    "workspace_settings",
    "projects_manage",
    "datasets_manage",
    "notebooks_execute",
    "forecasting_run",
    "reports_create",
    "ai_chat",
  ],
  Manager: [
    "workspace_settings",
    "projects_manage",
    "datasets_manage",
    "notebooks_execute",
    "forecasting_run",
    "reports_create",
    "ai_chat",
  ],
  "Data Scientist": [
    "projects_manage",
    "datasets_manage",
    "notebooks_execute",
    "forecasting_run",
    "reports_create",
    "ai_chat",
  ],
  Analyst: ["projects_manage", "datasets_manage", "reports_create", "ai_chat"],
  Member: ["projects_manage", "datasets_manage", "reports_create", "ai_chat"],
  Viewer: ["reports_create", "ai_chat"],
  Guest: [],
};

export function getBootstrapAdminEmailsFromEnv(): string[] {
  const raw = process.env.ADMIN_EMAILS || "";
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes("@"))
    )
  );
}

export function defaultState(): PersistedState {
  return {
    rolePolicies: JSON.parse(JSON.stringify(DEFAULT_ROLE_POLICIES)),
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
}
