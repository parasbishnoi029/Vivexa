import React, { useMemo, useState } from "react";
import pptxgen from "pptxgenjs";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import {
  ShieldCheck,
  AlertTriangle,
  XCircle,
  Presentation,
  FileText,
  Loader2,
  Sparkles,
  Clock,
} from "lucide-react";
import {
  computeChartAnnotation,
  computeChartDataQuality,
  shortHashSync,
} from "@/lib/advancedChartStats";

interface ChartQualityAndAnnotationBarProps {
  title: string;
  rows: Record<string, unknown>[];
  dimensionCol: string;
  measureCol: string;
  extraCols?: string[];
  datasetName?: string;
  lastSyncedAt?: string | null;
  summaryMetrics?: Array<{ label: string; value: string | number }>;
  onOpenAudit?: () => void;
}

export const ChartQualityAndAnnotationBar: React.FC<ChartQualityAndAnnotationBarProps> = ({
  title,
  rows,
  dimensionCol,
  measureCol,
  extraCols = [],
  datasetName = "Dataset",
  lastSyncedAt = null,
  summaryMetrics = [],
  onOpenAudit,
}) => {
  const [exportingPptx, setExportingPptx] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const quality = useMemo(
    () => computeChartDataQuality(rows, [dimensionCol, measureCol, ...extraCols], measureCol),
    [rows, dimensionCol, measureCol, extraCols]
  );

  const annotation = useMemo(
    () => computeChartAnnotation(rows, title, dimensionCol, measureCol),
    [rows, title, dimensionCol, measureCol]
  );

  const hash = useMemo(
    () => shortHashSync(`${datasetName}|${title}|${dimensionCol}|${measureCol}|${rows.length}|${annotation}`),
    [datasetName, title, dimensionCol, measureCol, rows.length, annotation]
  );

  const freshnessLabel = useMemo(() => {
    if (!lastSyncedAt) return "Live snapshot";
    const ts = Date.parse(lastSyncedAt);
    if (!Number.isFinite(ts)) return lastSyncedAt;
    const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (mins < 1) return "Synced just now";
    if (mins < 60) return `Synced ${mins}m ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return `Synced ${hrs}h ago`;
    return `Synced ${Math.round(hrs / 24)}d ago`;
  }, [lastSyncedAt]);

  const buildVerificationQr = async (): Promise<string | null> => {
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://vivexa.ai";
      const payload = `${origin}/trust?hash=fnv1a:${hash}&dataset=${encodeURIComponent(datasetName)}&rows=${quality.totalRows}`;
      return await QRCode.toDataURL(payload, {
        width: 160,
        margin: 1,
        color: { dark: "#09090b", light: "#f4f4f5" },
      });
    } catch {
      return null;
    }
  };

  const buildMetricRows = () => [
    ["Chart Quality Score", `${quality.qualityScore}/100`],
    ["Rows Analyzed", quality.totalRows.toLocaleString()],
    ["Null Cells (%)", `${quality.nullCellsPct}%`],
    ["Duplicate Rows", quality.duplicateRows.toLocaleString()],
    ["Tukey Outliers (%)", `${quality.outlierPct}%`],
    ["Freshness", freshnessLabel],
    ...summaryMetrics.slice(0, 4).map((m) => [m.label, String(m.value)]),
  ];

  const handleExportSlide = async () => {
    setExportingPptx(true);
    try {
      const qrDataUrl = await buildVerificationQr();
      const pptx = new pptxgen();
      pptx.layout = "LAYOUT_16x9";
      const slide = pptx.addSlide();
      slide.background = { color: "09090B" };

      slide.addText(title, {
        x: 0.6,
        y: 0.4,
        w: 7.4,
        h: 0.55,
        fontSize: 21,
        bold: true,
        color: "FFFFFF",
      });

      slide.addText(annotation, {
        x: 0.6,
        y: 1.02,
        w: 7.4,
        h: 0.62,
        fontSize: 11.5,
        color: "A1A1AA",
      });

      if (qrDataUrl) {
        slide.addImage({
          data: qrDataUrl,
          x: 8.25,
          y: 0.35,
          w: 1.15,
          h: 1.15,
        });
        slide.addText("Scan to verify", {
          x: 8.2,
          y: 1.52,
          w: 1.25,
          h: 0.22,
          fontSize: 8,
          align: "center",
          color: "71717A",
        });
      }

      const tableRows: pptxgen.TableRow[] = [
        [
          { text: "Metric / Guardrail", options: { bold: true, color: "FFFFFF", fill: { color: "18181B" } } },
          { text: "Observed Value", options: { bold: true, color: "FFFFFF", fill: { color: "18181B" } } },
        ],
        ...buildMetricRows().map(([k, v]) => [
          { text: k, options: { color: "E4E4E7", fill: { color: "111114" } } },
          {
            text: v,
            options: {
              color: k === "Rows Analyzed" ? "34D399" : k.includes("Null") && quality.nullCellsPct > 10 ? "FBBF24" : "38BDF8",
              fill: { color: "111114" },
            },
          },
        ]),
      ];

      slide.addTable(tableRows, {
        x: 0.6,
        y: 1.9,
        w: 8.8,
        border: { type: "solid", color: "27272A", pt: 0.75 },
        fontSize: 11,
        colW: [4.4, 4.4],
      });

      slide.addText(
        `Vivexa Verified Board Slide · Dataset: ${datasetName} · Dimension: ${dimensionCol} · Measure: ${measureCol} · Hash: fnv1a:${hash}`,
        {
          x: 0.6,
          y: 5.05,
          w: 8.8,
          h: 0.3,
          fontSize: 9,
          color: "71717A",
        }
      );

      await pptx.writeFile({
        fileName: `vivexa-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-slide.pptx`,
      });
    } finally {
      setExportingPptx(false);
    }
  };

  const handleExportPdfSlide = async () => {
    setExportingPdf(true);
    try {
      const qrDataUrl = await buildVerificationQr();
      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
      const w = doc.internal.pageSize.getWidth();
      const h = doc.internal.pageSize.getHeight();

      doc.setFillColor(9, 9, 11);
      doc.rect(0, 0, w, h, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(22);
      doc.text(title.slice(0, 68), 48, 66);

      doc.setTextColor(161, 161, 170);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(12);
      const splitAnnotation = doc.splitTextToSize(annotation, w - 210);
      doc.text(splitAnnotation, 48, 96);

      if (qrDataUrl) {
        doc.addImage(qrDataUrl, "PNG", w - 134, 38, 86, 86);
        doc.setFontSize(8);
        doc.setTextColor(113, 113, 122);
        doc.text("Scan to verify", w - 91, 136, { align: "center" });
      }

      const rowsData = buildMetricRows();
      let y = 176;
      doc.setFillColor(24, 24, 27);
      doc.rect(48, y, w - 96, 28, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("Metric / Guardrail", 62, y + 18);
      doc.text("Observed Value", w / 2 + 12, y + 18);
      y += 28;

      doc.setFont("helvetica", "normal");
      for (const [k, v] of rowsData) {
        doc.setFillColor(17, 17, 20);
        doc.rect(48, y, w - 96, 26, "F");
        doc.setDrawColor(39, 39, 42);
        doc.line(48, y + 26, w - 48, y + 26);
        doc.setTextColor(228, 228, 231);
        doc.text(k, 62, y + 17);
        doc.setTextColor(56, 189, 248);
        doc.text(v, w / 2 + 12, y + 17);
        y += 26;
      }

      if (quality.warnings.length > 0) {
        doc.setTextColor(251, 191, 36);
        doc.setFontSize(10);
        doc.text(`Quality Warnings: ${quality.warnings.join(" | ")}`, 48, y + 28);
      }

      doc.setTextColor(113, 113, 122);
      doc.setFontSize(9);
      doc.text(
        `Vivexa Verified Board Slide · Dataset: ${datasetName} · Dimension: ${dimensionCol} · Measure: ${measureCol} · Hash: fnv1a:${hash}`,
        48,
        h - 28
      );

      doc.save(`vivexa-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-slide.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  const StatusIcon =
    quality.status === "critical"
      ? XCircle
      : quality.status === "warning"
        ? AlertTriangle
        : ShieldCheck;

  const statusColor =
    quality.status === "critical"
      ? "text-rose-400"
      : quality.status === "warning"
        ? "text-amber-400"
        : "text-emerald-400";

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-800/90 bg-[#111114] px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-zinc-200">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span className="truncate font-medium">{annotation}</span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {onOpenAudit && (
            <button
              type="button"
              onClick={onOpenAudit}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
            >
              Audit Lineage
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExportSlide()}
            disabled={exportingPptx}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:border-sky-500/50 hover:text-white disabled:opacity-60"
            title="Export editable PowerPoint slide with verification QR code"
          >
            {exportingPptx ? <Loader2 className="h-3 w-3 animate-spin" /> : <Presentation className="h-3 w-3 text-sky-400" />}
            PPTX + QR
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdfSlide()}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:border-rose-500/50 hover:text-white disabled:opacity-60"
            title="Export single-page PDF board slide with verification QR code"
          >
            {exportingPdf ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileText className="h-3 w-3 text-rose-400" />}
            PDF + QR
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800/80 pt-2 text-[11px] text-zinc-400 tabular-nums">
        <span className={`inline-flex items-center gap-1 font-medium ${statusColor}`}>
          <StatusIcon className="h-3 w-3" />
          Quality {quality.qualityScore}/100 · {quality.status === "verified" ? "OK" : quality.status === "warning" ? "Notice" : "Risk"}
        </span>
        <span className="inline-flex items-center gap-1 text-zinc-300">
          <Clock className="h-3 w-3 text-zinc-500" />
          {freshnessLabel}
        </span>
        <span>n = {quality.totalRows.toLocaleString()}</span>
        <span>Nulls {quality.nullCellsPct}%</span>
        <span>Duplicates {quality.duplicateRows}</span>
        <span>Outliers {quality.outlierPct}%</span>
        <span className="ml-auto font-mono text-[10px] text-zinc-500">fnv1a:{hash}</span>
      </div>

      {quality.warnings.length > 0 && (
        <div className="text-[11px] text-amber-300/90">
          {quality.warnings.join(" · ")}
        </div>
      )}
    </div>
  );
};
