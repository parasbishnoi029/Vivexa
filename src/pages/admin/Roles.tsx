import { useState, useEffect, useMemo } from "react";
import { Check, RotateCcw, Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { ROLE_PERMISSIONS, PermissionKey, normalizeRole } from "@/lib/rbac";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";
import { clientLogger } from "@/lib/clientLogger";

const ALL_ROLES = [
  { name: "Super Admin", desc: "Full control across organizations, schemas, and infrastructure." },
  { name: "Admin", desc: "Workspace administration, user management, billing, and API keys." },
  { name: "Manager", desc: "Create projects, invite members, and manage team settings." },
  { name: "Data Scientist", desc: "Run notebooks, train models, forecast, and query datasets." },
  { name: "Analyst", desc: "Upload datasets, run EDA, and generate executive reports." },
  { name: "Member", desc: "Standard collaboration access to shared datasets and projects." },
  { name: "Viewer", desc: "Read-only access to shared dashboards and exported reports." },
];

const PERMISSION_GROUPS = [
  "System Administration",
  "Developer & API",
  "Workspace Management",
  "Data Analytics",
  "Data Science & AI",
];

const PERMISSION_GRID: { key: PermissionKey; label: string; group: string }[] = [
  { key: "admin_console", label: "Admin Console Access", group: "System Administration" },
  { key: "user_management", label: "User Directory & Invites", group: "System Administration" },
  { key: "role_management", label: "Role & RBAC Configuration", group: "System Administration" },
  { key: "billing_management", label: "Billing & Subscriptions", group: "System Administration" },
  { key: "audit_logs", label: "Audit Trail Logs", group: "System Administration" },
  { key: "feature_flags", label: "Feature Flags Override", group: "System Administration" },
  { key: "api_platform", label: "API Keys & Webhooks", group: "Developer & API" },
  { key: "workspace_settings", label: "Workspace Configuration", group: "Workspace Management" },
  { key: "projects_manage", label: "Project CRUD Operations", group: "Data Analytics" },
  { key: "datasets_manage", label: "Dataset Ingestion & Cleaning", group: "Data Analytics" },
  { key: "reports_create", label: "Executive Report Generation", group: "Data Analytics" },
  { key: "notebooks_execute", label: "Interactive Python Notebooks", group: "Data Science & AI" },
  { key: "forecasting_run", label: "AI Forecasting Models", group: "Data Science & AI" },
  { key: "ai_chat", label: "AI Assistant Chat", group: "Data Science & AI" },
];

const EMPTY_COUNTS: Record<string, number> = {
  "Super Admin": 0,
  Admin: 0,
  Manager: 0,
  "Data Scientist": 0,
  Analyst: 0,
  Member: 0,
  Viewer: 0,
};

function samePermissionSet(a: PermissionKey[] = [], b: PermissionKey[] = []): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((k) => setA.has(k));
}

