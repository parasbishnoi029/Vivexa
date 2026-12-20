import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { clientLogger } from "@/lib/clientLogger";

export function safeParseReportContent(content: any): Record<string, any> {
  if (!content) return {};
  if (typeof content === "object") return content;
  try {
    return JSON.parse(content);
  } catch {
    return { executive_summary: String(content) };
  }
}

export interface RealTrendPoint {
  ts: number;
  date: string;
  title: string;
  overall: number;
  completeness: number;
  consistency: number;
  mlReadiness: number;
}

export function useExecutiveReports(params: {
  userId?: string;
  accessToken?: string;
  urlDatasetId: string;
  selectedDatasetId: string;
  onAutoSelectDataset: (datasetId: string, title: string) => void;
}) {
  const { userId, accessToken, urlDatasetId, selectedDatasetId, onAutoSelectDataset } = params;

  const [reports, setReports] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem("executive_reports_history_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter(
            (r: any) => !["rep_enterprise_rev_1", "rep_customer_churn_2", "rep_credit_risk_3"].includes(r.id)
          );
        }
      }
    } catch (e) {
      clientLogger.warn("reports_load_local_failed", { error: String(e) });
    }
    return [];
  });

  const [datasets, setDatasets] = useState<any[]>([]);
  const [pinnedReportIds, setPinnedReportIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("pinned_reports_v1");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [compareReportIds, setCompareReportIds] = useState<string[]>([]);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);

  const updateReportsAndPersist = (newReports: any[] | ((prev: any[]) => any[])) => {
    setReports((prev) => {
      const resolved = typeof newReports === "function" ? newReports(prev) : newReports;
      try {
        localStorage.setItem("executive_reports_history_v1", JSON.stringify(resolved));
      } catch (err) {
        clientLogger.warn("reports_save_local_failed", { error: String(err) });
      }
      return resolved;
    });
  };

  async function refreshReportsFromServer() {
    if (!accessToken) return;
    try {
      const res = await fetch("/api/v1/reports", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      const serverReports = Array.isArray(json?.data?.reports) ? json.data.reports : [];
      if (serverReports.length > 0) {
        updateReportsAndPersist((prev) => [
          ...serverReports,
          ...prev.filter((p) => !serverReports.some((r: any) => r.id === p.id)),
        ]);
      }
    } catch {
      // non-fatal
    }
  }

  useEffect(() => {
    async function initData() {
      try {
        let mergedDatasets: any[] = [];
        try {
          const { data: dData } = await supabase.from("datasets").select("*").order("created_at", { ascending: false });
          if (Array.isArray(dData)) mergedDatasets = [...dData];
        } catch {
          // fall through to API
        }

        if (accessToken) {
          try {
            const dsRes = await fetch("/api/v1/datasets", {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (dsRes.ok) {
              const dsJson = await dsRes.json();
              const apiDs = Array.isArray(dsJson?.data)
                ? dsJson.data
                : Array.isArray(dsJson?.data?.datasets)
                  ? dsJson.data.datasets
                  : [];
              for (const item of apiDs) {
                if (!mergedDatasets.some((existing) => existing.id === item.id)) {
                  mergedDatasets.push(item);
                }
              }
            }
          } catch {
            // non-fatal
          }
        }

        setDatasets(mergedDatasets);
        await refreshReportsFromServer();

        if (userId) {
          try {
            const { data: rData } = await supabase
              .from("reports")
              .select("*")
              .eq("user_id", userId)
              .order("created_at", { ascending: false });
            if (rData && rData.length > 0) {
              updateReportsAndPersist((prev) => [
                ...rData,
                ...prev.filter((p) => !rData.some((r) => r.id === p.id)),
              ]);
            }
          } catch {
            // Pure-Postgres reports already hydrated above
          }
        }

        if (urlDatasetId && mergedDatasets.some((d) => d.id === urlDatasetId)) {
          const matched = mergedDatasets.find((d) => d.id === urlDatasetId);
          if (matched) {
            onAutoSelectDataset(urlDatasetId, `Senior Data Scientist Briefing: ${matched.name.replace(/\.[^/.]+$/, "")}`);
          }
        } else if (mergedDatasets.length > 0 && !selectedDatasetId) {
          onAutoSelectDataset(
            mergedDatasets[0].id,
            `Senior Data Scientist Briefing: ${mergedDatasets[0].name.replace(/\.[^/.]+$/, "")}`
          );
        }
      } catch (err) {
        clientLogger.error("reports_operation_failed", { error: String(err) });
      }
    }
    initData();
  }, [userId, accessToken, urlDatasetId]);

  const handleDeleteReport = async (reportId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    updateReportsAndPersist((prev) => prev.filter((r) => r.id !== reportId));
    setCompareReportIds((prev) => prev.filter((id) => id !== reportId));
    setPinnedReportIds((prev) => prev.filter((id) => id !== reportId));

    if (accessToken) {
      try {
        await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
      } catch {
        // non-fatal
      }
    }

    if (userId) {
      try {
        await supabase.from("reports").delete().eq("id", reportId).eq("user_id", userId);
      } catch (err) {
        clientLogger.warn("reports_delete_remote_failed", { error: String(err) });
      }
    }
    toast.success("Executive report removed from history.");
  };

  const togglePinReport = (id: string) => {
    setPinnedReportIds((prev) => {
      const updated = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem("pinned_reports_v1", JSON.stringify(updated));
      } catch (err) {
        clientLogger.error("reports_operation_failed", { error: String(err) });
      }
      toast.success(prev.includes(id) ? "Report unpinned from favorites." : "Report pinned to top of history!");
      return updated;
    });
  };

  const toggleCompareReport = (id: string) => {
    setCompareReportIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length === 1) {
        const next = [prev[0], id];
        setIsCompareModalOpen(true);
        toast.success("Opening side-by-side comparison modal!");
        return next;
      }
      if (prev.length >= 2) {
        const next = [prev[1], id];
        setIsCompareModalOpen(true);
        toast.success("Updated comparison version.");
        return next;
      }
      toast.info("Selected 1st report. Select a 2nd report to launch side-by-side comparison.");
      return [id];
    });
  };

  const realTrendData = useMemo<RealTrendPoint[]>(() => {
    return reports
      .map((r) => {
        const c = safeParseReportContent(r.content);
        const breakdown = c?.data_score_breakdown;
        const hygiene = c?.data_hygiene_audit;
        const overall = Number(breakdown?.overall_score ?? hygiene?.quality_score_post);
        if (!Number.isFinite(overall)) return null;
        const completeness = Number(breakdown?.completeness_score ?? overall);
        const consistency = Number(breakdown?.consistency_score ?? overall);
        const mlReadiness = Number(breakdown?.ml_readiness ?? overall);
        const createdAt = r.created_at ? new Date(r.created_at) : new Date();
        return {
          ts: createdAt.getTime(),
          date: createdAt.toLocaleDateString("en-US", { month: "short", day: "2-digit" }),
          title: r.title || "Audited Report",
          overall: Number(overall.toFixed(2)),
          completeness: Number((Number.isFinite(completeness) ? completeness : overall).toFixed(2)),
          consistency: Number((Number.isFinite(consistency) ? consistency : overall).toFixed(2)),
          mlReadiness: Number((Number.isFinite(mlReadiness) ? mlReadiness : overall).toFixed(2)),
        };
      })
      .filter((p): p is RealTrendPoint => p !== null)
      .sort((a, b) => a.ts - b.ts);
  }, [reports]);

  const realSummaryStats = useMemo(() => {
    if (realTrendData.length === 0) {
      return {
        count: 0,
        avgOverall: null as number | null,
        latestCompleteness: null as number | null,
        latestMlReadiness: null as number | null,
      };
    }
    const avgOverall = realTrendData.reduce((acc, p) => acc + p.overall, 0) / realTrendData.length;
    const latest = realTrendData[realTrendData.length - 1];
    return {
      count: realTrendData.length,
      avgOverall: Number(avgOverall.toFixed(1)),
      latestCompleteness: latest.completeness,
      latestMlReadiness: latest.mlReadiness,
    };
  }, [realTrendData]);

  return {
    reports,
    datasets,
    pinnedReportIds,
    compareReportIds,
    setCompareReportIds,
    isCompareModalOpen,
    setIsCompareModalOpen,
    updateReportsAndPersist,
    refreshReportsFromServer,
    handleDeleteReport,
    togglePinReport,
    toggleCompareReport,
    realTrendData,
    realSummaryStats,
  };
}
