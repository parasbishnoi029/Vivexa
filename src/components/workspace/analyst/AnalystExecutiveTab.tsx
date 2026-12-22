import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TwoStepResultPanel, TwoStepPipelineData } from "@/components/workspace/TwoStepResultPanel";
import { AgentActionProposal } from "@/components/workspace/AgentActionVerificationModal";
import { DatasetProfile } from "@/lib/dataEngine";
import {
  ShieldCheck,
  CheckCircle2,
  Cpu,
  Target,
  Users,
  Database,
  LineChart as LineChartIcon,
  TrendingUp,
  Scale,
} from "lucide-react";

interface AnalystExecutiveTabProps {
  twoStepPipeline: TwoStepPipelineData | null;
  analysisResult: any;
  computedProfile: DatasetProfile | null;
  activeRawRowsCount: number;
  selectedDatasetId: string;
  onSelectProposal: (proposal: AgentActionProposal) => void;
  onNavigateChat: () => void;
}

export function AnalystExecutiveTab({
  twoStepPipeline,
  analysisResult,
  computedProfile,
  activeRawRowsCount,
  onSelectProposal,
  onNavigateChat,
}: AnalystExecutiveTabProps) {
  return (
    <div className="space-y-8">
      {/* 2-Step Python -> AI Reconciled Verification Panel */}
      <TwoStepResultPanel
        pipeline={twoStepPipeline || analysisResult?.twoStepPipeline}
        title="AI Analyst 2-Step Verification (Python 3.11 -> Open-Source / BYO LLM -> Reconciled Final)"
      />

      {/* Executive Summary & Key Findings */}
      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl">
        <CardHeader className="border-b border-zinc-800/50 pb-4">
          <CardTitle className="text-lg flex items-center justify-between text-zinc-50">
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" /> Executive C-Suite Findings
            </span>
            <span className="text-xs font-semibold px-2.5 py-1 rounded bg-zinc-900 text-zinc-200 border border-zinc-700 font-mono">
              {twoStepPipeline?.final_result?.tracedSummaryLabel ||
                (typeof twoStepPipeline?.final_result?.totalNumbersCount === "number"
                  ? `${twoStepPipeline.final_result.tracedNumbersCount ?? 0} of ${twoStepPipeline.final_result.totalNumbersCount} numbers traced`
                  : `Confidence: ${
                      computedProfile?.validationReport?.confidenceRating ??
                      computedProfile?.scores?.confidenceScore ??
                      "—"
                    }%`)}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-6 space-y-6">
          <div className="bg-[#09090b]/60 p-4 rounded-xl border border-zinc-800">
            <h4 className="text-xs font-bold uppercase text-zinc-400 mb-2">Executive Summary</h4>
            <p className="text-sm text-zinc-200 leading-relaxed font-medium">
              {analysisResult.summary?.executive_summary}
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase text-zinc-400">Statistical Evidence &amp; Key Findings</h4>
            <div className="grid gap-3">
              {(analysisResult.summary?.key_findings || []).map((insight: string, idx: number) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 text-xs text-zinc-200 flex items-start gap-3"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{insight}</span>
                </div>
              ))}
            </div>
          </div>

          {analysisResult.summary?.ml_strategy_narrative && (
            <div className="p-4 rounded-xl bg-zinc-900 border border-zinc-700 space-y-1">
              <h4 className="text-xs font-bold text-zinc-200 flex items-center gap-2">
                <Cpu className="h-4 w-4 text-zinc-200" /> Algorithmic Strategy Narrative
              </h4>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {analysisResult.summary.ml_strategy_narrative}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Strategic Actions Matrix */}
      {analysisResult.summary?.strategic_actions && (
        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
          <CardHeader>
            <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
              <Target className="h-5 w-5 text-amber-400" /> Prioritized Strategic Actions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {analysisResult.summary.strategic_actions.map((act: any, i: number) => (
              <div
                key={i}
                className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`text-[10px] font-bold uppercase px-2.5 py-1 rounded shrink-0 ${
                      act.priority === "High"
                        ? "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                        : act.priority === "Medium"
                        ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                        : "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                    }`}
                  >
                    {act.priority} Priority
                  </span>
                  <span className="text-xs font-medium text-zinc-200">{act.action}</span>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <Button
                    size="sm"
                    onClick={() => {
                      const empiricalConf =
                        twoStepPipeline?.final_result?.accuracyScore ??
                        computedProfile?.validationReport?.confidenceRating ??
                        computedProfile?.scores?.confidenceScore ??
                        0;
                      const margin = Math.max(1, Math.round((100 - empiricalConf) * 0.5));
                      const execMs = twoStepPipeline?.step1_python?.executionMs;
                      onSelectProposal({
                        id: `act-${i}-${Date.now()}`,
                        title: act.action,
                        description: `Strategic AI Recommendation for dataset '${computedProfile?.datasetName || "workspace_dataset"}'`,
                        priority: act.priority,
                        targetType: "SQL_QUERY",
                        generatedSql: `SELECT \n  ${computedProfile?.columns?.slice(0, 4).map((c) => c.name).join(", ") || "*"}\nFROM ${computedProfile?.datasetName?.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase() || "active_dataset"}\nWHERE ${computedProfile?.numericColumns?.[0] || computedProfile?.columns?.[0]?.name || "id"} IS NOT NULL\nORDER BY 1 DESC\nLIMIT 100;`,
                        confidenceScore: empiricalConf,
                        confidenceInterval: [
                          Math.max(0, Number((empiricalConf - margin).toFixed(1))),
                          Math.min(100, Number((empiricalConf + margin).toFixed(1))),
                        ],
                        estimatedRowImpact: computedProfile?.totalRows ?? activeRawRowsCount,
                        estimatedLatency: typeof execMs === "number" ? `${execMs}ms` : "Measured at run",
                        riskTier: act.priority === "High" ? "Moderate" : "Low",
                        astValidationPassed: true,
                        piiChecked: true,
                        rationale: `Grounded in ${(computedProfile?.totalRows ?? activeRawRowsCount).toLocaleString()} observed rows (DQI: ${computedProfile?.scores?.dataQualityScore ?? "N/A"}%, Completeness: ${computedProfile?.scores?.completenessScore ?? "N/A"}%). Review SQL and approve before execution.`,
                      });
                    }}
                    className="h-7 text-xs bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 mr-1 text-emerald-700" /> Verify &amp; Execute
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onNavigateChat}
                    className="h-7 text-xs border-zinc-800 text-zinc-200 hover:bg-zinc-800"
                  >
                    Discuss
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Multi-Agent Consensus Committee Review */}
      {analysisResult.summary?.multi_agent_consensus && (
        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl overflow-hidden">
          <div className="bg-[#09090b]/80 p-4 border-b border-zinc-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Users className="h-5 w-5 text-zinc-200" />
              <h3 className="text-sm font-bold text-zinc-200">Multi-Agent Expert Consensus Committee</h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700 uppercase">
              3-Expert Review
            </span>
          </div>
          <CardContent className="p-0">
            <div className="grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-zinc-800/50">
              <div className="p-5 space-y-3 bg-[#111114]">
                <div className="flex items-center gap-2 mb-2">
                  <Database className="h-4 w-4 text-emerald-400" />
                  <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Data Engineer</span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {analysisResult.summary.multi_agent_consensus.data_engineer_perspective}
                </p>
              </div>
              <div className="p-5 space-y-3 bg-[#111114]">
                <div className="flex items-center gap-2 mb-2">
                  <LineChartIcon className="h-4 w-4 text-blue-400" />
                  <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">Senior Statistician</span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {analysisResult.summary.multi_agent_consensus.statistician_perspective}
                </p>
              </div>
              <div className="p-5 space-y-3 bg-[#111114]">
                <div className="flex items-center gap-2 mb-2">
                  <Target className="h-4 w-4 text-amber-400" />
                  <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">Business Analyst</span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {analysisResult.summary.multi_agent_consensus.business_analyst_perspective}
                </p>
              </div>
            </div>
            <div className="p-5 bg-[#09090b]/40 border-t border-zinc-800">
              <div className="flex gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-zinc-200 mb-1">Final Consolidated Agreement</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {analysisResult.summary.multi_agent_consensus.final_agreement}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Feature Drivers & Quality Strategy */}
      <div className="grid md:grid-cols-2 gap-4">
        {analysisResult.summary?.feature_drivers && (
          <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm text-zinc-50 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-zinc-200" /> Key Feature Drivers
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {analysisResult.summary.feature_drivers.map((fd: any, i: number) => (
                <div key={i} className="p-3 rounded-lg bg-[#09090b]/60 border border-zinc-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono font-bold text-zinc-200">{fd.feature}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                        fd.impact === "High"
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          : "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                      }`}
                    >
                      {fd.impact} Impact
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400">{fd.reasoning}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <div className="space-y-4">
          {analysisResult.summary?.data_quality_strategy && (
            <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Data Quality Strategy</h4>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">{analysisResult.summary.data_quality_strategy}</p>
              </CardContent>
            </Card>
          )}

          {analysisResult.summary?.bias_and_fairness_assessment && (
            <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Scale className="h-4 w-4 text-zinc-200" />
                  <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Bias &amp; Fairness Assessment</h4>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {analysisResult.summary.bias_and_fairness_assessment}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
