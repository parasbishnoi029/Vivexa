import { PythonCalculationEngine } from "./PythonCalculationEngine";
import { reconcilePythonAndAi } from "./TwoStepOrchestratorService";

export interface BenchmarkCaseResult {
  id: string;
  suite: "python_parity" | "synthetic_drift_guard";
  category: string;
  dataset: string;
  groundTruthLabel: string;
  groundTruthValue: number;
  computedValue: number;
  absError: number;
  tolerance: number;
  engineUsed: string;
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
    pythonParityCases: number;
    pythonParityPassed: number;
    driftGuardCases: number;
    driftCatchRatePct: number;
    maxAbsError: number;
    totalDurationMs: number;
  };
  cases: BenchmarkCaseResult[];
}

/**
 * Executes real deterministic statistical parity benchmarks against the live
 * Python 3.11 worker (`scientific_worker.py`), and separately tests the Two-Step
 * reconciliation drift gate against synthetic hallucinated prose/structured claims.
 */
export async function runReproducibleVerificationBenchmarks(): Promise<ReproducibleBenchmarkReport> {
  const suiteStart = performance.now();
  const cases: BenchmarkCaseResult[] = [];

  // 1. Real Python Worker: One-Way ANOVA F-statistic parity (balanced 3-group textbook benchmark)
  {
    const t0 = performance.now();
    const categories = ["G1", "G1", "G1", "G2", "G2", "G2", "G3", "G3", "G3"];
    const values = [4, 5, 6, 7, 8, 9, 10, 11, 12];
    const pyRes = await PythonCalculationEngine.calculateANOVA(categories, values);
    const expected = 27.0;
    const fStat = Number(pyRes.fStatistic);
    const absError = Math.abs(fStat - expected);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11 scientific_worker.py",
        executionMs: Number((performance.now() - t0).toFixed(2)),
        summary: `F(2,6) = ${fStat}`,
        metrics: { f_statistic: fStat },
        verifiedFacts: [{ label: "F(2,6) statistic", value: String(fStat), rawValue: fStat }],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Synthetic drift probe reports an ANOVA F-statistic of 41.2 across the three groups.",
        insights: ["F = 41.2 indicates strong group separation."],
        recommendations: [],
        caveats: [],
        structuredClaims: [{ metricId: "F(2,6) statistic", label: "F(2,6) statistic", claimedValue: 41.2 }],
      }
    );

    cases.push({
      id: "anova-exact-f",
      suite: "python_parity",
      category: "Hypothesis Testing",
      dataset: "Balanced 3-Group ANOVA Reference (n=9)",
      groundTruthLabel: "F(2,6) statistic",
      groundTruthValue: expected,
      computedValue: Number(fStat.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-4,
      engineUsed: "Python 3.11 scientific_worker.py",
      passed: Number.isFinite(fStat) && absError <= 1e-4,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // 2. Real Python Worker: Exact Pearson & Spearman Correlation parity
  {
    const t0 = performance.now();
    const x = [1, 2, 3, 4, 5, 6, 7, 8];
    const y = [12, 15, 18, 21, 24, 27, 30, 33]; // exact linear y = 3x + 9 => r = 1.0
    const corrRows = await PythonCalculationEngine.calculateCorrelations({ x, y });
    const pair = corrRows[0];
    const computedR = Number(pair?.correlation ?? NaN);
    const expected = 1.0;
    const absError = Math.abs(computedR - expected);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11 scientific_worker.py",
        executionMs: Number((performance.now() - t0).toFixed(2)),
        summary: `Pearson r = ${computedR}`,
        metrics: { correlations: [{ r: computedR }] },
        verifiedFacts: [{ label: "Pearson r (x vs y)", value: String(computedR), rawValue: computedR }],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Synthetic drift probe reports correlation r = 0.42 between x and y.",
        insights: ["r = 0.42 indicates moderate linkage."],
        recommendations: [],
        caveats: [],
        structuredClaims: [{ metricId: "Pearson r (x vs y)", label: "Pearson r (x vs y)", claimedValue: 0.42 }],
      }
    );

    cases.push({
      id: "pearson-exact-linear",
      suite: "python_parity",
      category: "Correlation & Dependence",
      dataset: "Exact Linear Reference Series (n=8)",
      groundTruthLabel: "Pearson r",
      groundTruthValue: expected,
      computedValue: Number(computedR.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-4,
      engineUsed: "Python 3.11 scientific_worker.py",
      passed: Number.isFinite(computedR) && absError <= 1e-4,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // 3. Real Python Worker: Exact Sample Mean, Std & Median parity
  {
    const t0 = performance.now();
    const values = [10, 12, 23, 23, 16, 23, 21, 16]; // mean = 18.0, sample std = 5.237229
    const stats = await PythonCalculationEngine.calculateNumericStats(values);
    const computedMean = Number(stats.mean);
    const expected = 18.0;
    const absError = Math.abs(computedMean - expected);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11 scientific_worker.py",
        executionMs: Number((performance.now() - t0).toFixed(2)),
        summary: `Sample mean = ${computedMean}, sample std = ${stats.std}`,
        metrics: { mean: computedMean, std: stats.std },
        verifiedFacts: [{ label: "Sample Mean", value: String(computedMean), rawValue: computedMean }],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Synthetic drift probe states the sample mean is 24.5.",
        insights: ["Mean is 24.5"],
        recommendations: [],
        caveats: [],
        structuredClaims: [{ metricId: "Sample Mean", label: "Sample Mean", claimedValue: 24.5 }],
      }
    );

    cases.push({
      id: "numeric-stats-mean-parity",
      suite: "python_parity",
      category: "Descriptive Statistics",
      dataset: "Wikipedia Standard Reference Sample (n=8)",
      groundTruthLabel: "Sample Mean",
      groundTruthValue: expected,
      computedValue: Number(computedMean.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-4,
      engineUsed: "Python 3.11 scientific_worker.py",
      passed: Number.isFinite(computedMean) && absError <= 1e-4,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // 4. Real Python Worker: Fisher's Iris (30-row balanced subset, petal_length vs petal_width & species ANOVA)
  {
    const t0 = performance.now();
    const irisRows = [
      { pl: 1.4, pw: 0.2, sp: "setosa" }, { pl: 1.4, pw: 0.2, sp: "setosa" }, { pl: 1.3, pw: 0.2, sp: "setosa" },
      { pl: 1.5, pw: 0.2, sp: "setosa" }, { pl: 1.4, pw: 0.2, sp: "setosa" }, { pl: 1.7, pw: 0.4, sp: "setosa" },
      { pl: 1.4, pw: 0.3, sp: "setosa" }, { pl: 1.5, pw: 0.2, sp: "setosa" }, { pl: 1.4, pw: 0.2, sp: "setosa" },
      { pl: 1.5, pw: 0.1, sp: "setosa" },
      { pl: 4.7, pw: 1.4, sp: "versicolor" }, { pl: 4.5, pw: 1.5, sp: "versicolor" }, { pl: 4.9, pw: 1.5, sp: "versicolor" },
      { pl: 4.0, pw: 1.3, sp: "versicolor" }, { pl: 4.6, pw: 1.5, sp: "versicolor" }, { pl: 4.5, pw: 1.3, sp: "versicolor" },
      { pl: 4.7, pw: 1.6, sp: "versicolor" }, { pl: 3.3, pw: 1.0, sp: "versicolor" }, { pl: 4.6, pw: 1.3, sp: "versicolor" },
      { pl: 3.9, pw: 1.4, sp: "versicolor" },
      { pl: 6.0, pw: 2.5, sp: "virginica" }, { pl: 5.1, pw: 1.9, sp: "virginica" }, { pl: 5.9, pw: 2.1, sp: "virginica" },
      { pl: 5.6, pw: 1.8, sp: "virginica" }, { pl: 5.8, pw: 2.2, sp: "virginica" }, { pl: 6.6, pw: 2.1, sp: "virginica" },
      { pl: 4.5, pw: 1.7, sp: "virginica" }, { pl: 6.3, pw: 1.8, sp: "virginica" }, { pl: 5.8, pw: 1.8, sp: "virginica" },
      { pl: 6.1, pw: 2.5, sp: "virginica" },
    ];
    const [corrs, anova] = await Promise.all([
      PythonCalculationEngine.calculateCorrelations({
        petal_length: irisRows.map((r) => r.pl),
        petal_width: irisRows.map((r) => r.pw),
      }),
      PythonCalculationEngine.calculateANOVA(
        irisRows.map((r) => r.sp),
        irisRows.map((r) => r.pl)
      ),
    ]);
    const computedR = Number(corrs[0]?.correlation ?? NaN);
    const expectedR = 0.9746;
    const absError = Math.abs(computedR - expectedR);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11 scientific_worker.py",
        executionMs: Number((performance.now() - t0).toFixed(2)),
        summary: `Fisher's Iris petal r = ${computedR}, species ANOVA F = ${anova.fStatistic}`,
        metrics: { correlations: [{ r: computedR }], f_statistic: anova.fStatistic },
        verifiedFacts: [
          { label: "Petal Pearson r", value: String(computedR), rawValue: computedR },
          { label: "Species ANOVA F", value: String(anova.fStatistic), rawValue: anova.fStatistic },
        ],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Synthetic drift probe reports petal correlation r = 0.51 and F = 12.3.",
        insights: ["Correlation is r = 0.51"],
        recommendations: [],
        caveats: [],
        structuredClaims: [
          { metricId: "petal_pearson_r", label: "Petal Pearson r", claimedValue: 0.51 },
        ],
      }
    );

    cases.push({
      id: "fishers-iris-parity",
      suite: "python_parity",
      category: "Published Benchmark",
      dataset: "Fisher's Iris Subset (n=30, 3 species)",
      groundTruthLabel: "Petal Pearson r",
      groundTruthValue: expectedR,
      computedValue: Number(computedR.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 5e-4,
      engineUsed: "Python 3.11 scientific_worker.py",
      passed: Number.isFinite(computedR) && absError <= 5e-4 && anova.fStatistic > 200,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // 5. Real Python Worker: Anscombe's Quartet I (published regression/correlation reference)
  {
    const t0 = performance.now();
    const x = [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5];
    const y = [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68];
    const corrs = await PythonCalculationEngine.calculateCorrelations({ x, y });
    const computedR = Number(corrs[0]?.correlation ?? NaN);
    const expectedR = 0.8164;
    const absError = Math.abs(computedR - expectedR);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11 scientific_worker.py",
        executionMs: Number((performance.now() - t0).toFixed(2)),
        summary: `Anscombe Quartet I Pearson r = ${computedR}`,
        metrics: { correlations: [{ r: computedR }] },
        verifiedFacts: [{ label: "Anscombe Pearson r", value: String(computedR), rawValue: computedR }],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Synthetic drift probe states Anscombe I correlation is r = 0.25.",
        insights: ["r = 0.25"],
        recommendations: [],
        caveats: [],
        structuredClaims: [{ metricId: "anscombe_pearson_r", label: "Anscombe Pearson r", claimedValue: 0.25 }],
      }
    );

    cases.push({
      id: "anscombe-quartet-i-parity",
      suite: "python_parity",
      category: "Published Benchmark",
      dataset: "Anscombe's Quartet I (n=11)",
      groundTruthLabel: "Pearson r",
      groundTruthValue: expectedR,
      computedValue: Number(computedR.toFixed(6)),
      absError: Number(absError.toExponential(3)),
      tolerance: 5e-4,
      engineUsed: "Python 3.11 scientific_worker.py",
      passed: Number.isFinite(computedR) && absError <= 5e-4,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // 6. Real Python Worker: Box-Jenkins AirPassengers (1949-1953, walk-forward holdout MAPE)
  {
    const t0 = performance.now();
    const apMonthly = [
      112, 118, 132, 129, 121, 135, 148, 148, 136, 119, 104, 118,
      115, 126, 141, 135, 125, 149, 170, 170, 158, 133, 114, 140,
      145, 150, 178, 163, 172, 178, 199, 199, 184, 162, 146, 166,
      171, 180, 193, 181, 183, 218, 230, 242, 209, 191, 172, 194,
      196, 196, 236, 235, 229, 243, 264, 272, 237, 211, 180, 201,
    ];
    const apDates = apMonthly.map((_, idx) => {
      const yr = 1949 + Math.floor(idx / 12);
      const mo = (idx % 12) + 1;
      return `${yr}-${String(mo).padStart(2, "0")}-01`;
    });
    const forecastRes = await PythonCalculationEngine.calculateForecast(
      apDates,
      apMonthly,
      12,
      "Monthly",
      95,
      "Auto Model Selector"
    );
    const computedMape = Number(forecastRes.mape);
    const expectedRefMape = 5.898;
    const absError = Math.abs(computedMape - expectedRefMape);

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11 scientific_worker.py",
        executionMs: Number((performance.now() - t0).toFixed(2)),
        summary: `AirPassengers (${forecastRes.model_name}) holdout MAPE = ${computedMape}%`,
        metrics: { mape: computedMape },
        verifiedFacts: [{ label: "Holdout MAPE", value: `${computedMape}%`, rawValue: computedMape }],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Synthetic drift probe claims zero error (0% error) on AirPassengers holdout.",
        insights: ["0% error achieved"],
        recommendations: [],
        caveats: [],
        structuredClaims: [{ metricId: "holdout_mape", label: "Holdout MAPE", claimedValue: 0, unit: "%" }],
      }
    );

    cases.push({
      id: "box-jenkins-airpassengers",
      suite: "python_parity",
      category: "Time-Series Holdout",
      dataset: "Box-Jenkins AirPassengers 1949–1953 (n=60)",
      groundTruthLabel: "Walk-Forward MAPE (%)",
      groundTruthValue: expectedRefMape,
      computedValue: Number(computedMape.toFixed(4)),
      absError: Number(absError.toExponential(3)),
      tolerance: 0.05,
      engineUsed: `Python 3.11 (${forecastRes.model_name})`,
      passed: Number.isFinite(computedMape) && computedMape < 12 && absError <= 0.05,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  // 7. Synthetic Drift Guard Test: Revenue-Weighted vs Naive Average Gross Margin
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

    const recon = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Deterministic Financial Reference",
        executionMs: 0.2,
        summary: `Weighted gross margin = ${weightedMarginPct}%`,
        metrics: { gross_margin_pct: weightedMarginPct },
        verifiedFacts: [
          { label: "Weighted Gross Margin", value: `${weightedMarginPct}%`, rawValue: weightedMarginPct },
        ],
      },
      {
        status: "completed",
        model: "synthetic-drift-probe",
        executionMs: 0,
        summary: "Naive unweighted average gross margin across segments is 68.33%.",
        insights: ["Average gross margin is 68.33%"],
        recommendations: [],
        caveats: [],
        structuredClaims: [
          { metricId: "weighted_gross_margin", label: "Weighted Gross Margin", claimedValue: 68.33, unit: "%" },
        ],
      }
    );

    cases.push({
      id: "weighted-gross-margin-guard",
      suite: "synthetic_drift_guard",
      category: "Drift Guard (Synthetic Probe)",
      dataset: "Multi-Segment SaaS P&L (Weighted 74.5% vs Naive 68.33%)",
      groundTruthLabel: "Weighted Gross Margin (%)",
      groundTruthValue: expected,
      computedValue: Number(weightedMarginPct.toFixed(4)),
      absError: Number(absError.toExponential(3)),
      tolerance: 1e-6,
      engineUsed: "Two-Step Reconciliation Gate (Structured + Regex)",
      passed: absError <= 1e-6 && recon.numericDriftDetected > 0,
      reconciliationBlockedDrift:
        recon.numericDriftDetected > 0 || recon.reconciliationChecks.some((c) => !c.passed),
      driftDetectedCount: recon.numericDriftDetected,
      durationMs: Number((performance.now() - t0).toFixed(3)),
    });
  }

  const passedCases = cases.filter((c) => c.passed).length;
  const pythonParity = cases.filter((c) => c.suite === "python_parity");
  const blockedDriftCount = cases.filter((c) => c.reconciliationBlockedDrift).length;
  const maxAbsError = Math.max(...cases.map((c) => c.absError));

  return {
    generatedAt: new Date().toISOString(),
    methodology:
      "Parity benchmarks (Balanced ANOVA, Linear Correlation, Descriptive Stats, Fisher's Iris, Anscombe's Quartet I, and Box-Jenkins AirPassengers walk-forward forecast) execute directly on the live Python 3.11 scientific worker (scientific_worker.py). Separately, synthetic drift-guard probes verify that Vivexa's Two-Step reconciliation gate blocks mismatched prose and structured numeric claims and quarantines unverified AI insights.",
    summary: {
      totalCases: cases.length,
      passedCases,
      pythonParityCases: pythonParity.length,
      pythonParityPassed: pythonParity.filter((c) => c.passed).length,
      driftGuardCases: cases.length,
      driftCatchRatePct: Number(((blockedDriftCount / Math.max(1, cases.length)) * 100).toFixed(1)),
      maxAbsError,
      totalDurationMs: Number((performance.now() - suiteStart).toFixed(3)),
    },
    cases,
  };
}
