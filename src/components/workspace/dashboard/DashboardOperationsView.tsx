import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  TerminalSquare, Presentation, Network, Layers, 
  Cable, Activity, Terminal, Shield, CheckCircle 
} from "lucide-react";
import { checkQuotaStatus } from "@/lib/telemetry";

interface DashboardOperationsViewProps {
  stats: any;
  diagnosticsLogs: Array<{ time: string; msg: string; type: "info" | "success" | "warn" | "error" }>;
  isDiagnosing: boolean;
  onRunDiagnostics: () => void;
  onNavigate: (path: string) => void;
}

const DashboardOperationsViewComponent: React.FC<DashboardOperationsViewProps> = ({
  stats,
  diagnosticsLogs,
  isDiagnosing,
  onRunDiagnostics,
  onNavigate
}) => {
  const quota = checkQuotaStatus();

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-zinc-200">Workspace tools</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "Python Notebooks", desc: `${stats.notebooks || 0} notebooks`, route: "/workspace/notebooks", icon: TerminalSquare },
            { label: "Executive Reports", desc: `${stats.reports || 0} reports`, route: "/workspace/reports", icon: Presentation },
            { label: "AI Analyst", desc: "Statistical audit", route: "/workspace/ai", icon: Network },
            { label: "BI Dashboards", desc: "Custom charts", route: "/workspace/dashboards", icon: Layers },
            { label: "Forecasting", desc: "Time-series", route: "/workspace/forecasting", icon: Cable },
            { label: "Predictions & ML", desc: "Python models", route: "/workspace/predictions", icon: Activity },
          ].map((shortcut, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onNavigate(shortcut.route)}
              className="rounded-xl border border-zinc-800/90 bg-[#111114] hover:border-zinc-700 hover:bg-zinc-900/80 transition-colors cursor-pointer p-4 text-left space-y-3"
            >
              <shortcut.icon className="h-4 w-4 text-zinc-400" />
              <div>
                <div className="text-xs font-medium text-zinc-100">{shortcut.label}</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">{shortcut.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8 p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-zinc-500" />
              <span className="text-sm font-medium text-zinc-100">Workspace diagnostics</span>
            </div>
            <Button
              onClick={onRunDiagnostics}
              disabled={isDiagnosing}
              variant="outline"
              size="sm"
            >
              {isDiagnosing ? "Checking..." : "Run check"}
            </Button>
          </div>

          <div className="bg-[#09090b] border border-zinc-800/80 rounded-lg p-3.5 h-48 overflow-y-auto font-mono text-xs space-y-1.5">
            {diagnosticsLogs.map((log, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <span className="text-zinc-600 shrink-0 tabular-nums">[{log.time}]</span>
                <span className={log.type === 'success' ? 'text-emerald-400' : log.type === 'error' ? 'text-red-400' : 'text-zinc-300'}>
                  {log.msg}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-4 p-5 flex flex-col justify-between space-y-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <Shield className="h-3.5 w-3.5" /> Usage & limits
            </div>
            <h4 className="text-base font-semibold text-zinc-100">Monthly AI operations</h4>
            <p className="text-xs text-zinc-400 leading-relaxed">Monitor workspace compute and synthesis quota.</p>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs font-mono tabular-nums">
              <span className="text-zinc-500">Utilization</span>
              <span className="text-zinc-200">{Math.round(quota.percentage)}%</span>
            </div>
            <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
              <div
                style={{ width: `${Math.min(100, Math.max(2, quota.percentage))}%` }}
                className="h-full bg-zinc-200 rounded-full"
              />
            </div>
          </div>

          <Button
            onClick={() => onNavigate('/workspace/settings')}
            className="w-full"
          >
            Workspace settings
          </Button>
        </Card>
      </div>
    </div>
  );
};

export const DashboardOperationsView = React.memo(DashboardOperationsViewComponent);
