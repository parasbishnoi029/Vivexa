import { useState, useEffect, useCallback, useMemo } from "react";
import { Search, Trash2, Download, RefreshCw, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { createAuditLog } from "@/lib/auditLogs";
import { useAuthStore } from "@/stores/authStore";
import { downloadCsvFile } from "@/lib/adminCsv";
import { AdminConfirmDialog } from "@/components/admin/AdminConfirmDialog";
import { clientLogger } from "@/lib/clientLogger";

export default function AdminProjects() {
  const { user, session } = useAuthStore();
  const token = session?.access_token;
  const [projects, setProjects] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<any | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [serverRows, sbRes] = await Promise.all([
        token
          ? fetch("/api/v1/admin/projects", { headers: { Authorization: `Bearer ${token}` } })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (j?.success && Array.isArray(j.data) ? j.data : []))
              .catch(() => [])
          : Promise.resolve([]),
        supabase.from("projects").select("*").order("created_at", { ascending: false }),
      ]);

      const merged = new Map<string, any>();
      for (const p of [...(sbRes.data || []), ...serverRows]) {
        if (p?.id) merged.set(p.id, { ...(merged.get(p.id) || {}), ...p });
      }
      setProjects(Array.from(merged.values()));
    } catch (err: any) {
      clientLogger.error("admin_projects_load_failed", { error: err instanceof Error ? err.message : String(err) });
      setErrorMsg(err?.message || "Failed to load projects directory.");
      setProjects([]);
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const confirmDeleteProject = async () => {
    if (!pendingDelete) return;
    const proj = pendingDelete;
    setDeletingId(proj.id);
    const toastId = toast.loading(`Deleting "${proj.name}"...`);

    try {
      const { error } = await supabase.from("projects").delete().eq("id", proj.id);
      if (error) throw error;

      setProjects((prev) => prev.filter((p) => p.id !== proj.id));
      await createAuditLog({
        action: `Admin Deleted Project: ${proj.name}`,
        resourceType: "projects",
        resourceId: proj.id,
        userId: user?.id,
        payload: { deleted_project_name: proj.name, owner_id: proj.owner_id },
      });

      toast.success(`Project "${proj.name}" deleted.`, { id: toastId });
      setPendingDelete(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete project.", { id: toastId });
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        p.owner_id?.toLowerCase().includes(q) ||
        p.id?.toLowerCase().includes(q)
    );
  }, [projects, search]);

  const handleExportCsv = () => {
    if (filtered.length === 0) {
      toast.error("No matching projects to export.");
      return;
    }
    downloadCsvFile(
      `Vivexa_Projects_Directory_${Date.now()}.csv`,
      ["Project ID", "Name", "Owner ID", "Description", "Created At"],
      filtered.map((p) => [p.id, p.name || "", p.owner_id || "", p.description || "", p.created_at])
    );
    toast.success(`Exported ${filtered.length} projects to CSV.`);
  };

  const uniqueOwners = useMemo(
    () => new Set(projects.map((p) => p.owner_id).filter(Boolean)).size,
    [projects]
  );

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Projects Directory</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Audit and manage analytical projects across all workspaces.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={loadProjects}
            disabled={isLoading}
            variant="outline"
            size="sm"
            className="h-8 bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            onClick={handleExportCsv}
            size="sm"
            className="h-8 bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-medium text-xs whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-px rounded-xl border border-zinc-800/80 bg-zinc-800/80 overflow-hidden max-w-md">
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Total Projects</span>
          <span className="mt-1 block text-xl font-semibold tabular-nums text-zinc-50">
            {projects.length.toLocaleString()}
          </span>
        </div>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Distinct Owners</span>
          <span className="mt-1 block text-xl font-semibold tabular-nums text-zinc-50">
            {uniqueOwners.toLocaleString()}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-800/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <Button variant="ghost" size="sm" onClick={loadProjects} className="h-7 text-xs text-rose-200">
            Retry
          </Button>
        </div>
      )}

      {/* Search */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="Search by project name, description, or owner..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 bg-[#111114] border border-zinc-800 rounded-lg pl-9 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
          />
        </div>
        <span className="text-xs text-zinc-500 tabular-nums ml-auto">
          {filtered.length} of {projects.length} shown
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="text-[11px] font-medium text-zinc-500 bg-[#09090b]/60 border-b border-zinc-800/80">
              <tr>
                <th className="px-5 py-2.5">Project</th>
                <th className="px-5 py-2.5">Owner ID</th>
                <th className="px-5 py-2.5">Created</th>
                <th className="px-5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50 text-zinc-300">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={4} className="px-5 py-3">
                      <Skeleton className="h-7 w-full bg-zinc-800/40" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-zinc-500">
                    No projects match your search criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-900/60 transition-colors">
                    <td className="px-5 py-3 max-w-md">
                      <div className="font-medium text-zinc-100">{p.name}</div>
                      <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {p.description || "No description"}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-[11px] font-mono text-zinc-400 max-w-[180px] truncate">
                      {p.owner_id || "System"}
                    </td>
                    <td className="px-5 py-3 text-[11px] font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                      {p.created_at ? new Date(p.created_at).toLocaleString() : "—"}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button
                        disabled={deletingId === p.id}
                        onClick={() => setPendingDelete(p)}
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete project ${p.name}`}
                        className="h-7 w-7 p-0 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        {deletingId === p.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete Project"
        description={`This will permanently delete "${pendingDelete?.name || ""}". This action cannot be undone.`}
        confirmLabel="Delete Project"
        isProcessing={Boolean(deletingId)}
        onConfirm={confirmDeleteProject}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
