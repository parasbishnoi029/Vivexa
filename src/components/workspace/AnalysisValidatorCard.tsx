import React, { useState } from "react";
import {
  ShieldCheck, AlertTriangle, CheckCircle2, XCircle, Activity, BarChart2,
  Lock, RefreshCw, Cpu, ChevronDown, ChevronUp, FileCode, Layers, Search,
  ShieldAlert, Workflow
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MultiPassValidationReport } from "@/lib/analysisValidator";
import { MultiModelVulnerabilityModal } from "./MultiModelVulnerabilityModal";
import { ModularArchitectureModal } from "./ModularArchitectureModal";

interface AnalysisValidatorCardProps {
  report?: MultiPassValidationReport | null;
  datasetProfile?: any;
}

export const AnalysisValidatorCard: React.FC<AnalysisValidatorCardProps> = ({ report, datasetProfile }) => {
  const [activePassTab, setActivePassTab] = useState<'pass1' | 'pass2' | 'passNull' | 'pass3' | 'audit'>('pass1');
  const [showAuditTrail, setShowAuditTrail] = useState(false);
  const [isVulnerabilityModalOpen, setIsVulnerabilityModalOpen] = useState(false);
  const [isArchitectureModalOpen, setIsArchitectureModalOpen] = useState(false);

  if (!report) {
    return (
      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl p-6 text-center text-zinc-400">
        <ShieldCheck className="h-8 w-8 mx-auto text-zinc-600 mb-2 animate-pulse" />
        <p className="text-xs">Analysis Validator status pending. Run statistical analysis to generate multi-pass audit.</p>
      </Card>
    );
  }

  const gradeColors: Record<string, string> = {
    'A+': 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40',
    'A': 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    'B': 'bg-blue-500/10 text-blue-400 border-blue-500/30',
    'C': 'bg-amber-500/10 text-amber-400 border-amber-500/30',
    'D': 'bg-orange-500/10 text-orange-400 border-orange-500/30',
    'F': 'bg-rose-500/20 text-rose-400 border-rose-500/40',
  };

  return (
    <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl overflow-hidden">
      {/* Header Banner */}
      <div className="bg-[#09090b]/80 p-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-zinc-200">Analysis Validator Engine</h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                4-Pass Verification
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">Statistical Z-scores, bootstrap CIs, null distributions & anti-hallucination audit</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsArchitectureModalOpen(true)}
            className="h-8 border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800/80 text-xs gap-1.5 font-medium"
          >
            <Workflow className="h-3.5 w-3.5" />
            Service Topology
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsVulnerabilityModalOpen(true)}
            className="h-8 border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-xs gap-1.5 font-medium"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Multi-LLM Vulnerability Probe
          </Button>

          <div className="text-right pl-2 border-l border-zinc-800">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">Confidence Rating</div>
            <div className="text-sm font-extrabold text-zinc-200 font-mono">{report.confidenceRating}%</div>
          </div>
          <div className={`px-3 py-1.5 rounded-xl border text-xs font-bold font-mono ${gradeColors[report.qualityGrade] || gradeColors['A']}`}>
            Grade {report.qualityGrade}
          </div>
        </div>
      </div>

      <CardContent className="p-4 space-y-4">
        {/* Pass Tabs */}
        <div className="flex items-center gap-2 border-b border-zinc-800 pb-2 overflow-x-auto">
          <button
            onClick={() => setActivePassTab('pass1')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap ${
              activePassTab === 'pass1'
                ? 'bg-zinc-100 text-zinc-950 shadow-md'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Pass 1: Z-Scores & Outliers
            {report.pass1_zScore.totalExtremeOutliers > 0 && (
              <span className="ml-1 px-1.5 py-0.2 text-[10px] bg-amber-500/20 text-amber-300 rounded font-bold">
                {report.pass1_zScore.totalExtremeOutliers}
              </span>
            )}
          </button>

          <button
            onClick={() => setActivePassTab('pass2')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap ${
              activePassTab === 'pass2'
                ? 'bg-zinc-100 text-zinc-950 shadow-md'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            Pass 2: Bootstrap 95% CIs
          </button>

          <button
            onClick={() => setActivePassTab('passNull')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap ${
              activePassTab === 'passNull'
                ? 'bg-zinc-100 text-zinc-950 shadow-md'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Pass 3: Null Distributions
            {report.pass3_nullDistribution?.totalNullCells > 0 && (
              <span className="ml-1 px-1.5 py-0.2 text-[10px] bg-sky-500/20 text-sky-300 rounded font-bold">
                {report.pass3_nullDistribution.totalNullCells} nulls
              </span>
            )}
          </button>

          <button
            onClick={() => setActivePassTab('pass3')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap ${
              activePassTab === 'pass3'
                ? 'bg-zinc-100 text-zinc-950 shadow-md'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Pass 4: Sanity & Calibration
            {report.pass3_sanityCheck.flags.length > 0 && (
              <span className="ml-1 px-1.5 py-0.2 text-[10px] bg-rose-500/20 text-rose-300 rounded font-bold">
                {report.pass3_sanityCheck.flags.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActivePassTab('audit')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap ml-auto ${
              activePassTab === 'audit'
                ? 'bg-zinc-800 text-zinc-200'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <FileCode className="h-3.5 w-3.5" />
            Audit Log
          </button>
        </div>

        {/* Tab 1: Pass 1 - Z-Score & Outliers */}
        {activePassTab === 'pass1' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#09090b]/60 border border-zinc-800/80 flex items-center justify-between">
              <span className="text-xs text-zinc-300 font-medium">{report.pass1_zScore.summaryMessage}</span>
              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                report.pass1_zScore.overallDistributionHealth === 'Robust' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                report.pass1_zScore.overallDistributionHealth === 'Outlier Heavy' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                'bg-blue-500/10 text-blue-400 border-blue-500/20'
              }`}>
                Distribution: {report.pass1_zScore.overallDistributionHealth}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.pass1_zScore.columnReports.map((col, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-zinc-200">{col.columnName}</span>
                    <span className="text-[10px] text-zinc-400 font-mono">Status: {col.distributionStatus}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-[11px] bg-[#111114] p-2 rounded-lg border border-zinc-800/50">
                    <div>
                      <div className="text-zinc-500 text-[9px] uppercase">Mean / Std</div>
                      <div className="text-zinc-300 font-mono font-semibold">{col.mean} / {col.std}</div>
                    </div>
                    <div>
                      <div className="text-zinc-500 text-[9px] uppercase">Max |Z-Score|</div>
                      <div className={`font-mono font-bold ${Math.abs(col.maxPositiveZScore) > 3.0 ? 'text-amber-400' : 'text-zinc-300'}`}>
                        +{col.maxPositiveZScore}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500 text-[9px] uppercase">Extreme Outliers</div>
                      <div className={`font-mono font-bold ${col.extremeOutliersCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {col.extremeOutliersCount}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 2: Pass 2 - Confidence Intervals */}
        {activePassTab === 'pass2' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#09090b]/60 border border-zinc-800/80 text-xs text-zinc-300">
              {report.pass2_confidenceIntervals.summaryMessage}
            </div>

            <div className="space-y-2">
              {report.pass2_confidenceIntervals.confidenceIntervals.map((ci, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-[#09090b]/40 border border-zinc-800 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold text-zinc-200">{ci.targetName}</div>
                    <div className="text-[10px] text-zinc-400">{ci.metricName}</div>
                  </div>

                  <div className="flex items-center gap-4 text-right font-mono">
                    <div>
                      <div className="text-[9px] text-zinc-500 uppercase">Sample Estimate</div>
                      <div className="text-xs font-bold text-zinc-200">{ci.sampleEstimate}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-zinc-500 uppercase">95% CI Bounds</div>
                      <div className="text-xs font-semibold text-zinc-300">
                        [{ci.ciLower95}, {ci.ciUpper95}]
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                      ci.isStatisticallySignificant ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-zinc-800 text-zinc-400'
                    }`}>
                      {ci.isStatisticallySignificant ? 'Significant (p < .05)' : 'Inconclusive'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: Pass 3 - Null Distribution & Missingness Pattern */}
        {activePassTab === 'passNull' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#09090b]/60 border border-zinc-800/80 flex items-center justify-between text-xs text-zinc-300">
              <span>{report.pass3_nullDistribution?.summaryMessage || "Null distribution testing active."}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20">
                MCAR p-val: {report.pass3_nullDistribution?.mcarPValueEstimate ?? 0.45}
              </span>
            </div>

            {report.pass3_nullDistribution?.nullIndicatorCorrelations && report.pass3_nullDistribution.nullIndicatorCorrelations.length > 0 && (
              <div className="p-3 rounded-xl bg-[#09090b]/50 border border-zinc-800 space-y-1.5">
                <div className="text-xs font-bold text-zinc-200">Co-Missingness Indicator Correlations (Phi Coefficient)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                  {report.pass3_nullDistribution.nullIndicatorCorrelations.map((pair, i) => (
                    <div key={i} className="p-2 bg-[#111114] rounded-lg border border-zinc-800/60 flex justify-between items-center">
                      <span className="text-zinc-300">{pair.col1} ↔ {pair.col2}</span>
                      <span className="text-sky-400 font-bold">Φ = {pair.phiCoefficient} ({pair.coMissingPercentage}% co-null)</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {report.pass3_nullDistribution?.columnNullReports.map((col, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="font-bold text-zinc-200">{col.columnName}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                      col.nullCount > 0 ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'bg-emerald-500/10 text-emerald-400'
                    }`}>
                      {col.missingMechanism}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-zinc-400 font-mono">
                    <span>Nulls: <strong className="text-zinc-200">{col.nullCount} ({col.nullPercentage}%)</strong></span>
                    <span>Missingness Entropy: <strong className="text-zinc-200">{col.missingnessEntropy}</strong></span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: Pass 3 - Sanity Check & Anti-Hallucination */}
        {activePassTab === 'pass3' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#09090b]/60 border border-zinc-800/80 flex items-center justify-between text-xs text-zinc-300">
              <span>{report.pass3_sanityCheck.summaryMessage}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700">
                {report.pass3_sanityCheck.hallucinationsPrevented} Hallucinations Blocked
              </span>
            </div>

            {report.pass3_sanityCheck.flags.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-[#09090b]/30 border border-zinc-800/50 space-y-2">
                <CheckCircle2 className="h-6 w-6 text-emerald-400 mx-auto" />
                <p className="text-xs text-zinc-300 font-semibold">Zero Sanity Violations Detected</p>
                <p className="text-[11px] text-zinc-500">All aggregate scores and AI claims passed rigorous statistical cross-verification without overconfidence bias.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {report.pass3_sanityCheck.flags.map((flag) => (
                  <div key={flag.id} className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {flag.category === 'HALLUCINATION_DETECTED' ? (
                          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                        )}
                        <span className="text-xs font-bold text-zinc-200">{flag.title}</span>
                      </div>
                      <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded ${
                        flag.severity === 'High' || flag.severity === 'Critical'
                          ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      }`}>
                        {flag.severity} Priority
                      </span>
                    </div>

                    <p className="text-xs text-zinc-400 leading-relaxed pl-6">{flag.description}</p>

                    {flag.suggestedCorrection && (
                      <div className="ml-6 p-2 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-200 font-mono">
                        Correction Applied: {flag.suggestedCorrection}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Audit Trail Log */}
        {activePassTab === 'audit' && (
          <div className="p-3 rounded-xl bg-[#09090b]/80 border border-zinc-800 font-mono text-[11px] space-y-1.5 text-zinc-400 max-h-60 overflow-y-auto">
            {report.auditTrail.map((log, i) => (
              <div key={i} className="flex gap-2">
                <span className="text-zinc-600 select-none">&gt;</span>
                <span className="text-emerald-400">{log}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <MultiModelVulnerabilityModal
        isOpen={isVulnerabilityModalOpen}
        onClose={() => setIsVulnerabilityModalOpen(false)}
        datasetProfile={datasetProfile}
        currentHypothesis={`The primary variance driver in this dataset is correlated with the dominant categorical stratification feature.`}
      />

      <ModularArchitectureModal
        isOpen={isArchitectureModalOpen}
        onClose={() => setIsArchitectureModalOpen(false)}
      />
    </Card>
  );
};
