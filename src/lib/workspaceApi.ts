import Papa from "papaparse";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore, type OrganizationSummary } from "@/stores/workspaceStore";
import { ENTERPRISE_SAMPLE_DATASETS } from "@/lib/biDatasets";

export interface WorkspaceDatasetRecord {
  id: string;
  name: string;
  file_name?: string;
  type?: string;
  file_type?: string;
  size_bytes?: number;
  file_size_bytes?: number;
  rows?: number;
  cols?: number;
  row_count?: number;
  column_count?: number;
  quality?: number;
  status?: string;
  project_id?: string | null;
  storage_path?: string | null;
  parquet_uri?: string | null;
  columns_json?: string[];
  sample_rows_json?: Record<string, any>[];
  metadata?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
  isSample?: boolean;
  [key: string]: any;
}

export interface WorkspaceProjectRecord {
  id: string;
  name: string;
  description?: string;
  industry?: string;
  status?: string;
  color?: string;
  is_favorite?: boolean;
  is_archived?: boolean;
  owner_id?: string;
  user_id?: string;
  tags?: string[];
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface HydratedDatasetRows {
  rows: Record<string, any>[];
  columns: string[];
  totalRows: number;
  source: "sample" | "api-virtual-rows" | "embedded" | "supabase-storage" | "empty";
}

export function getAuthHeaders(options?: { includeWorkspace?: boolean; workspaceId?: string }): Record<string, string> {
  const token = useAuthStore.getState().session?.access_token;
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options?.includeWorkspace !== false) {
    const wsId = options?.workspaceId ?? useWorkspaceStore.getState().selectedWorkspaceId;
    if (wsId && wsId !== "all" && wsId !== "default" && wsId !== "undefined") {
      headers["X-Workspace-Id"] = wsId;
    }
  }
  return headers;
}

async function parseJsonResponse<T = any>(res: Response): Promise<{ ok: boolean; data: T | null; error: string | null }> {
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    return { ok: false, data: null, error: `HTTP ${res.status}` };
  }
  const errMsg = json?.error || json?.meta?.error || (!res.ok ? `HTTP ${res.status}` : null);
  if (!res.ok || json?.success === false) {
    return { ok: false, data: null, error: typeof errMsg === "string" ? errMsg : "Request failed" };
  }
  return { ok: true, data: (json?.data ?? json) as T, error: null };
}

// ── Datasets API ──────────────────────────────────────────────────────────────

export async function fetchWorkspaceDatasets(): Promise<WorkspaceDatasetRecord[]> {
  const headers = getAuthHeaders();
  if (!headers.Authorization) return [];
  const res = await fetch("/api/v1/datasets", { headers });
  const parsed = await parseJsonResponse<WorkspaceDatasetRecord[]>(res);
  if (!parsed.ok || !Array.isArray(parsed.data)) {
    throw new Error(parsed.error || "Failed to load datasets");
  }
  return parsed.data;
}

export async function fetchWorkspaceDatasetById(id: string): Promise<WorkspaceDatasetRecord | null> {
  const sampleDef = ENTERPRISE_SAMPLE_DATASETS.find((s) => s.id === id);
  if (sampleDef) {
    const sampleRows = sampleDef.generateRows();
    const cols = sampleRows[0] ? Object.keys(sampleRows[0]) : [];
    return {
      id: sampleDef.id,
      name: sampleDef.name,
      type: "csv",
      rows: sampleRows.length,
      row_count: sampleRows.length,
      cols: cols.length,
      column_count: cols.length,
      size_bytes: sampleRows.length * cols.length * 14,
      quality: 98,
      status: "ready",
      columns_json: cols,
      sample_rows_json: sampleRows.slice(0, 200),
      created_at: new Date().toISOString(),
      isSample: true,
    };
  }

  const headers = getAuthHeaders();
  if (!headers.Authorization) return null;
  const res = await fetch(`/api/v1/datasets/${encodeURIComponent(id)}`, { headers });
  if (res.status === 404) return null;
  const parsed = await parseJsonResponse<WorkspaceDatasetRecord>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to load dataset");
  }
  return parsed.data;
}

