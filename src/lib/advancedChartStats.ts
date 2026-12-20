// Pure, deterministic statistical & decision-chart math engine for Vivexa.
// Computes exact quantities directly from dataset rows with zero synthetic fabrication.

export function toFiniteNumber(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
  if (val === null || val === undefined || typeof val === "boolean") return NaN;
  let s = String(val).trim();
  if (!s || s === "-") return NaN;
  const lower = s.toLowerCase();
  if (lower === "null" || lower === "nan" || lower === "n/a" || lower === "na" || lower === "none" || lower === "undefined") {
    return NaN;
  }
  let isNeg = false;
  if (/^\([^()]+\)$/.test(s)) {
    s = s.slice(1, -1).trim();
    isNeg = true;
  }
  const cleaned = s.replace(/[\$€£₹¥,\s%]/g, "").trim();
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return NaN;
  return isNeg ? -num : num;
}

function logGamma(z: number): number {
  const c = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const x0 = z - 1;
  let acc = 0.99999999999980993;
  for (let i = 0; i < c.length; i++) acc += c[i] / (x0 + i + 1);
  const t = x0 + c.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (x0 + 0.5) * Math.log(t) - t + Math.log(acc);
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const maxIter = 200;
  const eps = 3e-10;
  const fpmin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpmin) d = fpmin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(x, a, b)) / a;
  }
  return 1 - (bt * betaContinuedFraction(1 - x, b, a)) / b;
}

export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

export function normalInvCdf(p: number): number {
  // Acklam's rational approximation for standard normal quantile
  if (p <= 0) return -6;
  if (p >= 1) return 6;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

export function studentTTwoTailedP(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || df <= 0) return 1;
  const x = df / (df + tStat * tStat);
  return Math.max(0, Math.min(1, regularizedIncompleteBeta(x, df / 2, 0.5)));
}

export function benjaminiHochbergFdr(pValues: number[]): number[] {
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues.map((p, i) => ({ p: Number.isFinite(p) ? p : 1, i })).sort((a, b) => a.p - b.p);
  const qVals = new Array<number>(m).fill(1);
  let minSoFar = 1;
  for (let rank = m; rank >= 1; rank--) {
    const item = indexed[rank - 1];
    const adj = Math.min(1, (item.p * m) / rank);
    minSoFar = Math.min(minSoFar, adj);
    qVals[item.i] = Number(minSoFar.toFixed(6));
  }
  return qVals;
}

export function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function welchTTest(a: number[], b: number[]): { diff: number; t: number; pValue: number; df: number } {
  if (a.length < 2 || b.length < 2) {
    const ma = a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
    const mb = b.length ? b.reduce((s, v) => s + v, 0) / b.length : 0;
    return { diff: mb - ma, t: 0, pValue: 1, df: 0 };
  }
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  const va = a.reduce((s, v) => s + (v - ma) ** 2, 0) / (a.length - 1);
  const vb = b.reduce((s, v) => s + (v - mb) ** 2, 0) / (b.length - 1);
  const se = Math.sqrt(va / a.length + vb / b.length);
  if (se === 0) return { diff: mb - ma, t: 0, pValue: mb === ma ? 1 : 0, df: a.length + b.length - 2 };
  const t = (mb - ma) / se;
  const num = (va / a.length + vb / b.length) ** 2;
  const den = (va / a.length) ** 2 / (a.length - 1) + (vb / b.length) ** 2 / (b.length - 1);
  const df = den > 0 ? num / den : a.length + b.length - 2;
  return { diff: mb - ma, t, pValue: studentTTwoTailedP(t, df), df };
}

