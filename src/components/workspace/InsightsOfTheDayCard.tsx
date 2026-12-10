import React, { useState, useMemo, useCallback } from "react";
import {
  AlertTriangle,
  TrendingUp,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export interface AnomalyItem {
  title: string;
  desc: string;
  confidence: string;
  type: "opportunity" | "warning" | "info";
  time: string;
  source?: string;
}

interface InsightsOfTheDayCardProps {
  stats: {
    datasets: number;
    totalRows: number;
    avgQuality: number;
    projects: number;
    reports: number;
    storage: number;
  };
  recentDatasets: any[];
  recentProjects: any[];
  anomalies: AnomalyItem[];
  userName: string;
  onAskAnalyst?: (query?: string) => void;
  onNavigate?: (path: string) => void;
}

const InsightsOfTheDayCardComponent: React.FC<InsightsOfTheDayCardProps> = ({
  stats,
  recentProjects,
  anomalies,
  onAskAnalyst,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<"summary" | "anomalies" | "projects">("summary");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [acknowledgedItems, setAcknowledgedItems] = useState<Record<string, boolean>>({});

  const todayFormatted = useMemo(() => {
    return new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }, []);

  const handleRefreshDaily = useCallback(() => {
    setIsRefreshing(true);
    setTimeout(() => {
      setIsRefreshing(false);
      toast.success("Daily briefing refreshed.");
    }, 500);
  }, []);

  const toggleAcknowledge = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setAcknowledgedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const dailyBriefing = useMemo(() => {
    const totalRowsStr = stats.totalRows > 0 ? stats.totalRows.toLocaleString() : "0";
    const dqiScore = stats.avgQuality || 100;
    const warningCount = anomalies.filter((a) => a.type === "warning").length;
    const oppCount = anomalies.filter((a) => a.type === "opportunity").length;

    let headline = `Workspace data is stable across ${stats.datasets} connected datasets.`;
    if (warningCount > 0) {
      headline = `${warningCount} data quality alert${warningCount > 1 ? "s" : ""} flagged across active datasets.`;
    } else if (oppCount > 0) {
      headline = `${totalRowsStr} indexed records verified at ${dqiScore}% average data quality.`;
    }

    let takeaway =
      "Datasets conform to expected schemas and are ready for statistical modeling or forecasting.";
    if (warningCount > 0) {
      takeaway =
        "Review flagged missingness or dimensionality notices in the Datasets view before exporting final briefings.";
    } else if (stats.projects === 0) {
      takeaway =
        "Create a project or upload a CSV dataset to begin two-step Python and AI analysis.";
    }

    return { headline, takeaway };
  }, [stats, anomalies]);

  return (
    <div className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-800 bg-[#0d0d10]">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h2 className="text-sm font-semibold text-zinc-50">Daily Briefing</h2>
          <span className="text-xs text-zinc-500 font-mono">{todayFormatted}</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#09090b] p-0.5 border border-zinc-800 text-xs">
            {(
              [
                { id: "summary", label: "Summary" },
                { id: "anomalies", label: `Signals (${anomalies.length})` },
                { id: "projects", label: `Projects (${recentProjects.length})` },
              ] as Array<{ id: "summary" | "anomalies" | "projects"; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-zinc-800 text-zinc-50"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefreshDaily}
            disabled={isRefreshing}
            className="h-7 w-7 flex items-center justify-center rounded-md border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors cursor-pointer"
            title="Refresh daily briefing"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-5">
        {activeTab === "summary" && (
          <div className="space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <h3 className="text-base font-semibold text-zinc-50">{dailyBriefing.headline}</h3>
                <p className="text-sm text-zinc-400 leading-relaxed">{dailyBriefing.takeaway}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  onClick={() =>
                    onAskAnalyst?.(
                      "Provide a deep dive breakdown of today's anomalies, pipeline metrics, and project health."
                    )
                  }
                  className="h-8 px-3.5 text-xs"
                >
                  Open in Analyst
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onNavigate?.("/workspace/reports")}
                  className="h-8 px-3.5 text-xs"
                >
                  Export briefing
                </Button>
              </div>
            </div>

            {anomalies.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-zinc-800/80">
                {anomalies.slice(0, 3).map((item, idx) => {
                  const isAck = !!acknowledgedItems[`daily-anomaly-${idx}`];
                  return (
                    <div
                      key={idx}
                      className={`p-3.5 rounded-lg border border-zinc-800 bg-[#0d0d10] transition-opacity ${
                        isAck ? "opacity-50" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {item.type === "warning" ? (
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                          ) : item.type === "opportunity" ? (
                            <TrendingUp className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          )}
                          <span className="text-xs font-medium text-zinc-100 truncate">
                            {item.title}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                        {item.desc}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-500">
                        <span>{item.time}</span>
                        <button
                          type="button"
                          onClick={(e) => toggleAcknowledge(`daily-anomaly-${idx}`, e)}
                          className="hover:text-zinc-200 transition-colors cursor-pointer"
                        >
                          {isAck ? "Dismissed" : "Dismiss"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "anomalies" && (
          <div className="space-y-2.5">
            {anomalies.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 mx-auto mb-1.5" />
                No anomalies detected in the current workspace datasets.
              </div>
            ) : (
              anomalies.map((item, idx) => {
                const isAck = !!acknowledgedItems[`anomaly-tab-${idx}`];
                return (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-lg border border-zinc-800 bg-[#0d0d10] flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isAck ? "opacity-50" : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-zinc-100">{item.title}</span>
                        <span className="text-xs font-mono text-zinc-500">
                          &middot; {item.confidence}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        onClick={() =>
                          onAskAnalyst?.(`Explain anomaly: "${item.title}". Context: ${item.desc}`)
                        }
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                      >
                        Analyze
                      </Button>
                      <Button
                        onClick={(e) => toggleAcknowledge(`anomaly-tab-${idx}`, e)}
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                      >
                        {isAck ? "Undo" : "Dismiss"}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === "projects" && (
          <div>
            {recentProjects.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                No active projects yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {recentProjects.slice(0, 4).map((proj: any) => (
                  <div
                    key={proj.id}
                    onClick={() => onNavigate?.(`/workspace/projects/${proj.id}`)}
                    className="p-3.5 rounded-lg bg-[#0d0d10] border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-100 truncate">
                        {proj.name}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-200 shrink-0" />
                    </div>
                    <p className="text-xs text-zinc-400 mt-1 line-clamp-1">
                      {proj.description || proj.industry || "Analytics project"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const InsightsOfTheDayCard = React.memo(InsightsOfTheDayCardComponent);
export default InsightsOfTheDayCard;
