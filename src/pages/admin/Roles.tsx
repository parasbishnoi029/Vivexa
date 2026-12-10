import { useState, useEffect } from "react";
import { Shield, Check, Users, Lock, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { ROLE_PERMISSIONS, PermissionKey, normalizeRole } from "@/lib/rbac";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";

const ALL_ROLES = [
  { name: "Super Admin", desc: "Full systemic control across all organizations, schemas, and infrastructure.", color: "text-zinc-200 border-zinc-700 bg-zinc-900" },
  { name: "Admin", desc: "Full workspace administrative rights, user management, billing, and API keys.", color: "text-zinc-200 border-zinc-700 bg-zinc-900" },
  { name: "Manager", desc: "Team-level manager, able to create projects, invite members, and configure settings.", color: "text-blue-400 border-blue-500/30 bg-blue-500/10" },
  { name: "Data Scientist", desc: "Execute notebooks, train ML models, run time-series forecasting, and query datasets.", color: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10" },
  { name: "Analyst", desc: "Upload datasets, perform statistical EDA, generate executive reports.", color: "text-cyan-400 border-cyan-500/30 bg-cyan-500/10" },
  { name: "Member", desc: "Standard team member with dataset viewing and project collaboration privileges.", color: "text-zinc-300 border-zinc-700 bg-zinc-800" },
  { name: "Viewer", desc: "Read-only viewer for shared dashboards and exported analytics reports.", color: "text-amber-400 border-amber-500/30 bg-amber-500/10" }
];

const PERMISSION_GRID: { key: PermissionKey; label: string; group: string }[] = [
  { key: "admin_console", label: "Admin Console Access", group: "System Administration" },
  { key: "user_management", label: "User Directory & Invites", group: "System Administration" },
  { key: "role_management", label: "Role & RBAC Configuration", group: "System Administration" },
  { key: "billing_management", label: "Billing & Subscriptions", group: "System Administration" },
  { key: "api_platform", label: "API Keys & Webhooks", group: "Developer & API" },
  { key: "audit_logs", label: "Audit Trail Logs", group: "System Administration" },
  { key: "feature_flags", label: "Feature Flags Override", group: "System Administration" },
  { key: "workspace_settings", label: "Workspace Configuration", group: "Workspace Management" },
  { key: "projects_manage", label: "Project CRUD Operations", group: "Data Analytics" },
  { key: "datasets_manage", label: "Dataset Ingestion & Cleaning", group: "Data Analytics" },
  { key: "notebooks_execute", label: "Interactive Python Notebooks", group: "Data Science & AI" },
  { key: "forecasting_run", label: "AI Forecasting Models", group: "Data Science & AI" },
  { key: "reports_create", label: "Executive Report Generation", group: "Data Analytics" },
  { key: "ai_chat", label: "AI Assistant Chat", group: "Data Science & AI" }
];

const EMPTY_COUNTS: Record<string, number> = {
  "Super Admin": 0,
  "Admin": 0,
  "Manager": 0,
  "Data Scientist": 0,
  "Analyst": 0,
  "Member": 0,
  "Viewer": 0
};

export default function AdminRoles() {
  const { user, session } = useAuthStore();
  const token = session?.access_token;

  const [activeRole, setActiveRole] = useState("Admin");
  const [rolePermissions, setRolePermissions] = useState<Record<string, PermissionKey[]>>(ROLE_PERMISSIONS);
  const [userCounts, setUserCounts] = useState<Record<string, number>>(EMPTY_COUNTS);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    async function loadRolesAndCounts() {
      const counts: Record<string, number> = { ...EMPTY_COUNTS };

      // 1. Load persisted RBAC policies & real users from server
      let loadedUsersFromServer = false;
      if (token) {
        try {
          const [rolesRes, usersRes] = await Promise.all([
            fetch("/api/v1/admin/roles", { headers: { Authorization: `Bearer ${token}` } }),
            fetch("/api/v1/admin/users", { headers: { Authorization: `Bearer ${token}` } })
          ]);

          if (rolesRes.ok) {
            const rJson = await rolesRes.json();
            if (rJson?.success && rJson.data) {
              setRolePermissions((prev) => ({ ...prev, ...rJson.data }));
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
        } catch (e) {
          console.warn("Admin roles API load note:", e);
        }
      }

      // 2. Fallback to direct Supabase query if server directory returned empty
      if (!loadedUsersFromServer) {
        try {
          const { data: profs } = await supabase.from("profiles").select("role");
          if (profs && profs.length > 0) {
            profs.forEach((p: any) => {
              const r = normalizeRole(p.role);
              counts[r] = (counts[r] || 0) + 1;
            });
          }
        } catch {
          // keep zero counts
        }
      }

      setUserCounts(counts);
    }

    loadRolesAndCounts();
  }, [token]);

  const togglePermission = (permissionKey: PermissionKey) => {
    setRolePermissions((prev) => {
      const currentPerms = prev[activeRole] || [];
      const hasIt = currentPerms.includes(permissionKey);
      const updated = hasIt
        ? currentPerms.filter((p) => p !== permissionKey)
        : [...currentPerms, permissionKey];

      return {
        ...prev,
        [activeRole]: updated
      };
    });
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
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ permissions: rolePermissions[activeRole] || [] })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.meta?.error || json?.error || "Failed to save role policy.");
        return;
      }
      if (json.data) {
        setRolePermissions((prev) => ({ ...prev, ...json.data }));
      }
      toast.success(`RBAC policy saved for '${activeRole}'.`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to save role permissions.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 w-full max-w-7xl mx-auto font-sans">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50 flex items-center gap-2.5">
            <Shield className="h-6 w-6 text-zinc-200" />
            Role-Based Access Control (RBAC)
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Configure authority boundaries and persisted permission grants per role.
          </p>
        </div>

        <Button
          onClick={handleSaveRoleMatrix}
          disabled={isSaving}
          className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs"
        >
          {isSaving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Check className="h-4 w-4 mr-1.5" />}
          Save Role Policy
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-1 space-y-2">
          <div className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-2">Available System Roles</div>
          {ALL_ROLES.map((r) => {
            const isSelected = activeRole === r.name;
            const count = userCounts[r.name] || 0;
            return (
              <button
                key={r.name}
                onClick={() => setActiveRole(r.name)}
                className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                  isSelected
                    ? "bg-[#111114] border-zinc-700"
                    : "bg-[#09090b]/60 border-zinc-800 hover:bg-[#111114]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold px-2 py-0.5 rounded border ${r.color}`}>
                    {r.name}
                  </span>
                  <span className="text-[10px] text-zinc-400 font-semibold flex items-center gap-1">
                    <Users className="h-3 w-3" /> {count} {count === 1 ? "user" : "users"}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-2 line-clamp-2 leading-relaxed">{r.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-3">
          <Card className="bg-[#111114] border-zinc-800 p-6 space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
              <div>
                <h2 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                  <Lock className="h-5 w-5 text-zinc-200" />
                  Permission Matrix: <span className="text-zinc-200">{activeRole}</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">Toggle fine-grained system access capabilities for users assigned to this role.</p>
              </div>
              <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">
                {(rolePermissions[activeRole] || []).length} / {PERMISSION_GRID.length} Granted
              </span>
            </div>

            <div className="space-y-6">
              {["System Administration", "Developer & API", "Workspace Management", "Data Analytics", "Data Science & AI"].map((group) => {
                const groupItems = PERMISSION_GRID.filter((p) => p.group === group);
                return (
                  <div key={group} className="space-y-3">
                    <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">{group}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {groupItems.map((item) => {
                        const isChecked = (rolePermissions[activeRole] || []).includes(item.key);
                        return (
                          <div
                            key={item.key}
                            onClick={() => togglePermission(item.key)}
                            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                              isChecked
                                ? "bg-zinc-800/80 border-zinc-700 text-zinc-100"
                                : "bg-[#09090b]/60 border-zinc-800/80 text-zinc-400 hover:border-zinc-700"
                            }`}
                          >
                            <div className="space-y-0.5">
                              <span className="text-xs font-semibold block">{item.label}</span>
                              <span className="text-[10px] text-zinc-500 font-mono">Key: {item.key}</span>
                            </div>
                            <div className={`h-5 w-5 rounded-md border flex items-center justify-center transition-all ${
                              isChecked ? "bg-zinc-100 text-zinc-950 border-zinc-700" : "border-zinc-700 bg-[#111114]"
                            }`}>
                              {isChecked && <Check className="h-3.5 w-3.5" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-4 border-t border-zinc-800 flex justify-end">
              <Button
                onClick={handleSaveRoleMatrix}
                disabled={isSaving}
                className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs"
              >
                {isSaving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : null}
                Save Permission Matrix
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