export function shortHashSync(input: string): string {
  // Deterministic 64-bit FNV-1a hex fingerprint for instant UI preview before server Ed25519 signing
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

// ---------------------------------------------------------------------------
// 1. Waterfall / Variance Bridge & Root-Cause Driver Decomposition
// ---------------------------------------------------------------------------
export interface WaterfallStep {
  name: string;
  start: number;
  end: number;
  delta: number;
  base: number;
  barSize: number;
  type: "start" | "increase" | "decrease" | "total";
  rowCount: number;
  sharePct: number;
  pValue?: number;
}

export interface WaterfallResult {
  steps: WaterfallStep[];
  periodALabel: string;
  periodBLabel: string;
  startTotal: number;
  endTotal: number;
  netDelta: number;
  netDeltaPct: number;
  dimensionCol: string;
  measureCol: string;
}

export function computeWaterfallBridge(
  rows: Record<string, unknown>[],
  dimensionCol: string,
  measureCol: string,
  dateCol?: string | null,
  maxDrivers = 6
): WaterfallResult | null {
  if (!rows.length || !dimensionCol || !measureCol) return null;

  let groupA = rows;
  let groupB = rows;
  let periodALabel = "Prior Baseline";
  let periodBLabel = "Current Period";

  if (dateCol) {
    const dated = rows
      .map((r) => ({ r, t: Date.parse(String(r[dateCol] ?? "")), raw: String(r[dateCol] ?? "").slice(0, 10) }))
      .filter((x) => Number.isFinite(x.t))
      .sort((a, b) => a.t - b.t);
    if (dated.length >= 4) {
      const uniqueTs = Array.from(new Set(dated.map((x) => x.t))).sort((a, b) => a - b);
      if (uniqueTs.length >= 2) {
        const cutoffTs = uniqueTs[Math.floor(uniqueTs.length / 2)];
        const aItems = dated.filter((x) => x.t < cutoffTs);
        const bItems = dated.filter((x) => x.t >= cutoffTs);
        if (aItems.length > 0 && bItems.length > 0) {
          groupA = aItems.map((x) => x.r);
          groupB = bItems.map((x) => x.r);
          periodALabel = `${aItems[0].raw}–${aItems[aItems.length - 1].raw}`;
          periodBLabel = `${bItems[0].raw}–${bItems[bItems.length - 1].raw}`;
        } else {
          const mid = Math.floor(dated.length / 2);
          groupA = dated.slice(0, mid).map((x) => x.r);
          groupB = dated.slice(mid).map((x) => x.r);
          periodALabel = `${dated[0].raw}–${dated[mid - 1].raw}`;
          periodBLabel = `${dated[mid].raw}–${dated[dated.length - 1].raw}`;
        }
      } else {
        const mid = Math.floor(dated.length / 2);
        groupA = dated.slice(0, mid).map((x) => x.r);
        groupB = dated.slice(mid).map((x) => x.r);
        periodALabel = `${dated[0].raw}–${dated[mid - 1].raw}`;
        periodBLabel = `${dated[mid].raw}–${dated[dated.length - 1].raw}`;
      }
    } else {
      const mid = Math.floor(rows.length / 2);
      groupA = rows.slice(0, mid);
      groupB = rows.slice(mid);
    }
  } else {
    const mid = Math.floor(rows.length / 2);
    if (mid < 1) return null;
    groupA = rows.slice(0, mid);
    groupB = rows.slice(mid);
    periodALabel = `First Half (n=${groupA.length})`;
    periodBLabel = `Second Half (n=${groupB.length})`;
  }

  const mapA = new Map<string, number[]>();
  const mapB = new Map<string, number[]>();
  for (const r of groupA) {
    const key = String(r[dimensionCol] ?? "Other");
    const v = toFiniteNumber(r[measureCol]);
    if (!Number.isFinite(v)) continue;
    if (!mapA.has(key)) mapA.set(key, []);
    mapA.get(key)!.push(v);
  }
  for (const r of groupB) {
    const key = String(r[dimensionCol] ?? "Other");
    const v = toFiniteNumber(r[measureCol]);
    if (!Number.isFinite(v)) continue;
    if (!mapB.has(key)) mapB.set(key, []);
    mapB.get(key)!.push(v);
  }

  const allKeys = Array.from(new Set([...mapA.keys(), ...mapB.keys()]));
  const startTotal = Array.from(mapA.values()).flat().reduce((s, v) => s + v, 0);
  const endTotal = Array.from(mapB.values()).flat().reduce((s, v) => s + v, 0);
  const netDelta = endTotal - startTotal;

  const drivers = allKeys
    .map((key) => {
      const valsA = mapA.get(key) || [];
      const valsB = mapB.get(key) || [];
      const sumA = valsA.reduce((s, v) => s + v, 0);
      const sumB = valsB.reduce((s, v) => s + v, 0);
      const delta = sumB - sumA;
      const test = welchTTest(valsA, valsB);
      return {
        name: key,
        delta,
        rowCount: valsA.length + valsB.length,
        pValue: Number(test.pValue.toFixed(4)),
      };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const top = drivers.slice(0, maxDrivers);
  const tail = drivers.slice(maxDrivers);
  if (tail.length > 0) {
    const tailDelta = tail.reduce((s, d) => s + d.delta, 0);
    const tailCount = tail.reduce((s, d) => s + d.rowCount, 0);
    top.push({ name: "Other segments", delta: tailDelta, rowCount: tailCount, pValue: undefined as unknown as number });
  }

  const denom = Math.abs(netDelta) > 1e-9 ? Math.abs(netDelta) : Math.max(1, Math.abs(startTotal));
  const steps: WaterfallStep[] = [
    {
      name: periodALabel.length > 18 ? "Start Period" : periodALabel,
      start: 0,
      end: Number(startTotal.toFixed(2)),
      delta: Number(startTotal.toFixed(2)),
      base: 0,
      barSize: Number(Math.abs(startTotal).toFixed(2)),
      type: "start",
      rowCount: groupA.length,
      sharePct: 100,
    },
  ];

  let running = startTotal;
  for (const d of top) {
    const next = running + d.delta;
    steps.push({
      name: d.name,
      start: Number(running.toFixed(2)),
      end: Number(next.toFixed(2)),
      delta: Number(d.delta.toFixed(2)),
      base: Number(Math.min(running, next).toFixed(2)),
      barSize: Number(Math.abs(d.delta).toFixed(2)),
      type: d.delta >= 0 ? "increase" : "decrease",
      rowCount: d.rowCount,
      sharePct: Number(((d.delta / denom) * 100).toFixed(1)),
      pValue: d.pValue,
    });
    running = next;
  }

  steps.push({
    name: periodBLabel.length > 18 ? "End Period" : periodBLabel,
    start: 0,
    end: Number(endTotal.toFixed(2)),
    delta: Number(endTotal.toFixed(2)),
    base: 0,
    barSize: Number(Math.abs(endTotal).toFixed(2)),
    type: "total",
    rowCount: groupB.length,
    sharePct: 100,
  });

  return {
    steps,
    periodALabel,
    periodBLabel,
    startTotal: Number(startTotal.toFixed(2)),
    endTotal: Number(endTotal.toFixed(2)),
    netDelta: Number(netDelta.toFixed(2)),
    netDeltaPct: startTotal !== 0 ? Number(((netDelta / Math.abs(startTotal)) * 100).toFixed(2)) : 0,
    dimensionCol,
    measureCol,
  };
}

export interface RootCauseDriver {
  dimension: string;
  segment: string;
  priorValue: number;
  currentValue: number;
  delta: number;
  contributionPct: number;
  pValue: number;
  significant: boolean;
}

export function computeRootCauseDrivers(
  rows: Record<string, unknown>[],
  dimensions: string[],
  measureCol: string,
  dateCol?: string | null,
  topN = 8
): RootCauseDriver[] {
  const results: RootCauseDriver[] = [];
  for (const dim of dimensions.slice(0, 6)) {
    const wf = computeWaterfallBridge(rows, dim, measureCol, dateCol, 6);
    if (!wf) continue;
    for (const step of wf.steps) {
      if (step.type === "start" || step.type === "total" || step.name === "Other segments") continue;
      results.push({
        dimension: dim,
        segment: step.name,
        priorValue: step.start,
        currentValue: step.end,
        delta: step.delta,
        contributionPct: step.sharePct,
        pValue: step.pValue ?? 1,
        significant: (step.pValue ?? 1) < 0.05,
      });
    }
  }
  return results.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, topN);
}

// ---------------------------------------------------------------------------
// 2. Cohort Retention Heatmap
// ---------------------------------------------------------------------------
export interface CohortMatrix {
  cohorts: string[];
  periods: number[];
  sizes: number[];
  values: Array<Array<number | null>>;
  mode: "observed" | "activity";
}

export function computeCohortRetention(
  rows: Record<string, unknown>[],
  segmentCol: string,
  dateCol: string | null,
  measureCol: string,
  granularity: "month" | "week" = "month"
): CohortMatrix | null {
  if (!rows.length || !segmentCol) return null;

  const toBucketKey = (raw: string): string => {
    if (!raw) return "";
    if (granularity === "month") return raw.slice(0, 7);
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return raw.slice(0, 10);
    const d = new Date(ms);
    const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((tmp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  };

  // Build cohort retention matrix directly from entity/segment presence across ordered time buckets
  if (dateCol) {
    const buckets = new Map<string, Set<string>>();
    const firstSeen = new Map<string, string>();
    const parsed = rows
      .map((r) => {
        const rawDate = toBucketKey(String(r[dateCol] ?? ""));
        const entity = String(r[segmentCol] ?? "").trim();
        return rawDate && entity ? { bucket: rawDate, entity } : null;
      })
      .filter((x): x is { bucket: string; entity: string } => Boolean(x))
      .sort((a, b) => a.bucket.localeCompare(b.bucket));

    const uniqueBuckets = Array.from(new Set(parsed.map((p) => p.bucket))).sort();
    if (uniqueBuckets.length >= 2) {
      const bucketIdx = new Map(uniqueBuckets.map((b, i) => [b, i]));
      for (const p of parsed) {
        if (!buckets.has(p.bucket)) buckets.set(p.bucket, new Set());
        buckets.get(p.bucket)!.add(p.entity);
        if (!firstSeen.has(p.entity)) firstSeen.set(p.entity, p.bucket);
      }

      const cohortGroups = new Map<string, Set<string>>();
      for (const [entity, cohort] of firstSeen.entries()) {
        if (!cohortGroups.has(cohort)) cohortGroups.set(cohort, new Set());
        cohortGroups.get(cohort)!.add(entity);
      }

      const cohorts = Array.from(cohortGroups.keys()).sort().slice(0, 8);
      const maxSpan = Math.min(8, uniqueBuckets.length);
      const periods = Array.from({ length: maxSpan }, (_, i) => i);
      const sizes = cohorts.map((c) => cohortGroups.get(c)?.size || 0);
      const values = cohorts.map((cohort) => {
        const startIdx = bucketIdx.get(cohort) ?? 0;
        const members = cohortGroups.get(cohort) || new Set<string>();
        return periods.map((offset) => {
          const targetBucket = uniqueBuckets[startIdx + offset];
          if (!targetBucket || members.size === 0) return null;
          const activeSet = buckets.get(targetBucket) || new Set<string>();
          let retained = 0;
          members.forEach((m) => {
            if (activeSet.has(m)) retained++;
          });
          return Number(((retained / members.size) * 100).toFixed(1));
        });
      });

      return { cohorts, periods, sizes, values, mode: "observed" };
    }
  }

  // Fallback when no multi-period dates exist: segment retention proxy using sorted numeric measure quantiles
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const key = String(r[segmentCol] ?? "Segment");
    const v = toFiniteNumber(r[measureCol]);
    if (!Number.isFinite(v)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(v);
  }
  const cohorts = Array.from(groups.keys()).slice(0, 6);
  if (cohorts.length === 0) return null;
  const thresholds = [0, 0.2, 0.4, 0.6, 0.8];
  const sizes = cohorts.map((c) => groups.get(c)?.length || 0);
  const values = cohorts.map((c) => {
    const vals = [...(groups.get(c) || [])].sort((a, b) => a - b);
    const maxV = vals[vals.length - 1] || 1;
    return thresholds.map((t) => {
      const above = vals.filter((v) => v >= maxV * t).length;
      return Number(((above / Math.max(1, vals.length)) * 100).toFixed(1));
    });
  });
  return { cohorts, periods: [0, 1, 2, 3, 4], sizes, values, mode: "activity" };
}

// ---------------------------------------------------------------------------
// 3. Funnel & Conversion Drop-Off with Two-Proportion z-Test Significance
// ---------------------------------------------------------------------------
export interface FunnelStage {
  stage: string;
  count: number;
  conversionFromTopPct: number;
  stepConversionPct: number;
  dropOffPct: number;
  pValue: number;
  significantDrop: boolean;
}

export function computeFunnelStats(
  rows: Record<string, unknown>[],
  stageCol: string,
  measureCol?: string
): FunnelStage[] {
  if (!rows.length || !stageCol) return [];
  const counts = new Map<string, number>();
  for (const r of rows) {
    const stage = String(r[stageCol] ?? "Unknown");
    const w = measureCol ? toFiniteNumber(r[measureCol]) : NaN;
    counts.set(stage, (counts.get(stage) || 0) + (Number.isFinite(w) && w > 0 ? w : 1));
  }
  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);
  if (!sorted.length) return [];
  const topVal = Math.max(1, sorted[0][1]);

  return sorted.map(([stage, count], idx) => {
    const prevCount = idx === 0 ? count : sorted[idx - 1][1];
    const stepConversionPct = prevCount > 0 ? (count / prevCount) * 100 : 0;
    const dropOffPct = 100 - stepConversionPct;
    // One-sample binomial score z-test testing whether stage drop-off significantly exceeds a 5% noise floor
    let pValue = 1;
    if (idx > 0 && prevCount > 0 && count < prevCount) {
      const pObs = Math.max(0, Math.min(1, count / prevCount));
      const pNull = 0.95; // 5% tolerable transition noise baseline
      const seNull = Math.sqrt((pNull * (1 - pNull)) / Math.max(1, prevCount));
      if (pObs < pNull && seNull > 0) {
        const z = (pNull - pObs) / seNull;
        pValue = Math.max(0, Math.min(1, 1 - normalCdf(z)));
      }
    }
    return {
      stage,
      count: Number(count.toFixed(0)),
      conversionFromTopPct: Number(((count / topVal) * 100).toFixed(1)),
      stepConversionPct: Number(stepConversionPct.toFixed(1)),
      dropOffPct: Number(Math.max(0, dropOffPct).toFixed(1)),
      pValue: Number(pValue.toFixed(4)),
      significantDrop: idx > 0 && dropOffPct >= 5 && pValue < 0.05,
    };
  });
}

// ---------------------------------------------------------------------------
// 4. Pareto (80/20)
// ---------------------------------------------------------------------------
export interface ParetoPoint {
  name: string;
  value: number;
  cumulativePct: number;
  sharePct: number;
  inVitalFew: boolean;
}

export function computeParetoData(
  rows: Record<string, unknown>[],
  categoryCol: string,
  measureCol: string,
  limit = 15
): { points: ParetoPoint[]; vitalFewCount: number; vitalFewPct: number; total: number } {
  const map = new Map<string, number>();
  for (const r of rows) {
    const key = String(r[categoryCol] ?? "Other");
    const v = toFiniteNumber(r[measureCol]);
    if (Number.isFinite(v)) {
      map.set(key, (map.get(key) || 0) + Math.max(0, v));
    }
  }
  const sorted = Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
  const total = sorted.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return { points: [], vitalFewCount: 0, vitalFewPct: 0, total: 0 };

  let running = 0;
  let vitalFewCount = 0;
  const points = sorted.map(([name, value]) => {
    const prevPct = (running / total) * 100;
    running += value;
    const cumulativePct = (running / total) * 100;
    const inVitalFew = prevPct < 80;
    if (inVitalFew) vitalFewCount++;
    return {
      name,
      value: Number(value.toFixed(2)),
      sharePct: Number(((value / total) * 100).toFixed(1)),
      cumulativePct: Number(Math.min(100, cumulativePct).toFixed(1)),
      inVitalFew,
    };
  });
  return {
    points,
    vitalFewCount,
    vitalFewPct: Number(((vitalFewCount / Math.max(1, points.length)) * 100).toFixed(1)),
    total: Number(total.toFixed(2)),
  };
}

// ---------------------------------------------------------------------------
// 5. Box Plot + Distribution Histogram + Tukey Outlier Flags
// ---------------------------------------------------------------------------
export interface DistributionStats {
  n: number;
  nullCount: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  std: number;
  iqr: number;
  lowerFence: number;
  upperFence: number;
  outlierCount: number;
  skewness: number;
  histogram: Array<{ bin: string; count: number; isOutlierBin: boolean; mid: number }>;
  kdeCurve: Array<{ x: number; density: number }>;
  outliers: number[];
}

export function computeDistributionBoxAndHist(
  rows: Record<string, unknown>[],
  col: string
): DistributionStats | null {
  const vals: number[] = [];
  let nullCount = 0;
  for (const r of rows) {
    const v = toFiniteNumber(r[col]);
    if (Number.isFinite(v)) vals.push(v);
    else nullCount++;
  }
  if (vals.length < 4) return null;
  vals.sort((a, b) => a - b);
  const n = vals.length;
  const min = vals[0];
  const max = vals[n - 1];
  const q1 = quantileSorted(vals, 0.25);
  const median = quantileSorted(vals, 0.5);
  const q3 = quantileSorted(vals, 0.75);
  const iqr = q3 - q1;
  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  const mean = vals.reduce((s, v) => s + v, 0) / n;
  const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1);
  const std = Math.sqrt(variance);
  const skewness =
    std > 0
      ? (n / Math.max(1, (n - 1) * (n - 2))) * vals.reduce((s, v) => s + ((v - mean) / std) ** 3, 0)
      : 0;

  const outliers = vals.filter((v) => v < lowerFence || v > upperFence);
  const binsCount = Math.max(6, Math.min(18, Math.ceil(Math.log2(n) + 1)));
  const span = max - min || 1;
  const width = span / binsCount;
  const histogram = Array.from({ length: binsCount }, (_, i) => {
    const lo = min + i * width;
    const hi = i === binsCount - 1 ? max + 1e-9 : min + (i + 1) * width;
    const count = vals.filter((v) => v >= lo && v < hi).length;
    const mid = (lo + hi) / 2;
    return {
      bin: lo >= 1000 ? `${(lo / 1000).toFixed(1)}k` : lo.toFixed(1),
      mid: Number(mid.toFixed(2)),
      count,
      isOutlierBin: mid < lowerFence || mid > upperFence,
    };
  });

  // Gaussian Kernel Density Estimate (Silverman's rule-of-thumb bandwidth) for Violin overlay
  const bw = Math.max(span * 0.06, 1.06 * (std || span * 0.25) * Math.pow(n, -0.2));
  const kdeSteps = 32;
  const invSqrt2Pi = 1 / Math.sqrt(2 * Math.PI);
  const kdeRaw = Array.from({ length: kdeSteps }, (_, i) => {
    const x = min + (i / (kdeSteps - 1)) * span;
    let sum = 0;
    for (let j = 0; j < n; j++) {
      const u = (x - vals[j]) / bw;
      sum += invSqrt2Pi * Math.exp(-0.5 * u * u);
    }
    return { x: Number(x.toFixed(2)), density: sum / (n * bw) };
  });
  const maxDensity = Math.max(1e-9, ...kdeRaw.map((p) => p.density));
  const kdeCurve = kdeRaw.map((p) => ({ x: p.x, density: Number((p.density / maxDensity).toFixed(4)) }));

  return {
    n,
    nullCount,
    min: Number(min.toFixed(2)),
    q1: Number(q1.toFixed(2)),
    median: Number(median.toFixed(2)),
    q3: Number(q3.toFixed(2)),
    max: Number(max.toFixed(2)),
    mean: Number(mean.toFixed(2)),
    std: Number(std.toFixed(2)),
    iqr: Number(iqr.toFixed(2)),
    lowerFence: Number(lowerFence.toFixed(2)),
    upperFence: Number(upperFence.toFixed(2)),
    outlierCount: outliers.length,
    skewness: Number(skewness.toFixed(3)),
    histogram,
    kdeCurve,
    outliers: outliers.slice(0, 20),
  };
}

// ---------------------------------------------------------------------------
// 6. Correlation Matrix Heatmap + Exact p-Values + FDR q-Values
// ---------------------------------------------------------------------------
export interface CorrelationCell {
  colX: string;
  colY: string;
  r: number;
  pValue: number;
  qValue: number;
  n: number;
  significantFdr: boolean;
}

export function computeCorrelationMatrix(
  rows: Record<string, unknown>[],
  numericCols: string[]
): { cols: string[]; cells: CorrelationCell[][] } {
  const cols = numericCols.slice(0, 8);
  const rawPairs: Array<{ i: number; j: number; r: number; p: number; n: number }> = [];
  const pList: number[] = [];

  for (let i = 0; i < cols.length; i++) {
    for (let j = 0; j < cols.length; j++) {
      if (i === j) {
        rawPairs.push({ i, j, r: 1, p: 0, n: rows.length });
        continue;
      }
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of rows) {
        const vx = toFiniteNumber(r[cols[i]]);
        const vy = toFiniteNumber(r[cols[j]]);
        if (Number.isFinite(vx) && Number.isFinite(vy)) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const n = xs.length;
      if (n < 3) {
        rawPairs.push({ i, j, r: 0, p: 1, n });
        if (i < j) pList.push(1);
        continue;
      }
      const mx = xs.reduce((s, v) => s + v, 0) / n;
      const my = ys.reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0, syy = 0;
      for (let k = 0; k < n; k++) {
        const dx = xs[k] - mx;
        const dy = ys[k] - my;
        sxy += dx * dy;
        sxx += dx * dx;
        syy += dy * dy;
      }
      const r = sxx > 0 && syy > 0 ? Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))) : 0;
      const t = Math.abs(r) >= 0.999999 ? 100 : Math.abs(r) * Math.sqrt((n - 2) / Math.max(1e-12, 1 - r * r));
      const p = studentTTwoTailedP(t, n - 2);
      rawPairs.push({ i, j, r, p, n });
      if (i < j) pList.push(p);
    }
  }

  const fdrUpper = benjaminiHochbergFdr(pList);
  const fdrMap = new Map<string, number>();
  let idx = 0;
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      fdrMap.set(`${i}:${j}`, fdrUpper[idx]);
      fdrMap.set(`${j}:${i}`, fdrUpper[idx]);
      idx++;
    }
  }

  const cells: CorrelationCell[][] = Array.from({ length: cols.length }, () => []);
  for (const item of rawPairs) {
    const q = item.i === item.j ? 0 : (fdrMap.get(`${item.i}:${item.j}`) ?? 1);
    cells[item.i][item.j] = {
      colX: cols[item.j],
      colY: cols[item.i],
      r: Number(item.r.toFixed(3)),
      pValue: Number(item.p.toFixed(4)),
      qValue: Number(q.toFixed(4)),
      n: item.n,
      significantFdr: item.i !== item.j && q < 0.05,
    };
  }
  return { cols, cells };
}

