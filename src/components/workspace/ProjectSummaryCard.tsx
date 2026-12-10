import React, { useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MoreVertical, Pin, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { ContextMenuTarget } from "./DashboardContextMenu";

export interface ProjectSummaryCardProps {
  project: {
    id: string;
    name: string;
    description?: string;
    industry?: string;
    color?: string;
    status?: string;
    is_favorite?: boolean;
    updated_at?: string;
    created_at?: string;
    data_quality_score?: number;
    anomaly_count?: number;
    anomaly_issues?: string[];
    primary_kpi_name?: string;
    primary_kpi_value?: string | number;
    kpi_trend_data?: number[];
  };
  onContextMenuRequest?: (e: React.MouseEvent, target: ContextMenuTarget) => void;
  onAskAI?: (project: any) => void;
}

const ProjectSummaryCardComponent: React.FC<ProjectSummaryCardProps> = ({
  project,
  onContextMenuRequest,
  onAskAI,
}) => {
  const navigate = useNavigate();
  const { pinnedItems = [], togglePinItem } = useWorkspaceStore();

  const isPinned = pinnedItems.some((p) => p.id === project.id);
  const qualityScore =
    project.data_quality_score !== undefined ? project.data_quality_score : 94;
  const anomalyCount = project.anomaly_count !== undefined ? project.anomaly_count : 0;

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (onContextMenuRequest) {
        onContextMenuRequest(e, {
          id: project.id,
          type: "project",
          title: project.name,
          description: project.description,
          path: `/workspace/projects/${project.id}`,
          qualityScore,
          hasAnomaly: anomalyCount > 0 || qualityScore < 90,
        });
      }
    },
    [project, onContextMenuRequest, qualityScore, anomalyCount]
  );

  const handleTogglePin = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      togglePinItem({
        id: project.id,
        title: project.name,
        type: "project",
        path: `/workspace/projects/${project.id}`,
        pinnedAt: new Date().toISOString(),
      });
    },
    [project.id, project.name, togglePinItem]
  );

  return (
    <div
      onContextMenu={handleContextMenu}
      className="h-full rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 transition-colors p-5 flex flex-col justify-between gap-4"
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="text-xs text-zinc-500 truncate">
            {project.industry || "Analytics"} &middot; {project.status || "Active"}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleTogglePin}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                isPinned
                  ? "text-zinc-100 bg-zinc-800"
                  : "text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900"
              }`}
              title={isPinned ? "Unpin from sidebar" : "Pin to sidebar"}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleContextMenu}
              className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 transition-colors cursor-pointer"
              title="Project actions"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <Link to={`/workspace/projects/${project.id}`} className="block group">
          <h4 className="text-sm font-semibold text-zinc-100 group-hover:text-zinc-50 transition-colors line-clamp-1">
            {project.name}
          </h4>
        </Link>

        <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
          {project.description || "Analytical workspace for datasets, models, and verified reports."}
        </p>
      </div>

      <div className="pt-3 border-t border-zinc-800/70 flex items-center justify-between gap-2">
        <span className="text-xs font-mono text-zinc-500 tabular-nums">
          DQI {qualityScore}%
          {anomalyCount > 0 ? ` · ${anomalyCount} notice` : ""}
        </span>

        <div className="flex items-center gap-1.5">
          <Button
            onClick={() => {
              if (onAskAI) {
                onAskAI(project);
              } else {
                navigate(
                  `/workspace/ai/chat?q=Perform diagnostic audit for project "${encodeURIComponent(
                    project.name
                  )}"`
                );
              }
            }}
            size="sm"
            variant="ghost"
            className="h-7 px-2.5 text-xs"
          >
            Analyze
          </Button>
          <Button
            onClick={() => navigate(`/workspace/projects/${project.id}`)}
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
          >
            <span>Open</span>
            <ArrowUpRight className="ml-1 h-3 w-3" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export const ProjectSummaryCard = React.memo(ProjectSummaryCardComponent);
