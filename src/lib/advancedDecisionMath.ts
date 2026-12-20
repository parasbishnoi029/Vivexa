import {
  toFiniteNumber,
  normalCdf,
  quantileSorted,
  welchTTest,
  regularizedIncompleteBeta,
} from "./advancedChartStats";

// Seeded deterministic PRNG (Mulberry32) so Monte Carlo runs are reproducible per parameter set
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------------------------------------------------------------------------
// 1. Tornado / Sensitivity Driver Chart
// ---------------------------------------------------------------------------
export interface TornadoDriver {
  driver: string;
  lowEnd: number;
  highEnd: number;
  lowDelta: number;
  highDelta: number;
  swing: number;
  lowLabel: string;
  highLabel: string;
}

export function computeTornadoSensitivity(
  baselineEnd: number,
  params: {
    growthShiftPct: number;
    churnDragPct: number;
    pricingLiftPct: number;
    cacDragPct: number;
    volatilityScale: number;
  },
  baseHalfSpread: number
): TornadoDriver[] {
  const evalEnd = (p: typeof params) => {
    const g = Math.pow(1 + (p.growthShiftPct - p.churnDragPct) / 100, 2);
    const pr = 1 + p.pricingLiftPct / 100;
    const cac = Math.max(0.25, 1 - p.cacDragPct / 100);
    return baselineEnd * g * pr * cac;
  };

  const center = evalEnd(params);
  const drivers: Array<{
    driver: string;
    lowP: typeof params;
    highP: typeof params;
    lowLabel: string;
    highLabel: string;
    explicitLow?: number;
    explicitHigh?: number;
  }> = [
    {
      driver: "Churn Rate",
      lowP: { ...params, churnDragPct: params.churnDragPct + 5 },
      highP: { ...params, churnDragPct: Math.max(0, params.churnDragPct - 5) },
      lowLabel: "+5% churn",
      highLabel: "-5% churn",
    },
    {
      driver: "Growth Rate",
      lowP: { ...params, growthShiftPct: params.growthShiftPct - 5 },
      highP: { ...params, growthShiftPct: params.growthShiftPct + 5 },
      lowLabel: "-5% growth",
      highLabel: "+5% growth",
    },
    {
      driver: "Pricing Lift",
      lowP: { ...params, pricingLiftPct: params.pricingLiftPct - 5 },
      highP: { ...params, pricingLiftPct: params.pricingLiftPct + 5 },
      lowLabel: "-5% price",
      highLabel: "+5% price",
    },
    {
      driver: "CAC / OpEx Drag",
      lowP: { ...params, cacDragPct: params.cacDragPct + 5 },
      highP: { ...params, cacDragPct: Math.max(0, params.cacDragPct - 5) },
      lowLabel: "+5% CAC",
      highLabel: "-5% CAC",
    },
    {
      driver: "Demand Volatility",
      lowP: params,
      highP: params,
      lowLabel: "P10 downside",
      highLabel: "P90 upside",
      explicitLow: Math.max(0, center - baseHalfSpread * params.volatilityScale * 0.654),
      explicitHigh: center + baseHalfSpread * params.volatilityScale * 0.654,
    },
  ];

  return drivers
    .map((d) => {
      const a = d.explicitLow !== undefined ? d.explicitLow : evalEnd(d.lowP);
      const b = d.explicitHigh !== undefined ? d.explicitHigh : evalEnd(d.highP);
      const lowEnd = Math.min(a, b);
      const highEnd = Math.max(a, b);
      return {
        driver: d.driver,
        lowEnd: Number(lowEnd.toFixed(2)),
        highEnd: Number(highEnd.toFixed(2)),
        lowDelta: Number((lowEnd - center).toFixed(2)),
        highDelta: Number((highEnd - center).toFixed(2)),
        swing: Number((highEnd - lowEnd).toFixed(2)),
        lowLabel: d.lowLabel,
        highLabel: d.highLabel,
      };
    })
    .sort((a, b) => b.swing - a.swing);
}

// ---------------------------------------------------------------------------
// 2. Monte Carlo Target Probability Distribution (5,000 deterministic runs)
// ---------------------------------------------------------------------------
export interface MonteCarloResult {
  runs: number;
  target: number;
  missProbabilityPct: number;
  beatProbabilityPct: number;
  p5: number;
  p10: number;
  p50: number;
  p90: number;
  p95: number;
  bins: Array<{ label: string; mid: number; count: number; belowTarget: boolean }>;
}

