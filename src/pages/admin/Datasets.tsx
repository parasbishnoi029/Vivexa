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

function formatBytes(bytes: number | null | undefined): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const val = n / Math.pow(1024, idx);
  return `${val < 10 && idx > 0 ? val.toFixed(2) : val.toFixed(1)} ${units[idx]}`;
}

export default function AdminDatasets() {
  const { user, session } = useAuthStore();
  const token = session?.access_token;
  const [datasets, setDatasets] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<any | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadDatasets = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [serverRows, sbRes] = await Promise.all([
        token
          ? fetch("/api/v1/admin/datasets", { headers: { Authorization: `Bearer ${token}` } })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (j?.success && Array.isArray(j.data) ? j.data : []))
              .catch(() => [])
          : Promise.resolve([]),
        supabase.from("datasets").select("*").order("created_at", { ascending: false }),
      ]);

      const merged = new Map<string, any>();
      for (const d of [...(sbRes.data || []), ...serverRows]) {
        if (d?.id) merged.set(d.id, { ...(merged.get(d.id) || {}), ...d });
      }
      setDatasets(Array.from(merged.values()));
    } catch (err: any) {
      clientLogger.error("admin_datasets_load_failed", { error: err instanceof Error ? err.message : String(err) });
      setErrorMsg(err?.message || "Failed to load dataset catalog.");
      setDatasets([]);
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  const confirmDeleteDataset = async () => {
    if (!pendingDelete) return;
    const dataset = pendingDelete;
    setDeletingId(dataset.id);
    const toastId = toast.loading(`Deleting "${dataset.name}"...`);

    try {
      const { error } = await supabase.from("datasets").delete().eq("id", dataset.id);
      if (error) throw error;

      setDatasets((prev) => prev.filter((d) => d.id !== dataset.id));
      await createAuditLog({
        action: `Admin Deleted Dataset: ${dataset.name}`,
        resourceType: "datasets",
        resourceId: dataset.id,
        userId: user?.id,
        payload: {
          deleted_dataset_name: dataset.name,
          user_id: dataset.user_id,
          size_bytes: dataset.size_bytes,
        },
      });

      toast.success(`Dataset "${dataset.name}" removed.`, { id: toastId });
      setPendingDelete(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete dataset.", { id: toastId });
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return datasets;
    return datasets.filter(
      (d) =>
        d.name?.toLowerCase().includes(q) ||
        d.user_id?.toLowerCase().includes(q) ||
        d.id?.toLowerCase().includes(q)
    );
  }, [datasets, search]);

  const handleExportCsv = () => {
    if (filtered.length === 0) {
      toast.error("No matching datasets to export.");
      return;
    }
    downloadCsvFile(
      `Vivexa_Datasets_Catalog_${Date.now()}.csv`,
      ["Dataset ID", "Name", "Owner ID", "Size (Bytes)", "Status", "Uploaded At"],
      filtered.map((d) => [d.id, d.name || "", d.user_id || "", Number(d.size_bytes) || 0, d.status || "ready", d.created_at])
    );
    toast.success(`Exported ${filtered.length} datasets to CSV.`);
  };

  const totalBytes = useMemo(
    () => datasets.reduce((acc, curr) => acc + (Number(curr.size_bytes) || 0), 0),
    [datasets]
  );

  const readyCount = useMemo(
    () => datasets.filter((d) => !d.status || String(d.status).toLowerCase() === "ready").length,
    [datasets]
  );

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Dataset Catalog</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Inspect persisted datasets, storage footprint, and ingestion status across workspaces.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={loadDatasets}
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
      <div className="grid grid-cols-3 gap-px rounded-xl border border-zinc-800/80 bg-zinc-800/80 overflow-hidden">
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Total Datasets</span>
          <span className="mt-1 block text-xl font-semibold tabular-nums text-zinc-50">
            {datasets.length.toLocaleString()}
          </span>
        </div>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Total Storage</span>
          <span className="mt-1 block text-xl font-semibold font-mono tabular-nums text-zinc-50">
            {formatBytes(totalBytes)}
          </span>
        </div>
        <div className="bg-[#111114] p-4">
          <span className="text-[11px] text-zinc-400 block">Ready</span>
          <span className="mt-1 block text-xl font-semibold tabular-nums text-emerald-400">
            {readyCount.toLocaleString()}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-800/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <Button variant="ghost" size="sm" onClick={loadDatasets} className="h-7 text-xs text-rose-200">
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
            placeholder="Search by dataset name, ID, or owner..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 bg-[#111114] border border-zinc-800 rounded-lg pl-9 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
          />
        </div>
        <span className="text-xs text-zinc-500 tabular-nums ml-auto">
          {filtered.length} of {datasets.length} shown
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="text-[11px] font-medium text-zinc-500 bg-[#09090b]/60 border-b border-zinc-800/80">
              <tr>
                <th className="px-5 py-2.5">Dataset</th>
                <th className="px-5 py-2.5">Owner ID</th>
                <th className="px-5 py-2.5 text-right">Size</th>
                <th className="px-5 py-2.5">Status</th>
                <th className="px-5 py-2.5">Uploaded</th>
                <th className="px-5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50 text-zinc-300">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-5 py-3">
                      <Skeleton className="h-7 w-full bg-zinc-800/40" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-zinc-500">
                    No datasets match your search criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const statusStr = String(d.status || "ready").toLowerCase();
                  const statusColor =
                    statusStr === "ready"
                      ? "text-emerald-400"
                      : statusStr === "error" || statusStr === "failed"
                      ? "text-rose-400"
                      : "text-amber-400";
                  return (
                    <tr key={d.id} className="hover:bg-zinc-900/60 transition-colors">
                      <td className="px-5 py-3">
                        <div className="font-medium text-zinc-100">{d.name}</div>
                        <div className="text-[11px] text-zinc-500 font-mono truncate max-w-[240px]">{d.id}</div>
                      </td>
                      <td className="px-5 py-3 text-[11px] font-mono text-zinc-400 max-w-[180px] truncate">
                        {d.user_id || "System"}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                        {d.size_bytes != null && Number(d.size_bytes) > 0 ? formatBytes(d.size_bytes) : "—"}
                      </td>
                      <td className={`px-5 py-3 font-medium capitalize whitespace-nowrap ${statusColor}`}>
                        {d.status || "ready"}
                      </td>
                      <td className="px-5 py-3 text-[11px] font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                        {d.created_at ? new Date(d.created_at).toLocaleString() : "—"}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button
                          disabled={deletingId === d.id}
                          onClick={() => setPendingDelete(d)}
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete dataset ${d.name}`}
                          className="h-7 w-7 p-0 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          {deletingId === d.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete Dataset"
        description={`This will permanently remove "${pendingDelete?.name || ""}" and its catalog metadata. This action cannot be undone.`}
        confirmLabel="Delete Dataset"
        isProcessing={Boolean(deletingId)}
        onConfirm={confirmDeleteDataset}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
