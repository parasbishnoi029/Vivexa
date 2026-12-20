import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { X, ChevronLeft, ChevronRight, ShieldCheck, Presentation } from "lucide-react";
import { ExecutiveDecisionCharts } from "./ExecutiveDecisionCharts";
import { AdvancedDecisionCharts } from "./AdvancedDecisionCharts";
import { ForecastFanAndWhatIf } from "./ForecastFanAndWhatIf";
import { ChartQualityAndAnnotationBar } from "./ChartQualityAndAnnotationBar";
import { toFiniteNumber, shortHashSync } from "@/lib/advancedChartStats";
import type { AuditPointPayload } from "./ChartLineageDrawer";

interface BoardMeetingModeModalProps {
  open: boolean;
  onClose: () => void;
  rows: Record<string, unknown>[];
  dimCol: string;
  secondaryDimCol?: string;
  tertiaryDimCol?: string;
  measureCol: string;
  numericCols: string[];
  dateCol?: string | null;
  datasetName?: string;
  onAuditPoint?: (payload: AuditPointPayload) => void;
}

const SLIDE_LABELS = [
  "1. Executive Summary",
  "2. Variance Bridge",
  "3. Flow & Mix",
  "4. What-If & Risk",
  "5. Proof & QR Verify",
];

const formatCompact = (v: number) => {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return v.toFixed(1);
};

