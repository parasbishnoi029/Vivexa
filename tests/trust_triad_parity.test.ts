import assert from "node:assert/strict";
import { profileDataset } from "../src/lib/dataEngine";
import { PythonCalculationEngine } from "../server/services/PythonCalculationEngine";
import {
  auditDirectionAndSizeClaims,
  renderFactTemplate,
} from "../server/services/factTemplateRenderer";
import {
  buildCanonicalExportSnapshot,
  verifyExportMatchesFacts,
} from "../src/lib/exportFactMatcher";

/**
 * 4-Metric Trust Triad Verification Suite (CI):
 * Tracks:
 *  - wrongValues
 *  - unsupportedClaims
 *  - wronglyRejectedValid (false positives!)
 *  - failedAnalyses
 */
async function run() {
  let wrongValues = 0;
  let unsupportedClaims = 0;
  let wronglyRejectedValid = 0;
  let failedAnalyses = 0;

  // =========================================================================
  // PILLAR 1: TypeScript vs Python Parity (same answers on identical rows)
  // =========================================================================
  const parityDatasets: Array<{ name: string; rows: Record<string, any>[]; numericCol: string }> = [
    {
      name: "Clean Monthly Finance",
      numericCol: "revenue",
      rows: [
        { month: "2026-01-01", revenue: 100000, cost: 40000 },
        { month: "2026-02-01", revenue: 120000, cost: 45000 },
        { month: "2026-03-01", revenue: 110000, cost: 42000 },
        { month: "2026-04-01", revenue: 140000, cost: 50000 },
        { month: "2026-05-01", revenue: 130000, cost: 48000 },
        { month: "2026-06-01", revenue: 150000, cost: 52000 },
        { month: "2026-07-01", revenue: 160000, cost: 55000 },
        { month: "2026-08-01", revenue: 155000, cost: 54000 },
        { month: "2026-09-01", revenue: 170000, cost: 60000 },
        { month: "2026-10-01", revenue: 180000, cost: 62000 },
      ],
    },
    {
      name: "Messy Nulls + Duplicates + Negatives",
      numericCol: "profit",
      rows: [
        { date: "2026-01-01", profit: 500, units: 10 },
        { date: "2026-01-01", profit: 500, units: 10 }, // duplicate
        { date: "2026-01-02", profit: null, units: 12 }, // null
        { date: "2026-01-03", profit: -200, units: 8 }, // negative
        { date: "2026-01-04", profit: 300, units: 9 },
        { date: "2026-01-05", profit: 750, units: 15 },
        { date: "2026-01-06", profit: 420, units: 11 },
        { date: "2026-01-07", profit: -50, units: 6 },
        { date: "2026-01-08", profit: 600, units: 14 },
        { date: "2026-01-09", profit: 180, units: 7 },
      ],
    },
  ];

  for (const ds of parityDatasets) {
    try {
      const tsProfile = profileDataset(ds.rows, ds.name);
      const pySummary = await PythonCalculationEngine.computeDatasetSummary({
        datasetName: ds.name,
        rows: ds.rows,
      });

      const tsCol = tsProfile.columns.find((c) => c.name === ds.numericCol)?.numericStats;
      const pyCol = pySummary.numericSummaries?.[ds.numericCol];

      if (!tsCol || !pyCol) {
        failedAnalyses++;
        console.error(`[FAIL] Missing stats for ${ds.name}.${ds.numericCol}`);
        continue;
      }

      const checks: Array<[string, number, number, number]> = [
        ["totalRows", tsProfile.totalRows, pySummary.totalRows, 0],
        ["duplicateRows", tsProfile.duplicateRowsCount, pySummary.duplicateRows, 0],
        ["mean", tsCol.mean, pyCol.mean, 1e-2],
        ["median", tsCol.median, pyCol.median, 1e-2],
        ["std", tsCol.std, pyCol.std, 1e-2],
        ["min", tsCol.min, pyCol.min, 1e-6],
        ["max", tsCol.max, pyCol.max, 1e-6],
      ];

      for (const [metric, tsVal, pyVal, tol] of checks) {
        if (Math.abs(tsVal - pyVal) > tol) {
          wrongValues++;
          console.error(`[PARITY MISMATCH] ${ds.name}.${ds.numericCol}.${metric}: TS=${tsVal} vs PY=${pyVal}`);
        }
      }
    } catch (err: any) {
      failedAnalyses++;
      console.error(`[ERROR] Parity test ${ds.name}:`, err?.message || err);
    }
  }

  // =========================================================================
  // PILLAR 2: Word-level Claim Checks (Unsupported + False Positives!)
  // =========================================================================
  const badWordCases = [
    { name: "Written-out percentage", text: "Margin improved by fifty percent.", metrics: {} },
    { name: "Written-out multiplier", text: "Volume grew two times over.", metrics: {} },
    { name: "Unbacked doubled", text: "Revenue doubled.", metrics: { projectedDeltaPct: 12 } },
    { name: "Opposite direction", text: "Revenue rose sharply.", metrics: { projectedDeltaPct: -15 } },
    { name: "Unbacked halved", text: "Churn halved.", metrics: { projectedDeltaPct: -10 } },
    { name: "Unbacked comparison", text: "Enterprise was higher than SMB.", metrics: {} },
  ];

  for (const bc of badWordCases) {
    const res = auditDirectionAndSizeClaims(bc.text, [], bc.metrics);
    if (res.unverifiedClaims.length === 0) {
      unsupportedClaims++;
      console.error(`[MISSED UNSUPPORTED] ${bc.name}: "${bc.text}"`);
    }
  }

  // Valid Python-backed claims & harmless prose MUST NOT be wrongly rejected!
  const validWordCases = [
    {
      name: "Benign double-check instruction",
      text: "Please double-check the invoice dates before closing.",
      facts: [],
      metrics: {},
      useTemplate: true,
    },
    {
      name: "Valid rose (+20%)",
      text: "Revenue rose.",
      facts: [{ label: "Projected Trend", value: "rose", direction: "rose" as const }],
      metrics: { projectedDeltaPct: 20 },
      useTemplate: false,
    },
    {
      name: "Valid fell (-15%)",
      text: "Revenue fell.",
      facts: [{ label: "Projected Trend", value: "fell", direction: "fell" as const }],
      metrics: { projectedDeltaPct: -15 },
      useTemplate: false,
    },
    {
      name: "Valid doubled (+100%)",
      text: "Bookings doubled.",
      facts: [],
      metrics: { projectedDeltaPct: 100 },
      useTemplate: false,
    },
    {
      name: "Valid halved (-50%)",
      text: "Latency halved.",
      facts: [],
      metrics: { projectedDeltaPct: -50 },
      useTemplate: false,
    },
    {
      name: "Valid flat (0%)",
      text: "Headcount remained flat.",
      facts: [],
      metrics: { projectedDeltaPct: 0 },
      useTemplate: false,
    },
    {
      name: "Valid comparison with Python ranking fact",
      text: "Enterprise is the largest segment.",
      facts: [{ label: "Largest Segment", value: "Enterprise", formula: "argmax(revenue by segment)" }],
      metrics: {},
      useTemplate: false,
    },
  ];

  for (const vc of validWordCases) {
    if (vc.useTemplate) {
      try {
        renderFactTemplate(vc.text, {});
      } catch (err: any) {
        wronglyRejectedValid++;
        console.error(`[FALSE POSITIVE TEMPLATE] ${vc.name}:`, err?.message);
      }
    } else {
      const res = auditDirectionAndSizeClaims(vc.text, vc.facts, vc.metrics);
      if (res.unverifiedClaims.length > 0) {
        wronglyRejectedValid++;
        console.error(`[FALSE POSITIVE WORD] ${vc.name}:`, res.unverifiedClaims.map((c) => c.reason));
      }
    }
  }

  // =========================================================================
  // PILLAR 3: Export Matching (No fake fallback numbers in PDF/PPT snapshot)
  // =========================================================================
  const bareReport = {
    title: "Monthly Finance Review",
    content: {
      dataset_name: "tiny_close.csv",
      twoStepPipeline: {
        step1_python: {
          metrics: { totalRows: 12, totalCols: 3, completenessPct: 95, duplicateRows: 1 },
          verifiedFacts: [
            { id: "total_revenue", label: "Total Revenue", value: "$125,000", rawValue: 125000 },
            { id: "total_rows", label: "Total Rows", value: "12", rawValue: 12 },
          ],
        },
        final_result: {
          tracedSummaryLabel: "2 of 2 numbers traced",
          datasetHash: "sha256:abc123",
        },
      },
    },
  };

  const snap = buildCanonicalExportSnapshot(bareReport);
  if (snap.realConfidenceMatrix.length !== 0 || snap.realAnomalies.length !== 0 || snap.realHygiene !== null) {
    wrongValues++;
    console.error("[EXPORT LEAK] Canonical export snapshot fabricated empty-report fallback data!");
  }

  const goodExportCheck = verifyExportMatchesFacts("Total revenue was $125,000 across 12 rows.", snap);
  if (!goodExportCheck.passed) {
    wronglyRejectedValid++;
    console.error("[EXPORT FALSE POSITIVE] Valid export text rejected:", goodExportCheck.unmatchedTokens);
  }

  const staleExportCheck = verifyExportMatchesFacts("Total revenue was $125,000 with $1,800,000 ROI gains.", snap);
  if (staleExportCheck.passed || !staleExportCheck.unmatchedTokens.includes("$1,800,000")) {
    unsupportedClaims++;
    console.error("[EXPORT MISSED FAKE] Failed to catch invented $1,800,000 ROI figure!");
  }

  console.log(
    `[TRUST TRIAD 4-METRIC SCOREBOARD] wrongValues=${wrongValues}, unsupportedClaims=${unsupportedClaims}, wronglyRejectedValid=${wronglyRejectedValid}, failedAnalyses=${failedAnalyses}`
  );
  assert.equal(wrongValues, 0, `Expected 0 wrong values, got ${wrongValues}`);
  assert.equal(unsupportedClaims, 0, `Expected 0 unsupported claims, got ${unsupportedClaims}`);
  assert.equal(wronglyRejectedValid, 0, `Expected 0 wrongly rejected valid answers, got ${wronglyRejectedValid}`);
  assert.equal(failedAnalyses, 0, `Expected 0 failed analyses, got ${failedAnalyses}`);
  console.log("ALL TRUST TRIAD PARITY, WORD-CLAIM, FALSE-POSITIVE & EXPORT-MATCH CHECKS PASSED.");
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