export async function updateWorkspaceDataset(
  id: string,
  patch: { name?: string; status?: string }
): Promise<WorkspaceDatasetRecord> {
  const res = await fetch(`/api/v1/datasets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify(patch),
  });
  const parsed = await parseJsonResponse<WorkspaceDatasetRecord>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to update dataset");
  }
  return parsed.data;
}

export async function deleteWorkspaceDataset(id: string): Promise<boolean> {
  const res = await fetch(`/api/v1/datasets/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  const parsed = await parseJsonResponse<{ deleted: boolean }>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to delete dataset");
  }
  return true;
}

export async function fetchDatasetRows(
  datasetOrId: string | WorkspaceDatasetRecord,
  options?: { limit?: number; offset?: number }
): Promise<HydratedDatasetRows> {
  const limit = Math.min(1000, Math.max(10, options?.limit ?? 1000));
  const offset = Math.max(0, options?.offset ?? 0);
  const id = typeof datasetOrId === "string" ? datasetOrId : datasetOrId.id;
  const dsObj = typeof datasetOrId === "string" ? null : datasetOrId;

  // 1. Built-in enterprise sample datasets (deterministic, real structured rows)
  const sampleDef = ENTERPRISE_SAMPLE_DATASETS.find((s) => s.id === id);
  if (sampleDef) {
    const allRows = sampleDef.generateRows();
    const columns = allRows[0] ? Object.keys(allRows[0]) : [];
    return {
      rows: allRows.slice(offset, offset + limit),
      columns,
      totalRows: allRows.length,
      source: "sample",
    };
  }

  // 2. Unified backend /api/v1/datasets/:id/virtual-rows (supports Pure-Postgres, DuckDB lake, AND Supabase)
  const headers = getAuthHeaders();
  if (headers.Authorization) {
    try {
      const res = await fetch(
        `/api/v1/datasets/${encodeURIComponent(id)}/virtual-rows?limit=${limit}&offset=${offset}`,
        { headers }
      );
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json?.data?.rows) ? json.data.rows : [];
        const columns =
          Array.isArray(json?.data?.columns) && json.data.columns.length > 0
            ? json.data.columns
            : rows[0]
              ? Object.keys(rows[0])
              : [];
        if (rows.length > 0) {
          return {
            rows,
            columns,
            totalRows: Number(json?.data?.totalRows || rows.length),
            source: "api-virtual-rows",
          };
        }
      }
    } catch {
      // Fall through to embedded or storage fallback
    }
  }

  // 3. Embedded sample rows from metadata object (if already fetched)
  if (dsObj && Array.isArray(dsObj.sample_rows_json) && dsObj.sample_rows_json.length > 0) {
    const columns =
      Array.isArray(dsObj.columns_json) && dsObj.columns_json.length > 0
        ? dsObj.columns_json
        : Object.keys(dsObj.sample_rows_json[0] || {});
    return {
      rows: dsObj.sample_rows_json.slice(offset, offset + limit),
      columns,
      totalRows: Number(dsObj.row_count || dsObj.rows || dsObj.sample_rows_json.length),
      source: "embedded",
    };
  }

  // 4. Direct Supabase storage download fallback when configured and storage_path is a remote blob
  const storagePath = dsObj?.storage_path;
  if (
    isSupabaseConfigured &&
    storagePath &&
    !storagePath.startsWith("file://") &&
    !storagePath.startsWith("s3://")
  ) {
    try {
      const { data: blob, error } = await supabase.storage.from("datasets").download(storagePath);
      if (!error && blob) {
        const text = await blob.text();
        const fileName = (dsObj?.name || "").toLowerCase();
        if (fileName.endsWith(".json") || fileName.endsWith(".jsonl") || text.trim().startsWith("[") || text.trim().startsWith("{")) {
          const parsedJson = JSON.parse(text);
          const arr = Array.isArray(parsedJson) ? parsedJson : parsedJson.data || parsedJson.records || [];
          const cols = arr[0] ? Object.keys(arr[0]) : [];
          return {
            rows: arr.slice(offset, offset + limit),
            columns: cols,
            totalRows: arr.length,
            source: "supabase-storage",
          };
        }
        const parsedCsv = Papa.parse<Record<string, any>>(text, {
          header: true,
          dynamicTyping: true,
          skipEmptyLines: "greedy",
        });
        const rows = Array.isArray(parsedCsv.data) ? parsedCsv.data : [];
        const cols = parsedCsv.meta?.fields?.length ? parsedCsv.meta.fields : rows[0] ? Object.keys(rows[0]) : [];
        return {
          rows: rows.slice(offset, offset + limit),
          columns: cols,
          totalRows: rows.length,
          source: "supabase-storage",
        };
      }
    } catch {
      // Return empty rather than fabricating synthetic rows
    }
  }

  return { rows: [], columns: [], totalRows: 0, source: "empty" };
}