export const BoardMeetingModeModal: React.FC<BoardMeetingModeModalProps> = ({
  open,
  onClose,
  rows,
  dimCol,
  secondaryDimCol,
  tertiaryDimCol,
  measureCol,
  numericCols,
  dateCol = null,
  datasetName = "Workspace Dataset",
  onAuditPoint,
}) => {
  const [slide, setSlide] = useState(0);
  const [mixMode, setMixMode] = useState<"sankey" | "marimekko">("sankey");
  const [qrUrl, setQrUrl] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setSlide((s) => Math.min(SLIDE_LABELS.length - 1, s + 1));
      if (e.key === "ArrowLeft") setSlide((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const kpis = useMemo(() => {
    const vals = rows.map((r) => toFiniteNumber(r[measureCol])).filter((v) => Number.isFinite(v));
    const total = vals.reduce((s, v) => s + v, 0);
    const mean = vals.length ? total / vals.length : 0;
    const max = vals.length ? Math.max(...vals) : 0;
    const min = vals.length ? Math.min(...vals) : 0;
    return { count: vals.length, total, mean, max, min };
  }, [rows, measureCol]);

  const forecastPoints = useMemo(() => {
    if (!rows.length || !measureCol) return [];
    const buckets = new Map<string, number[]>();
    rows.forEach((r, idx) => {
      const key = dateCol
        ? String(r[dateCol] ?? "").slice(0, 10) || `P${idx + 1}`
        : `Step ${Math.min(12, Math.floor((idx / Math.max(1, rows.length)) * 12) + 1)}`;
      const v = toFiniteNumber(r[measureCol]);
      if (!Number.isFinite(v)) return;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(v);
    });
    const series = Array.from(buckets.entries())
      .slice(-12)
      .map(([date, vs]) => ({
        date,
        value: vs.reduce((s, v) => s + v, 0) / vs.length,
      }));
    const mean = series.reduce((s, p) => s + p.value, 0) / Math.max(1, series.length);
    const std = Math.sqrt(
      series.reduce((s, p) => s + Math.pow(p.value - mean, 2), 0) / Math.max(1, series.length)
    );
    return series.map((p) => ({
      date: p.date,
      forecast: Number(p.value.toFixed(2)),
      lower: Number(Math.max(0, p.value - 1.96 * std * 0.45).toFixed(2)),
      upper: Number((p.value + 1.96 * std * 0.45).toFixed(2)),
    }));
  }, [rows, measureCol, dateCol]);

  const deckHash = useMemo(
    () => shortHashSync(`board|${datasetName}|${measureCol}|${dimCol}|${rows.length}|${kpis.total.toFixed(2)}`),
    [datasetName, measureCol, dimCol, rows.length, kpis.total]
  );

  useEffect(() => {
    if (!open) return;
    const targetUrl =
      typeof window !== "undefined" ? `${window.location.origin}/trust?deck=${deckHash}` : `https://vivexa.app/trust?deck=${deckHash}`;
    QRCode.toDataURL(targetUrl, {
      width: 180,
      margin: 1,
      color: { dark: "#09090b", light: "#fafafa" },
    })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [open, deckHash]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#09090b]/98 text-zinc-100 backdrop-blur-sm">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-6 py-3.5">
        <div className="flex items-center gap-2.5">
          <Presentation className="h-4 w-4 text-sky-400" />
          <div>
            <div className="text-sm font-semibold tracking-tight text-zinc-100">
              Board Meeting Mode — {datasetName}
            </div>
            <div className="text-[11px] text-zinc-500">
              Guided executive narrative · Use arrow keys or click slides · Esc to exit
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {SLIDE_LABELS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setSlide(idx)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                slide === idx
                  ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
                  : "border-zinc-800 bg-[#111114] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-zinc-800 p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
          aria-label="Close Board Meeting Mode"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Main Slide Canvas */}
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 overflow-y-auto px-6 py-6">
        {slide === 0 && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
                Executive Performance Snapshot
              </h1>
              <p className="mt-1 text-sm text-zinc-400">
                Verified read-out of <span className="font-mono text-zinc-200">{measureCol}</span> sliced by{" "}
                <span className="font-mono text-zinc-200">{dimCol}</span> across {kpis.count.toLocaleString()} finite observations.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
                <div className="text-xs text-zinc-500">Total {measureCol}</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
                  {formatCompact(kpis.total)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
                <div className="text-xs text-zinc-500">Average per Row</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-sky-400">
                  {formatCompact(kpis.mean)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
                <div className="text-xs text-zinc-500">Peak Observation</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
                  {formatCompact(kpis.max)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
                <div className="text-xs text-zinc-500">Lowest Observation</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-400">
                  {formatCompact(kpis.min)}
                </div>
              </div>
            </div>

            <ChartQualityAndAnnotationBar
              title={`${datasetName} — Board Brief`}
              rows={rows}
              dimensionCol={dimCol}
              measureCol={measureCol}
              datasetName={datasetName}
              summaryMetrics={[
                { label: `Total ${measureCol}`, value: formatCompact(kpis.total) },
                { label: `Mean ${measureCol}`, value: formatCompact(kpis.mean) },
                { label: "Observations", value: kpis.count },
              ]}
            />
          </div>
        )}

        {slide === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
                Variance Bridge (Waterfall)
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Click any driver bar to inspect SQL lineage and sign an Ed25519 verification receipt.
              </p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
              <ExecutiveDecisionCharts
                mode="waterfall"
                rows={rows}
                dimensionCol={dimCol}
                measureCol={measureCol}
                dateCol={dateCol}
                datasetName={datasetName}
                onAuditPoint={onAuditPoint}
              />
            </div>
          </div>
        )}

        {slide === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
                  {mixMode === "sankey" ? "Attribution Flow (Sankey)" : "Segment Share & Mix (Marimekko)"}
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Toggle between multi-stage flow attribution and variable-width market mix.
                </p>
              </div>
              <div className="flex rounded-md border border-zinc-800 bg-[#111114] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMixMode("sankey")}
                  className={`rounded px-3 py-1 transition ${
                    mixMode === "sankey" ? "bg-sky-500/20 text-sky-300" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Sankey Flow
                </button>
                <button
                  type="button"
                  onClick={() => setMixMode("marimekko")}
                  className={`rounded px-3 py-1 transition ${
                    mixMode === "marimekko" ? "bg-sky-500/20 text-sky-300" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Marimekko Mix
                </button>
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
              <AdvancedDecisionCharts
                mode={mixMode}
                rows={rows}
                dimensionCol={dimCol}
                secondaryDimCol={secondaryDimCol}
                tertiaryDimCol={tertiaryDimCol}
                measureCol={measureCol}
                numericCols={numericCols}
                dateCol={dateCol}
                datasetName={datasetName}
                onAuditPoint={onAuditPoint}
              />
            </div>
          </div>
        )}

        {slide === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
                Live What-If Sensitivity &amp; Monte Carlo Risk
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Drag assumptions live in the boardroom to inspect P10/P50/P90 trajectory, Tornado drivers, and 5,000-run target miss probability.
              </p>
            </div>
            <ForecastFanAndWhatIf points={forecastPoints} metricLabel={measureCol} />
          </div>
        )}

        {slide === 4 && (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-zinc-800 bg-[#111114] p-8 text-center shadow-xl">
              <ShieldCheck className="h-8 w-8 text-emerald-400" />
              <div className="space-y-1">
                <h2 className="text-xl font-semibold text-zinc-100">Board Deck Verification Proof</h2>
                <p className="max-w-md text-xs text-zinc-400">
                  Scan this QR code to verify the deterministic snapshot digest on Vivexa Trust Center.
                </p>
              </div>
              {qrUrl && (
                <img
                  src={qrUrl}
                  alt="Verification QR Code"
                  className="h-44 w-44 rounded-lg border border-zinc-700 bg-zinc-50 p-2"
                />
              )}
              <div className="space-y-1 text-xs">
                <div className="font-mono text-zinc-300 tabular-nums">Deck Digest: {deckHash}</div>
                <div className="text-zinc-500">
                  {datasetName} · {kpis.count.toLocaleString()} rows · Total {measureCol} = {formatCompact(kpis.total)}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Nav */}
      <div className="flex items-center justify-between border-t border-zinc-800 px-6 py-3">
        <button
          type="button"
          onClick={() => setSlide((s) => Math.max(0, s - 1))}
          disabled={slide === 0}
          className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#111114] px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>
        <div className="font-mono text-xs text-zinc-500 tabular-nums">
          Slide {slide + 1} / {SLIDE_LABELS.length}
        </div>
        <button
          type="button"
          onClick={() => setSlide((s) => Math.min(SLIDE_LABELS.length - 1, s + 1))}
          disabled={slide === SLIDE_LABELS.length - 1}
          className="flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
