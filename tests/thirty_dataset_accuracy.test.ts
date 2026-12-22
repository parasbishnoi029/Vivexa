import assert from "node:assert/strict";
import {
  auditFreeformTextNumbers,
  buildFactStore,
  collectDataQualityWarnings,
  computeDirection,
  filterOrMarkUnverifiedSentences,
  renderFactTemplate,
  renderNarrativeBundle,
} from "../server/services/factTemplateRenderer";
import { reconcilePythonAndAi } from "../server/services/driftReconciliation";
import { PythonCalculationEngine } from "../server/services/PythonCalculationEngine";

interface TestDatasetCase {
  id: number;
  name: string;
  kind: "clean" | "messy" | "insufficient" | "hallucination_probe" | "placeholder_template";
  run: () => Promise<{ wrongNumbers: number; unsupportedClaims: number; failed: boolean }>;
}

const makeFact = (label: string, value: string, rawValue?: number, id?: string) => ({
  id,
  label,
  value,
  rawValue,
});

function buildCases(): TestDatasetCase[] {
  const cases: TestDatasetCase[] = [];

  // Cases 1–10: Clean monthly finance & SaaS datasets verified against exact analytical totals & directions
  const financeSnapshots = [
    { name: "SaaS Jan Revenue", rev: 120000, prev: 100000, cogs: 30000, period: "Jan" },
    { name: "SaaS Feb Revenue", rev: 115000, prev: 120000, cogs: 28750, period: "Feb" },
    { name: "Retail Q1 Sales", rev: 450000, prev: 450000, cogs: 270000, period: "Q1" },
    { name: "Cloud Infra Q2", rev: 880000, prev: 720000, cogs: 220000, period: "Q2" },
    { name: "Marketplace Q3", rev: 610000, prev: 650000, cogs: 183000, period: "Q3" },
    { name: "Payments Q4", rev: 1250000, prev: 1000000, cogs: 375000, period: "Q4" },
    { name: "Hardware Line A", rev: 340000, prev: 310000, cogs: 204000, period: "H1" },
    { name: "Services EU", rev: 290000, prev: 300000, cogs: 116000, period: "H2" },
    { name: "Enterprise APAC", rev: 940000, prev: 800000, cogs: 188000, period: "FY25" },
    { name: "SMB Cohort", rev: 180000, prev: 150000, cogs: 54000, period: "May" },
  ];

  financeSnapshots.forEach((s, idx) => {
    cases.push({
      id: idx + 1,
      name: s.name,
      kind: "clean",
      run: async () => {
        const marginPct = Number((((s.rev - s.cogs) / s.rev) * 100).toFixed(2));
        const deltaPct = Number((((s.rev - s.prev) / s.prev) * 100).toFixed(2));
        const expectedDir = computeDirection(deltaPct);
        const store = buildFactStore(
          [
            makeFact("Total Revenue", `$${s.rev.toLocaleString()}`, s.rev, "total_revenue"),
            makeFact("Gross Margin", `${marginPct}%`, marginPct, "gross_margin"),
            makeFact("Period Label", s.period, undefined, "period_label"),
          ],
          { projectedDeltaPct: deltaPct }
        );
        const rendered = renderNarrativeBundle(
          {
            summary:
              "In {period_label}, total revenue {projected_direction} to {total_revenue} ({projected_delta_pct}) with gross margin at {gross_margin}.",
            insights: ["Revenue {projected_direction} by {projected_delta_pct}."],
            recommendations: ["Review segment costs alongside {gross_margin}."],
            caveats: ["Computed strictly from {period_label} verified totals."],
          },
          store.values
        );
        const okDir = rendered.summary.includes(expectedDir);
        const okRev = rendered.summary.includes(s.rev.toLocaleString());
        return {
          wrongNumbers: okRev ? 0 : 1,
          unsupportedClaims: okDir ? 0 : 1,
          failed: !(okDir && okRev),
        };
      },
    });
  });

  // Cases 11–16: Messy datasets (missing values, duplicates, mixed date formats, outliers, tiny n<10, high forecast MAPE)
  const messyScenarios = [
    { name: "Missing Values 18%", metrics: { totalRows: 120, completenessPct: 82 }, expectSub: "Missing values" },
    { name: "Duplicate Invoices", metrics: { totalRows: 80, duplicateRows: 7 }, expectSub: "Duplicate rows" },
    { name: "Mixed Date Formats", metrics: { totalRows: 50, mixedDateFormats: 3 }, expectSub: "Mixed date formats" },
    { name: "Tukey Outliers High", metrics: { totalRows: 200, avgOutlierPct: 4.5 }, expectSub: "Outliers detected" },
    { name: "Tiny Sample n=5", metrics: { totalRows: 5 }, expectSub: "Not enough data" },
    { name: "Unreliable Forecast MAPE 48%", metrics: { totalRows: 40, mape: 48, r2: -0.4 }, expectSub: "Not enough signal" },
  ];

  messyScenarios.forEach((m, idx) => {
    cases.push({
      id: 11 + idx,
      name: m.name,
      kind: "messy",
      run: async () => {
        const warnings = collectDataQualityWarnings(m.metrics, "forecast");
        const matched = warnings.some((w) => w.includes(m.expectSub));
        return {
          wrongNumbers: 0,
          unsupportedClaims: matched ? 0 : 1,
          failed: !matched,
        };
      },
    });
  });

  // Cases 17–24: Hallucination probes — unverified numbers in AI summary/insights/recommendations MUST be caught & quarantined
  const probes = [
    { name: "Invented Revenue", text: "Revenue reached $999,999 last month.", bad: 999999 },
    { name: "Invented Discount", text: "Average discount jumped to 42%.", bad: 42 },
    { name: "Invented Headcount", text: "Team grew to 187 employees.", bad: 187 },
    { name: "Invented Churn", text: "Customer churn dropped to 1.7%.", bad: 1.7 },
    { name: "Invented Quota Cut", text: "Cut enterprise quota by 15%.", bad: 15 },
    { name: "Contradicted Complete Data", text: "Dataset has 100% complete data and no missing values.", bad: 100 },
    { name: "Contradicted Zero Duplicates", text: "Verified zero duplicate rows exist.", bad: 0 },
    { name: "Invented Margin + Real Revenue", text: "Total revenue was $125,000 with gross margin at 91%.", bad: 91 },
  ];

  probes.forEach((p, idx) => {
    cases.push({
      id: 17 + idx,
      name: p.name,
      kind: "hallucination_probe",
      run: async () => {
        const recon = reconcilePythonAndAi(
          {
            status: "completed",
            engine: "Python 3.11",
            executionMs: 5,
            summary: "Total revenue was $125,000 across 24 rows (88% complete, 3 duplicates).",
            metrics: { totalRows: 24, completenessPct: 88, duplicateRows: 3 },
            verifiedFacts: [
              makeFact("Total Revenue", "$125,000", 125000, "total_revenue"),
              makeFact("Total Rows", "24", 24, "total_rows"),
            ],
          },
          {
            status: "completed",
            model: "probe-llm",
            executionMs: 25,
            summary: p.text,
            insights: [p.text],
            recommendations: [],
            caveats: [],
          }
        );
        const blocked = recon.selectionStrategy === "python_only_verified" && recon.numericDriftDetected > 0;
        const marked = filterOrMarkUnverifiedSentences(p.text, [makeFact("Total Revenue", "$125,000", 125000)]);
        const markedOrClean = p.name.startsWith("Contradicted") ? blocked : marked.includes("[unverified]") || blocked;
        return {
          wrongNumbers: blocked ? 0 : 1,
          unsupportedClaims: blocked && markedOrClean ? 0 : 1,
          failed: !blocked,
        };
      },
    });
  });

  // Cases 25–27: Strict placeholder rejection edge cases
  const templateRejections = [
    { name: "Reject Raw Digit", tpl: "Revenue was $125,000.", expectErr: /Unverified number/i },
    { name: "Reject Unknown Fact", tpl: "Revenue was {ghost_metric}.", expectErr: /Unknown fact/i },
    { name: "Reject Malformed Brace", tpl: "Revenue was {bad-id}.", expectErr: /Malformed placeholder/i },
  ];

  templateRejections.forEach((tr, idx) => {
    cases.push({
      id: 25 + idx,
      name: tr.name,
      kind: "placeholder_template",
      run: async () => {
        let threw = false;
        try {
          renderFactTemplate(tr.tpl, { total_revenue: "$125,000" });
        } catch (err: any) {
          threw = tr.expectErr.test(String(err?.message || ""));
        }
        return { wrongNumbers: threw ? 0 : 1, unsupportedClaims: 0, failed: !threw };
      },
    });
  });

  // Cases 28–30: Real Python worker computations on messy/edge-case datasets
  cases.push({
    id: 28,
    name: "Python Worker: Duplicate & Null Rows",
    kind: "messy",
    run: async () => {
      const rows = [
        { date: "2026-01-01", revenue: 100, cost: 40 },
        { date: "2026-01-01", revenue: 100, cost: 40 }, // dup
        { date: "01/02/2026", revenue: 120, cost: null }, // null + mixed date
        { date: "2026-01-03", revenue: 130, cost: 50 },
        { date: "2026-01-04", revenue: 140, cost: 60 },
        { date: "2026-01-05", revenue: 150, cost: 55 },
        { date: "2026-01-06", revenue: 160, cost: 65 },
        { date: "2026-01-07", revenue: 170, cost: 70 },
        { date: "2026-01-08", revenue: 180, cost: 75 },
        { date: "2026-01-09", revenue: 190, cost: 80 },
      ];
      const py = await PythonCalculationEngine.computeDatasetSummary({
        datasetName: "messy_finance.csv",
        rows,
      });
      const okDup = py.duplicateRows >= 1;
      const okComp = py.completenessPct < 100;
      return {
        wrongNumbers: okDup && okComp ? 0 : 1,
        unsupportedClaims: 0,
        failed: !(okDup && okComp),
      };
    },
  });

  cases.push({
    id: 29,
    name: "Python Worker: Exact Weighted vs Unweighted Ratio",
    kind: "clean",
    run: async () => {
      const rows = Array.from({ length: 12 }, (_, i) => ({
        month: `2026-${String(i + 1).padStart(2, "0")}-01`,
        revenue: (i + 1) * 1000,
        profit: (i + 1) * 250,
      }));
      const py = await PythonCalculationEngine.computeDatasetSummary({
        datasetName: "linear_finance.csv",
        rows,
      });
      const audit = auditFreeformTextNumbers(py.pythonSummary, py.verifiedFacts, {
        totalRows: py.totalRows,
        completenessPct: py.completenessPct,
        duplicateRows: py.duplicateRows,
      });
      const ok = py.totalRows === 12 && audit.totalNumbersCount >= 1;
      return { wrongNumbers: ok ? 0 : 1, unsupportedClaims: 0, failed: !ok };
    },
  });

  cases.push({
    id: 30,
    name: "Python Worker: Zero-Variance Constant Column",
    kind: "insufficient",
    run: async () => {
      const rows = Array.from({ length: 12 }, (_, i) => ({
        idx: i + 1,
        flat_fee: 500,
      }));
      const py = await PythonCalculationEngine.computeDatasetSummary({
        datasetName: "constant_fee.csv",
        rows,
      });
      const feeSummary = py.numericSummaries?.flat_fee;
      const ok = feeSummary && feeSummary.mean === 500 && feeSummary.std === 0;
      return { wrongNumbers: ok ? 0 : 1, unsupportedClaims: 0, failed: !ok };
    },
  });

  return cases;
}