// ── Projects API ──────────────────────────────────────────────────────────────

export async function fetchWorkspaceProjects(): Promise<WorkspaceProjectRecord[]> {
  const headers = getAuthHeaders();
  if (!headers.Authorization) return [];
  const res = await fetch("/api/v1/projects", { headers });
  const parsed = await parseJsonResponse<WorkspaceProjectRecord[]>(res);
  if (!parsed.ok || !Array.isArray(parsed.data)) {
    throw new Error(parsed.error || "Failed to load projects");
  }
  return parsed.data;
}

export async function fetchWorkspaceProjectById(id: string): Promise<WorkspaceProjectRecord | null> {
  const headers = getAuthHeaders();
  if (!headers.Authorization) return null;
  const res = await fetch(`/api/v1/projects/${encodeURIComponent(id)}`, { headers });
  if (res.status === 404) return null;
  const parsed = await parseJsonResponse<WorkspaceProjectRecord>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to load project");
  }
  return parsed.data;
}

export async function createWorkspaceProject(payload: {
  name: string;
  description?: string;
  industry?: string;
  goal?: string;
  currency?: string;
  units?: string;
  theme?: string;
  privacy?: string;
  workspace_id?: string;
}): Promise<WorkspaceProjectRecord> {
  const res = await fetch("/api/v1/projects", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const parsed = await parseJsonResponse<WorkspaceProjectRecord>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to create project");
  }
  return parsed.data;
}

export async function updateWorkspaceProject(
  id: string,
  patch: {
    name?: string;
    description?: string;
    industry?: string;
    status?: string;
    color?: string;
    is_favorite?: boolean;
    is_archived?: boolean;
  }
): Promise<WorkspaceProjectRecord> {
  const res = await fetch(`/api/v1/projects/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify(patch),
  });
  const parsed = await parseJsonResponse<WorkspaceProjectRecord>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to update project");
  }
  return parsed.data;
}

export async function deleteWorkspaceProject(id: string): Promise<boolean> {
  const res = await fetch(`/api/v1/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  const parsed = await parseJsonResponse<{ deleted: boolean }>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to delete project");
  }
  return true;
}

// ── Reports API ───────────────────────────────────────────────────────────────

export async function fetchWorkspaceReports(): Promise<any[]> {
  const headers = getAuthHeaders();
  if (!headers.Authorization) return [];
  const res = await fetch("/api/v1/reports", { headers });
  const parsed = await parseJsonResponse<{ reports?: any[] } | any[]>(res);
  if (!parsed.ok || !parsed.data) return [];
  if (Array.isArray(parsed.data)) return parsed.data;
  return Array.isArray(parsed.data.reports) ? parsed.data.reports : [];
}

export async function saveWorkspaceReport(payload: {
  title: string;
  format?: string;
  type?: string;
  datasetId?: string | null;
  certificateId?: string | null;
  content: string | Record<string, any>;
}): Promise<any | null> {
  const headers = getAuthHeaders();
  if (!headers.Authorization) return null;
  const res = await fetch("/api/v1/reports", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(payload),
  });
  const parsed = await parseJsonResponse<{ report?: any }>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to save report");
  }
  return parsed.data?.report ?? parsed.data;
}

// ── Organization & Team API ──────────────────────────────────────────────────