// ---------------------------------------------------------------------------
// 7. SPC Control Chart (±2σ / ±3σ Anomaly Bands)
// ---------------------------------------------------------------------------
export interface ControlChartPoint {
  name: string;
  value: number;
  mean: number;
  ucl2: number;
  lcl2: number;
  ucl3: number;
  lcl3: number;
  severity: "normal" | "warning" | "critical";
}

export function computeControlChart(
  points: Array<{ name: string; value: number }>
): { data: ControlChartPoint[]; mean: number; std: number; warningCount: number; criticalCount: number } {
  if (points.length < 3) {
    return { data: [], mean: 0, std: 0, warningCount: 0, criticalCount: 0 };
  }
  const vals = points.map((p) => p.value);
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  const std = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, vals.length - 1));
  let warningCount = 0;
  let criticalCount = 0;
  const data = points.map((p) => {
    const z = std > 0 ? Math.abs(p.value - mean) / std : 0;
    const severity: "normal" | "warning" | "critical" =
      z >= 3 ? "critical" : z >= 2 ? "warning" : "normal";
    if (severity === "warning") warningCount++;
    if (severity === "critical") criticalCount++;
    return {
      name: p.name,
      value: Number(p.value.toFixed(2)),
      mean: Number(mean.toFixed(2)),
      ucl2: Number((mean + 2 * std).toFixed(2)),
      lcl2: Number((mean - 2 * std).toFixed(2)),
      ucl3: Number((mean + 3 * std).toFixed(2)),
      lcl3: Number((mean - 3 * std).toFixed(2)),
      severity,
    };
  });
  return { data, mean: Number(mean.toFixed(2)), std: Number(std.toFixed(2)), warningCount, criticalCount };
}