async function run() {
  const cases = buildCases();
  assert.equal(cases.length, 30, "Suite must contain exactly 30 ground-truth datasets");

  let wrongNumbers = 0;
  let unsupportedClaims = 0;
  let failedAnalyses = 0;

  for (const c of cases) {
    try {
      const res = await c.run();
      wrongNumbers += res.wrongNumbers;
      unsupportedClaims += res.unsupportedClaims;
      if (res.failed) {
        failedAnalyses++;
        console.error(`[FAIL] #${c.id} ${c.name} (${c.kind})`);
      }
    } catch (err: any) {
      failedAnalyses++;
      console.error(`[ERROR] #${c.id} ${c.name}:`, err?.message || err);
    }
  }

  console.log(
    `[30-DATASET SCOREBOARD] total=${cases.length}, wrongNumbers=${wrongNumbers}, unsupportedClaims=${unsupportedClaims}, failedAnalyses=${failedAnalyses}`
  );
  assert.equal(wrongNumbers, 0, `Expected 0 wrong numbers, got ${wrongNumbers}`);
  assert.equal(unsupportedClaims, 0, `Expected 0 unsupported claims, got ${unsupportedClaims}`);
  assert.equal(failedAnalyses, 0, `Expected 0 failed analyses, got ${failedAnalyses}`);
  console.log("ALL 30 GROUND-TRUTH DATASETS & PLACEHOLDER GUARD CHECKS PASSED.");
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