export interface OrganizationMemberRecord {
  id: string;
  workspace_id: string;
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  role_label?: string;
  department?: string;
  status: string;
  joined_at?: string;
  created_at?: string;
  is_owner?: boolean;
}

export interface OrganizationInvitationRecord {
  id: string;
  workspace_id: string;
  workspace_name?: string;
  email: string;
  role: string;
  role_label?: string;
  department?: string;
  status: string;
  expires_at?: string;
  created_at?: string;
  invite_url?: string;
}

export interface OrganizationDetailPayload {
  workspace: OrganizationSummary;
  workspaces: OrganizationSummary[];
  members: OrganizationMemberRecord[];
  invitations: OrganizationInvitationRecord[];
  currentUserRole: string;
  currentUserRoleLabel?: string;
  permissions?: {
    isOwner?: boolean;
    canManageMembers: boolean;
    canEditSettings: boolean;
    canWriteAssets: boolean;
    canDeleteOrg?: boolean;
    canTransferOwnership?: boolean;
  };
  stats?: {
    memberCount: number;
    pendingInviteCount: number;
    datasetCount: number;
    projectCount: number;
    reportCount: number;
    notebookCount?: number;
    forecastCount?: number;
  };
  auditLogs?: any[];
}

export async function fetchUserOrganizations(signal?: AbortSignal): Promise<OrganizationSummary[]> {
  const headers = getAuthHeaders({ includeWorkspace: false });
  if (!headers.Authorization) return [];
  const res = await fetch("/api/v1/organization/workspaces", { headers, signal });
  const parsed = await parseJsonResponse<OrganizationSummary[] | { workspaces?: OrganizationSummary[] }>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to load organizations");
  }
  if (Array.isArray(parsed.data)) return parsed.data;
  return Array.isArray(parsed.data.workspaces) ? parsed.data.workspaces : [];
}

export async function createOrganization(payload: { name: string; industry?: string }): Promise<OrganizationSummary> {
  const res = await fetch("/api/v1/organization/workspaces", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ includeWorkspace: false }),
    },
    body: JSON.stringify(payload),
  });
  const parsed = await parseJsonResponse<OrganizationSummary | { workspace?: OrganizationSummary }>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to create organization");
  }
  const ws = (parsed.data as any).workspace ?? parsed.data;
  return ws as OrganizationSummary;
}

export async function fetchOrganizationData(workspaceId?: string): Promise<OrganizationDetailPayload> {
  const wsParam = workspaceId && workspaceId !== "all" ? `?workspace_id=${encodeURIComponent(workspaceId)}` : "";
  const res = await fetch(`/api/v1/organization/data${wsParam}`, {
    headers: getAuthHeaders({ workspaceId }),
  });
  const parsed = await parseJsonResponse<OrganizationDetailPayload>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to load organization details");
  }
  return parsed.data;
}

export async function inviteOrganizationMember(payload: {
  workspace_id: string;
  email: string;
  role: "admin" | "analyst" | "viewer";
  department?: string;
}): Promise<{ invitation: OrganizationInvitationRecord; inviteUrl: string }> {
  const res = await fetch("/api/v1/organization/invite", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ workspaceId: payload.workspace_id }),
    },
    body: JSON.stringify({
      ...payload,
      workspaceId: payload.workspace_id,
    }),
  });
  const parsed = await parseJsonResponse<any>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to send invitation");
  }
  const inv: OrganizationInvitationRecord = parsed.data.invitation ?? parsed.data;
  const fallbackUrl = `${window.location.origin}/accept-invite?invite_id=${encodeURIComponent(inv.id)}&email=${encodeURIComponent(inv.email)}`;
  return {
    invitation: inv,
    inviteUrl: parsed.data.inviteUrl || inv.invite_url || fallbackUrl,
  };
}

export async function updateOrganizationMemberRole(memberId: string, role: "admin" | "analyst" | "viewer"): Promise<void> {
  const res = await fetch(`/api/v1/organization/members/${encodeURIComponent(memberId)}/role`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ role }),
  });
  const parsed = await parseJsonResponse(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to update member role");
  }
}

