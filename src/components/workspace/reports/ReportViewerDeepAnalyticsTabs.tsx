import { motion } from "motion/react";
import {
  AlertTriangle,
  Award,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  ListChecks,
  Palette,
  PieChart,
  ShieldCheck,
  Sparkles,
  Target,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  ComposedChart,
  Line,
  Legend,
} from "recharts";
import { REPORT_VIEWER_PALETTES as PALETTES } from "./ReportViewerSections";

export interface ReportViewerDeepAnalyticsTabsProps {
  activeTab: "deep_insights" | "pros_cons" | "data_score" | "visuals";
  deepInsightsData: {
    findings: string[];
    pros: any[];
    cons: any[];
    summary_improvements: any;
    suggestions: string[];
  };
  pros: any[];
  cons: any[];
  dataScoreBreakdown: any;
  bootstrapCIData: Array<{ metric: string; lowerCI: number; mean: number; upperCI: number }>;
  featureImportanceData: Array<{ feature: string; importance: number }>;
  riskPieData: Array<{ name: string; value: number; color: string }>;
  activePaletteKey: keyof typeof PALETTES;
  onChangePalette: (key: keyof typeof PALETTES) => void;
}

export function ReportViewerDeepAnalyticsTabs({
  activeTab,
  deepInsightsData,
  pros,
  cons,
  dataScoreBreakdown,
  bootstrapCIData,
  featureImportanceData,
  riskPieData,
  activePaletteKey,
  onChangePalette,
}: ReportViewerDeepAnalyticsTabsProps) {
  const currentPalette = PALETTES[activePaletteKey];

  if (activeTab === "deep_insights") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
        <Card className="bg-gradient-to-r from-amber-950/40 via-violet-950/30 to-slate-900 border-amber-500/30 p-6 rounded-2xl relative overflow-hidden shadow-xl">
          <div className="absolute -right-10 -bottom-10 h-40 w-40 rounded-full bg-amber-500/10 blur-2xl pointer-events-none" />
          <div className="relative z-10 space-y-3">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-400 uppercase tracking-widest">
              <Sparkles className="h-4 w-4" /> Dynamic Visual &amp; Statistical Deep Insights Engine
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-zinc-50 tracking-tight leading-snug">
              Visualization-Driven Deep Insights &amp; Executive Action Plan
            </h3>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Findings, strengths, vulnerabilities, and tactical next steps synthesized strictly from the measured scores and verified statistical bounds of this dataset.
            </p>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-bold text-zinc-50 flex items-center gap-2">
              <BrainCircuit className="h-5 w-5 text-amber-400" /> Chart &amp; Trend Dynamic Findings
            </h4>
            <span className="text-xs font-mono text-amber-300">Derived from Measured Metrics</span>
          </div>
          <div className="grid gap-3">
            {deepInsightsData.findings.map((finding: string, idx: number) => (
              <div
                key={idx}
                className="p-4 rounded-xl bg-[#111114] border border-zinc-800/90 text-sm text-zinc-200 flex items-start gap-3"
              >
                <span className="h-6 w-6 rounded-lg bg-amber-500/20 text-amber-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  F{idx + 1}
                </span>
                <p className="leading-relaxed font-normal">{finding}</p>
              </div>
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-emerald-400 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" /> Chart-Derived Strategic Pros &amp; Strengths
              </h4>
              <span className="text-xs font-mono text-emerald-400">
                {deepInsightsData.pros.length} Identified
              </span>
            </div>
            <div className="space-y-3">
              {deepInsightsData.pros.map((pro: any, idx: number) => (
                <div key={idx} className="p-4 rounded-xl bg-[#111114] border border-emerald-500/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-zinc-50">{pro.title}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-bold uppercase">
                      {pro.impact}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">{pro.description}</p>
                  {pro.evidence && (
                    <div className="text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/60 flex items-center gap-1 font-mono">
                      <span className="text-emerald-400 font-semibold">Evidence:</span> {pro.evidence}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-amber-400 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-400" /> Chart-Derived Cons &amp; Risk Vulnerabilities
              </h4>
              <span className="text-xs font-mono text-amber-400">
                {deepInsightsData.cons.length} Risk Vectors
              </span>
            </div>
            <div className="space-y-3">
              {deepInsightsData.cons.map((con: any, idx: number) => (
                <div key={idx} className="p-4 rounded-xl bg-[#111114] border border-amber-500/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-zinc-50">{con.title}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-bold uppercase">
                      {con.severity} Severity
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    {con.risk_description || con.description}
                  </p>
                  {con.mitigation && (
                    <div className="text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/60 flex items-center gap-1 font-mono">
                      <span className="text-amber-400 font-semibold">Mitigation:</span> {con.mitigation}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
          <h4 className="text-base font-bold text-zinc-50 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-zinc-200" /> Executive Summary Improvements &amp; Directives
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-1.5">
              <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" /> Core Takeaway
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {deepInsightsData.summary_improvements.core_takeaway}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-1.5">
              <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> Risk &amp; Variance
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {deepInsightsData.summary_improvements.risk_mitigation_summary}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-1.5">
              <div className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5" /> Revenue &amp; ROI
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {deepInsightsData.summary_improvements.revenue_leverage_summary}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-1.5">
              <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5" /> Model Optimization
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {deepInsightsData.summary_improvements.model_optimization_advice ||
                  deepInsightsData.summary_improvements.governance_verdict}
              </p>
            </div>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
          <h4 className="text-base font-bold text-zinc-50 flex items-center gap-2">
            <Target className="h-5 w-5 text-zinc-200" /> Actionable Improvement Suggestions &amp; Next Steps
          </h4>
          <div className="grid gap-3">
            {deepInsightsData.suggestions.map((suggestion: string, idx: number) => (
              <div
                key={idx}
                className="p-4 rounded-xl bg-[#111114] border border-zinc-800 text-sm text-zinc-200 flex items-start gap-3"
              >
                <span className="h-6 w-6 rounded-lg bg-zinc-800/80 text-zinc-200 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  0{idx + 1}
                </span>
                <p className="leading-relaxed">{suggestion}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-bold text-zinc-50 flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-zinc-200" /> Trend Visualizer &amp; Confidence Bands
            </h4>
            <span className="text-xs text-zinc-400">Interactive Visual Grounding</span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-4 bg-[#111114] rounded-xl border border-zinc-800 space-y-2">
              <div className="text-xs font-bold text-zinc-300 flex items-center gap-2">
                <BrainCircuit className="h-4 w-4 text-zinc-200" /> 95% Bootstrap Resampling Confidence Intervals
              </div>
              <div className="h-52 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={bootstrapCIData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis dataKey="metric" stroke="#94a3b8" fontSize={10} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={10} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="lowerCI" fill="#8b5cf6" opacity={0.4} name="Lower 95% CI" />
                    <Bar dataKey="mean" fill="#10b981" name="Point Estimate Mean" />
                    <Bar dataKey="upperCI" fill="#6366f1" opacity={0.6} name="Upper 95% CI" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-4 bg-[#111114] rounded-xl border border-zinc-800 space-y-2">
              <div className="text-xs font-bold text-zinc-300 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" /> Quality Dimension Breakdown
              </div>
              <div className="h-52 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={featureImportanceData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis type="number" domain={[0, 100]} stroke="#94a3b8" fontSize={10} />
                    <YAxis dataKey="feature" type="category" stroke="#94a3b8" fontSize={9} width={110} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="importance" fill="#f59e0b" radius={[0, 4, 4, 0]} name="Score %" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </Card>
      </motion.div>
    );
  }

  if (activeTab === "pros_cons") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="bg-[#09090b]/60 border-emerald-500/30 p-6 rounded-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <h4 className="text-base font-bold text-emerald-400 flex items-center gap-2">
                <ThumbsUp className="h-5 w-5 text-emerald-400" /> Strategic Strengths &amp; Advantages (Pros)
              </h4>
              <span className="text-xs font-mono text-emerald-300">{pros.length} Verified Factors</span>
            </div>

            <div className="space-y-3">
              {pros.map((p: any, idx: number) => (
                <div key={idx} className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-zinc-50 flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" /> {p.title}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      {p.impact || "High"} Impact
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">{p.description}</p>
                  {p.evidence && (
                    <div className="text-[10px] font-mono text-zinc-400 pt-1 border-t border-zinc-800/60 flex items-center gap-1.5">
                      <Sparkles className="h-3 w-3 text-emerald-400" /> Evidence: {p.evidence}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card className="bg-[#09090b]/60 border-rose-500/30 p-6 rounded-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <h4 className="text-base font-bold text-rose-400 flex items-center gap-2">
                <ThumbsDown className="h-5 w-5 text-rose-400" /> Vulnerabilities &amp; Data Liabilities (Cons)
              </h4>
              <span className="text-xs font-mono text-rose-300">{cons.length} Action Items</span>
            </div>

            <div className="space-y-3">
              {cons.map((c: any, idx: number) => (
                <div key={idx} className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-zinc-50 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" /> {c.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        c.severity === "Critical"
                          ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                          : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {c.severity || "Moderate"} Risk
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">{c.risk_description}</p>
                  {c.mitigation && (
                    <div className="text-[10px] text-emerald-300 bg-emerald-950/30 border border-emerald-500/20 p-2 rounded-lg flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />{" "}
                      <span className="font-bold">Mitigation:</span> {c.mitigation}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </motion.div>
    );
  }

  if (activeTab === "data_score") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
        <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="h-24 w-24 rounded-2xl bg-[#111114] border border-zinc-700 flex flex-col items-center justify-center shrink-0">
              <span className="text-3xl font-black text-zinc-50 tabular-nums">
                {dataScoreBreakdown.overall_score}%
              </span>
              <span className="text-[10px] font-bold text-zinc-200 uppercase tracking-widest mt-0.5">
                DQI Score
              </span>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-zinc-50">Enterprise Data Quality Index</h3>
                <span className="text-xs font-mono font-bold text-emerald-400">
                  · {dataScoreBreakdown.governance_grade}
                </span>
              </div>
              <p className="text-xs text-zinc-400 max-w-xl">
                Synthesized from 4-pass statistical validation: Record Completeness, Format Consistency, Anomaly &amp; Variance Penalties, and Machine Learning Production Readiness.
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[10px] text-zinc-400 uppercase font-semibold block">Verification Status</span>
            <span className="text-sm font-bold text-emerald-400">Python-Verified Metrics</span>
          </div>
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-1">
            <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              Completeness Score
            </span>
            <div className="text-2xl font-extrabold text-emerald-400 tabular-nums">
              {dataScoreBreakdown.completeness_score}%
            </div>
            <p className="text-[10px] text-zinc-500">Measured cell population density</p>
          </Card>

          <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-1">
            <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              Consistency Score
            </span>
            <div className="text-2xl font-extrabold text-zinc-200 tabular-nums">
              {dataScoreBreakdown.consistency_score}%
            </div>
            <p className="text-[10px] text-zinc-500">Uniform type inference &amp; ranges</p>
          </Card>

          <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-1">
            <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              Health &amp; Anomaly Safety
            </span>
            <div className="text-2xl font-extrabold text-zinc-200 tabular-nums">
              {dataScoreBreakdown.health_score}%
            </div>
            <p className="text-[10px] text-zinc-500">Controlled Z-score outlier dispersion</p>
          </Card>

          <Card className="bg-[#09090b]/60 border-zinc-800 p-4 rounded-xl space-y-1">
            <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              ML Production Readiness
            </span>
            <div className="text-2xl font-extrabold text-amber-400 tabular-nums">
              {dataScoreBreakdown.ml_readiness}%
            </div>
            <p className="text-[10px] text-zinc-500">Signal-to-noise feature stability</p>
          </Card>
        </div>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-6 rounded-2xl space-y-4">
          <h4 className="text-base font-bold text-zinc-50 flex items-center gap-2">
            <ListChecks className="h-5 w-5 text-zinc-200" /> Precision Audit: Score Deductions &amp; Penalties
          </h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-zinc-300">
              <thead className="bg-[#111114] text-zinc-400 font-mono uppercase text-[10px] border-b border-zinc-800">
                <tr>
                  <th className="p-3">Audit Component</th>
                  <th className="p-3">Penalty Subtracted</th>
                  <th className="p-3">Mathematical Audit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {(dataScoreBreakdown.penalties || []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-4 text-zinc-500 text-center">
                      No score deductions recorded for this dataset.
                    </td>
                  </tr>
                ) : (
                  dataScoreBreakdown.penalties.map((pen: any, idx: number) => (
                    <tr key={idx} className="hover:bg-[#111114]">
                      <td className="p-3 font-bold text-zinc-50">{pen.component}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                            pen.points_deducted > 0
                              ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                              : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          }`}
                        >
                          {pen.points_deducted > 0 ? `-${pen.points_deducted} pts` : "0.0 pts (Optimal)"}
                        </span>
                      </td>
                      <td className="p-3 text-zinc-400">{pen.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <div className="flex items-center justify-between bg-[#09090b]/60 p-3 rounded-xl border border-zinc-800">
        <div className="flex items-center gap-2 text-xs font-bold text-zinc-300">
          <Palette className="h-4 w-4 text-zinc-200" /> Dynamic Chart Palette
        </div>
        <div className="flex items-center gap-2">
          {Object.entries(PALETTES).map(([pKey, pVal]) => (
            <button
              key={pKey}
              onClick={() => onChangePalette(pKey as keyof typeof PALETTES)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activePaletteKey === pKey
                  ? "bg-zinc-100 text-zinc-950 shadow-md"
                  : "bg-[#111114] text-zinc-400 hover:text-zinc-50 border border-zinc-800"
              }`}
            >
              {pVal.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="bg-[#09090b]/60 border-zinc-800 p-5 rounded-2xl space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-zinc-50 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-zinc-200" /> Quality Dimension Profile
            </h4>
            <span className="text-xs text-zinc-400 font-mono">Measured Score %</span>
          </div>
          <div className="h-64 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={featureImportanceData} layout="vertical" margin={{ top: 5, right: 20, left: 20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                <XAxis type="number" stroke="#94a3b8" fontSize={11} domain={[0, 100]} />
                <YAxis dataKey="feature" type="category" stroke="#94a3b8" fontSize={11} width={130} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    color: "#fff",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="importance" fill={currentPalette.primary} radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="bg-[#09090b]/60 border-zinc-800 p-5 rounded-2xl space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-zinc-50 flex items-center gap-2">
              <PieChart className="h-4 w-4 text-emerald-400" /> Data Quality &amp; Variance Risk Breakdown
            </h4>
            <span className="text-xs text-zinc-400 font-mono">Quality Index</span>
          </div>
          <div className="h-64 w-full flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <RechartsPieChart>
                <Pie
                  data={riskPieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={4}
                  dataKey="value"
                  label={({ name, value }) => `${name}: ${value}%`}
                >
                  {riskPieData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    color: "#fff",
                    fontSize: "12px",
                  }}
                />
              </RechartsPieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card className="bg-[#09090b]/60 border-zinc-800 p-5 rounded-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-zinc-50 flex items-center gap-2">
              <BrainCircuit className="h-4 w-4 text-zinc-200" /> 95% Non-Parametric Bootstrap Confidence Bounds
            </h4>
            <p className="text-xs text-zinc-400 mt-0.5">
              Showing lower 2.5% bound, measured point estimate, and upper 97.5% bound
            </p>
          </div>
          <span className="text-xs font-mono text-zinc-400">Resampling Bounds</span>
        </div>

        <div className="h-64 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={bootstrapCIData} margin={{ top: 10, right: 30, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
              <XAxis dataKey="metric" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 100]} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "12px",
                  color: "#fff",
                  fontSize: "12px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: "11px", color: "#cbd5e1" }} />
              <Bar dataKey="lowerCI" name="Lower 2.5% CI Bound" fill={currentPalette.secondary} opacity={0.6} radius={[4, 4, 0, 0]} />
              <Bar dataKey="mean" name="Mean Point Estimate" fill={currentPalette.primary} radius={[4, 4, 0, 0]} />
              <Line type="monotone" dataKey="upperCI" name="Upper 97.5% CI Bound" stroke={currentPalette.accent} strokeWidth={3} dot={{ r: 5 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </motion.div>
  );
}
