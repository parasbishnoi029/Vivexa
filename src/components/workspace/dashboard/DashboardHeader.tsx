import React from "react";
import { Button } from "@/components/ui/button";
import { Plus, Upload, SlidersHorizontal } from "lucide-react";
import { DashboardViewMode } from "./types";

interface DashboardHeaderProps {
  welcomeGreeting: string;
  userName: string;
  isLive: boolean;
  lastSyncedAt: Date | null;
  activeViewMode: DashboardViewMode;
  onViewModeChange: (mode: DashboardViewMode) => void;
  onOpenWizard: () => void;
  onNavigate: (path: string) => void;
  onRefresh: () => void;
  onExportCsv: () => void;
  onOpenShare: () => void;
  onOpenSettings: () => void;
}

const VIEW_MODES: Array<{ id: DashboardViewMode; label: string }> = [
  { id: "executive", label: "Overview" },
  { id: "analytics", label: "Telemetry" },
  { id: "operations", label: "Operations" },
  { id: "all", label: "All" },
];

const DashboardHeaderComponent: React.FC<DashboardHeaderProps> = ({
  welcomeGreeting,
  userName,
  lastSyncedAt,
  activeViewMode,
  onViewModeChange,
  onOpenWizard,
  onNavigate,
  onOpenSettings,
}) => {
  return (
    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-zinc-800/80">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-zinc-50 tracking-tight">
          {welcomeGreeting}, {userName}
        </h1>
        <p className="text-sm text-zinc-400">
          Workspace overview for datasets, forecasting models, and reconciled briefings.
          {lastSyncedAt && (
            <span className="text-zinc-500 font-mono text-xs ml-2 tabular-nums">
              &middot; Updated {lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {/* Segmented View Switcher */}
        <div className="inline-flex bg-[#111114] p-1 rounded-lg border border-zinc-800">
          {VIEW_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onViewModeChange(mode.id)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                activeViewMode === mode.id
                  ? "bg-zinc-800 text-zinc-50"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <Button
          onClick={onOpenSettings}
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs"
          title="Customize dashboard display"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 sm:mr-1.5 text-zinc-400" />
          <span className="hidden sm:inline">Display</span>
        </Button>

        <Button
          onClick={() => onNavigate("/workspace/datasets")}
          variant="outline"
          size="sm"
          className="h-8 px-3 text-xs"
        >
          <Upload className="h-3.5 w-3.5 mr-1.5 text-zinc-400" />
          <span>Upload data</span>
        </Button>

        <Button onClick={onOpenWizard} size="sm" className="h-8 px-3.5 text-xs">
          <Plus className="h-3.5 w-3.5 mr-1" />
          <span>New project</span>
        </Button>
      </div>
    </div>
  );
};

export const DashboardHeader = React.memo(DashboardHeaderComponent);
