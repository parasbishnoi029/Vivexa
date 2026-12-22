import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Search,
  ArrowRight,
  Plus,
  Database,
  Upload,
  ChevronRight,
  Download,
} from "lucide-react";
import { InsightsOfTheDayCard } from "@/components/workspace/InsightsOfTheDayCard";
import { ProjectSummaryCard } from "@/components/workspace/ProjectSummaryCard";
import { ContextMenuTarget } from "@/components/workspace/DashboardContextMenu";
import { DashboardDisplayPreferences } from "./types";
import { Link } from "react-router-dom";

const QUICK_PROMPTS = [
  { label: "Forecast Q4 revenue", query: "Forecast Q4 revenue trends and highlight key variance drivers across datasets." },
  { label: "Data quality & drift audit", query: "Perform a comprehensive data quality, missingness, and null drift audit on all active tables." },
  { label: "Detect outlier anomalies", query: "Identify multi-dimensional statistical outliers and high Z-score anomalies in connected datasets." },
  { label: "Executive briefing deck", query: "Synthesize an executive presentation summarizing operational and financial KPIs." },
];

function formatCompact(num: number): string {
  if (!num || num === 0) return "0";
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return num.toLocaleString();
}

interface DashboardExecutiveViewProps {
  stats: any;
  recentProjects: any[];
  recentDatasets: any[];
  realAnomalies: any[];
  userName: string;
  chatQuery: string;
  latencyCheck: number;
  preferences: DashboardDisplayPreferences;
  onChatQueryChange: (q: string) => void;
  onGenerateInsight: (query?: string) => void;
  onNavigate: (path: string) => void;
  onOpenWizard: () => void;
  onContextMenu: (e: React.MouseEvent, target: ContextMenuTarget) => void;
  onExportDatasetsCsv: () => void;
}