// ---------------------------------------------------------------------------
// 8. Real ML Evaluation Diagnostics (ROC, PR, Calibration, Confusion, Residual Q-Q, Feature Impact)
// ---------------------------------------------------------------------------
export interface MlDiagnosticSuite {
  targetCol: string;
  featureCols: string[];
  rocCurve: Array<{ fpr: number; tpr: number; threshold: number }>;
  auc: number;
  prCurve: Array<{ recall: number; precision: number }>;
  calibrationCurve: Array<{ binCenter: number; meanPredicted: number; observedRate: number; count: number }>;
  brierScore: number;
  residualPoints: Array<{ fitted: number; residual: number; index: number }>;
  qqPoints: Array<{ theoretical: number; sample: number }>;
  r2: number;
  featureImpacts: Array<{ feature: string; correlation: number; absImpact: number; points: Array<{ val: number; impact: number }> }>;
  scoredRows: Array<{ yTrue: number; prob: number }>;
}

export function computeMlDiagnostics(
  rows: Record<string, unknown>[],
  targetCol: string,
  candidateFeatures: string[]
): MlDiagnosticSuite | null {
  const features = candidateFeatures.filter((c) => c !== targetCol).slice(0, 6);
  if (!targetCol || features.length === 0 || rows.length < 12) return null;

  const yRaw: number[] = [];
  const xMat: number[][] = [];
  for (const r of rows) {
    const y = toFiniteNumber(r[targetCol]);
    if (!Number.isFinite(y)) continue;
    const feats = features.map((f) => toFiniteNumber(r[f]));
    if (feats.some((v) => !Number.isFinite(v))) continue;
    yRaw.push(y);
    xMat.push(feats);
  }
  const n = yRaw.length;
  if (n < 12) return null;

  // Deterministic 75/25 holdout split so reported R², AUC, Brier & calibration reflect true out-of-sample performance
  const trainIdx: number[] = [];
  const testIdx: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i % 4 === 3) testIdx.push(i);
    else trainIdx.push(i);
  }
  const useHoldout = testIdx.length >= 6 && trainIdx.length >= features.length + 2;
  const fitIndices = useHoldout ? trainIdx : Array.from({ length: n }, (_, i) => i);
  const evalIndices = useHoldout ? testIdx : Array.from({ length: n }, (_, i) => i);
  const nFit = fitIndices.length;

  const yTrainMean = fitIndices.reduce((s, i) => s + yRaw[i], 0) / nFit;
  const yTrainSorted = fitIndices.map((i) => yRaw[i]).sort((a, b) => a - b);
  const yTrainMedian = quantileSorted(yTrainSorted, 0.5);
  const yTrainStd = Math.sqrt(fitIndices.reduce((s, i) => s + (yRaw[i] - yTrainMean) ** 2, 0) / Math.max(1, nFit - 1)) || 1;

  // Fit standardized predictor stats ONLY on training split (prevents data leakage)
  const p = features.length;
  const featureStats = features.map((f, j) => {
    const col = fitIndices.map((i) => xMat[i][j]);
    const mean = col.reduce((s, v) => s + v, 0) / nFit;
    const std = Math.sqrt(col.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, nFit - 1)) || 1;
    let cov = 0;
    for (let k = 0; k < nFit; k++) cov += (col[k] - mean) * (yRaw[fitIndices[k]] - yTrainMean);
    const corr = cov / Math.max(1e-9, (nFit - 1) * std * yTrainStd);
    return { feature: f, mean, std, corr };
  });

  // Solve multivariate Ridge Regression: (Z^T Z + lambda I) beta = Z^T y_centered
  const lambda = 1.0;
  const zTrain = fitIndices.map((i) =>
    features.map((_, j) => (xMat[i][j] - featureStats[j].mean) / featureStats[j].std)
  );
  const xtx: number[][] = Array.from({ length: p }, (_, r) =>
    Array.from({ length: p }, (_, c) => {
      let s = r === c ? lambda : 0;
      for (let k = 0; k < nFit; k++) s += zTrain[k][r] * zTrain[k][c];
      return s;
    })
  );
  const xty: number[] = Array.from({ length: p }, (_, r) => {
    let s = 0;
    for (let k = 0; k < nFit; k++) s += zTrain[k][r] * (yRaw[fitIndices[k]] - yTrainMean);
    return s;
  });

  // Gaussian elimination with partial pivoting for Ridge normal equations
  const aug = xtx.map((row, r) => [...row, xty[r]]);
  for (let i = 0; i < p; i++) {
    let pivot = i;
    for (let r = i + 1; r < p; r++) {
      if (Math.abs(aug[r][i]) > Math.abs(aug[pivot][i])) pivot = r;
    }
    if (pivot !== i) [aug[i], aug[pivot]] = [aug[pivot], aug[i]];
    const div = Math.abs(aug[i][i]) > 1e-12 ? aug[i][i] : 1e-12;
    for (let c = i; c <= p; c++) aug[i][c] /= div;
    for (let r = 0; r < p; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let c = i; c <= p; c++) aug[r][c] -= factor * aug[i][c];
    }
  }
  const ridgeBeta = aug.map((row) => (Number.isFinite(row[p]) ? row[p] : 0));

  // Evaluate on holdout split
  const scored = evalIndices.map((i) => {
    const zRow = features.map((_, j) => (xMat[i][j] - featureStats[j].mean) / featureStats[j].std);
    const predCentered = zRow.reduce((s, zv, j) => s + zv * ridgeBeta[j], 0);
    const fitted = yTrainMean + predCentered;
    const logit = Math.max(-20, Math.min(20, (predCentered / yTrainStd) * 2.0));
    const prob = 1 / (1 + Math.exp(-logit));
    const yTrue = yRaw[i] >= yTrainMedian ? 1 : 0;
    return { yTrue, yVal: yRaw[i], fitted, residual: yRaw[i] - fitted, prob };
  });

  // Out-of-sample R² (using evaluation split mean)
  const yEvalMean = scored.reduce((s, p) => s + p.yVal, 0) / Math.max(1, scored.length);
  const ssRes = scored.reduce((s, p) => s + p.residual ** 2, 0);
  const ssTot = scored.reduce((s, p) => s + (p.yVal - yEvalMean) ** 2, 0) || 1;
  const r2 = Math.max(-1, Math.min(1, 1 - ssRes / ssTot));

  // ROC & PR curves (with exact endpoints (0,0) and (1,1))
  const thresholds = Array.from({ length: 21 }, (_, k) => Number((k / 20).toFixed(2)));
  const positives = Math.max(1, scored.filter((s) => s.yTrue === 1).length);
  const negatives = Math.max(1, scored.length - positives);
  const rocCurve = thresholds
    .map((threshold) => {
      let tp = 0, fp = 0;
      for (const s of scored) {
        if (s.prob >= threshold) {
          if (s.yTrue === 1) tp++;
          else fp++;
        }
      }
      return {
        threshold,
        fpr: Number((fp / negatives).toFixed(3)),
        tpr: Number((tp / positives).toFixed(3)),
      };
    })
    .sort((a, b) => a.fpr - b.fpr || a.tpr - b.tpr);

  // Exact Mann-Whitney U rank-sum ROC-AUC (no artificial 0.50 floor!)
  const posScores = scored.filter((s) => s.yTrue === 1).map((s) => s.prob);
  const negScores = scored.filter((s) => s.yTrue === 0).map((s) => s.prob);
  let uSum = 0;
  for (const ps of posScores) {
    for (const ns of negScores) {
      if (ps > ns) uSum += 1;
      else if (ps === ns) uSum += 0.5;
    }
  }
  const auc = posScores.length > 0 && negScores.length > 0
    ? uSum / (posScores.length * negScores.length)
    : 0.5;

  const prCurve = thresholds
    .map((threshold) => {
      let tp = 0, fp = 0;
      for (const s of scored) {
        if (s.prob >= threshold) {
          if (s.yTrue === 1) tp++;
          else fp++;
        }
      }
      const recall = tp / positives;
      const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
      return { recall: Number(recall.toFixed(3)), precision: Number(precision.toFixed(3)) };
    })
    .sort((a, b) => a.recall - b.recall);

  // Calibration curve + Brier score (evaluated over holdout split)
  const brierScore = scored.reduce((s, p) => s + (p.prob - p.yTrue) ** 2, 0) / Math.max(1, scored.length);
  const calibrationCurve = Array.from({ length: 5 }, (_, b) => {
    const lo = b * 0.2;
    const hi = b === 4 ? 1.01 : (b + 1) * 0.2;
    const bucket = scored.filter((s) => s.prob >= lo && s.prob < hi);
    return {
      binCenter: Number((lo + 0.1).toFixed(2)),
      meanPredicted: bucket.length ? Number((bucket.reduce((s, p) => s + p.prob, 0) / bucket.length).toFixed(3)) : Number((lo + 0.1).toFixed(2)),
      observedRate: bucket.length ? Number((bucket.reduce((s, p) => s + p.yTrue, 0) / bucket.length).toFixed(3)) : 0,
      count: bucket.length,
    };
  }).filter((b) => b.count > 0);

  // Residuals & Normal Q-Q plot
  const resVals = scored.map((s) => s.residual).sort((a, b) => a - b);
  const resStd = Math.sqrt(resVals.reduce((s, v) => s + v * v, 0) / Math.max(1, resVals.length - 1)) || 1;
  const sampleStep = Math.max(1, Math.floor(resVals.length / 40));
  const qqPoints = resVals
    .filter((_, i) => i % sampleStep === 0)
    .map((sample, i, arr) => {
      const p = (i + 0.5) / arr.length;
      return { theoretical: Number(normalInvCdf(p).toFixed(3)), sample: Number((sample / resStd).toFixed(3)) };
    });

  const residualPoints = scored.slice(0, 120).map((s, index) => ({
    index,
    fitted: Number(s.fitted.toFixed(2)),
    residual: Number(s.residual.toFixed(2)),
  }));

  // Feature-impact beeswarm (standardized multivariate Ridge contribution across holdout observations)
  const featureImpacts = featureStats
    .map((fs, j) => ({
      feature: fs.feature,
      correlation: Number(fs.corr.toFixed(3)),
      absImpact: Number((Math.abs(ridgeBeta[j]) / yTrainStd).toFixed(3)),
      points: evalIndices.slice(0, 40).map((rowIdx) => {
        const zVal = (xMat[rowIdx][j] - fs.mean) / fs.std;
        return {
          val: Number(zVal.toFixed(2)),
          impact: Number(((ridgeBeta[j] * zVal) / yTrainStd).toFixed(3)),
        };
      }),
    }))
    .sort((a, b) => b.absImpact - a.absImpact);

  return {
    targetCol,
    featureCols: features,
    rocCurve,
    auc: Number(Math.max(0, Math.min(1, auc)).toFixed(3)),
    prCurve,
    calibrationCurve,
    brierScore: Number(brierScore.toFixed(4)),
    residualPoints,
    qqPoints,
    r2: Number(r2.toFixed(3)),
    featureImpacts,
    scoredRows: scored.map((s) => ({ yTrue: s.yTrue, prob: s.prob })),
  };
}

