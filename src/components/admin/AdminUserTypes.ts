export type UserRecord = {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  avatar_url?: string;
  username?: string;
  phone?: string;
  employee_id?: string;
  department?: string;
  designation?: string;
  manager?: string;
  organization: string;
  workspace: string;
  role:
    | "Guest"
    | "Viewer"
    | "Member"
    | "Analyst"
    | "Data Scientist"
    | "ML Engineer"
    | "Manager"
    | "Finance"
    | "Developer"
    | "Support Engineer"
    | "Admin"
    | "Super Admin";
  plan: "Free" | "Student" | "Pro" | "Enterprise" | "Custom";
  status: "active" | "suspended" | "pending";
  country?: string;
  timezone?: string;
  language?: string;
  created_at: string;
  last_login: string;
  last_activity?: string;
  email_verified: boolean;
  two_factor_enabled: boolean;
  risk_score: number;
  failed_login_attempts: number;
  projects_count: number;
  datasets_count: number;
  reports_count: number;
  notebook_sessions: number;
  storage_mb: number;
  ai_requests: number;
  api_requests_today: number;
  api_requests_month: number;
  feature_flags: Record<string, boolean>;
  permissions: Record<string, "none" | "view" | "edit" | "create" | "delete" | "admin">;
};

export type LoginHistoryItem = {
  id: string;
  created_at: string;
  browser: string;
  os: string;
  device: string;
  ip: string;
  country: string;
  success: boolean;
};

export type PendingInvite = {
  id: string;
  email: string;
  full_name?: string;
  role: string;
  plan?: string;
  workspace?: string;
  status: "Pending" | "Accepted" | "Expired" | "Cancelled";
  created_at: string;
  expires_at?: string;
};