export async function removeOrganizationMember(memberId: string): Promise<void> {
  const res = await fetch(`/api/v1/organization/members/${encodeURIComponent(memberId)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  const parsed = await parseJsonResponse(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to remove member");
  }
}

export async function revokeOrganizationInvitation(invitationId: string): Promise<void> {
  const res = await fetch(`/api/v1/organization/invitations/${encodeURIComponent(invitationId)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  const parsed = await parseJsonResponse(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to revoke invitation");
  }
}

export async function updateOrganizationSettings(payload: {
  workspace_id: string;
  name?: string;
  industry?: string;
  metadata?: Record<string, any>;
}): Promise<OrganizationSummary> {
  const res = await fetch("/api/v1/organization/settings", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ workspaceId: payload.workspace_id }),
    },
    body: JSON.stringify({
      ...payload,
      workspaceId: payload.workspace_id,
    }),
  });
  const parsed = await parseJsonResponse<any>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to update organization settings");
  }
  return (parsed.data.workspace ?? parsed.data) as OrganizationSummary;
}

export async function fetchIncomingInvitations(): Promise<OrganizationInvitationRecord[]> {
  const headers = getAuthHeaders({ includeWorkspace: false });
  if (!headers.Authorization) return [];
  const res = await fetch("/api/v1/organization/invitations/incoming", { headers });
  const parsed = await parseJsonResponse<OrganizationInvitationRecord[] | { invitations?: OrganizationInvitationRecord[] }>(res);
  if (!parsed.ok || !parsed.data) return [];
  if (Array.isArray(parsed.data)) return parsed.data;
  return Array.isArray(parsed.data.invitations) ? parsed.data.invitations : [];
}

export async function acceptOrganizationInvitation(invitationId: string): Promise<{
  workspace_id?: string;
  workspace_name?: string;
  role?: string;
  message?: string;
}> {
  const res = await fetch(`/api/v1/organization/invitations/${encodeURIComponent(invitationId)}/accept`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ includeWorkspace: false }),
    },
    body: JSON.stringify({ id: invitationId }),
  });
  const parsed = await parseJsonResponse<any>(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to accept invitation");
  }
  return parsed.data || {};
}

export async function declineOrganizationInvitation(invitationId: string): Promise<void> {
  const res = await fetch(`/api/v1/organization/invitations/${encodeURIComponent(invitationId)}/decline`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ includeWorkspace: false }),
    },
  });
  const parsed = await parseJsonResponse(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to decline invitation");
  }
}

export async function resendOrganizationInvitation(
  invitationId: string,
  workspaceId?: string
): Promise<{ invitation: OrganizationInvitationRecord; inviteUrl: string }> {
  const res = await fetch(`/api/v1/organization/invitations/${encodeURIComponent(invitationId)}/resend`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ workspaceId }),
    },
  });
  const parsed = await parseJsonResponse<any>(res);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.error || "Failed to resend invitation");
  }
  const inv: OrganizationInvitationRecord = parsed.data.invitation ?? parsed.data;
  const fallbackUrl = `${window.location.origin}/accept-invite?invite_id=${encodeURIComponent(inv.id)}&email=${encodeURIComponent(inv.email)}`;
  return {
    invitation: inv,
    inviteUrl: parsed.data.inviteUrl || inv.invite_url || fallbackUrl,
  };
}

export async function transferOrganizationOwnership(payload: {
  workspace_id: string;
  target_member_id: string;
}): Promise<void> {
  const res = await fetch("/api/v1/organization/transfer-ownership", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders({ workspaceId: payload.workspace_id }),
    },
    body: JSON.stringify(payload),
  });
  const parsed = await parseJsonResponse(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to transfer ownership");
  }
}

export async function deleteOrganization(workspaceId: string): Promise<void> {
  const res = await fetch(`/api/v1/organization/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: "DELETE",
    headers: getAuthHeaders({ workspaceId }),
  });
  const parsed = await parseJsonResponse(res);
  if (!parsed.ok) {
    throw new Error(parsed.error || "Failed to delete organization");
  }
}

