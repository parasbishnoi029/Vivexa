import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell,
  ReferenceLine,
} from "recharts";
import { RotateCcw, SlidersHorizontal, ShieldCheck, BarChart3, Activity } from "lucide-react";
import {
  computeTornadoSensitivity,
  computeMonteCarloDistribution,
} from "@/lib/advancedDecisionMath";

interface ForecastPointInput {
  date: string;
  value?: number;
  lower?: number;
  upper?: number;
  forecast?: number;
  actual?: number;
}

interface ForecastFanAndWhatIfProps {
  points: ForecastPointInput[];
  metricLabel?: string;
  onAuditScenario?: (summary: { p10End: number; p50End: number; p90End: number; params: string }) => void;
}

const formatCompact = (v: number) => {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return v.toFixed(1);
};

export const ForecastFanAndWhatIf: React.FC<ForecastFanAndWhatIfProps> = ({
  points,
  metricLabel = "Forecast",
  onAuditScenario,
}) => {
  const [growthShiftPct, setGrowthShiftPct] = useState(0);
  const [churnDragPct, setChurnDragPct] = useState(0);
  const [pricingLiftPct, setPricingLiftPct] = useState(0);
  const [cacDragPct, setCacDragPct] = useState(0);
  const [seasonalityScale, setSeasonalityScale] = useState(1);
  const [volatilityScale, setVolatilityScale] = useState(1);
  const [targetOverride, setTargetOverride] = useState<string>("");

  const fanData = useMemo(() => {
    if (!points.length) return [];
    const baseMean =
      points.reduce((s, p) => s + Number(p.forecast ?? p.value ?? 0), 0) / points.length;

    return points.map((pt, idx) => {
      const base = Number(pt.forecast ?? pt.value ?? pt.actual ?? 0);
      const halfWidthBase =
        pt.upper !== undefined && pt.lower !== undefined
          ? Math.abs(pt.upper - pt.lower) / 2
          : Math.max(Math.abs(base) * 0.08, Math.abs(baseMean) * 0.05);

      const horizonFrac = (idx + 1) / Math.max(1, points.length);
      const compoundGrowth = Math.pow(1 + (growthShiftPct - churnDragPct) / 100, horizonFrac * 2);
      const priceFactor = 1 + pricingLiftPct / 100;
      const cacFactor = Math.max(0.25, 1 - cacDragPct / 100);
      const seasonalDelta = (base - baseMean) * (seasonalityScale - 1);
      const p50 = (base + seasonalDelta) * compoundGrowth * priceFactor * cacFactor;

      const spread = halfWidthBase * volatilityScale * (0.75 + 0.55 * horizonFrac);
      const p90Offset = spread * (1.2816 / 1.96);
      const p10 = Math.max(0, p50 - p90Offset);
      const p90 = Math.max(p10, p50 + p90Offset);

      return {
        date: pt.date,
        p10: Number(p10.toFixed(2)),
        p50: Number(p50.toFixed(2)),
        p90: Number(p90.toFixed(2)),
        bandBase: Number(p10.toFixed(2)),
        bandWidth: Number((p90 - p10).toFixed(2)),
        baseline: Number(base.toFixed(2)),
        halfWidthBase,
      };
    });
  }, [points, growthShiftPct, churnDragPct, pricingLiftPct, cacDragPct, seasonalityScale, volatilityScale]);

  const endPt = fanData[fanData.length - 1];
  const parsedTarget = Number(targetOverride);
  const effectiveTarget =
    targetOverride.trim() !== "" && Number.isFinite(parsedTarget) && parsedTarget > 0
      ? parsedTarget
      : endPt
        ? Number((endPt.baseline * 1.05).toFixed(2))
        : 100;

  const tornado = useMemo(() => {
    if (!endPt) return [];
    return computeTornadoSensitivity(
      endPt.baseline,
      { growthShiftPct, churnDragPct, pricingLiftPct, cacDragPct, volatilityScale },
      endPt.halfWidthBase
    );
  }, [endPt, growthShiftPct, churnDragPct, pricingLiftPct, cacDragPct, volatilityScale]);

  const monteCarlo = useMemo(() => {
    if (!endPt) return null;
    const sigma = Math.max(1e-3, (endPt.p90 - endPt.p10) / (2 * 1.2816));
    const seedKey = `${metricLabel}|${endPt.p50}|${sigma.toFixed(2)}|${effectiveTarget}`;
    return computeMonteCarloDistribution(endPt.p50, sigma, effectiveTarget, seedKey, 5000);
  }, [endPt, metricLabel, effectiveTarget]);

  if (!fanData.length || !endPt) return null;

  const baseEnd = endPt.baseline || 1;
  const deltaVsBasePct = ((endPt.p50 - baseEnd) / Math.abs(baseEnd)) * 100;

  const resetSliders = () => {
    setGrowthShiftPct(0);
    setChurnDragPct(0);
    setPricingLiftPct(0);
    setCacDragPct(0);
    setSeasonalityScale(1);
    setVolatilityScale(1);
    setTargetOverride("");
  };

  return (
    <section className="space-y-5 rounded-xl border border-zinc-800 bg-[#111114] p-5 text-zinc-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sky-400">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Live What-If, Tornado Drivers & 5,000-Run Monte Carlo
          </div>
          <h3 className="mt-0.5 text-sm font-semibold text-white">
            Interactive Sensitivity Sandbox — {metricLabel}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          {onAuditScenario && (
            <button
              type="button"
              onClick={() =>
                onAuditScenario({
                  p10End: endPt.p10,
                  p50End: endPt.p50,
                  p90End: endPt.p90,
                  params: `growth=${growthShiftPct}%, churn=${churnDragPct}%, price=${pricingLiftPct}%, cacDrag=${cacDragPct}%, season=${seasonalityScale}x, vol=${volatilityScale}x`,
                })
              }
              className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:border-emerald-500/50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Snapshot Scenario
            </button>
          )}
          <button
            type="button"
            onClick={resetSliders}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
        <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Downside (P10 End)</div>
          <div className="mt-1 font-mono text-sm font-semibold text-rose-400">{formatCompact(endPt.p10)}</div>
        </div>
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3">
          <div className="text-[10px] uppercase tracking-wider text-sky-300">Base Case (P50 End)</div>
          <div className="mt-1 font-mono text-sm font-semibold text-white">{formatCompact(endPt.p50)}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Upside (P90 End)</div>
          <div className="mt-1 font-mono text-sm font-semibold text-emerald-400">{formatCompact(endPt.p90)}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Δ vs Model Baseline</div>
          <div className={`mt-1 font-mono text-sm font-semibold ${deltaVsBasePct >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {deltaVsBasePct >= 0 ? "+" : ""}{deltaVsBasePct.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={fanData} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
            <XAxis dataKey="date" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
            <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={formatCompact} />
            <Tooltip
              contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
              formatter={(value: unknown, name: string) => {
                if (name === "bandBase" || name === "bandWidth") return [null, null];
                return [formatCompact(Number(value || 0)), name];
              }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Area type="monotone" dataKey="bandBase" stackId="fan" stroke="none" fill="transparent" legendType="none" isAnimationActive={false} />
            <Area type="monotone" dataKey="bandWidth" stackId="fan" name="P10–P90 Band" stroke="none" fill="#38bdf8" fillOpacity={0.18} isAnimationActive={false} />
            <Line type="monotone" dataKey="baseline" name="Model Baseline" stroke="#71717a" strokeDasharray="4 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="p50" name="Scenario P50" stroke="#38bdf8" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="p90" name="Optimistic P90" stroke="#10b981" strokeWidth={1.25} strokeDasharray="2 2" dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="p10" name="Downside P10" stroke="#f43f5e" strokeWidth={1.25} strokeDasharray="2 2" dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="grid gap-4 border-t border-zinc-800 pt-4 sm:grid-cols-2 lg:grid-cols-6">
        <label className="space-y-1 text-xs">
          <div className="flex justify-between text-zinc-400"><span>Growth Shift</span><span className="font-mono text-zinc-100">{growthShiftPct > 0 ? `+${growthShiftPct}%` : `${growthShiftPct}%`}</span></div>
          <input type="range" min={-30} max={40} step={1} value={growthShiftPct} onChange={(e) => setGrowthShiftPct(Number(e.target.value))} className="w-full accent-emerald-500" />
        </label>
        <label className="space-y-1 text-xs">
          <div className="flex justify-between text-zinc-400"><span>Churn Drag</span><span className="font-mono text-zinc-100">{churnDragPct}%</span></div>
          <input type="range" min={0} max={35} step={1} value={churnDragPct} onChange={(e) => setChurnDragPct(Number(e.target.value))} className="w-full accent-rose-500" />
        </label>
        <label className="space-y-1 text-xs">
          <div className="flex justify-between text-zinc-400"><span>Pricing Lift</span><span className="font-mono text-zinc-100">{pricingLiftPct > 0 ? `+${pricingLiftPct}%` : `${pricingLiftPct}%`}</span></div>
          <input type="range" min={-20} max={30} step={1} value={pricingLiftPct} onChange={(e) => setPricingLiftPct(Number(e.target.value))} className="w-full accent-sky-500" />
        </label>
        <label className="space-y-1 text-xs">
          <div className="flex justify-between text-zinc-400"><span>CAC Drag</span><span className="font-mono text-zinc-100">{cacDragPct}%</span></div>
          <input type="range" min={0} max={30} step={1} value={cacDragPct} onChange={(e) => setCacDragPct(Number(e.target.value))} className="w-full accent-orange-500" />
        </label>
        <label className="space-y-1 text-xs">
          <div className="flex justify-between text-zinc-400"><span>Seasonality</span><span className="font-mono text-zinc-100">{seasonalityScale.toFixed(1)}×</span></div>
          <input type="range" min={0} max={2} step={0.1} value={seasonalityScale} onChange={(e) => setSeasonalityScale(Number(e.target.value))} className="w-full accent-violet-500" />
        </label>
        <label className="space-y-1 text-xs">
          <div className="flex justify-between text-zinc-400"><span>Volatility</span><span className="font-mono text-zinc-100">{volatilityScale.toFixed(1)}×</span></div>
          <input type="range" min={0.4} max={2.5} step={0.1} value={volatilityScale} onChange={(e) => setVolatilityScale(Number(e.target.value))} className="w-full accent-amber-500" />
        </label>
      </div>

      {/* Tornado Sensitivity Driver Chart + 5,000-Run Monte Carlo Target Probability */}
      <div className="grid gap-4 border-t border-zinc-800 pt-4 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-3.5">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-zinc-200">
            <Activity className="h-3.5 w-3.5 text-amber-400" />
            Tornado Sensitivity Drivers (±5% shock / P10–P90)
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tornado} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false} />
                <XAxis type="number" tick={{ fill: "#a1a1aa", fontSize: 10 }} tickFormatter={formatCompact} />
                <YAxis type="category" dataKey="driver" width={105} tick={{ fill: "#d4d4d8", fontSize: 10 }} />
                <ReferenceLine x={0} stroke="#71717a" />
                <Tooltip contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 11 }} />
                <Bar dataKey="lowDelta" name="Downside Impact" fill="#f43f5e" radius={[3, 0, 0, 3]} />
                <Bar dataKey="highDelta" name="Upside Impact" fill="#10b981" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {monteCarlo && (
          <div className="rounded-lg border border-zinc-800 bg-[#0d0d10] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <BarChart3 className="h-3.5 w-3.5 text-sky-400" />
                Monte Carlo (5,000 Runs)
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <span>Target:</span>
                <input
                  type="number"
                  value={targetOverride}
                  placeholder={String(effectiveTarget)}
                  onChange={(e) => setTargetOverride(e.target.value)}
                  className="w-24 rounded border border-zinc-700 bg-black/50 px-2 py-0.5 font-mono text-[11px] text-white"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
              <span className={monteCarlo.missProbabilityPct > 40 ? "font-semibold text-rose-400" : "font-semibold text-amber-400"}>
                {monteCarlo.missProbabilityPct}% chance of missing {formatCompact(monteCarlo.target)}
              </span>
              <span className="text-emerald-400">
                {monteCarlo.beatProbabilityPct}% chance of beating
              </span>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monteCarlo.bins} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: "#a1a1aa", fontSize: 9 }} interval={3} />
                  <YAxis tick={{ fill: "#a1a1aa", fontSize: 9 }} />
                  <Tooltip contentStyle={{ backgroundColor: "#111114", border: "1px solid #27272a", borderRadius: 8, fontSize: 11 }} />
                  <Bar dataKey="count" name="Simulated Runs" isAnimationActive={false}>
                    {monteCarlo.bins.map((b, i) => (
                      <Cell key={i} fill={b.belowTarget ? "#f43f5e" : "#10b981"} fillOpacity={0.78} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