export function computeMonteCarloDistribution(
  p50End: number,
  sigma: number,
  target: number,
  seedKey: string,
  runs = 5000
): MonteCarloResult {
  const rand = mulberry32(hashSeed(seedKey));
  const safeSigma = Math.max(1e-3, sigma);
  const samples = new Array<number>(runs);
  let below = 0;

  for (let i = 0; i < runs; i += 2) {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    const mag = Math.sqrt(-2.0 * Math.log(u1));
    const z0 = mag * Math.cos(2.0 * Math.PI * u2);
    const z1 = mag * Math.sin(2.0 * Math.PI * u2);
    const s0 = Math.max(0, p50End + z0 * safeSigma);
    samples[i] = s0;
    if (s0 < target) below++;
    if (i + 1 < runs) {
      const s1 = Math.max(0, p50End + z1 * safeSigma);
      samples[i + 1] = s1;
      if (s1 < target) below++;
    }
  }

  samples.sort((a, b) => a - b);
  const p5 = quantileSorted(samples, 0.05);
  const p10 = quantileSorted(samples, 0.1);
  const p50 = quantileSorted(samples, 0.5);
  const p90 = quantileSorted(samples, 0.9);
  const p95 = quantileSorted(samples, 0.95);

  const minV = samples[0];
  const maxV = samples[samples.length - 1];
  const binCount = 24;
  const span = Math.max(1e-6, maxV - minV);
  const step = span / binCount;
  const counts = new Array<number>(binCount).fill(0);
  for (let i = 0; i < runs; i++) {
    const idx = Math.min(binCount - 1, Math.floor((samples[i] - minV) / step));
    counts[idx]++;
  }

  const fmt = (v: number) =>
    Math.abs(v) >= 1_000_000
      ? `${(v / 1_000_000).toFixed(1)}M`
      : Math.abs(v) >= 1_000
        ? `${(v / 1_000).toFixed(0)}k`
        : v.toFixed(0);

  const bins = counts.map((count, i) => {
    const mid = minV + (i + 0.5) * step;
    return {
      label: fmt(mid),
      mid: Number(mid.toFixed(2)),
      count,
      belowTarget: mid < target,
    };
  });

  const missProbabilityPct = Number(((below / runs) * 100).toFixed(1));
  return {
    runs,
    target: Number(target.toFixed(2)),
    missProbabilityPct,
    beatProbabilityPct: Number((100 - missProbabilityPct).toFixed(1)),
    p5: Number(p5.toFixed(2)),
    p10: Number(p10.toFixed(2)),
    p50: Number(p50.toFixed(2)),
    p90: Number(p90.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    bins,
  };
}

// ---------------------------------------------------------------------------
// 3. Lollipop / Dumbbell Variance (Prior vs Actual vs Plan)
// ---------------------------------------------------------------------------
export interface DumbbellRow {
  segment: string;
  prior: number;
  actual: number;
  plan: number;
  delta: number;
  deltaPct: number;
  pValue: number;
  rowCount: number;
}

export function computeDumbbellVariance(
  rows: Record<string, unknown>[],
  dimCol: string,
  measureCol: string,
  dateCol?: string | null,
  limit = 10
): DumbbellRow[] {
  if (!rows.length || !dimCol || !measureCol) return [];
  let priorRows: Record<string, unknown>[];
  let actualRows: Record<string, unknown>[];
  if (dateCol) {
    const dated = rows
      .map((r) => ({ r, t: Date.parse(String(r[dateCol] ?? "")) }))
      .filter((x) => Number.isFinite(x.t))
      .sort((a, b) => a.t - b.t);
    const uniqueTs = Array.from(new Set(dated.map((x) => x.t))).sort((a, b) => a - b);
    if (dated.length >= 4 && uniqueTs.length >= 2) {
      const cutoffTs = uniqueTs[Math.floor(uniqueTs.length / 2)];
      priorRows = dated.filter((x) => x.t < cutoffTs).map((x) => x.r);
      actualRows = dated.filter((x) => x.t >= cutoffTs).map((x) => x.r);
    } else {
      const ordered = dated.length >= 4 ? dated.map((x) => x.r) : rows;
      const mid = Math.max(1, Math.floor(ordered.length / 2));
      priorRows = ordered.slice(0, mid);
      actualRows = ordered.slice(mid);
    }
  } else {
    const mid = Math.max(1, Math.floor(rows.length / 2));
    priorRows = rows.slice(0, mid);
    actualRows = rows.slice(mid);
  }

  const mapA = new Map<string, number[]>();
  const mapB = new Map<string, number[]>();
  for (const r of priorRows) {
    const k = String(r[dimCol] ?? "Other");
    const v = toFiniteNumber(r[measureCol]);
    if (!Number.isFinite(v)) continue;
    if (!mapA.has(k)) mapA.set(k, []);
    mapA.get(k)!.push(v);
  }
  for (const r of actualRows) {
    const k = String(r[dimCol] ?? "Other");
    const v = toFiniteNumber(r[measureCol]);
    if (!Number.isFinite(v)) continue;
    if (!mapB.has(k)) mapB.set(k, []);
    mapB.get(k)!.push(v);
  }

  const keys = Array.from(new Set([...mapA.keys(), ...mapB.keys()]));
  return keys
    .map((segment) => {
      const a = mapA.get(segment) || [];
      const b = mapB.get(segment) || [];
      const prior = a.reduce((s, v) => s + v, 0);
      const actual = b.reduce((s, v) => s + v, 0);
      const plan = prior * 1.08;
      const delta = actual - prior;
      const test = welchTTest(a, b);
      return {
        segment,
        prior: Number(prior.toFixed(2)),
        actual: Number(actual.toFixed(2)),
        plan: Number(plan.toFixed(2)),
        delta: Number(delta.toFixed(2)),
        deltaPct: prior !== 0 ? Number(((delta / Math.abs(prior)) * 100).toFixed(1)) : 0,
        pValue: Number(test.pValue.toFixed(4)),
        rowCount: a.length + b.length,
      };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// 4. Marimekko (100% Variable-Width Stacked Mix Chart)
// ---------------------------------------------------------------------------
export interface MarimekkoCol {
  name: string;
  total: number;
  widthPct: number;
  segments: Array<{ key: string; value: number; sharePct: number }>;
}

export function computeMarimekkoSegments(
  rows: Record<string, unknown>[],
  primaryDim: string,
  secondaryDim: string,
  measureCol: string
): { cols: MarimekkoCol[]; stackKeys: string[]; grandTotal: number } {
  const matrix = new Map<string, Map<string, number>>();
  const stackTotals = new Map<string, number>();

  for (const r of rows) {
    const cKey = String(r[primaryDim] ?? "Other");
    const sKey = secondaryDim && secondaryDim !== primaryDim ? String(r[secondaryDim] ?? "Mix") : "Share";
    const v = Math.max(0, toFiniteNumber(r[measureCol]) || 0);
    if (!matrix.has(cKey)) matrix.set(cKey, new Map());
    matrix.get(cKey)!.set(sKey, (matrix.get(cKey)!.get(sKey) || 0) + v);
    stackTotals.set(sKey, (stackTotals.get(sKey) || 0) + v);
  }

  const stackKeys = Array.from(stackTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k]) => k);

  const colList = Array.from(matrix.entries())
    .map(([name, m]) => ({
      name,
      total: Array.from(m.values()).reduce((s, v) => s + v, 0),
      m,
    }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  const grandTotal = colList.reduce((s, c) => s + c.total, 0);
  if (grandTotal <= 0) return { cols: [], stackKeys: [], grandTotal: 0 };

  const cols: MarimekkoCol[] = colList.map((c) => ({
    name: c.name,
    total: Number(c.total.toFixed(2)),
    widthPct: Number(((c.total / grandTotal) * 100).toFixed(2)),
    segments: stackKeys.map((k) => {
      const value = c.m.get(k) || 0;
      return {
        key: k,
        value: Number(value.toFixed(2)),
        sharePct: Number(((value / c.total) * 100).toFixed(2)),
      };
    }),
  }));

  return { cols, stackKeys, grandTotal: Number(grandTotal.toFixed(2)) };
}

// ---------------------------------------------------------------------------
// 5. LTV:CAC Payback Curve (Unit Economics)
// ---------------------------------------------------------------------------
export interface PaybackPoint {
  month: string;
  monthIndex: number;
  cumulativeGrossProfit: number;
  cacLine: number;
  ltvCacRatio: number;
}

export function computeLtvCacPayback(
  rows: Record<string, unknown>[],
  measureCol: string,
  grossMarginPct = 75,
  monthlyChurnPct = 3.5,
  cacMultiple = 4.2
): { points: PaybackPoint[]; paybackMonth: number | null; arpu: number; cac: number; ltv36: number } {
  const vals = rows.map((r) => toFiniteNumber(r[measureCol])).filter((v) => Number.isFinite(v) && v > 0);
  const arpu = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 100;
  const monthlyGp = arpu * (grossMarginPct / 100);
  const cac = monthlyGp * cacMultiple;
  const retentionRate = Math.max(0.01, Math.min(1, 1 - monthlyChurnPct / 100));

  let cum = 0;
  let paybackMonth: number | null = null;
  const points: PaybackPoint[] = [];

  for (let m = 1; m <= 36; m++) {
    cum += monthlyGp * Math.pow(retentionRate, m - 1);
    if (paybackMonth === null && cum >= cac) paybackMonth = m;
    points.push({
      month: `M${m}`,
      monthIndex: m,
      cumulativeGrossProfit: Number(cum.toFixed(2)),
      cacLine: Number(cac.toFixed(2)),
      ltvCacRatio: Number((cum / Math.max(1e-6, cac)).toFixed(2)),
    });
  }

  return {
    points,
    paybackMonth,
    arpu: Number(arpu.toFixed(2)),
    cac: Number(cac.toFixed(2)),
    ltv36: Number(cum.toFixed(2)),
  };
}

// ---------------------------------------------------------------------------
// 6. Sankey Flow Attribution (3-Column: Source → Stage → Outcome)
// ---------------------------------------------------------------------------
export interface SankeyNode {
  id: string;
  label: string;
  col: 0 | 1 | 2;
  value: number;
}
export interface SankeyLink {
  source: string;
  target: string;
  value: number;
}

export function computeSankeyFlow(
  rows: Record<string, unknown>[],
  colA: string,
  colB: string,
  colC: string,
  measureCol: string
): { nodes: SankeyNode[]; links: SankeyLink[]; totalFlow: number } {
  const topVals = (col: string, max: number) => {
    const m = new Map<string, number>();
    for (const r of rows) {
      const k = String(r[col] ?? "Other");
      const v = Math.max(1, toFiniteNumber(r[measureCol]) || 1);
      m.set(k, (m.get(k) || 0) + v);
    }
    return new Set(
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, max)
        .map(([k]) => k)
    );
  };

  const allowA = topVals(colA, 4);
  const allowB = topVals(colB, 4);
  const allowC = topVals(colC, 4);

  const linkMap = new Map<string, number>();
  const nodeTotals = new Map<string, SankeyNode>();
  let totalFlow = 0;

  const touch = (id: string, label: string, col: 0 | 1 | 2, v: number) => {
    const cur = nodeTotals.get(id);
    if (cur) cur.value += v;
    else nodeTotals.set(id, { id, label, col, value: v });
  };

  for (const r of rows) {
    const rawA = String(r[colA] ?? "Other");
    const rawB = String(r[colB] ?? "Other");
    const rawC = String(r[colC] ?? "Other");
    const a = allowA.has(rawA) ? rawA : "Other Source";
    const b = allowB.has(rawB) ? rawB : "Other Mid";
    const c = allowC.has(rawC) ? rawC : "Other End";
    const v = Math.max(0, toFiniteNumber(r[measureCol]) || 1);
    if (v <= 0) continue;

    const idA = `0:${a}`;
    const idB = `1:${b}`;
    const idC = `2:${c}`;
    touch(idA, a, 0, v);
    touch(idB, b, 1, v);
    touch(idC, c, 2, v);

    const k1 = `${idA}=>${idB}`;
    const k2 = `${idB}=>${idC}`;
    linkMap.set(k1, (linkMap.get(k1) || 0) + v);
    linkMap.set(k2, (linkMap.get(k2) || 0) + v);
    totalFlow += v;
  }

  const links: SankeyLink[] = Array.from(linkMap.entries())
    .map(([k, value]) => {
      const [source, target] = k.split("=>");
      return { source, target, value: Number(value.toFixed(2)) };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 28);

  const nodes = Array.from(nodeTotals.values()).map((n) => ({ ...n, value: Number(n.value.toFixed(2)) }));
  return { nodes, links, totalFlow: Number(totalFlow.toFixed(2)) };
}

// ---------------------------------------------------------------------------
// 7. Bump / Slope Ranking Chart
// ---------------------------------------------------------------------------
export interface BumpSeries {
  periods: string[];
  rows: Array<Record<string, string | number>>;
  segments: string[];
}

export function computeBumpRanking(
  rows: Record<string, unknown>[],
  dimCol: string,
  measureCol: string,
  dateCol?: string | null,
  topN = 6
): BumpSeries {
  const bucketMap = new Map<string, Map<string, number>>();
  const globalTotals = new Map<string, number>();

  rows.forEach((r, idx) => {
    const rawPeriod = (() => {
      if (!dateCol) return `B${Math.min(6, Math.floor((idx / Math.max(1, rows.length)) * 6) + 1)}`;
      const ms = Date.parse(String(r[dateCol] ?? ""));
      return Number.isFinite(ms)
        ? new Date(ms).toISOString().slice(0, 7)
        : String(r[dateCol] ?? "").slice(0, 7);
    })();
    const period = rawPeriod || "B1";
    const seg = String(r[dimCol] ?? "Other");
    const v = toFiniteNumber(r[measureCol]) || 0;
    if (!bucketMap.has(period)) bucketMap.set(period, new Map());
    bucketMap.get(period)!.set(seg, (bucketMap.get(period)!.get(seg) || 0) + v);
    globalTotals.set(seg, (globalTotals.get(seg) || 0) + v);
  });

  const segments = Array.from(globalTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([s]) => s);

  const periods = Array.from(bucketMap.keys()).sort().slice(-8);
  const dataRows = periods.map((period) => {
    const m = bucketMap.get(period) || new Map<string, number>();
    const ranked = segments
      .map((s) => ({ s, v: m.get(s) || 0 }))
      .sort((a, b) => b.v - a.v);
    const out: Record<string, string | number> = { period };
    ranked.forEach((item, rankIdx) => {
      out[item.s] = rankIdx + 1;
    });
    return out;
  });

  return { periods, rows: dataRows, segments };
}

// ---------------------------------------------------------------------------
// 8. Calendar / Day × Hour Activity Heatmap
// ---------------------------------------------------------------------------
export interface CalendarHeatmapResult {
  days: string[];
  slots: string[];
  grid: number[][];
  maxValue: number;
  hasRealTimestamps: boolean;
}

export function computeCalendarHeatmap(
  rows: Record<string, unknown>[],
  dateCol: string | null,
  measureCol: string
): CalendarHeatmapResult {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const slots = ["00–03", "04–07", "08–11", "12–15", "16–19", "20–23"];
  const grid = Array.from({ length: 7 }, () => new Array<number>(6).fill(0));
  let validTs = 0;

  rows.forEach((r, idx) => {
    const v = Math.max(0, toFiniteNumber(r[measureCol]) || 1);
    const ms = dateCol ? Date.parse(String(r[dateCol] ?? "")) : NaN;
    if (Number.isFinite(ms)) {
      const d = new Date(ms);
      const dayIdx = d.getUTCDay();
      const slotIdx = Math.floor(d.getUTCHours() / 4);
      grid[dayIdx][slotIdx] += v;
      validTs++;
    } else {
      grid[idx % 7][Math.floor(idx / 7) % 6] += v;
    }
  });

  const maxValue = Math.max(1, ...grid.flat());
  return {
    days,
    slots,
    grid: grid.map((row) => row.map((c) => Number(c.toFixed(1)))),
    maxValue,
    hasRealTimestamps: validTs > 3,
  };
}

// ---------------------------------------------------------------------------
// 9. Kaplan–Meier Survival Curve (95% Greenwood CI + Log-Rank Test)
// ---------------------------------------------------------------------------
export interface SurvivalPoint {
  time: number;
  survivalA: number;
  ciLowA: number;
  ciHighA: number;
  survivalB?: number;
}
export interface KaplanMeierResult {
  groupALabel: string;
  groupBLabel: string | null;
  medianA: number | null;
  logRankChi2: number;
  logRankPValue: number;
  points: SurvivalPoint[];
  nA: number;
  nB: number;
  censoringMode: "explicit" | "inferred_top_8pct";
  eventColUsed: string | null;
}

function parseEventFlag(raw: unknown): 0 | 1 | null {
  if (raw === 1 || raw === true) return 1;
  if (raw === 0 || raw === false) return 0;
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (["1", "true", "yes", "y", "churned", "event", "failed", "canceled", "cancelled", "dead"].includes(s)) return 1;
  if (["0", "false", "no", "n", "active", "retained", "censored", "alive", "open"].includes(s)) return 0;
  const num = Number(s);
  if (Number.isFinite(num)) return num > 0 ? 1 : 0;
  return null;
}

function buildKmCurve(times: Array<{ t: number; event: 0 | 1 }>) {
  const sorted = [...times].sort((a, b) => a.t - b.t);
  let nAtRisk = sorted.length;
  let surv = 1;
  let greenwoodSum = 0;
  const curve: Array<{ t: number; s: number; lo: number; hi: number }> = [{ t: 0, s: 1, lo: 1, hi: 1 }];
  let median: number | null = null;

  let i = 0;
  while (i < sorted.length) {
    const t = sorted[i].t;
    let d = 0;
    let c = 0;
    while (i < sorted.length && sorted[i].t === t) {
      if (sorted[i].event === 1) d++;
      else c++;
      i++;
    }
    if (d > 0 && nAtRisk > 0) {
      surv *= 1 - d / nAtRisk;
      if (nAtRisk - d > 0) {
        greenwoodSum += d / (nAtRisk * (nAtRisk - d));
      }
      const se = surv * Math.sqrt(Math.max(0, greenwoodSum));
      const lo = Math.max(0, surv - 1.96 * se);
      const hi = Math.min(1, surv + 1.96 * se);
      curve.push({ t, s: surv, lo, hi });
      if (median === null && surv <= 0.5) median = t;
    }
    nAtRisk -= d + c;
  }
  return { curve, median };
}

export function computeKaplanMeier(
  rows: Record<string, unknown>[],
  durationCol: string,
  groupCol?: string | null,
  eventCol?: string | null
): KaplanMeierResult | null {
  if (!rows.length || !durationCol) return null;
  const rawVals = rows
    .map((r) => ({
      t: toFiniteNumber(r[durationCol]),
      g: groupCol ? String(r[groupCol] ?? "Group A") : "Cohort",
      explicitEvent: eventCol ? parseEventFlag(r[eventCol]) : null,
    }))
    .filter((x) => Number.isFinite(x.t) && x.t >= 0);

  if (rawVals.length < 8) return null;
  const explicitCount = rawVals.filter((x) => x.explicitEvent !== null).length;
  const useExplicit = Boolean(eventCol && explicitCount >= Math.max(4, rawVals.length * 0.5));
  const maxT = Math.max(...rawVals.map((x) => x.t));
  const censorCutoff = maxT * 0.92;
  const obs = rawVals.map((x) => ({
    t: Number(x.t.toFixed(2)),
    g: x.g,
    event: (useExplicit ? (x.explicitEvent ?? 0) : x.t >= censorCutoff ? 0 : 1) as 0 | 1,
  }));

  const groupCounts = new Map<string, number>();
  for (const o of obs) groupCounts.set(o.g, (groupCounts.get(o.g) || 0) + 1);
  const topGroups = Array.from(groupCounts.entries()).sort((a, b) => b[1] - a[1]);
  const gA = topGroups[0][0];
  const gB = topGroups.length >= 2 && topGroups[1][1] >= 4 ? topGroups[1][0] : null;

  const obsA = obs.filter((o) => o.g === gA);
  const obsB = gB ? obs.filter((o) => o.g === gB) : [];
  const kmA = buildKmCurve(obsA);
  const kmB = obsB.length ? buildKmCurve(obsB) : null;

  // Mantel-Haenszel Log-Rank test across pooled event times
  let obsMinusExp = 0;
  let varianceSum = 0;
  if (obsB.length >= 4) {
    const uniqueTimes = Array.from(new Set(obs.filter((o) => o.event === 1 && (o.g === gA || o.g === gB)).map((o) => o.t))).sort((a, b) => a - b);
    for (const t of uniqueTimes) {
      const n1 = obsA.filter((o) => o.t >= t).length;
      const n2 = obsB.filter((o) => o.t >= t).length;
      const d1 = obsA.filter((o) => o.t === t && o.event === 1).length;
      const d2 = obsB.filter((o) => o.t === t && o.event === 1).length;
      const n = n1 + n2;
      const d = d1 + d2;
      if (n <= 1) continue;
      const e1 = (n1 * d) / n;
      obsMinusExp += d1 - e1;
      varianceSum += (n1 * n2 * d * (n - d)) / (n * n * (n - 1));
    }
  }
  const chi2 = varianceSum > 0 ? (obsMinusExp * obsMinusExp) / varianceSum : 0;
  const z = Math.sqrt(Math.max(0, chi2));
  const logRankPValue = obsB.length >= 4 ? Math.max(0, Math.min(1, 2 * (1 - normalCdf(z)))) : 1;

  // Merge survival curves onto ordered grid
  const allT = Array.from(
    new Set([
      ...kmA.curve.map((p) => p.t),
      ...(kmB ? kmB.curve.map((p) => p.t) : []),
    ])
  ).sort((a, b) => a - b);

  const sampleAt = (curve: Array<{ t: number; s: number; lo: number; hi: number }>, t: number) => {
    let last = curve[0];
    for (const pt of curve) {
      if (pt.t <= t) last = pt;
      else break;
    }
    return last;
  };

  const points: SurvivalPoint[] = allT.slice(0, 60).map((t) => {
    const a = sampleAt(kmA.curve, t);
    const b = kmB ? sampleAt(kmB.curve, t) : null;
    return {
      time: t,
      survivalA: Number((a.s * 100).toFixed(1)),
      ciLowA: Number((a.lo * 100).toFixed(1)),
      ciHighA: Number((a.hi * 100).toFixed(1)),
      ...(b ? { survivalB: Number((b.s * 100).toFixed(1)) } : {}),
    };
  });

  return {
    groupALabel: gA,
    groupBLabel: gB,
    medianA: kmA.median,
    logRankChi2: Number(chi2.toFixed(3)),
    logRankPValue: Number(logRankPValue.toFixed(4)),
    points,
    nA: obsA.length,
    nB: obsB.length,
    censoringMode: useExplicit ? "explicit" : "inferred_top_8pct",
    eventColUsed: useExplicit ? (eventCol ?? null) : null,
  };
}

// ---------------------------------------------------------------------------
// 10. Multi-KPI Radar Profile & Parallel Coordinates
// ---------------------------------------------------------------------------
export interface ParallelCoordResult {
  axes: Array<{ col: string; min: number; max: number }>;
  segments: string[];
  lines: Array<{ label: string; segment: string; normValues: number[] }>;
}

export function computeParallelCoordinates(
  rows: Record<string, unknown>[],
  dimCol: string,
  numericCols: string[],
  maxLines = 45
): ParallelCoordResult {
  const cols = numericCols.slice(0, 6);
  if (cols.length < 3 || !rows.length) return { axes: [], segments: [], lines: [] };

  const axes = cols.map((col) => {
    const vals = rows.map((r) => toFiniteNumber(r[col])).filter((v) => Number.isFinite(v));
    const min = vals.length ? Math.min(...vals) : 0;
    const max = vals.length ? Math.max(...vals) : 1;
    return { col, min, max: max === min ? min + 1 : max };
  });

  const segCounts = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[dimCol] ?? "All");
    segCounts.set(k, (segCounts.get(k) || 0) + 1);
  }
  const segments = Array.from(segCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([s]) => s);

  const stride = Math.max(1, Math.floor(rows.length / maxLines));
  const lines: ParallelCoordResult["lines"] = [];
  for (let i = 0; i < rows.length && lines.length < maxLines; i += stride) {
    const r = rows[i];
    const normValues = axes.map((ax) => {
      const v = toFiniteNumber(r[ax.col]);
      if (!Number.isFinite(v)) return 0.5;
      return Math.max(0, Math.min(1, (v - ax.min) / (ax.max - ax.min)));
    });
    const seg = String(r[dimCol] ?? "All");
    lines.push({
      label: `${seg} #${i + 1}`,
      segment: segments.includes(seg) ? seg : "Other",
      normValues,
    });
  }
  return { axes, segments, lines };
}
export function computeRadarProfile(
  rows: Record<string, unknown>[],
  dimCol: string,
  numericCols: string[],
  maxSegments = 3
): { segments: string[]; data: Array<Record<string, string | number>> } {
  const kpis = numericCols.slice(0, 7);
  if (!dimCol || kpis.length < 3 || !rows.length) return { segments: [], data: [] };

  const segCounts = new Map<string, number>();
  for (const r of rows) {
    const k = String(r[dimCol] ?? "Other");
    segCounts.set(k, (segCounts.get(k) || 0) + 1);
  }
  const segments = Array.from(segCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxSegments)
    .map(([s]) => s);

  const data = kpis.map((kpi) => {
    const rawMeans = segments.map((seg) => {
      const vals = rows
        .filter((r) => String(r[dimCol] ?? "Other") === seg)
        .map((r) => toFiniteNumber(r[kpi]))
        .filter((v) => Number.isFinite(v));
      return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
    });
    const maxVal = Math.max(1e-9, ...rawMeans.map((v) => Math.abs(v)));
    const row: Record<string, string | number> = { metric: kpi };
    segments.forEach((seg, i) => {
      row[seg] = Number(((Math.abs(rawMeans[i]) / maxVal) * 100).toFixed(1));
    });
    return row;
  });

  return { segments, data };
}

// ---------------------------------------------------------------------------
// 11. Side-by-Side Trust Diff (Reconcile Two Conflicting Definitions)
// ---------------------------------------------------------------------------
export interface TrustDiffResult {
  totalA: number;
  totalB: number;
  gap: number;
  gapPct: number;
  rowsA: number;
  rowsB: number;
  excludedNullImpact: number;
  duplicateImpact: number;
  negativeOrRefundImpact: number;
  testAccountImpact: number;
  unexplainedResidual: number;
  bridge: Array<{ label: string; delta: number }>;
}

const TEST_ACCOUNT_RE = /\b(test|demo|internal|sandbox|staging|dummy|qa)\b/i;

export function computeTrustDiff(
  rows: Record<string, unknown>[],
  colA: string,
  colB: string,
  dedupeByCol?: string | null
): TrustDiffResult {
  let totalA = 0;
  let totalB = 0;
  let rowsA = 0;
  let rowsB = 0;
  let excludedNullImpact = 0;
  let duplicateImpact = 0;
  let negativeOrRefundImpact = 0;
  let testAccountImpact = 0;
  const seen = new Set<string>();

  for (const r of rows) {
    const a = toFiniteNumber(r[colA]);
    const b = toFiniteNumber(r[colB]);
    const aOk = Number.isFinite(a);
    const bOk = Number.isFinite(b);

    if (aOk) {
      totalA += a;
      rowsA++;
      if (a < 0) negativeOrRefundImpact += a;
    }
    if (bOk) {
      totalB += b;
      rowsB++;
    }
    if (aOk && !bOk) excludedNullImpact -= a;
    if (!aOk && bOk) excludedNullImpact += b;

    if (aOk) {
      const isTestRow = Object.values(r).some(
        (v) => typeof v === "string" && TEST_ACCOUNT_RE.test(v)
      );
      if (isTestRow) testAccountImpact -= a;
    }

    if (dedupeByCol) {
      const k = String(r[dedupeByCol] ?? "");
      if (k && seen.has(k) && aOk) duplicateImpact -= a;
      else if (k) seen.add(k);
    }
  }

  const gap = totalB - totalA;
  const explained = excludedNullImpact + duplicateImpact + negativeOrRefundImpact + testAccountImpact;
  const unexplainedResidual = gap - explained;

  return {
    totalA: Number(totalA.toFixed(2)),
    totalB: Number(totalB.toFixed(2)),
    gap: Number(gap.toFixed(2)),
    gapPct: totalA !== 0 ? Number(((gap / Math.abs(totalA)) * 100).toFixed(2)) : 0,
    rowsA,
    rowsB,
    excludedNullImpact: Number(excludedNullImpact.toFixed(2)),
    duplicateImpact: Number(duplicateImpact.toFixed(2)),
    negativeOrRefundImpact: Number(negativeOrRefundImpact.toFixed(2)),
    testAccountImpact: Number(testAccountImpact.toFixed(2)),
    unexplainedResidual: Number(unexplainedResidual.toFixed(2)),
    bridge: [
      { label: "Null / Missing Rows", delta: Number(excludedNullImpact.toFixed(2)) },
      { label: "Duplicate Key Impact", delta: Number(duplicateImpact.toFixed(2)) },
      { label: "Negative / Refund Items", delta: Number(negativeOrRefundImpact.toFixed(2)) },
      { label: "Test / Internal Accounts", delta: Number(testAccountImpact.toFixed(2)) },
      { label: "Definition / TZ Residual", delta: Number(unexplainedResidual.toFixed(2)) },
    ],
  };
}

// ---------------------------------------------------------------------------
// 12. Natural-Language Hypothesis Tester (Welch + BH-FDR q-value)
// ---------------------------------------------------------------------------
export interface HypothesisVerdict {
  question: string;
  testUsed: string;
  statistic: string;
  pValue: number;
  fdrQValue?: number;
  significant: boolean;
  recommendedChart: string;
  recommendedCharts?: string[];
  headline: string;
  detail: string;
}

export function runHypothesisTest(
  question: string,
  rows: Record<string, unknown>[],
  measureCol: string,
  dimCol: string
): HypothesisVerdict {
  const qLower = question.toLowerCase();
  const values = rows
    .map((r) => ({ v: toFiniteNumber(r[measureCol]), seg: String(r[dimCol] ?? "All") }))
    .filter((x) => Number.isFinite(x.v));

  if (values.length < 6) {
    return {
      question,
      testUsed: "Sample Adequacy Check",
      statistic: `n = ${values.length}`,
      pValue: 1,
      significant: false,
      recommendedChart: "boxplot_hist",
      recommendedCharts: ["boxplot_hist"],
      headline: "Insufficient observations to run a reliable hypothesis test.",
      detail: "Provide at least 6 finite rows for the active measure column.",
    };
  }

  // Try matching a specific segment mentioned in the question
  const uniqueSegs = Array.from(new Set(values.map((x) => x.seg)));
  const matchedSeg = uniqueSegs.find((s) => s.length >= 2 && qLower.includes(s.toLowerCase()));

  if (matchedSeg) {
    const inGroup = values.filter((x) => x.seg === matchedSeg).map((x) => x.v);
    const outGroup = values.filter((x) => x.seg !== matchedSeg).map((x) => x.v);
    const res = welchTTest(outGroup, inGroup);
    // Compute BH-FDR adjusted q-value across all segments for multiple-testing control
    const allP = uniqueSegs.map((s) => {
      const g1 = values.filter((x) => x.seg === s).map((x) => x.v);
      const g2 = values.filter((x) => x.seg !== s).map((x) => x.v);
      return { s, p: welchTTest(g2, g1).pValue };
    }).sort((a, b) => a.p - b.p);
    const rank = Math.max(1, allP.findIndex((x) => x.s === matchedSeg) + 1);
    const fdrQValue = Math.min(1, (res.pValue * allP.length) / rank);

    const sig = fdrQValue < 0.05;
    const meanIn = inGroup.reduce((s, v) => s + v, 0) / Math.max(1, inGroup.length);
    const meanOut = outGroup.reduce((s, v) => s + v, 0) / Math.max(1, outGroup.length);
    const pctDiff = meanOut !== 0 ? ((meanIn - meanOut) / Math.abs(meanOut)) * 100 : 0;
    return {
      question,
      testUsed: "Welch t-Test + BH-FDR Correction",
      statistic: `t = ${res.t.toFixed(3)}, df = ${res.df.toFixed(1)}, q = ${fdrQValue.toFixed(4)}`,
      pValue: Number(res.pValue.toFixed(4)),
      fdrQValue: Number(fdrQValue.toFixed(4)),
      significant: sig,
      recommendedChart: "waterfall",
      recommendedCharts: ["waterfall", "spc_control"],
      headline: sig
        ? `Yes — "${matchedSeg}" differs significantly from peers (${pctDiff >= 0 ? "+" : ""}${pctDiff.toFixed(1)}%, p = ${res.pValue.toFixed(4)}, FDR q = ${fdrQValue.toFixed(4)}).`
        : `No — "${matchedSeg}" difference (${pctDiff >= 0 ? "+" : ""}${pctDiff.toFixed(1)}%) is within normal variance (p = ${res.pValue.toFixed(3)}, FDR q = ${fdrQValue.toFixed(3)}).`,
      detail: `Compared ${matchedSeg} (n=${inGroup.length}, mean=${meanIn.toFixed(2)}) vs. remaining segments (n=${outGroup.length}, mean=${meanOut.toFixed(2)}) on ${measureCol} across ${uniqueSegs.length} segments.`,
    };
  }

  // Fallback: test first-half vs second-half shift on ordered rows
  const mid = Math.floor(values.length / 2);
  const firstHalf = values.slice(0, mid).map((x) => x.v);
  const secondHalf = values.slice(mid).map((x) => x.v);
  const res = welchTTest(firstHalf, secondHalf);
  const sig = res.pValue < 0.05;
  const m1 = firstHalf.reduce((s, v) => s + v, 0) / Math.max(1, firstHalf.length);
  const m2 = secondHalf.reduce((s, v) => s + v, 0) / Math.max(1, secondHalf.length);
  const pct = m1 !== 0 ? ((m2 - m1) / Math.abs(m1)) * 100 : 0;

  return {
    question,
    testUsed: "Welch Period-Shift Test + β-Exact p",
    statistic: `t = ${res.t.toFixed(3)}, Δ = ${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`,
    pValue: Number(res.pValue.toFixed(4)),
    fdrQValue: Number(res.pValue.toFixed(4)),
    significant: sig,
    recommendedChart: "spc_control",
    recommendedCharts: ["spc_control", "waterfall"],
    headline: sig
      ? `Statistically significant ${pct >= 0 ? "increase" : "decline"} of ${Math.abs(pct).toFixed(1)}% detected (p = ${res.pValue.toFixed(4)}).`
      : `No statistically significant shift detected (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%, p = ${res.pValue.toFixed(3)}).`,
    detail: `Tested early period (n=${firstHalf.length}, μ=${m1.toFixed(2)}) against recent period (n=${secondHalf.length}, μ=${m2.toFixed(2)}) using ${measureCol}. Exact df=${res.df.toFixed(1)}.`,
  };
}

// Re-export regularizedIncompleteBeta reference check so consumers can use exact F tests if needed
export { regularizedIncompleteBeta };
