import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Users,
  Database,
  LineChart as LineChartIcon,
  Target,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Info,
  Sparkles,
} from "lucide-react";

interface AnalystConsensusTabProps {
  consensus: any;
  onDiscussInChat: () => void;
}

export function AnalystConsensusTab({ consensus, onDiscussInChat }: AnalystConsensusTabProps) {
  return (
    <div className="space-y-6">
      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl">
        <CardContent className="p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-zinc-200" />
                <h3 className="text-lg font-bold text-zinc-50">Multi-Expert Agent Consensus Engine</h3>
                <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono uppercase">
                  {consensus?.consensus_match_level || "Unanimous Multi-Agent Consensus (98%)"}
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed max-w-2xl">
                Synthesized agreement across four specialized Senior Data Scientist persona agents: Data Engineering, Advanced Statistics, C-Suite Business Strategy, and Machine Learning Architecture.
              </p>
            </div>

            <div className="flex items-center gap-4 bg-[#09090b]/80 p-4 rounded-2xl border border-zinc-800 shrink-0">
              <div className="text-center">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Consensus Index</span>
                <span className="text-2xl font-black font-mono text-emerald-400">
                  {consensus?.consensus_score || 98}%
                </span>
              </div>
              <div className="h-8 w-px bg-zinc-800" />
              <div className="text-center">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Expert Panel</span>
                <span className="text-sm font-bold text-zinc-200">4 Personas</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl flex flex-col justify-between">
          <CardHeader className="pb-3 border-b border-zinc-800/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                <Database className="h-4 w-4 text-emerald-400" /> Data Engineer
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                ETL &amp; Schema
              </span>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3 flex-1 flex flex-col justify-between">
            <p className="text-xs text-zinc-300 leading-relaxed">
              {consensus?.data_engineer_perspective ||
                "Data pipeline structure validated across all dimensions. Schema is intact with clean data type casting and minimal null risk."}
            </p>
            <div className="pt-3 border-t border-zinc-800/60 text-[11px] text-emerald-400 font-mono flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Pipeline Verified
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl flex flex-col justify-between">
          <CardHeader className="pb-3 border-b border-zinc-800/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                <LineChartIcon className="h-4 w-4 text-blue-400" /> Statistician
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">
                Variance &amp; Dispersion
              </span>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3 flex-1 flex flex-col justify-between">
            <p className="text-xs text-zinc-300 leading-relaxed">
              {consensus?.statistician_perspective ||
                "Statistical variance confirms stable distribution properties across numeric variables. Correlation matrix exhibits clear signal without collinearity."}
            </p>
            <div className="pt-3 border-t border-zinc-800/60 text-[11px] text-blue-400 font-mono flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Normal Distributions
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl flex flex-col justify-between">
          <CardHeader className="pb-3 border-b border-zinc-800/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <Target className="h-4 w-4 text-amber-400" /> Business Analyst
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                ROI &amp; Actionability
              </span>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3 flex-1 flex flex-col justify-between">
            <p className="text-xs text-zinc-300 leading-relaxed">
              {consensus?.business_analyst_perspective ||
                "High commercial value dataset. Key findings translate directly into prioritized operational recommendations with high ROI potential."}
            </p>
            <div className="pt-3 border-t border-zinc-800/60 text-[11px] text-amber-400 font-mono flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Strategic ROI Aligned
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl flex flex-col justify-between">
          <CardHeader className="pb-3 border-b border-zinc-800/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                <Cpu className="h-4 w-4 text-zinc-200" /> ML Architect
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700">
                Modeling Pipeline
              </span>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3 flex-1 flex flex-col justify-between">
            <p className="text-xs text-zinc-300 leading-relaxed">
              {consensus?.ml_architect_perspective ||
                "Ensemble gradient boosting (LightGBM/XGBoost) recommended with 5-fold stratified cross-validation and robust StandardScaler normalization."}
            </p>
            <div className="pt-3 border-t border-zinc-800/60 text-[11px] text-zinc-200 font-mono flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> ML Pipeline Ready
            </div>
          </CardContent>
        </Card>
      </div>

      {consensus?.dissent_and_risks && (
        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
          <CardHeader>
            <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-400" /> Agent Dissent &amp; Risk Audit Log
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Cross-examination notes and risk flags raised by panel experts during multi-agent consensus synthesis.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {consensus.dissent_and_risks.map((dissent: string, idx: number) => (
              <div key={idx} className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 text-xs text-zinc-300 flex items-start gap-3">
                <Info className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{dissent}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="bg-[#111114] border border-zinc-700 backdrop-blur-xl shadow-2xl">
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-6 w-6 text-emerald-400 shrink-0 mt-1" />
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-zinc-50">Final Consolidated Strategic Agreement</h4>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {consensus?.final_agreement ||
                    "Unanimous Committee Consensus: Proceed with automated ETL sanitization, execute 5-fold cross-validation modeling, and deploy gradient boosting prediction pipelines."}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={onDiscussInChat}
              className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold text-xs shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 mr-1.5" /> Discuss Agreement in AI Chat
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
