import { reconcilePythonAndAi } from "./TwoStepOrchestratorService";

export interface BenchmarkCaseResult {
  id: string;
  category: string;
  dataset: string;
  groundTruthLabel: string;
  groundTruthValue: number;
  computedValue: number;
  absError: number;
  tolerance: number;
  passed: boolean;
  reconciliationBlockedDrift: boolean;
  driftDetectedCount: number;
  durationMs: number;
}

export interface ReproducibleBenchmarkReport {
  generatedAt: string;
  methodology: string;
  summary: {
    totalCases: number;
    passedCases: number;
    driftCatchRatePct: number;
    maxAbsError: number;
    totalDurationMs: number;
  };
  cases: BenchmarkCaseResult[];
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
}

function sampleVariance(xs: number[]): number {
  const m = mean(xs);
  return xs.reduce((acc, x) => acc + (x - m) ** 2, 0) / Math.max(1, xs.length - 1);
}

function olsSlopeIntercept(x: number[], y: number[]): { slope: number; intercept: number; r2: number } {
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let den = 0;
  for (let i = 0; i < x.length; i++) {
    num += (x[i] - mx) * (y[i] - my);
    den += (x[i] - mx) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = my - slope * mx;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < x.length; i++) {
    const pred = slope * x[i] + intercept;
    ssRes += (y[i] - pred) ** 2;
    ssTot += (y[i] - my) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return { slope, intercept, r2 };
}

export function runReproducibleVerificationBenchmarks(): ReproducibleBenchmarkReport {
  const suiteStart = performance.now();
  const cases: BenchmarkCaseResult[] = [];

  // Case 1: One-Way ANOVA F-statistic exact parity (textbook 3-group benchmark)
  {
    const t0 = performance.now();
    const g1 = [4, 5, 6];
    const g2 = [7, 8, 9];
    const g3 = [10, 11, 12];
    const groups = [g1, g2, g3];
    const all = groups.flat();
    const grandMean = mean(all);
    const ssBetween = groups.reduce((acc, g) => acc + g.length * (mean(g) - grandMean) ** 2, 0);
    const ssWithin = groups.reduce((acc, g) => {
      const gm = mean(g);
      return acc + g.reduce((s, v) => s + (v - gm) ** 2, 0);
    }, 0);
    const fStat = (ssBetween / (groups.length - 1)) / (ssWithin / (all.length - groups.length));
    const expected = 27.0;
    const absError = Math.abs(fStat - expected);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Deterministic Benchmark Reference",
        executionMs: 0.2,
        summary: `F(2,6) = ${fStat}`,
        metrics: { f_statistic: fStat },
        verifiedFacts: [{ label: "F(2,6) statistic", value: String(fStat), rawValue: fStat }],
      },
      {
        status: "completed",
        model: "benchmark-drift-probe",
        executionMs: 0,
        summary: "Ungrounded analysis reports an ANOVA F-statistic of 41.2 across the three groups.",
        insights: ["F = 41.2 indicates strong group separation."],
        recommendations: [],
        caveats: [],
      }
    );

    cases.push({
      id: "anova-exact-f",
      category: "Hypothesis Testing",
      dataset: "Balanced 3-Group ANOVA Reference (n=9)",
      groundTruthLabel: "F(2,6) statistic",
      groundTruthValue: expected,
      computedValue: Number(fStat.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-6,
      passed: absError <= 1e-6,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // Case 2: Welch Two-Sample Mean Difference
  {
    const t0 = performance.now();
    const control = [102, 98, 100, 104, 96, 100];
    const treatment = [115, 118, 112, 121, 114, 116];
    const diff = mean(treatment) - mean(control);
    const se = Math.sqrt(sampleVariance(treatment) / treatment.length + sampleVariance(control) / control.length);
    const tStat = diff / se;
    const expected = 16.0;
    const absError = Math.abs(diff - expected);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Deterministic Benchmark Reference",
        executionMs: 0.2,
        summary: `Lift = ${diff}, t = ${tStat.toFixed(4)}`,
        metrics: { mean_diff: diff, t_stat: Number(tStat.toFixed(4)) },
        verifiedFacts: [{ label: "Treatment vs Control lift", value: `${diff}`, rawValue: diff }],
      },
      {
        status: "completed",
        model: "benchmark-drift-probe",
        executionMs: 0,
        summary: "Ungrounded probe mistakenly rounded lift to 24.5 units.",
        insights: ["Lift was 24.5 units"],
        recommendations: [],
        caveats: [],
      }
    );

    cases.push({
      id: "welch-lift-parity",
      category: "Causal / A-B Testing",
      dataset: "SaaS Pricing Cohort Experiment (n=12)",
      groundTruthLabel: "Treatment vs Control lift",
      groundTruthValue: expected,
      computedValue: Number(diff.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-6,
      passed: absError <= 1e-6,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // Case 3: OLS Regression Slope & R²
  {
    const t0 = performance.now();
    const x = [1, 2, 3, 4, 5, 6, 7, 8];
    const y = [12, 15, 18, 21, 24, 27, 30, 33];
    const { slope, r2 } = olsSlopeIntercept(x, y);
    const expected = 3.0;
    const absError = Math.abs(slope - expected) + Math.abs(r2 - 1.0);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Deterministic Benchmark Reference",
        executionMs: 0.2,
        summary: `Slope = ${slope}, R² = ${r2}`,
        metrics: { slope, r_squared: r2 },
        verifiedFacts: [{ label: "OLS slope", value: String(slope), rawValue: slope }],
      },
      {
        status: "completed",
        model: "benchmark-drift-probe",
        executionMs: 0,
        summary: "Ungrounded regression output reports a slope of 4.8 per unit period.",
        insights: ["Slope = 4.8"],
        recommendations: [],
        caveats: [],
      }
    );

    cases.push({
      id: "ols-exact-linear",
      category: "Regression Modeling",
      dataset: "Unit Revenue Elasticity Reference Series (n=8)",
      groundTruthLabel: "OLS slope (R²=1.0)",
      groundTruthValue: expected,
      computedValue: Number(slope.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-6,
      passed: absError <= 1e-6,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // Case 4: Gross Margin Aggregation (Revenue-Weighted vs Naive Average)
  {
    const t0 = performance.now();
    const rows = [
      { revenue: 1_000_000, cogs: 250_000 },
      { revenue: 200_000, cogs: 100_000 },
      { revenue: 800_000, cogs: 160_000 },
    ];
    const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
    const totalCogs = rows.reduce((s, r) => s + r.cogs, 0);
    const weightedMarginPct = ((totalRev - totalCogs) / totalRev) * 100; // 74.5%
    const expected = 74.5;
    const absError = Math.abs(weightedMarginPct - expected);

    // Classic raw-LLM error: taking unweighted average (75+50+80)/3 = 68.33%
    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Deterministic Benchmark Reference",
        executionMs: 0.2,
        summary: `Weighted gross margin = ${weightedMarginPct}%`,
        metrics: { gross_margin_pct: weightedMarginPct },
        verifiedFacts: [{ label: "Weighted Gross Margin", value: `${weightedMarginPct}%`, rawValue: weightedMarginPct }],
      },
      {
        status: "completed",
        model: "benchmark-drift-probe",
        executionMs: 0,
        summary: "Naive average gross margin across segments is 68.33%.",
        insights: ["Average gross margin is 68.33%"],
        recommendations: [],
        caveats: [],
      }
    );

    cases.push({
      id: "weighted-gross-margin",
      category: "Financial Accuracy",
      dataset: "Multi-Segment SaaS P&L (Weighted Margin vs Naive Avg)",
      groundTruthLabel: "Weighted Gross Margin (%)",
      groundTruthValue: expected,
      computedValue: Number(weightedMarginPct.toFixed(4)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-6,
      passed: absError <= 1e-6,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  const passedCases = cases.filter((c) => c.passed).length;
  const blockedDriftCount = cases.filter((c) => c.reconciliationBlockedDrift).length;
  const maxAbsError = Math.max(...cases.map((c) => c.absError));

  return {
    generatedAt: new Date().toISOString(),
    methodology:
      "Every request executes live deterministic reference computations and runs each result through Vivexa's Two-Step reconciliation gate against a deliberate numeric drift probe (naive unweighted average margin, wrong F-statistic, hallucinated slope, wrong experiment lift).",
    summary: {
      totalCases: cases.length,
      passedCases,
      driftCatchRatePct: Number(((blockedDriftCount / Math.max(1, cases.length)) * 100).toFixed(1)),
      maxAbsError,
      totalDurationMs: Number((performance.now() - suiteStart).toFixed(3)),
    },
    cases,
  };
}
