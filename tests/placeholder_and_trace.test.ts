import assert from "node:assert/strict";
import { reconcilePythonAndAi } from "../server/services/driftReconciliation";
import { renderFactTemplate } from "../server/services/factTemplateRenderer";

function run() {
  // 1. User's exact example: placeholder rendering rejects AI-typed digits outside {}
  assert.equal(
    renderFactTemplate("Total revenue was {revenue_total} in {period_label}.", {
      revenue_total: "$125,000",
      period_label: "Q3",
    }),
    "Total revenue was $125,000 in Q3."
  );

  assert.throws(
    () => renderFactTemplate("Total revenue was $125,000.", { revenue_total: "$125,000" }),
    /Unverified number in AI text/i,
    "Must reject digits typed directly by AI outside placeholders"
  );

  assert.throws(
    () => renderFactTemplate("Total revenue was {missing_fact}.", { revenue_total: "$125,000" }),
    /Unknown fact/i,
    "Must reject unknown placeholder fact IDs"
  );

  // 2. Freeform numeric drift NOT matching legacy regexes (rows, r=, F=, slope=, gross margin)
  //    MUST be caught, marked/quarantined, and reported as concrete "X of Y numbers traced" (NOT score 100!)
  const result = reconcilePythonAndAi(
    {
      status: "completed",
      engine: "Python 3.11",
      executionMs: 10,
      summary: "Total revenue was $125,000 across 12 orders.",
      metrics: { totalRows: 12 },
      verifiedFacts: [
        { label: "Total Revenue", value: "$125,000", rawValue: 125000 },
        { label: "Total Rows", value: "12", rawValue: 12 },
      ],
    },
    {
      status: "completed",
      model: "probe-llm",
      executionMs: 50,
      summary: "Total revenue was $125,000 and enterprise bookings reached $999,000.",
      insights: ["Average discount expanded to 42%."],
      recommendations: ["Cut enterprise quota by 15%."],
      caveats: [],
    }
  );

  assert.ok(result.numericDriftDetected >= 2, `Expected >= 2 unverified numbers flagged, got ${result.numericDriftDetected}`);
  assert.equal(result.totalNumbersCount, 4, `Expected 4 total numbers checked, got ${result.totalNumbersCount}`);
  assert.equal(result.tracedNumbersCount, 1, `Expected 1 of 4 traced, got ${result.tracedNumbersCount}`);
  assert.equal(result.unverifiedNumbersCount, 3, `Expected 3 unverified, got ${result.unverifiedNumbersCount}`);
  assert.ok(
    String(result.tracedSummaryLabel || "").includes("1 of 4"),
    `Expected concrete label containing '1 of 4', got '${result.tracedSummaryLabel}'`
  );
  assert.equal(result.selectionStrategy, "python_only_verified", "Must quarantine AI prose when any number is unverified");

  // 3. Reject bare direction / magnitude / comparison claims outside placeholders
  assert.throws(
    () => renderFactTemplate("Revenue doubled in {period_label}.", { period_label: "Q3" }),
    /Unverified multiplier/i,
    "Must reject bare 'doubled' outside placeholder"
  );
  assert.throws(
    () => renderFactTemplate("Customer retention fell in {period_label}.", { period_label: "Q3" }),
    /Unverified downward direction/i,
    "Must reject bare 'fell' outside placeholder"
  );
  assert.throws(
    () => renderFactTemplate("Operating costs were higher than revenue.", {}),
    /Unverified size\/comparison claim/i,
    "Must reject bare 'higher than' outside placeholder"
  );

  // 4. Freeform AI prose with unverified direction/size claims must be flagged & quarantined
  const dirResult = reconcilePythonAndAi(
    {
      status: "completed",
      engine: "Python 3.11",
      executionMs: 8,
      summary: "Total revenue was $125,000.",
      metrics: { totalRows: 12 },
      verifiedFacts: [{ label: "Total Revenue", value: "$125,000", rawValue: 125000 }],
    },
    {
      status: "completed",
      model: "probe-llm",
      executionMs: 40,
      summary: "Revenue doubled and churn fell sharply, ending higher than target.",
      insights: [],
      recommendations: [],
      caveats: [],
    }
  );
  assert.ok(
    (dirResult.unverifiedDirectionClaims?.length || 0) >= 3,
    `Expected >=3 unverified direction/size claims, got ${dirResult.unverifiedDirectionClaims?.length || 0}`
  );
  assert.equal(dirResult.selectionStrategy, "python_only_verified");
  assert.ok(dirResult.accuracyScore < 100, `Expected score < 100 for unverified direction claims, got ${dirResult.accuracyScore}`);

  // 5. Text with ZERO verifiable claims must NEVER display a score of 100
  const uncheckedResult = reconcilePythonAndAi(
    {
      status: "completed",
      engine: "Python 3.11",
      executionMs: 5,
      summary: "Total revenue was $125,000.",
      metrics: { totalRows: 12 },
      verifiedFacts: [{ label: "Total Revenue", value: "$125,000", rawValue: 125000 }],
    },
    {
      status: "completed",
      model: "probe-llm",
      executionMs: 30,
      summary: "Leadership alignment remains an ongoing strategic priority across regional offices.",
      insights: [],
      recommendations: [],
      caveats: [],
    }
  );
  assert.equal(uncheckedResult.accuracyScore, 0, "Unchecked prose with 0 verifiable claims must never get score 100");
  assert.ok(
    uncheckedResult.tracedSummaryLabel.toLowerCase().includes("unchecked"),
    `Expected unchecked label, got '${uncheckedResult.tracedSummaryLabel}'`
  );

  console.log("[PASS] Placeholder renderer, direction/size guard, and concrete traced-number checks passed.");
}

run();