const DashboardExecutiveViewComponent: React.FC<DashboardExecutiveViewProps> = ({
  stats,
  recentProjects,
  recentDatasets,
  realAnomalies,
  userName,
  chatQuery,
  preferences,
  onChatQueryChange,
  onGenerateInsight,
  onNavigate,
  onOpenWizard,
  onContextMenu,
  onExportDatasetsCsv,
}) => {
  const [projectSearch, setProjectSearch] = useState("");
  const [datasetSearch, setDatasetSearch] = useState("");

  const filteredProjects = recentProjects.filter(
    (p) =>
      !projectSearch ||
      (p.name && p.name.toLowerCase().includes(projectSearch.toLowerCase())) ||
      (p.industry && p.industry.toLowerCase().includes(projectSearch.toLowerCase()))
  );

  const filteredDatasets = recentDatasets.filter(
    (d) =>
      !datasetSearch ||
      (d.name && d.name.toLowerCase().includes(datasetSearch.toLowerCase())) ||
      (d.file_type && d.file_type.toLowerCase().includes(datasetSearch.toLowerCase()))
  );

  return (
    <div className="space-y-8">
      {/* 0. Single Primary Workflow: Monthly Finance Review with Every Number Traceable */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigate("/workspace/datasets")}
          className="text-left rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 p-4 transition-colors cursor-pointer group"
        >
          <div className="text-[11px] font-mono text-zinc-500 mb-1">STEP 1 · MONTHLY P&amp;L &amp; LEDGER</div>
          <div className="text-sm font-semibold text-zinc-100 flex items-center justify-between">
            <span>Upload P&amp;L or Connect Ledger</span>
            <ArrowRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-200 transition-colors" />
          </div>
          <p className="text-xs text-zinc-400 mt-1">CSV/Excel exports or read-only SQL sync with PII redaction.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("/workspace/ai")}
          className="text-left rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 p-4 transition-colors cursor-pointer group"
        >
          <div className="text-[11px] font-mono text-emerald-400/90 mb-1">STEP 2 · VERIFIED VARIANCE REVIEW</div>
          <div className="text-sm font-semibold text-zinc-100 flex items-center justify-between">
            <span>Run Traceable Finance Review</span>
            <ArrowRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-200 transition-colors" />
          </div>
          <p className="text-xs text-zinc-400 mt-1">Python-computed figures with formula lineage and drift quarantine.</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("/workspace/reports")}
          className="text-left rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 p-4 transition-colors cursor-pointer group"
        >
          <div className="text-[11px] font-mono text-zinc-500 mb-1">STEP 3 · BOARD PACK &amp; RECEIPT</div>
          <div className="text-sm font-semibold text-zinc-100 flex items-center justify-between">
            <span>Export Signed Finance Pack</span>
            <ArrowRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-200 transition-colors" />
          </div>
          <p className="text-xs text-zinc-400 mt-1">PDF/PPTX board memo stamped with a self-signed Ed25519 receipt.</p>
        </button>
      </div>

      {/* 1. Analytical Prompt Bar */}
      <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h2 className="text-sm font-semibold text-zinc-50">Ask Vivexa Analyst</h2>
          <span className="text-xs text-zinc-500">
            Step 1 Python calculation &rarr; Step 2 reconciled summary
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-2.5">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={chatQuery}
              onChange={(e) => onChatQueryChange(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onGenerateInsight()}
              placeholder="Ask a statistical question, forecast a metric, or check data quality..."
              className="w-full h-10 bg-[#09090b] border border-zinc-800 rounded-lg pl-9 pr-4 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
            />
          </div>
          <Button onClick={() => onGenerateInsight()} className="w-full sm:w-auto h-10 px-5 text-xs">
            <span>Analyze</span>
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        </div>

        {preferences.showQuickPrompts && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {QUICK_PROMPTS.map((prompt, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onGenerateInsight(prompt.query)}
                className="px-2.5 py-1 rounded-md bg-[#09090b] border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
              >
                {prompt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. Daily Briefing */}
      {preferences.showInsightsCard && (
        <InsightsOfTheDayCard
          stats={stats}
          recentDatasets={recentDatasets}
          recentProjects={recentProjects}
          anomalies={realAnomalies}
          userName={userName}
          onAskAnalyst={(query) => onGenerateInsight(query)}
          onNavigate={(path) => onNavigate(path)}
        />
      )}

      {/* 3. Active Projects */}
      {preferences.showRecentProjects && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h3 className="text-base font-semibold text-zinc-50">Projects</h3>
              <span className="text-xs font-mono text-zinc-500 tabular-nums">
                {recentProjects.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Filter projects..."
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  className="h-8 bg-[#111114] border border-zinc-800 rounded-lg pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 w-36 sm:w-44"
                />
              </div>

              <Button onClick={onOpenWizard} size="sm" className="h-8 px-3 text-xs">
                <Plus className="mr-1 h-3.5 w-3.5" /> New
              </Button>

              <Link
                to="/workspace/projects"
                className="text-xs font-medium text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-0.5 ml-1"
              >
                All <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {filteredProjects.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredProjects.slice(0, 6).map((project, idx) => {
                const projectAnomalies = realAnomalies.filter(
                  (a: any) =>
                    (a.source && a.source === project.name) ||
                    a.title.toLowerCase().includes((project.name || "").toLowerCase())
                );
                const hasAnomaly = projectAnomalies.length > 0 || (idx === 1 && realAnomalies.length > 0);
                const anomalyCount = hasAnomaly ? Math.max(1, projectAnomalies.length) : 0;
                const qualityScore =
                  typeof project.quality === "number"
                    ? project.quality
                    : typeof project.data_quality_score === "number"
                    ? project.data_quality_score
                    : stats.avgQuality;

                return (
                  <ProjectSummaryCard
                    key={project.id || idx}
                    project={{
                      id: project.id,
                      name: project.name || `Project ${idx + 1}`,
                      description:
                        project.description ||
                        `Analytical investigation for ${project.industry || "general analytics"}.`,
                      industry: project.industry,
                      status: project.status || "Active",
                      color: project.color || "indigo",
                      updated_at: project.updated_at || project.created_at || new Date().toISOString(),
                      data_quality_score: qualityScore,
                      anomaly_count: anomalyCount,
                    }}
                    onContextMenuRequest={onContextMenu}
                  />
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#111114]/60 p-8 text-center space-y-2.5">
              <p className="text-sm font-medium text-zinc-200">No projects yet</p>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Create a project to organize datasets, forecasts, and verified executive reports.
              </p>
              <div className="pt-1">
                <Button onClick={onOpenWizard} size="sm" className="h-8 px-4 text-xs">
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Create project
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Datasets Table */}
      {preferences.showRecentDatasets && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h3 className="text-base font-semibold text-zinc-50">Datasets</h3>
              <span className="text-xs font-mono text-zinc-500 tabular-nums">
                {recentDatasets.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Filter datasets..."
                  value={datasetSearch}
                  onChange={(e) => setDatasetSearch(e.target.value)}
                  className="h-8 bg-[#111114] border border-zinc-800 rounded-lg pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 w-36 sm:w-44"
                />
              </div>

              {recentDatasets.length > 0 && (
                <Button
                  onClick={onExportDatasetsCsv}
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  title="Export datasets inventory as CSV"
                >
                  <Download className="mr-1 h-3.5 w-3.5 text-zinc-400" /> CSV
                </Button>
              )}

              <Link
                to="/workspace/datasets"
                className="text-xs font-medium text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-0.5 ml-1"
              >
                All <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {filteredDatasets.length > 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-[#0d0d10] text-xs font-medium text-zinc-500">
                      <th className="py-3 px-4">Dataset</th>
                      <th className="py-3 px-4">Format</th>
                      <th className="py-3 px-4 text-right">Rows</th>
                      <th className="py-3 px-4 text-right">Columns</th>
                      <th className="py-3 px-4 text-right">Quality</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-sm">
                    {filteredDatasets.slice(0, 8).map((ds, i) => {
                      const rowCount = Number(ds.row_count || ds.rows || 0);
                      const colCount = Number(ds.column_count || ds.cols || 0);
                      const qualityScore =
                        typeof ds.quality === "number"
                          ? ds.quality
                          : typeof ds.data_quality_score === "number"
                          ? ds.data_quality_score
                          : 100;

                      return (
                        <tr
                          key={ds.id || i}
                          onContextMenu={(e) =>
                            onContextMenu(e, {
                              id: ds.id || `ds-${i}`,
                              type: "dataset",
                              title: ds.name || "Dataset",
                              description: `${formatCompact(rowCount)} rows, ${colCount} columns`,
                              path: "/workspace/datasets",
                              qualityScore,
                              hasAnomaly: qualityScore < 92,
                            })
                          }
                          className="hover:bg-zinc-900/50 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div className="font-medium text-zinc-100 truncate max-w-[240px]">
                              {ds.name || "Untitled Dataset"}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono text-zinc-400 uppercase">
                            {ds.file_type || "CSV"}
                          </td>
                          <td className="py-3 px-4 text-right text-xs font-mono text-zinc-300 tabular-nums">
                            {formatCompact(rowCount)}
                          </td>
                          <td className="py-3 px-4 text-right text-xs font-mono text-zinc-400 tabular-nums">
                            {colCount}
                          </td>
                          <td className="py-3 px-4 text-right text-xs font-mono tabular-nums">
                            <span className={qualityScore >= 90 ? "text-emerald-400" : "text-amber-400"}>
                              {qualityScore}%
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onNavigate("/workspace/datasets")}
                                className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                              >
                                Inspect
                              </button>
                              <span className="text-zinc-700">&middot;</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(
                                    `/workspace/ai/chat?q=Perform statistical analysis on dataset ${encodeURIComponent(
                                      ds.name || "Dataset"
                                    )}`
                                  )
                                }
                                className="text-xs font-medium text-zinc-200 hover:text-zinc-50 transition-colors cursor-pointer"
                              >
                                Analyze
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#111114]/60 p-8 text-center space-y-2.5">
              <Database className="h-5 w-5 text-zinc-500 mx-auto" />
              <h4 className="text-sm font-medium text-zinc-200">No datasets uploaded yet</h4>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Upload CSV, Excel, JSON, or Parquet files to run Python profiling and two-step analysis.
              </p>
              <div className="pt-1">
                <Button
                  onClick={() => onNavigate("/workspace/datasets")}
                  size="sm"
                  className="h-8 px-4 text-xs"
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" /> Upload dataset
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const DashboardExecutiveView = React.memo(DashboardExecutiveViewComponent);
