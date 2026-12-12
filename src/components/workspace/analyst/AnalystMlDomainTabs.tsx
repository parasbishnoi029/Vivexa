import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Cpu,
  TrendingUp,
  ShieldCheck,
  Scale,
  Layers,
  Sparkles,
  Activity,
  Target,
} from "lucide-react";

export function AnalystMlBenchmarksTab({
  summary,
  computedProfile,
}: {
  summary: any;
  computedProfile?: any;
}) {
  const rawSummaryBenchmarks = Array.isArray(summary?.ml_benchmark_recommendations)
    ? summary.ml_benchmark_recommendations
    : [];
  const profileBenchmarks = Array.isArray(computedProfile?.mlRecommendations)
    ? computedProfile.mlRecommendations.map((rec: any) => ({
        algorithm: rec.algorithm,
        suitability: `${rec.suitabilityScore}% Suitability`,
        ideal_for: rec.reasoning,
        target_metric: rec.expectedMetric,
      }))
    : [];

  const benchmarks =
    rawSummaryBenchmarks.length > 0
      ? rawSummaryBenchmarks.map((bm: any) => ({
          algorithm: bm.algorithm,
          suitability:
            bm.suitability ||
            (typeof bm.suitability_score === "number" ? `${bm.suitability_score}% Suitability` : bm.task_type || "Evaluated"),
          ideal_for: bm.ideal_for || bm.rationale || "Grounded in computed dataset schema and feature statistics.",
          target_metric: bm.target_metric || bm.expected_metric || "Validate via Cross-Validation",
        }))
      : profileBenchmarks;

  return (
    <div className="space-y-6">
      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
        <CardHeader>
          <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
            <Cpu className="h-5 w-5 text-zinc-200" /> Recommended Machine Learning Models &amp; Suitability Benchmarks
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Algorithms evaluated strictly from computed dataset dimensions, feature types, and empirical univariate signal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {benchmarks.length > 0 ? (
            <div className="grid sm:grid-cols-3 gap-4">
              {benchmarks.map((bm: any, idx: number) => (
                <div key={idx} className="p-4 rounded-2xl bg-[#09090b]/60 border border-zinc-800 space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-zinc-50 font-mono">{bm.algorithm}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700 shrink-0">
                        {bm.suitability}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">{bm.ideal_for}</p>
                  </div>
                  <div className="pt-2 border-t border-zinc-800 text-[11px] text-zinc-400 font-mono">
                    Validation Guidance: <span className="text-zinc-200 font-bold">{bm.target_metric}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-400 text-center py-4">
              No supervised or clustering candidate models detected for this schema. Ensure at least two numeric or low-cardinality target columns are present.
            </p>
          )}
        </CardContent>
      </Card>

      {summary?.feature_drivers && (
        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
          <CardHeader>
            <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-zinc-200" /> Key Feature Importance Drivers
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {summary.feature_drivers.map((fd: any, i: number) => (
              <div key={i} className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-zinc-50">{fd.feature}</span>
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
                  <p className="text-xs text-zinc-400 leading-relaxed">{fd.reasoning}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {summary?.data_quality_strategy && (
          <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
            <CardContent className="p-5 space-y-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Data Quality &amp; Preprocessing Strategy</h4>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{summary.data_quality_strategy}</p>
            </CardContent>
          </Card>
        )}

        {summary?.bias_and_fairness_assessment && (
          <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
            <CardContent className="p-5 space-y-2">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-zinc-200" />
                <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Bias &amp; Fairness Assessment</h4>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{summary.bias_and_fairness_assessment}</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

export function AnalystDomainTab({ enterpriseIntelligence }: { enterpriseIntelligence: any }) {
  return (
    <div className="space-y-6">
      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
        <CardHeader>
          <CardTitle className="text-base text-zinc-50 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-zinc-200" /> Domain-Aware Business Profile:{" "}
              <span className="text-zinc-200">{enterpriseIntelligence.detected_domain}</span>
            </span>
            <span className="text-xs px-2 py-1 rounded bg-zinc-800/80 text-zinc-200 border border-zinc-700 font-mono">
              {typeof enterpriseIntelligence.confidence_percentage === "number"
                ? `${enterpriseIntelligence.confidence_percentage}% Confidence`
                : "Schema-Derived Profile"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid md:grid-cols-3 gap-6">
          <div className="p-4 rounded-xl bg-[#09090b]/60 border border-zinc-800 space-y-2">
            <h5 className="text-xs font-bold uppercase text-zinc-400">Business Model</h5>
            <p className="text-sm font-semibold text-zinc-50">{enterpriseIntelligence.business_profile?.business_model}</p>
            <p className="text-xs text-zinc-400">Target: {enterpriseIntelligence.business_profile?.target_customers}</p>
          </div>
          <div className="p-4 rounded-xl bg-[#09090b]/60 border border-zinc-800 space-y-2">
            <h5 className="text-xs font-bold uppercase text-zinc-400">Primary Goal</h5>
            <p className="text-sm font-semibold text-zinc-200">{enterpriseIntelligence.business_profile?.primary_business_goal}</p>
          </div>
          <div className="p-4 rounded-xl bg-[#09090b]/60 border border-zinc-800 space-y-2">
            <h5 className="text-xs font-bold uppercase text-zinc-400">Key KPIs</h5>
            <div className="flex flex-wrap gap-1">
              {enterpriseIntelligence.business_profile?.key_kpis?.map((kpi: string, i: number) => (
                <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700">
                  {kpi}
                </span>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
        <CardHeader>
          <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-zinc-200" /> Executive Advisor C-Suite Briefings
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Tailored guidance for executive leadership roles based on dataset evidence.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {enterpriseIntelligence.executive_advisor &&
            Object.entries(enterpriseIntelligence.executive_advisor).map(([role, advice]: [string, any], idx) => (
              <div key={idx} className="p-4 rounded-2xl bg-[#09090b]/60 border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-zinc-800/80 text-zinc-200 border border-zinc-700 font-mono">
                    {role}
                  </span>
                  <Activity className="h-3.5 w-3.5 text-zinc-200" />
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">{advice}</p>
              </div>
            ))}
        </CardContent>
      </Card>

      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
        <CardHeader>
          <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
            <Target className="h-5 w-5 text-emerald-400" /> Domain Insights &amp; Decision Support
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {enterpriseIntelligence.business_insights?.map((ins: any, i: number) => (
            <div key={i} className="p-4 rounded-2xl bg-[#09090b]/60 border border-zinc-800 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-zinc-50">{ins.title}</h4>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Verified Insight
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <span className="text-zinc-400 font-semibold">Business Meaning:</span>
                  <p className="text-zinc-200">{ins.business_meaning}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-zinc-400 font-semibold">Impact &amp; Risk:</span>
                  <p className="text-zinc-200">
                    {ins.impact} ({ins.risk})
                  </p>
                </div>
              </div>
              <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs">
                <span className="text-zinc-200 font-medium">Action: {ins.recommended_action}</span>
                <span className="text-emerald-400 font-bold">Benefit: {ins.expected_benefit}</span>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
