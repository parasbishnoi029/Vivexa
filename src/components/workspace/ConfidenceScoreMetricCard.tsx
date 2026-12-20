import React from "react";
import { ShieldCheck, AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { MultiPassValidationReport } from "@/lib/analysisValidator";

interface ConfidenceScoreMetricCardProps {
  label: string;
  score: number;
  maxScore?: number;
  confidenceRating?: number;
  subtitle?: string;
  gradient?: string;
  textColor?: string;
  validationReport?: MultiPassValidationReport | null;
  metricKey?: string;
  explanation?: string;
}

function getScoreTheme(score: number): { gradient: string; textColor: string; barClass: string } {
  if (score >= 85) {
    return {
      gradient: "from-emerald-400 to-teal-400",
      textColor: "text-emerald-400",
      barClass: "bg-gradient-to-r from-emerald-400 to-teal-400",
    };
  }
  if (score >= 70) {
    return {
      gradient: "from-sky-400 to-cyan-400",
      textColor: "text-sky-400",
      barClass: "bg-gradient-to-r from-sky-400 to-cyan-400",
    };
  }
  if (score >= 50) {
    return {
      gradient: "from-amber-400 to-orange-400",
      textColor: "text-amber-400",
      barClass: "bg-gradient-to-r from-amber-400 to-orange-400",
    };
  }
  return {
    gradient: "from-rose-400 to-red-500",
    textColor: "text-rose-400",
    barClass: "bg-gradient-to-r from-rose-400 to-red-500",
  };
}

export const ConfidenceScoreMetricCard: React.FC<ConfidenceScoreMetricCardProps> = ({
  label,
  score,
  maxScore = 100,
  confidenceRating,
  subtitle,
  gradient,
  textColor,
  validationReport,
  metricKey,
  explanation
}) => {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(maxScore, score)) : 0;
  const pct = maxScore > 0 ? Math.min(100, Math.max(0, (safeScore / maxScore) * 100)) : 0;
  const theme = getScoreTheme(pct);

  // Only honor caller gradient if it defines real gradient stops; prevents invisible dark text (e.g. bg-zinc-900)
  const hasValidGradient = Boolean(gradient && gradient.includes("from-") && gradient.includes("to-"));
  const resolvedGradient = hasValidGradient ? gradient! : theme.gradient;
  const resolvedTextColor = hasValidGradient && textColor ? textColor : theme.textColor;
  const resolvedBarClass = `bg-gradient-to-r ${resolvedGradient}`;

  // Compute metric-specific confidence rating
  const confRating = Math.max(
    0,
    Math.min(100, Math.round(confidenceRating ?? validationReport?.confidenceRating ?? 0))
  );

  // Find relevant flags from validation report
  const relevantFlags = validationReport?.pass3_sanityCheck?.flags?.filter((f) => {
    if (!metricKey) return f.severity === "High" || f.severity === "Critical";
    return (
      f.id.toLowerCase().includes(metricKey.toLowerCase()) ||
      f.title.toLowerCase().includes(metricKey.toLowerCase()) ||
      f.description.toLowerCase().includes(metricKey.toLowerCase())
    );
  }) || [];

  const reliabilityLabel =
    confRating >= 88 ? "High" : confRating >= 70 ? "Moderate" : "Low";
  const reliabilityClass =
    confRating >= 88
      ? "text-emerald-400"
      : confRating >= 70
      ? "text-zinc-200 font-semibold"
      : "text-amber-400 font-semibold";

  return (
    <Card className="h-full bg-[#111114] border-zinc-800/80 backdrop-blur-xl shadow-lg hover:border-zinc-700/80 transition-all flex flex-col overflow-hidden relative group">
      {/* Top subtle highlight indicator */}
      <div className={`h-1 w-full shrink-0 ${resolvedBarClass}`} />

      <CardContent className="p-5 flex-1 flex flex-col gap-3">
        {/* Metric Label & Confidence Badge */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-zinc-300 uppercase tracking-wider">{label}</p>
            {subtitle && <p className="text-[10px] text-zinc-500 mt-0.5">{subtitle}</p>}
          </div>

          <div
            className={`shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums border ${
              confRating >= 88
                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                : confRating >= 70
                ? "bg-zinc-900 text-zinc-200 border-zinc-700"
                : "bg-amber-500/10 text-amber-400 border-amber-500/20"
            }`}
            title="Metric reliability based on sample size, completeness, and validation checks"
          >
            <ShieldCheck className="h-3 w-3" />
            <span>{confRating}% Conf.</span>
          </div>
        </div>

        {/* Primary Value Display (Always high-contrast & visible) */}
        <div className="flex items-baseline gap-1.5 pt-1">
          <span
            className={`text-3xl md:text-4xl font-extrabold tabular-nums tracking-tight ${resolvedTextColor}`}
          >
            {Math.round(safeScore)}
          </span>
          <span className="text-zinc-500 text-xs font-medium tabular-nums">/{maxScore}</span>
        </div>

        {/* Score Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-[10px] text-zinc-400 font-mono">
            <span>Score Reliability</span>
            <span className={reliabilityClass}>{reliabilityLabel}</span>
          </div>
          <div className="h-1.5 w-full bg-[#09090b] rounded-full overflow-hidden border border-zinc-800/80">
            <div
              className={`h-full transition-all duration-500 rounded-full ${resolvedBarClass}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Subtle Contextual Flag Note if relevant flags exist */}
        {relevantFlags.length > 0 && (
          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11px] leading-tight text-amber-200/90 font-sans">
              {relevantFlags[0]?.description || "Statistical distribution exhibits outliers or Z-score variance."}
            </p>
          </div>
        )}

        {/* Exact Score Formula Explanation */}
        {explanation && (
          <p className="mt-auto text-[10px] text-zinc-400/90 font-mono border-t border-zinc-800/60 pt-2.5 break-words leading-relaxed">
            {explanation}
          </p>
        )}
      </CardContent>
    </Card>
  );
};


