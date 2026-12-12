import { ShieldCheck, Copy } from "lucide-react";
import { toast } from "sonner";

export const REPORT_VIEWER_PALETTES = {
  violet: {
    name: "Violet C-Suite",
    primary: "#8b5cf6",
    secondary: "#3b82f6",
    accent: "#10b981",
    pie: ["#10b981", "#f59e0b", "#ef4444", "#8b5cf6"],
  },
  emerald: {
    name: "Emerald Corporate",
    primary: "#10b981",
    secondary: "#06b6d4",
    accent: "#f59e0b",
    pie: ["#10b981", "#3b82f6", "#f59e0b", "#6366f1"],
  },
  amber: {
    name: "Cyber Amber",
    primary: "#f59e0b",
    secondary: "#ec4899",
    accent: "#10b981",
    pie: ["#f59e0b", "#8b5cf6", "#10b981", "#ef4444"],
  },
  ocean: {
    name: "Ocean Sapphire",
    primary: "#3b82f6",
    secondary: "#0284c7",
    accent: "#10b981",
    pie: ["#3b82f6", "#06b6d4", "#10b981", "#f59e0b"],
  },
} as const;

export type ReportPaletteKey = keyof typeof REPORT_VIEWER_PALETTES;

/**
 * Grounded normalizers for ExecutiveReportViewer — never invent synthetic ROI,
 * fabricated 99.99% confidence, or default Grade A+ scores when absent from the report payload.
 */
export function buildGroundedViewerDefaults(parsedContent: Record<string, any>, datasetName: string) {
  const breakdown = parsedContent.data_score_breakdown || {};
  const hasOverall = Number.isFinite(Number(breakdown.overall_score));
  const overall = hasOverall ? Number(breakdown.overall_score) : null;
  const completeness = Number.isFinite(Number(breakdown.completeness_score)) ? Number(breakdown.completeness_score) : overall;
  const consistency = Number.isFinite(Number(breakdown.consistency_score)) ? Number(breakdown.consistency_score) : overall;
  const health = Number.isFinite(Number(breakdown.health_score)) ? Number(breakdown.health_score) : overall;
  const mlReadiness = Number.isFinite(Number(breakdown.ml_readiness)) ? Number(breakdown.ml_readiness) : overall;

  const metrics = Array.isArray(parsedContent.c_suite_metrics) && parsedContent.c_suite_metrics.length > 0
    ? parsedContent.c_suite_metrics
    : [
        ...(overall !== null
          ? [{ label: "Data Quality Index (DQI)", value: `${overall}%`, status: overall >= 85 ? "Verified" : "Review", benchmark: "Target >= 85%", icon: "ShieldCheck" }]
          : []),
        ...(completeness !== null
          ? [{ label: "Completeness Score", value: `${completeness}%`, status: completeness >= 90 ? "Verified" : "Review", benchmark: "Target >= 90%", icon: "CheckCircle2" }]
          : []),
        ...(mlReadiness !== null
          ? [{ label: "ML Readiness", value: `${mlReadiness}%`, status: mlReadiness >= 80 ? "Ready" : "Pre-Clean Needed", benchmark: "Target >= 80%", icon: "Cpu" }]
          : []),
      ];

  const summaryImprovements = parsedContent.summary_improvements || {
    core_takeaway: overall !== null
      ? `Dataset '${datasetName}' recorded a measured Data Quality Index of ${overall}%.`
      : `Audited report generated for '${datasetName}'.`,
    risk_mitigation_summary: "Inspect the Hygiene Audit and Statistical Rigor tabs for measured anomalies.",
    revenue_leverage_summary: "Financial impact projections require unit economics inputs and are not fabricated.",
    governance_verdict: breakdown.governance_grade || "Measured via Vivexa 2-Step Audit Lineage",
  };

  const dataScoreBreakdown = {
    overall_score: overall ?? 0,
    completeness_score: completeness ?? 0,
    consistency_score: consistency ?? 0,
    health_score: health ?? 0,
    ml_readiness: mlReadiness ?? 0,
    governance_grade: breakdown.governance_grade || (overall !== null ? (overall >= 90 ? "Grade A" : overall >= 75 ? "Grade B" : "Needs Review") : "Unscored"),
    penalties: Array.isArray(breakdown.penalties) ? breakdown.penalties : [],
  };

  const pros = Array.isArray(parsedContent.pros) ? parsedContent.pros : [];
  const cons = Array.isArray(parsedContent.cons) ? parsedContent.cons : [];

  return { metrics, summaryImprovements, dataScoreBreakdown, pros, cons };
}

export function AuditCertificateLineageStrip({
  certificateId,
  sha256Hash,
}: {
  certificateId?: string | null;
  sha256Hash?: string | null;
}) {
  if (!certificateId) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-emerald-950/20 border border-emerald-500/25 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-emerald-300">
        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
        <span className="font-semibold">Cryptographic Audit Certificate</span>
        <span className="text-zinc-600" aria-hidden="true">·</span>
        <span className="font-mono text-emerald-200">{certificateId}</span>
        {sha256Hash && (
          <>
            <span className="text-zinc-600" aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-zinc-400">SHA-256: {String(sha256Hash).slice(0, 16)}...</span>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(certificateId);
          toast.success(`Copied certificate ID ${certificateId}`);
        }}
        className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 hover:text-emerald-200 font-medium cursor-pointer"
      >
        <Copy className="h-3.5 w-3.5" />
        Copy Certificate ID
      </button>
    </div>
  );
}
