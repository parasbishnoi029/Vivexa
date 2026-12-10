import { supabase } from './supabase';
import { useAuthStore } from '@/stores/authStore';

export type UserRole =
  | 'Super Admin'
  | 'Admin'
  | 'Manager'
  | 'Data Scientist'
  | 'Analyst'
  | 'Member'
  | 'Viewer'
  | 'Guest'
  | 'admin'
  | 'user'
  | 'superadmin';

export type PermissionKey =
  | 'admin_console'
  | 'user_management'
  | 'role_management'
  | 'billing_management'
  | 'api_platform'
  | 'audit_logs'
  | 'feature_flags'
  | 'workspace_settings'
  | 'projects_manage'
  | 'datasets_manage'
  | 'notebooks_execute'
  | 'forecasting_run'
  | 'reports_create'
  | 'ai_chat';

export const ROLE_PERMISSIONS: Record<string, PermissionKey[]> = {
  'Super Admin': [
    'admin_console', 'user_management', 'role_management', 'billing_management',
    'api_platform', 'audit_logs', 'feature_flags', 'workspace_settings',
    'projects_manage', 'datasets_manage', 'notebooks_execute', 'forecasting_run',
    'reports_create', 'ai_chat'
  ],
  'superadmin': [
    'admin_console', 'user_management', 'role_management', 'billing_management',
    'api_platform', 'audit_logs', 'feature_flags', 'workspace_settings',
    'projects_manage', 'datasets_manage', 'notebooks_execute', 'forecasting_run',
    'reports_create', 'ai_chat'
  ],
  'Admin': [
    'admin_console', 'user_management', 'role_management', 'billing_management',
    'api_platform', 'audit_logs', 'feature_flags', 'workspace_settings',
    'projects_manage', 'datasets_manage', 'notebooks_execute', 'forecasting_run',
    'reports_create', 'ai_chat'
  ],
  'admin': [
    'admin_console', 'user_management', 'role_management', 'billing_management',
    'api_platform', 'audit_logs', 'feature_flags', 'workspace_settings',
    'projects_manage', 'datasets_manage', 'notebooks_execute', 'forecasting_run',
    'reports_create', 'ai_chat'
  ],
  'Manager': [
    'workspace_settings', 'projects_manage', 'datasets_manage', 'notebooks_execute',
    'forecasting_run', 'reports_create', 'ai_chat'
  ],
  'Data Scientist': [
    'projects_manage', 'datasets_manage', 'notebooks_execute', 'forecasting_run',
    'reports_create', 'ai_chat'
  ],
  'Analyst': [
    'projects_manage', 'datasets_manage', 'reports_create', 'ai_chat'
  ],
  'Member': [
    'projects_manage', 'datasets_manage', 'reports_create', 'ai_chat'
  ],
  'user': [
    'projects_manage', 'datasets_manage', 'reports_create', 'ai_chat'
  ],
  'Viewer': [
    'reports_create', 'ai_chat'
  ],
  'Guest': []
};

export function normalizeRole(roleString?: string | null): string {
  if (!roleString) return 'Member';
  const lower = roleString.toLowerCase();
  if (lower === 'superadmin' || lower === 'super admin' || lower === 'owner') return 'Super Admin';
  if (lower === 'admin') return 'Admin';
  if (lower === 'manager') return 'Manager';
  if (lower === 'data scientist' || lower === 'datascientist') return 'Data Scientist';
  if (lower === 'analyst') return 'Analyst';
  if (lower === 'viewer') return 'Viewer';
  if (lower === 'guest') return 'Guest';
  return 'Member';
}

export function hasPermission(roleName: string | undefined | null, permission: PermissionKey): boolean {
  if (!roleName) return false;
  const norm = normalizeRole(roleName);
  const permissions = ROLE_PERMISSIONS[norm] || ROLE_PERMISSIONS[roleName] || [];
  return permissions.includes(permission);
}

export function isAdminRole(roleName?: string | null, _email?: string | null): boolean {
  if (!roleName) return false;
  const norm = normalizeRole(roleName);
  return norm === 'Admin' || norm === 'Super Admin';
}

export async function getUserRoleFromDb(
  userId: string,
  _email?: string,
  accessTokenOverride?: string
): Promise<string> {
  // 1. Authoritative server RBAC check (/api/v1/user/settings -> /api/v1/auth/me)
  try {
    const storeState = useAuthStore.getState();
    let accessToken = accessTokenOverride || storeState.session?.access_token;
    if (!accessToken) {
      const { data: { session } } = await supabase.auth.getSession();
      accessToken = session?.access_token;
    }

    if (accessToken) {
      for (const endpoint of ['/api/v1/user/settings', '/api/v1/auth/me']) {
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.success && json?.data) {
            if (json.data.isAdmin && !isAdminRole(json.data.role)) {
              return 'Super Admin';
            }
            if (json.data.role) {
              return normalizeRole(json.data.role);
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn("getUserRoleFromDb server check warning:", e);
  }

  // 2. Fallback to Supabase tables & session metadata
  try {
    const { data: userData } = await supabase.from('users').select('role').eq('id', userId).maybeSingle();
    if (userData?.role) {
      return normalizeRole(userData.role);
    }

    const { data: profileData } = await supabase.from('profiles').select('role').eq('user_id', userId).maybeSingle();
    if (profileData?.role) {
      return normalizeRole(profileData.role);
    }

    const { data: memberData } = await supabase.from('workspace_members').select('role').eq('user_id', userId).maybeSingle();
    if (memberData?.role) {
      return normalizeRole(memberData.role);
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id === userId && session.user.user_metadata?.role) {
      return normalizeRole(session.user.user_metadata.role);
    }
  } catch (e) {
    console.warn("getUserRoleFromDb warning:", e);
  }

  return 'Member';
}