export default function AdminRoles() {
  const { user, session } = useAuthStore();
  const token = session?.access_token;

  const [activeRole, setActiveRole] = useState("Admin");
  const [rolePermissions, setRolePermissions] = useState<Record<string, PermissionKey[]>>(ROLE_PERMISSIONS);
  const [savedSnapshot, setSavedSnapshot] = useState<Record<string, PermissionKey[]>>(ROLE_PERMISSIONS);
  const [userCounts, setUserCounts] = useState<Record<string, number>>(EMPTY_COUNTS);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    async function loadRolesAndCounts() {
      setIsLoading(true);
      const counts: Record<string, number> = { ...EMPTY_COUNTS };
      let loadedUsersFromServer = false;

      try {
        if (token) {
          const [rolesRes, usersRes] = await Promise.all([
            fetch("/api/v1/admin/roles", { headers: { Authorization: `Bearer ${token}` } }),
            fetch("/api/v1/admin/users", { headers: { Authorization: `Bearer ${token}` } }),
          ]);

          if (rolesRes.ok) {
            const rJson = await rolesRes.json();
            if (rJson?.success && rJson.data) {
              const merged = { ...ROLE_PERMISSIONS, ...rJson.data };
              setRolePermissions(merged);
              setSavedSnapshot(merged);
            }
          }

          if (usersRes.ok) {
            const uJson = await usersRes.json();
            if (uJson?.success && Array.isArray(uJson.data)) {
              loadedUsersFromServer = true;
              uJson.data.forEach((u: any) => {
                const r = normalizeRole(u.role);
                counts[r] = (counts[r] || 0) + 1;
              });
            }
          }
        }

        if (!loadedUsersFromServer) {
          const { data: profs } = await supabase.from("profiles").select("role");
          if (profs && profs.length > 0) {
            profs.forEach((p: any) => {
              const r = normalizeRole(p.role);
              counts[r] = (counts[r] || 0) + 1;
            });
          }
        }
      } catch (e) {
        clientLogger.warn("admin_roles_load_failed", { error: e instanceof Error ? e.message : String(e) });
      } finally {
        setUserCounts(counts);
        setIsLoading(false);
      }
    }

    loadRolesAndCounts();
  }, [token]);

  const isDirty = useMemo(
    () => !samePermissionSet(rolePermissions[activeRole] || [], savedSnapshot[activeRole] || []),
    [rolePermissions, savedSnapshot, activeRole]
  );

  const togglePermission = (permissionKey: PermissionKey) => {
    setRolePermissions((prev) => {
      const currentPerms = prev[activeRole] || [];
      const hasIt = currentPerms.includes(permissionKey);
      return {
        ...prev,
        [activeRole]: hasIt ? currentPerms.filter((p) => p !== permissionKey) : [...currentPerms, permissionKey],
      };
    });
  };

  const handleRevertRole = () => {
    setRolePermissions((prev) => ({
      ...prev,
      [activeRole]: [...(savedSnapshot[activeRole] || [])],
    }));
  };

  const handleSaveRoleMatrix = async () => {
    if (!user || !token) {
      toast.error("Active admin session required to save role policy.");
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`/api/v1/admin/roles/${encodeURIComponent(activeRole)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ permissions: rolePermissions[activeRole] || [] }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.meta?.error || json?.error || "Failed to save role policy.");
        return;
      }
      const next = json.data ? { ...savedSnapshot, ...json.data } : { ...rolePermissions };
      setRolePermissions(next);
      setSavedSnapshot(next);
      toast.success(`RBAC policy saved for ${activeRole}.`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to save role permissions.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Role Permissions</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Configure persisted RBAC capability grants per system role.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDirty && (
            <>
              <span className="text-xs text-amber-400 mr-1">Unsaved changes</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRevertRole}
                disabled={isSaving}
                className="h-8 bg-[#111114] border-zinc-800 text-zinc-300 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                Revert
              </Button>
            </>
          )}
          <Button
            onClick={handleSaveRoleMatrix}
            disabled={isSaving || !isDirty}
            size="sm"
            className="h-8 bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-medium text-xs whitespace-nowrap disabled:opacity-40"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1.5" />}
            Save Policy
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Roles List */}
        <div className="lg:col-span-1 space-y-1.5">
          {isLoading
            ? Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg bg-zinc-800/40" />)
            : ALL_ROLES.map((r) => {
                const isSelected = activeRole === r.name;
                const roleDirty = !samePermissionSet(rolePermissions[r.name] || [], savedSnapshot[r.name] || []);
                const count = userCounts[r.name] || 0;
                return (
                  <button
                    key={r.name}
                    type="button"
                    onClick={() => setActiveRole(r.name)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      isSelected
                        ? "bg-[#111114] border-zinc-600 text-zinc-50"
                        : "bg-[#0c0c0f] border-zinc-800/80 text-zinc-400 hover:bg-[#111114] hover:text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                        {r.name}
                        {roleDirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Unsaved changes" />}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-zinc-500 flex items-center gap-1">
                        <Users className="h-3 w-3" /> {count}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-1 line-clamp-2 leading-snug">{r.desc}</p>
                  </button>
                );
              })}
        </div>

        {/* Permission Matrix */}
        <div className="lg:col-span-3 rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80">
            <div>
              <h2 className="text-sm font-semibold text-zinc-50">{activeRole} Permissions</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Toggle capabilities granted to users with this role.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-zinc-300">
              {(rolePermissions[activeRole] || []).length} / {PERMISSION_GRID.length} granted
            </span>
          </div>

          <div className="space-y-6">
            {PERMISSION_GROUPS.map((group) => {
              const groupItems = PERMISSION_GRID.filter((p) => p.group === group);
              return (
                <div key={group} className="space-y-2.5">
                  <h3 className="text-[11px] font-medium text-zinc-500">{group}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {groupItems.map((perm) => {
                      const isChecked = (rolePermissions[activeRole] || []).includes(perm.key);
                      return (
                        <button
                          key={perm.key}
                          type="button"
                          aria-pressed={isChecked}
                          onClick={() => togglePermission(perm.key)}
                          className={`p-3 rounded-lg border text-left transition-colors flex items-center justify-between gap-3 ${
                            isChecked
                              ? "bg-zinc-900 border-zinc-600 text-zinc-100"
                              : "bg-[#09090b]/60 border-zinc-800/80 text-zinc-400 hover:border-zinc-700"
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-medium block truncate">{perm.label}</span>
                            <span className="text-[10px] text-zinc-500 font-mono">{perm.key}</span>
                          </div>
                          <span
                            className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center transition-colors ${
                              isChecked
                                ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                                : "border-zinc-700 bg-[#111114]"
                            }`}
                          >
                            {isChecked && <Check className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
