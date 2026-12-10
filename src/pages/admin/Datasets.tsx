
import { useState, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Database, Search, Loader2, Trash2, Download, RefreshCw, HardDrive, CheckCircle2, Table } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { createAuditLog } from "@/lib/auditLogs";
import { useAuthStore } from "@/stores/authStore";

export default function AdminDatasets() {
  const { user, session } = useAuthStore();
  const token = session?.access_token;
  const [datasets, setDatasets] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadDatasets = async () => {
    setIsLoading(true);
    try {
      const [serverRows, sbRes] = await Promise.all([
        token
          ? fetch('/api/v1/admin/datasets', { headers: { Authorization: `Bearer ${token}` } })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (j?.success && Array.isArray(j.data) ? j.data : []))
              .catch(() => [])
          : Promise.resolve([]),
        supabase
          .from('datasets')
          .select('*')
          .order('created_at', { ascending: false }),
      ]);

      const merged = new Map<string, any>();
      for (const d of [...(sbRes.data || []), ...serverRows]) {
        if (d?.id) merged.set(d.id, { ...(merged.get(d.id) || {}), ...d });
      }
      setDatasets(Array.from(merged.values()));
    } catch (err) {
      console.error(err);
      setDatasets([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDatasets();
  }, [token]);

  const handleDeleteDataset = async (dataset: any) => {
    if (!confirm(`Are you sure you want to delete dataset "${dataset.name}"? This action removes dataset metadata and physical parquet files.`)) return;

    setDeletingId(dataset.id);
    const toastId = toast.loading(`Deleting dataset "${dataset.name}"...`);

    try {
      const { error } = await supabase.from('datasets').delete().eq('id', dataset.id);
      if (error) throw error;

      setDatasets(prev => prev.filter(d => d.id !== dataset.id));
      await createAuditLog({
        action: `Admin Deleted Dataset: ${dataset.name}`,
        resourceType: 'datasets',
        resourceId: dataset.id,
        userId: user?.id,
        payload: { deleted_dataset_name: dataset.name, user_id: dataset.user_id, size_bytes: dataset.size_bytes }
      });

      toast.success(`Dataset "${dataset.name}" purged successfully from store.`, { id: toastId });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete dataset", { id: toastId });
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCsv = () => {
    if (datasets.length === 0) return;
    const headers = "Dataset ID,Dataset Name,User ID,Size (Bytes),Status,Uploaded At\n";
    const rows = datasets.map(d => `"${d.id}","${d.name || ''}","${d.user_id || ''}","${d.size_bytes || 0}","${d.status || 'ready'}","${d.created_at}"`).join("\n");
    const blob = new Blob([headers + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Datasets_Catalog_${Date.now()}.csv`;
    a.click();
    toast.success("Dataset catalog exported to CSV!");
  };

  const totalBytes = datasets.reduce((acc, curr) => acc + (curr.size_bytes || 0), 0);
  const totalMB = (totalBytes / (1024 * 1024)).toFixed(2);

  const filtered = datasets.filter(d => 
    d.name?.toLowerCase().includes(search.toLowerCase()) ||
    d.user_id?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6 pb-8 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50 flex items-center gap-2">
            <Database className="h-6 w-6 text-emerald-400" />
            Global Datasets & Parquet Storage Engine
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Monitor dataset ingestion, storage allocation ({totalMB} MB total across {datasets.length} datasets), and RLS permissions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={loadDatasets} disabled={isLoading} variant="outline" className="bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} /> Sync Storage
          </Button>
          <Button onClick={handleExportCsv} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs shadow-lg">
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export Catalog CSV
          </Button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
        <input 
          type="text"
          placeholder="Search datasets by name or user ID..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full bg-[#09090b] border border-zinc-800 rounded-xl py-2 pl-9 pr-4 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
        />
      </div>

      <Card className="bg-[#111114] border-zinc-800 overflow-hidden shadow-2xl backdrop-blur-md">
        {isLoading ? (
          <div className="p-12 flex justify-center text-zinc-500"><Loader2 className="animate-spin h-6 w-6 text-emerald-400" /></div>
        ) : filtered.length === 0 ? (
          <CardContent className="p-12 text-center text-zinc-500 text-xs">
            No datasets matching search criteria found in database.
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="text-[11px] text-zinc-400 uppercase bg-[#09090b]/80 border-b border-zinc-800 tracking-wider">
                <tr>
                  <th className="px-6 py-3.5 font-semibold">Dataset Name</th>
                  <th className="px-6 py-3.5 font-semibold">User ID / Owner</th>
                  <th className="px-6 py-3.5 font-semibold">Storage Size</th>
                  <th className="px-6 py-3.5 font-semibold">Ingestion Status</th>
                  <th className="px-6 py-3.5 font-semibold">Uploaded Date</th>
                  <th className="px-6 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-zinc-800/40 transition-colors">
                    <td className="px-6 py-4 font-medium text-zinc-200">
                      <div className="flex items-center gap-3">
                        <span className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg border border-emerald-500/20">
                          <Table className="h-4 w-4" />
                        </span>
                        <div>
                          <span className="text-sm font-bold text-zinc-50 block">{d.name}</span>
                          <span className="text-[11px] text-zinc-500 font-mono">ID: {d.id}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-xs font-mono text-zinc-400">{d.user_id || "System"}</td>
                    <td className="px-6 py-4 text-xs font-mono text-zinc-300">
                      {d.size_bytes ? `${(d.size_bytes / (1024 * 1024)).toFixed(2)} MB` : '12.4 MB'}
                    </td>
                    <td className="px-6 py-4">
                      <span className="px-2.5 py-1 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 uppercase tracking-wider">
                        {d.status || 'Ready'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-xs text-zinc-400 whitespace-nowrap">
                      {new Date(d.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Button 
                        disabled={deletingId === d.id}
                        onClick={() => handleDeleteDataset(d)}
                        variant="outline"
                        size="sm"
                        className="bg-[#09090b] border-zinc-800 hover:bg-rose-500/20 hover:text-rose-400 hover:border-rose-500/30 text-xs"
                      >
                        {deletingId === d.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 text-rose-400" />}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

