import { useState, useEffect, useCallback, useMemo } from "react";
import { Search, Download, RefreshCw, AlertCircle, X, ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchAuditLogs, AuditLogItem } from "@/lib/auditLogs";
import { downloadCsvFile } from "@/lib/adminCsv";
import { clientLogger } from "@/lib/clientLogger";
import { toast } from "sonner";

export default function AdminAuditLogs() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [resourceFilter, setResourceFilter] = useState("all");
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAuditLogs(200);
      setLogs(data || []);
    } catch (err: any) {
      clientLogger.error("admin_audit_logs_load_failed", { error: err instanceof Error ? err.message : String(err) });
      setErrorMsg(err?.message || "Failed to load audit logs.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!selectedLog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedLog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedLog]);

  const resourceTypes = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) {
      if (l.resource_type) set.add(l.resource_type);
    }
    return Array.from(set).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      const matchesSearch =
        !q ||
        log.action?.toLowerCase().includes(q) ||
        log.user_email?.toLowerCase().includes(q) ||
        log.user_id?.toLowerCase().includes(q) ||
        log.resource_id?.toLowerCase().includes(q) ||
        log.ip_address?.toLowerCase().includes(q);
      const matchesResource = resourceFilter === "all" || log.resource_type === resourceFilter;
      return matchesSearch && matchesResource;
    });
  }, [logs, search, resourceFilter]);

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) {
      toast.error("No matching audit logs to export.");
      return;
    }
    downloadCsvFile(
      `Vivexa_Audit_Logs_${Date.now()}.csv`,
      ["ID", "Timestamp", "Action", "Resource Type", "Resource ID", "Actor", "IP Address"],
      filteredLogs.map((l) => [
        l.id,
        l.created_at,
        l.action,
        l.resource_type || "system",
        l.resource_id || "",
        l.user_email || l.user_id || "System",
        l.ip_address || "N/A",
      ])
    );
    toast.success(`Exported ${filteredLogs.length} audit log records.`);
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Audit Logs</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Immutable security trail and administrative action history. Select any row to inspect payload details.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={loadLogs}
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

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-800/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <Button variant="ghost" size="sm" onClick={loadLogs} className="h-7 text-xs text-rose-200">
            Retry
          </Button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="Search action, actor email, resource ID, or IP..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-9 pr-3 bg-[#111114] border border-zinc-800 rounded-lg text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
          />
        </div>

        <select
          value={resourceFilter}
          onChange={(e) => setResourceFilter(e.target.value)}
          className="h-9 bg-[#111114] border border-zinc-800 text-xs text-zinc-200 rounded-lg px-3 focus:outline-none focus:border-zinc-700"
        >
          <option value="all">All resource types</option>
          {resourceTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>

        <span className="text-xs text-zinc-500 tabular-nums sm:ml-auto">
          {filteredLogs.length.toLocaleString()} of {logs.length.toLocaleString()} events
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="text-[11px] font-medium text-zinc-500 bg-[#09090b]/60 border-b border-zinc-800/80">
              <tr>
                <th className="px-5 py-2.5">Timestamp</th>
                <th className="px-5 py-2.5">Actor</th>
                <th className="px-5 py-2.5">Action</th>
                <th className="px-5 py-2.5">Resource</th>
                <th className="px-5 py-2.5 text-right">IP Address</th>
                <th className="px-3 py-2.5 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50 text-zinc-300">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-5 py-3">
                      <Skeleton className="h-6 w-full bg-zinc-800/40" />
                    </td>
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-zinc-500">
                    No matching audit log records found.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => setSelectedLog(log)}
                    className="hover:bg-zinc-900/60 transition-colors cursor-pointer h-10"
                  >
                    <td className="px-5 py-2.5 text-zinc-400 font-mono tabular-nums text-[11px] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-2.5 font-medium text-zinc-100 max-w-[200px] truncate">
                      {log.user_email || log.user_id || "System"}
                    </td>
                    <td className="px-5 py-2.5 text-zinc-200 max-w-xs truncate">{log.action}</td>
                    <td className="px-5 py-2.5 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {log.resource_type || "system"}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-zinc-500 text-[11px] whitespace-nowrap">
                      {log.ip_address || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-zinc-600">
                      <ChevronRight className="h-3.5 w-3.5" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Event Payload Inspector Drawer */}
      <AnimatePresence>
        {selectedLog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={() => setSelectedLog(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Audit event details"
          >
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 260 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg h-full bg-[#111114] border-l border-zinc-800 flex flex-col shadow-2xl"
            >
              <div className="flex items-start justify-between px-5 py-4 border-b border-zinc-800">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-zinc-50 truncate">{selectedLog.action}</h2>
                  <p className="text-[11px] font-mono tabular-nums text-zinc-500 mt-0.5">
                    {new Date(selectedLog.created_at).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  aria-label="Close inspector"
                  className="p-1 rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                <dl className="divide-y divide-zinc-800/60 border border-zinc-800/80 rounded-lg overflow-hidden bg-[#09090b]">
                  {[
                    ["Event ID", selectedLog.id],
                    ["Actor", selectedLog.user_email || selectedLog.user_id || "System"],
                    ["Resource Type", selectedLog.resource_type || "system"],
                    ["Resource ID", selectedLog.resource_id || "—"],
                    ["IP Address", selectedLog.ip_address || "—"],
                  ].map(([label, val]) => (
                    <div key={label} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                      <dt className="text-zinc-500 shrink-0">{label}</dt>
                      <dd className="font-mono text-[11px] text-zinc-200 truncate">{val}</dd>
                    </div>
                  ))}
                </dl>

                <div className="space-y-2">
                  <div className="text-[11px] font-medium text-zinc-400">Event Payload</div>
                  <pre className="p-3.5 rounded-lg bg-[#09090b] border border-zinc-800/80 text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
                    {JSON.stringify((selectedLog as any).payload ?? (selectedLog as any).metadata ?? {}, null, 2)}
                  </pre>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