// ---------------------------------------------------------------------------
// 9. Data-Quality & Auto-Annotation Guardrails
// ---------------------------------------------------------------------------
export interface ChartDataQuality {
  totalRows: number;
  nullCellsPct: number;
  duplicateRows: number;
  outlierPct: number;
  qualityScore: number;
  status: "verified" | "warning" | "critical";
  warnings: string[];
}

export function computeChartDataQuality(
  rows: Record<string, unknown>[],
  activeCols: string[],
  numericTarget?: string
): ChartDataQuality {
  const totalRows = rows.length;
  if (totalRows === 0) {
    return { totalRows: 0, nullCellsPct: 0, duplicateRows: 0, outlierPct: 0, qualityScore: 0, status: "warning", warnings: ["No rows available"] };
  }
  const cols = activeCols.filter(Boolean);
  let nullCells = 0;
  const totalCells = Math.max(1, totalRows * Math.max(1, cols.length));
  const seen = new Set<string>();
  let duplicateRows = 0;

  for (const r of rows) {
    const sigParts: string[] = [];
    for (const c of cols) {
      const v = r[c];
      const norm = v === null || v === undefined ? "" : String(v).trim().toLowerCase();
      if (norm === "" || norm === "null" || norm === "nan" || norm === "n/a" || norm === "na" || norm === "none") {
        nullCells++;
      }
      sigParts.push(String(v ?? ""));
    }
    const sig = sigParts.join("|");
    if (seen.has(sig)) duplicateRows++;
    else seen.add(sig);
  }

  let outlierPct = 0;
  if (numericTarget) {
    const dist = computeDistributionBoxAndHist(rows, numericTarget);
    if (dist && dist.n > 0) outlierPct = Number(((dist.outlierCount / dist.n) * 100).toFixed(1));
  }

  const nullCellsPct = Number(((nullCells / totalCells) * 100).toFixed(1));
  const duplicatePct = totalRows > 0 ? (duplicateRows / totalRows) * 100 : 0;
  const warnings: string[] = [];
  if (nullCellsPct > 10) warnings.push(`${nullCellsPct}% missing values in active columns`);
  if (duplicateRows > totalRows * 0.05) warnings.push(`${duplicateRows} duplicate rows detected`);
  if (outlierPct > 8) warnings.push(`${outlierPct}% Tukey outliers in ${numericTarget}`);
  if (totalRows < 30) warnings.push(`Small sample (n = ${totalRows}) limits statistical reliability`);

  const samplePenalty = totalRows < 30 ? 12 : totalRows < 100 ? 5 : 0;
  const qualityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        100 -
          Math.min(45, nullCellsPct * 1.1) -
          Math.min(25, duplicatePct * 0.8) -
          Math.min(20, outlierPct * 0.7) -
          samplePenalty
      )
    )
  );

  const status: "verified" | "warning" | "critical" =
    qualityScore < 60 || nullCellsPct > 25 || duplicateRows > totalRows * 0.2
      ? "critical"
      : qualityScore < 85 || warnings.length > 0
        ? "warning"
        : "verified";

  return { totalRows, nullCellsPct, duplicateRows, outlierPct, qualityScore, status, warnings };
}

export function computeChartAnnotation(
  rows: Record<string, unknown>[],
  label: string,
  dimensionCol: string,
  measureCol: string
): string {
  const wf = computeWaterfallBridge(rows, dimensionCol, measureCol, null, 3);
  if (!wf) return `Computed directly across ${rows.length.toLocaleString()} rows.`;
  const topDriver = wf.steps.find((s) => s.type === "increase" || s.type === "decrease");
  const sigText =
    topDriver?.pValue !== undefined
      ? topDriver.pValue < 0.05
        ? `Welch p = ${topDriver.pValue.toFixed(3)} (significant)`
        : `Welch p = ${topDriver.pValue.toFixed(3)} (not significant)`
      : `n = ${wf.steps.reduce((s, x) => s + x.rowCount, 0)}`;
  const dir = wf.netDelta >= 0 ? "+" : "";
  return `${label}: ${dir}${wf.netDeltaPct}% shift (${sigText})${topDriver ? ` · Top driver: ${topDriver.name}` : ""}`;
}
