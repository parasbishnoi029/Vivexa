import React from "react";
import { ChevronRight } from "lucide-react";
import { ProjectSparkline } from "@/components/workspace/ProjectSparkline";
import { ContextMenuTarget } from "@/components/workspace/DashboardContextMenu";

interface DashboardKpiRowProps {
  stats: {
    datasets: number;
    totalRows: number;
    totalSizeBytes?: number;
    avgQuality: number;
    projects: number;
    reports: number;
    storage: number;
    members: number;
    pendingInvites: number;
  };
  showSparklines: boolean;
  density: "comfortable" | "compact";
  onNavigate: (path: string) => void;
  onContextMenu: (e: React.MouseEvent, target: ContextMenuTarget) => void;
}

function formatCompact(num: number): string {
  if (!num || num === 0) return "0";
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return num.toLocaleString();
}

const DashboardKpiRowComponent: React.FC<DashboardKpiRowProps> = ({
  stats,
  showSparklines,
  density,
  onNavigate,
  onContextMenu,
}) => {
  const isCompact = density === "compact";

  const cards = [
    {
      id: "kpi-records",
      label: "Indexed Records",
      value: formatCompact(stats.totalRows),
      sub: `${stats.datasets} ${stats.datasets === 1 ? "dataset" : "datasets"}`,
      meta:
        stats.storage > 0
          ? `${stats.storage} GB`
          : `${((stats.totalSizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB`,
      path: "/workspace/datasets",
      footer: "Datasets",
      sparkKey: "records-30d",
      sparkLabel: "30D Ingestion",
    },
    {
      id: "kpi-dqi",
      label: "Data Quality Index",
      value: `${stats.avgQuality}%`,
      sub: "Average schema hygiene",
      meta: stats.avgQuality >= 95 ? "Grade A+" : stats.avgQuality >= 90 ? "Grade A" : "Review",
      path: "/workspace/datasets",
      footer: "Validation",
      sparkKey: "dqi-30d",
      sparkLabel: "30D Quality",
    },
    {
      id: "kpi-reports",
      label: "Executive Briefings",
      value: `${stats.reports}`,
      sub: "Generated reports",
      meta: "PDF · PPTX",
      path: "/workspace/reports",
      footer: "Reports",
      sparkKey: "reports-30d",
      sparkLabel: "30D Reports",
    },
    {
      id: "kpi-projects",
      label: "Active Projects",
      value: `${stats.projects}`,
      sub: "In-flight initiatives",
      meta: "Workspace",
      path: "/workspace/projects",
      footer: "Projects",
      sparkKey: "projects-30d",
      sparkLabel: "30D Activity",
    },
    {
      id: "kpi-team",
      label: "Members",
      value: `${stats.members}`,
      sub: `${stats.pendingInvites} pending invites`,
      meta: "Access",
      path: "/workspace/settings",
      footer: "Settings",
      sparkKey: "team-30d",
      sparkLabel: "30D Activity",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
      {cards.map((card) => (
        <div
          key={card.id}
          onClick={() => onNavigate(card.path)}
          onContextMenu={(e) =>
            onContextMenu(e, {
              id: card.id,
              type: "kpi",
              title: card.label,
              description: `${card.value} · ${card.sub}`,
              path: card.path,
              kpiValue: card.value,
              qualityScore: stats.avgQuality,
            })
          }
          className={`bg-[#111114] hover:bg-[#151519] transition-colors cursor-pointer group flex flex-col justify-between ${
            isCompact ? "p-3.5" : "p-4 sm:p-5"
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400 font-medium truncate">{card.label}</span>
              <span className="text-[11px] font-mono text-zinc-500 shrink-0 tabular-nums">
                {card.meta}
              </span>
            </div>

            <div className="mt-2.5">
              <div className="text-2xl font-semibold text-zinc-50 font-mono tabular-nums tracking-tight">
                {card.value}
              </div>
              <div className="text-xs text-zinc-500 mt-0.5 truncate">{card.sub}</div>
            </div>

            {showSparklines && !isCompact && (
              <div className="mt-3 opacity-80">
                <ProjectSparkline
                  seedKey={card.sparkKey}
                  kpiLabel={card.sparkLabel}
                  color="indigo"
                  height={20}
                  showDaysLabel={false}
                />
              </div>
            )}
          </div>

          <div className="mt-3.5 pt-2.5 border-t border-zinc-800/70 flex items-center justify-between text-xs text-zinc-500 group-hover:text-zinc-300 transition-colors">
            <span>{card.footer}</span>
            <ChevronRight className="h-3.5 w-3.5 text-zinc-600 group-hover:text-zinc-300 transition-colors" />
          </div>
        </div>
      ))}
    </div>
  );
};

export const DashboardKpiRow = React.memo(DashboardKpiRowComponent);
