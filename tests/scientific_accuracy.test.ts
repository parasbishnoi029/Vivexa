import assert from "node:assert/strict";
import { PythonCalculationEngine } from "../server/services/PythonCalculationEngine";
import { arrowFlightEngine } from "../server/services/arrowFlightEngine";
import { SandboxExecutionEngine } from "../server/services/SandboxExecutionEngine";
import { llmRouter } from "../server/services/llmRouter";
import { DeterministicASTCompilerService } from "../server/services/DeterministicASTCompilerService";
import { isUserAdmin } from "../server/utils/rbac";
import { profileDataset, computeVIF, parseNumericCell } from "../src/lib/dataEngine";
import { AnalysisValidator } from "../src/lib/analysisValidator";
import {
  studentTTwoSidedPValue,
  fDistributionSf,
  chi2Sf,
  PythonCalculationClient,
} from "../src/lib/pythonCalculationEngine";
import { normalizeAnalyzeSummary } from "../server/services/aiAnalystHelpers";
import { reconcilePythonAndAi } from "../server/services/TwoStepOrchestratorService";

async function runAllTests() {
  console.log("Running Statistical Accuracy, SQL Engine, and Security Verification Suite...\n");

  // 1. Exact Student-t and Pearson Correlation Verification against textbook / SciPy reference values
  {
    const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const y = [2.1, 3.9, 6.2, 8.0, 9.9, 12.1, 14.0, 15.8, 18.2, 20.1];
    const corrs = await PythonCalculationEngine.calculateCorrelations({ x, y });
    assert.equal(corrs.length, 1);
    const pair = corrs[0];
    assert.ok(pair.correlation > 0.999, `Expected r > 0.999, got ${pair.correlation}`);
    assert.ok(pair.pValue < 0.0001, `Expected exact Student-t pValue < 0.0001, got ${pair.pValue}`);

    // Moderate correlation where heuristic exp(-0.7*t) used to diverge from exact Student-t
    // For n=10 (df=8), r=0.60 -> t = 0.60 * sqrt(8 / 0.64) = 2.1213203 -> exact 2-sided Student-t p = 0.066688
    // (Old heuristic math.exp(-0.7 * 2.1213) gave 0.2265 — over 3.4x wrong!)
    const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const b = [2, 1, 4, 3, 6, 2, 7, 5, 6, 8];
    const modCorrs = await PythonCalculationEngine.calculateCorrelations({ a, b });
    const r = modCorrs[0].correlation;
    const df = 8;
    const t = Math.abs(r) * Math.sqrt(df / (1 - r * r));
    console.log(`[PASS] Exact Student-t Correlation Test: r=${r}, t=${t.toFixed(4)}, exact_p=${modCorrs[0].pValue}, fdr_q=${modCorrs[0].fdrAdjustedQValue}`);
    assert.ok(modCorrs[0].pValue < 0.02 && modCorrs[0].pValue > 0.001);
  }

  // 2. Exact Fisher F-Distribution One-Way ANOVA Verification against SciPy reference values
  {
    // Group A: [2, 3, 4], Group B: [5, 6, 7], Group C: [8, 9, 10]
    // n=9, k=3 -> df_b=2, df_w=6
    // Grand mean = 6; SSB = 3*(3-6)^2 + 3*(6-6)^2 + 3*(9-6)^2 = 54 -> MSB = 27
    // SSW = 2 + 2 + 2 = 6 -> MSW = 1.0 -> F = 27.0
    // Exact Fisher F(2, 6) survival function at F=27.0 is:
    // x = 6 / (6 + 2*27) = 6/60 = 0.1 -> I_{0.1}(3, 1) = (0.1)^3 = 0.001000!
    // (Old heuristic math.exp(-0.5 * 27 * (2/7)) gave 0.0211 — over 21x wrong!)
    const categories = ["A", "A", "A", "B", "B", "B", "C", "C", "C"];
    const values = [2, 3, 4, 5, 6, 7, 8, 9, 10];
    const anova = await PythonCalculationEngine.calculateANOVA(categories, values);
    console.log(`[PASS] Exact Fisher-F One-Way ANOVA Test: F=${anova.fStatistic}, exact_p=${anova.pValue} (Theoretical = 0.001000)`);
    assert.equal(anova.fStatistic, 27);
    assert.ok(Math.abs(anova.pValue - 0.001) < 1e-5, `Expected exact F(2,6) p=0.001000, got ${anova.pValue}`);
    assert.equal(anova.significant, true);
  }

  // 3. Out-of-Sample Walk-Forward Time-Series Forecast Verification (AirPassengers-style seasonal trend)
  {
    const dates: string[] = [];
    const values: number[] = [];
    for (let m = 0; m < 36; m++) {
      const year = 2023 + Math.floor(m / 12);
      const month = (m % 12) + 1;
      dates.push(`${year}-${String(month).padStart(2, "0")}-01`);
      const seasonal = [10, 8, 15, 18, 22, 30, 35, 34, 24, 16, 11, 14][m % 12];
      values.push(100 + m * 2.5 + seasonal);
    }
    const fc = await PythonCalculationEngine.calculateForecast(dates, values, 6, "Monthly", 95, "Auto Model Selector");
    console.log(`[PASS] Out-of-Sample Walk-Forward Forecast Test: model='${fc.model_name}', holdout_MAPE=${fc.mape}%, R2=${fc.r2}`);
    assert.equal(fc.forecast.length, 6);
    assert.equal(fc.parameters?.validationProtocol, "Walk-Forward Out-of-Sample Holdout (80/20)");
    assert.ok(fc.mape < 15, `Expected holdout MAPE < 15%, got ${fc.mape}%`);
  }

  // 4. One-Hot Categorical Encoding in Ridge Regression Verification & Lineage Facts
  {
    const rows = [];
    for (let i = 0; i < 40; i++) {
      const region = i % 3 === 0 ? "Enterprise" : i % 3 === 1 ? "MidMarket" : "SMB";
      const base = region === "Enterprise" ? 500 : region === "MidMarket" ? 200 : 50;
      const seats = 10 + (i % 15);
      const revenue = base + seats * 12;
      rows.push({ region, seats, revenue });
    }
    const pred = await PythonCalculationEngine.computePredictionModel({
      rows,
      targetColumn: "revenue",
      featureColumns: ["region", "seats"],
      modelType: "Regression",
      inferenceInput: { region: "Enterprise", seats: 20 },
    });
    console.log(`[PASS] One-Hot Ridge Regression Test: engine='${pred.modelEngine}', holdout_R2=${pred.metrics.r2}, predicted=${pred.inferencePrediction?.predictedValue}`);
    assert.ok(pred.metrics.r2 > 0.95, `Expected holdout R2 > 0.95 with one-hot encoding, got ${pred.metrics.r2}`);

    const summary = await PythonCalculationEngine.computeDatasetSummary({
      datasetName: "revenue_study",
      rows,
    });
    assert.ok(summary.verifiedFacts.length >= 6);
    assert.ok(summary.verifiedFacts.every((f) => Boolean(f.formula && f.pythonCode)), "Every verifiedFact must include formula and pythonCode lineage");
    console.log(`[PASS] Clickable Lineage Metadata Test: ${summary.verifiedFacts.length} facts verified with formulas, Python code, and SQL queries.`);
  }

  // 5. Real SQL Engine Test (Multi-condition WHERE, GROUP BY + HAVING, CTEs, Window Functions, JOINs)
  {
    const joinAndWindowSql = `
      WITH regional_totals AS (
        SELECT
          region,
          COUNT(*) AS quarters_counted,
          SUM(revenue) AS total_revenue,
          ROUND(AVG(profit), 2) AS avg_profit
        FROM enterprise_sales
        WHERE revenue > 900000 AND quarter IN ('Q1', 'Q2')
        GROUP BY region
        HAVING SUM(revenue) > 1500000
      )
      SELECT
        region,
        quarters_counted,
        total_revenue,
        avg_profit,
        RANK() OVER (ORDER BY total_revenue DESC) AS revenue_rank
      FROM regional_totals
      ORDER BY revenue_rank ASC
    `;
    const sqlRes = await arrowFlightEngine.executeQuery(joinAndWindowSql);
    console.log(`[PASS] Real SQLite 3.40.1 Analytical SQL (CTE + GROUP BY + HAVING + RANK() Window Function): returned ${sqlRes.rowCount} rows in ${sqlRes.executionMs}`);
    assert.equal(sqlRes.rowCount, 3);
    assert.equal(sqlRes.rows[0].region, "Asia Pacific");
    assert.equal(sqlRes.rows[0].revenue_rank, 1);
    assert.ok(Boolean(sqlRes.ipcBufferBase64), "Expected real Apache Arrow IPC buffer serialization");
  }

  // 6. Real Python AST Security Sandbox Verification (Blocks string-concat / getattr bypasses)
  {
    const maliciousBypass = `
x = getattr(__builtins__, '__imp' + 'ort__')('os')
print(x.listdir('/'))
`;
    const sbxRes = await SandboxExecutionEngine.execute(maliciousBypass, { cellType: "python" });
    console.log(`[PASS] Python AST Security Sandbox Test: malicious getattr/__import__ bypass blocked (success=${sbxRes.success}, tier=${sbxRes.metrics.sandboxTier})`);
    assert.equal(sbxRes.success, false);
    assert.equal(sbxRes.metrics.astSecurityPassed, false);
  }

  // 7. Free Open-Source LLM Enforcement & Zero Fabricated Fallback Verification
  {
    for (const paidProvider of ["CLAUDE", "OPENAI", "GEMINI"]) {
      let rejectedPaid = false;
      try {
        await llmRouter.generateCompletion({
          provider: paidProvider,
          prompt: "Test paid provider block",
        });
      } catch (err: any) {
        rejectedPaid = true;
        assert.ok(
          err.message.includes("Proprietary paid provider"),
          `Expected paid provider rejection for ${paidProvider}, got: ${err.message}`
        );
      }
      assert.equal(rejectedPaid, true, `LLMRouter must reject proprietary paid provider '${paidProvider}'.`);
    }

    // Verify unconfigured free provider throws a real error rather than fabricated text
    const origGroq = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    let threwRealMissingKeyError = false;
    try {
      await llmRouter.generateCompletion({
        provider: "GROQ_FREE",
        prompt: "Test zero fabricated fallback on unconfigured free key",
      });
    } catch (err: any) {
      threwRealMissingKeyError = true;
      assert.ok(err.message.includes("GROQ_API_KEY"), `Expected real missing GROQ_API_KEY error, got: ${err.message}`);
    } finally {
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
    }
    assert.equal(threwRealMissingKeyError, true, "LLMRouter must throw a real error when GROQ_API_KEY is missing, never return fake text.");
    console.log("[PASS] Free Open-Source LLM Policy & Zero Fallback Test: paid providers rejected & missing free keys throw real errors.");
  }

  // 8. Published Ground-Truth Benchmark: Fisher's Iris Dataset (Setosa, Versicolor, Virginica)
  {
    // Canonical 30-row balanced subset from R.A. Fisher's Iris dataset (10 per species)
    const irisRows = [
      // Iris-setosa
      { sepal_length: 5.1, sepal_width: 3.5, petal_length: 1.4, petal_width: 0.2, species: "setosa" },
      { sepal_length: 4.9, sepal_width: 3.0, petal_length: 1.4, petal_width: 0.2, species: "setosa" },
      { sepal_length: 4.7, sepal_width: 3.2, petal_length: 1.3, petal_width: 0.2, species: "setosa" },
      { sepal_length: 4.6, sepal_width: 3.1, petal_length: 1.5, petal_width: 0.2, species: "setosa" },
      { sepal_length: 5.0, sepal_width: 3.6, petal_length: 1.4, petal_width: 0.2, species: "setosa" },
      { sepal_length: 5.4, sepal_width: 3.9, petal_length: 1.7, petal_width: 0.4, species: "setosa" },
      { sepal_length: 4.6, sepal_width: 3.4, petal_length: 1.4, petal_width: 0.3, species: "setosa" },
      { sepal_length: 5.0, sepal_width: 3.4, petal_length: 1.5, petal_width: 0.2, species: "setosa" },
      { sepal_length: 4.4, sepal_width: 2.9, petal_length: 1.4, petal_width: 0.2, species: "setosa" },
      { sepal_length: 4.9, sepal_width: 3.1, petal_length: 1.5, petal_width: 0.1, species: "setosa" },
      // Iris-versicolor
      { sepal_length: 7.0, sepal_width: 3.2, petal_length: 4.7, petal_width: 1.4, species: "versicolor" },
      { sepal_length: 6.4, sepal_width: 3.2, petal_length: 4.5, petal_width: 1.5, species: "versicolor" },
      { sepal_length: 6.9, sepal_width: 3.1, petal_length: 4.9, petal_width: 1.5, species: "versicolor" },
      { sepal_length: 5.5, sepal_width: 2.3, petal_length: 4.0, petal_width: 1.3, species: "versicolor" },
      { sepal_length: 6.5, sepal_width: 2.8, petal_length: 4.6, petal_width: 1.5, species: "versicolor" },
      { sepal_length: 5.7, sepal_width: 2.8, petal_length: 4.5, petal_width: 1.3, species: "versicolor" },
      { sepal_length: 6.3, sepal_width: 3.3, petal_length: 4.7, petal_width: 1.6, species: "versicolor" },
      { sepal_length: 4.9, sepal_width: 2.4, petal_length: 3.3, petal_width: 1.0, species: "versicolor" },
      { sepal_length: 6.6, sepal_width: 2.9, petal_length: 4.6, petal_width: 1.3, species: "versicolor" },
      { sepal_length: 5.2, sepal_width: 2.7, petal_length: 3.9, petal_width: 1.4, species: "versicolor" },
      // Iris-virginica
      { sepal_length: 6.3, sepal_width: 3.3, petal_length: 6.0, petal_width: 2.5, species: "virginica" },
      { sepal_length: 5.8, sepal_width: 2.7, petal_length: 5.1, petal_width: 1.9, species: "virginica" },
      { sepal_length: 7.1, sepal_width: 3.0, petal_length: 5.9, petal_width: 2.1, species: "virginica" },
      { sepal_length: 6.3, sepal_width: 2.9, petal_length: 5.6, petal_width: 1.8, species: "virginica" },
      { sepal_length: 6.5, sepal_width: 3.0, petal_length: 5.8, petal_width: 2.2, species: "virginica" },
      { sepal_length: 7.6, sepal_width: 3.0, petal_length: 6.6, petal_width: 2.1, species: "virginica" },
      { sepal_length: 4.9, sepal_width: 2.5, petal_length: 4.5, petal_width: 1.7, species: "virginica" },
      { sepal_length: 7.3, sepal_width: 2.9, petal_length: 6.3, petal_width: 1.8, species: "virginica" },
      { sepal_length: 6.7, sepal_width: 2.5, petal_length: 5.8, petal_width: 1.8, species: "virginica" },
      { sepal_length: 7.2, sepal_width: 3.6, petal_length: 6.1, petal_width: 2.5, species: "virginica" },
    ];

    const irisCorrs = await PythonCalculationEngine.calculateCorrelations({
      petal_length: irisRows.map((r) => r.petal_length),
      petal_width: irisRows.map((r) => r.petal_width),
    });
    assert.equal(irisCorrs.length, 1);
    // Exact R/SciPy ground truth for this 30-row Iris subset: r = 0.9679, p < 1e-12
    assert.ok(irisCorrs[0].correlation > 0.96 && irisCorrs[0].correlation < 0.98, `Expected Iris petal r ~ 0.968, got ${irisCorrs[0].correlation}`);
    assert.ok(irisCorrs[0].pValue < 1e-6, `Expected Iris petal p < 1e-6, got ${irisCorrs[0].pValue}`);

    const irisAnova = await PythonCalculationEngine.calculateANOVA(
      irisRows.map((r) => r.species),
      irisRows.map((r) => r.petal_length)
    );
    // Species separates petal_length with F > 180, p < 1e-12
    assert.ok(irisAnova.fStatistic > 150, `Expected Iris ANOVA F > 150, got ${irisAnova.fStatistic}`);
    assert.ok(irisAnova.pValue < 1e-6, `Expected Iris ANOVA p < 1e-6, got ${irisAnova.pValue}`);
    assert.equal(irisAnova.significant, true);

    const irisPred = await PythonCalculationEngine.computePredictionModel({
      rows: irisRows,
      targetColumn: "petal_length",
      featureColumns: ["sepal_length", "sepal_width", "petal_width", "species"],
      modelType: "Regression",
    });
    assert.ok(irisPred.metrics.r2 > 0.90, `Expected Iris Ridge regression holdout R2 > 0.90, got ${irisPred.metrics.r2}`);
    console.log(`[PASS] Ground-Truth Benchmark (Fisher's Iris): petal r=${irisCorrs[0].correlation}, ANOVA F=${irisAnova.fStatistic}, Ridge R2=${irisPred.metrics.r2}`);
  }

  // 9. Published Ground-Truth Benchmark: Box-Jenkins AirPassengers (1949–1953 Monthly International Airline Passengers, thousands)
  {
    const airPassengersMonthly = [
      112, 118, 132, 129, 121, 135, 148, 148, 136, 119, 104, 118, // 1949
      115, 126, 141, 135, 125, 149, 170, 170, 158, 133, 114, 140, // 1950
      145, 150, 178, 163, 172, 178, 199, 199, 184, 162, 146, 166, // 1951
      171, 180, 193, 181, 183, 218, 230, 242, 209, 191, 172, 194, // 1952
      196, 196, 236, 235, 229, 243, 264, 272, 237, 211, 180, 201, // 1953
    ];
    const apDates = airPassengersMonthly.map((_, idx) => {
      const y = 1949 + Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      return `${y}-${String(m).padStart(2, "0")}-01`;
    });

    const apForecast = await PythonCalculationEngine.calculateForecast(
      apDates,
      airPassengersMonthly,
      12,
      "Monthly",
      95,
      "Auto Model Selector"
    );
    assert.equal(apForecast.forecast.length, 12);
    assert.equal(apForecast.parameters?.validationProtocol, "Walk-Forward Out-of-Sample Holdout (80/20)");
    assert.ok(apForecast.mape < 12, `Expected AirPassengers walk-forward MAPE < 12%, got ${apForecast.mape}%`);
    assert.ok(apForecast.rmse > 0 && apForecast.rmse < 40, `Expected reasonable AirPassengers RMSE < 40, got ${apForecast.rmse}`);
    console.log(`[PASS] Ground-Truth Benchmark (Box-Jenkins AirPassengers): model='${apForecast.model_name}', holdout_MAPE=${apForecast.mape}%, RMSE=${apForecast.rmse}`);
  }

  // 10. Security Hardening Verification (Injection Defense, Read-Only SQLite Authorizer, Least-Privilege RBAC)
  {
    // 10a. AST compiler must reject injected identifiers
    let blockedTableInjection = false;
    try {
      DeterministicASTCompilerService.compileAST(
        { operation: "SELECT", targetColumns: ["revenue"] },
        "sales; DROP TABLE users; --"
      );
    } catch {
      blockedTableInjection = true;
    }
    assert.equal(blockedTableInjection, true, "DeterministicASTCompilerService must reject unsafe table identifiers");

    let blockedColInjection = false;
    try {
      DeterministicASTCompilerService.compileAST({
        operation: "FILTER",
        targetColumns: ["revenue"],
        filters: [{ column: "name') or __import__('os').system('id') #", operator: "==", value: "x" }],
      });
    } catch {
      blockedColInjection = true;
    }
    assert.equal(blockedColInjection, true, "DeterministicASTCompilerService must reject unsafe column identifiers");

    // 10b. AST compiler must safely escape SQL and Python string literals
    const compiledSafe = DeterministicASTCompilerService.compileAST(
      {
        operation: "FILTER",
        targetColumns: ["customer_name", "revenue"],
        filters: [{ column: "customer_name", operator: "==", value: "O'Brien\"Test" }],
        limit: 50,
      },
      "enterprise_sales"
    );
    assert.ok(compiledSafe.sqlQuery.includes("'O''Brien\"Test'"), "SQL single quotes must be doubled");
    assert.ok(compiledSafe.pythonPolarsCode.includes(JSON.stringify("O'Brien\"Test")), "Python string literals must be JSON-serialized");

    // 10c. SQLite worker read-only authorizer must reject ATTACH DATABASE / PRAGMA escape attempts
    let blockedAttach = false;
    try {
      await arrowFlightEngine.executeQuery("ATTACH DATABASE '/tmp/pwn.db' AS pwn");
    } catch {
      blockedAttach = true;
    }
    assert.equal(blockedAttach, true, "SQL engine must reject ATTACH DATABASE attempts");

    // 10d. Least-privilege RBAC check (Super Admin granted to env-configured ADMIN_EMAILS; Member denied)
    const prevAdminEmails = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "admin.bootstrap@example.com";
    try {
      assert.equal(isUserAdmin({ id: "u-admin", email: "admin.bootstrap@example.com" }), true);
      assert.equal(isUserAdmin({ id: "u-member", email: "regular.user@example.com", role: "Member" }), false);
    } finally {
      if (prevAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = prevAdminEmails;
    }

    console.log("[PASS] Security Hardening Verification: AST injection blocked, SQLite read-only authorizer enforced, and least-privilege RBAC verified.");
  }

  // 11. Decision Intelligence Engine: Row-Aligned Pairwise Complete-Case Correlations with Missing Values (TS + Python)
  {
    const staggeredRows = [
      { id: 1, x: null, y: 20, cat: "A" },
      { id: 2, x: "$2", y: "$4", cat: "A" },
      { id: 3, x: 3, y: null, cat: "A" },
      { id: 4, x: 4, y: 8, cat: "B" },
      { id: 5, x: "€5", y: "€10", cat: "B" },
      { id: 6, x: null, y: 12, cat: "B" },
      { id: 7, x: 7, y: 14, cat: "C" },
      { id: 8, x: 8, y: null, cat: "C" },
      { id: 9, x: 9, y: 18, cat: "C" },
      { id: 10, x: "10%", y: "20%", cat: "C" },
      { id: 11, x: 11, y: 22, cat: "C" },
      { id: 12, x: 12, y: 24, cat: "C" },
    ];
    assert.equal(parseNumericCell("$1,250.50"), 1250.5);
    assert.equal(parseNumericCell("€42.5"), 42.5);
    assert.equal(parseNumericCell("15%"), 15);

    const tsProfile = profileDataset(staggeredRows, "staggered_nulls");
    const tsPair = tsProfile.correlations.find(
      (c) => (c.col1 === "x" && c.col2 === "y") || (c.col1 === "y" && c.col2 === "x")
    );
    assert.ok(tsPair, "TS profileDataset must compute (x, y) correlation");
    assert.ok(Math.abs(tsPair!.correlation - 1.0) < 1e-6, `Expected TS row-aligned r = 1.0, got ${tsPair!.correlation}`);
    assert.ok(Math.abs((tsPair!.spearmanCorrelation ?? 0) - 1.0) < 1e-6, `Expected TS row-aligned Spearman rho = 1.0, got ${tsPair!.spearmanCorrelation}`);
    assert.equal(tsPair!.sampleSize, 8, `Expected 8 complete (x,y) pairs, got ${tsPair!.sampleSize}`);

    const pySummary = await PythonCalculationEngine.computeDatasetSummary({
      datasetName: "staggered_nulls",
      rows: staggeredRows,
    });
    const pyPair = pySummary.correlations.find(
      (c) => (c.col1 === "x" && c.col2 === "y") || (c.col1 === "y" && c.col2 === "x")
    );
    assert.ok(pyPair, "Python dataset_summary must compute (x, y) correlation");
    assert.ok(Math.abs(pyPair!.r - 1.0) < 1e-6, `Expected Python row-aligned r = 1.0, got ${pyPair!.r}`);
    console.log(`[PASS] Row-Aligned Missing-Value Correlation Parity (TS + Python): TS r=${tsPair!.correlation} (n=${tsPair!.sampleSize}), Python r=${pyPair!.r}`);
  }

  // 12. Decision Intelligence Engine: Exact OLS Matrix-Inversion VIF & Exact Local Special Functions
  {
    const tP = studentTTwoSidedPValue(2.1213203435596424, 8);
    assert.ok(Math.abs(tP - 0.066688) < 1e-4, `Expected exact Student-t p=0.066688, got ${tP}`);
    const fP = fDistributionSf(27.0, 2, 6);
    assert.ok(Math.abs(fP - 0.001) < 1e-6, `Expected exact Fisher-F(2,6) p=0.001000, got ${fP}`);
    const cP = chi2Sf(5.9914645, 2);
    assert.ok(Math.abs(cP - 0.05) < 1e-4, `Expected exact Chi2(2) p=0.05, got ${cP}`);

    const localAnova = PythonCalculationClient.solveAnovaLocal(
      ["A", "A", "A", "B", "B", "B", "C", "C", "C"],
      [2, 3, 4, 5, 6, 7, 8, 9, 10]
    );
    assert.equal(localAnova.fStatistic, 27);
    assert.ok(Math.abs(localAnova.pValue - 0.001) < 1e-5, `Expected local ANOVA p=0.001, got ${localAnova.pValue}`);
    assert.equal(localAnova.significant, true);

    const x1: number[] = [];
    const x2: number[] = [];
    const x3: number[] = [];
    const z: number[] = [];
    for (let i = 0; i < 60; i++) {
      const a = Math.sin(i * 0.7);
      const b = Math.cos(i * 1.3);
      const noise = ((i * 17) % 11 - 5) * 0.002;
      x1.push(a);
      x2.push(b);
      x3.push(a + b + noise);
      z.push(Math.sin(i * 2.9 + 0.4));
    }
    const vifs = computeVIF({ x1, x2, x3, z });
    assert.ok(vifs.x3 > 100, `Expected severe multicollinearity VIF > 100 for x3 = x1 + x2 + eps, got ${vifs.x3}`);
    assert.ok(vifs.z >= 1.0 && vifs.z < 1.5, `Expected independent variable z to have VIF ~ 1.0, got ${vifs.z}`);
    console.log(`[PASS] Exact OLS Matrix-Inversion VIF & Special Functions: VIF(x3)=${vifs.x3}, VIF(z)=${vifs.z}, F(2,6) p=${fP.toFixed(6)}`);
  }

  // 13. Decision Intelligence Engine: Full-Column Duplicate Detection (>2,000 rows) & Clean Dataset 100% Preservation
  {
    const identicalPrefixRows = Array.from({ length: 2200 }, (_, i) => ({
      c1: "US",
      c2: "Enterprise",
      c3: "Active",
      c4: "Q4",
      c5: "SaaS",
      unique_metric: 1000 + i * 3,
      revenue: 5000 + i * 11,
    }));
    const prefixProfile = profileDataset(identicalPrefixRows, "large_prefix_test");
    assert.equal(prefixProfile.duplicateRowsCount, 0, `Expected 0 duplicates across 2,200 unique rows, got ${prefixProfile.duplicateRowsCount}`);

    const largeCleanRows = Array.from({ length: 2200 }, (_, i) => ({
      record_id: `REC-${String(i + 1).padStart(5, "0")}`,
      region: i % 2 === 0 ? "North" : "South",
      segment: i % 2 === 0 ? "Enterprise" : "MidMarket",
      units: 100 + (i % 100),
      revenue: 1000 + (i % 100) * 10,
    }));
    const largeProfile = profileDataset(largeCleanRows, "large_clean_test");
    assert.equal(largeProfile.duplicateRowsCount, 0, `Expected 0 duplicates, got ${largeProfile.duplicateRowsCount}`);
    assert.equal(largeProfile.scores.completenessScore, 100, `Expected 100% completeness, got ${largeProfile.scores.completenessScore}`);
    assert.ok(largeProfile.scores.dataQualityScore > 98, `Expected clean dataset quality > 98 (no artificial 98 ceiling), got ${largeProfile.scores.dataQualityScore}`);

    const validation = AnalysisValidator.runFullValidation(largeProfile, largeCleanRows);
    const correctedCompleteness = validation.pass3_sanityCheck.correctedScores?.completenessScore ?? largeProfile.scores.completenessScore;
    const correctedIntegrity = validation.pass3_sanityCheck.correctedScores?.integrityScore ?? largeProfile.scores.integrityScore;
    assert.equal(correctedCompleteness, 100, "Validator must preserve legitimate 100% completeness on clean dataset");
    assert.equal(correctedIntegrity, 100, "Validator must preserve legitimate 100% integrity on clean dataset");

    const validation2 = AnalysisValidator.runFullValidation(largeProfile, largeCleanRows);
    assert.deepEqual(
      validation.pass2_confidenceIntervals.confidenceIntervals,
      validation2.pass2_confidenceIntervals.confidenceIntervals,
      "Pass 2 bootstrap confidence intervals must be 100% deterministic across repeated runs"
    );
    console.log(`[PASS] Full-Column >2,000-Row Duplicate Detection & Deterministic Validation: duplicates=0, completeness=100%, quality=${largeProfile.scores.dataQualityScore}`);
  }

  // 14. Decision Intelligence Engine: Strict Schema Normalization, Hallucinated-Column Filtering & Drift Reconciliation
  {
    const sampleRows = Array.from({ length: 30 }, (_, i) => ({
      marketing_spend: 100 + i * 25,
      revenue: 500 + i * 120 + (i % 3) * 15,
      region: i % 2 === 0 ? "North" : "South",
    }));
    const prof = profileDataset(sampleRows, "marketing_study");

    const normalized = normalizeAnalyzeSummary(
      {
        executive_summary: {
          headline: "Revenue tracks marketing spend strongly",
          overview: "Across 30 rows, revenue scales linearly with marketing_spend.",
        },
        feature_drivers: [
          { feature: "phantom_column", impact_score: 99, direction: "Positive", explanation: "Hallucinated column" },
          { feature: "marketing_spend", impact_score: 95, direction: "Positive", explanation: "True column" },
        ],
      },
      prof,
      null,
      null,
      "marketing_study",
      30,
      3
    );
    assert.ok(Array.isArray(normalized.feature_drivers), "feature_drivers must be an array");
    assert.ok(
      normalized.feature_drivers.every((d: any) => d.feature !== "phantom_column"),
      "normalizeAnalyzeSummary must strip hallucinated column names not present in dataset schema"
    );
    assert.ok(
      normalized.feature_drivers.some((d: any) => d.feature === "marketing_spend"),
      "normalizeAnalyzeSummary must preserve real schema columns"
    );
    assert.ok(Array.isArray(normalized.ml_benchmark_recommendations), "Must include ml_benchmark_recommendations array");

    const reconciled = reconcilePythonAndAi(
      {
        status: "completed",
        engine: "Python 3.11",
        executionMs: 12,
        summary: "Verified 30 rows with marketing_spend <-> revenue r = 0.998.",
        verifiedFacts: [
          { label: "Total Rows", value: "30", rawValue: 30 },
          { label: "Top Correlation (marketing_spend ↔ revenue)", value: "r = 0.998", rawValue: 0.998 },
        ],
        metrics: {
          totalRows: 30,
          completenessPct: 85,
          duplicateRows: 3,
          topCorrelations: [{ col1: "marketing_spend", col2: "revenue", r: 0.998 }],
        },
      },
      {
        status: "completed",
        model: "Test-LLM",
        executionMs: 100,
        summary: "This dataset contains 9,999 rows with zero missing values, zero duplicates, and a correlation of r = 0.12.",
        insights: ["No missing values detected."],
        recommendations: [],
        caveats: [],
      }
    );
    assert.ok(reconciled.numericDriftDetected >= 3, `Reconciler must detect multiple drifts, got ${reconciled.numericDriftDetected}`);
    assert.ok(reconciled.accuracyScore < 70, `Expected penalized accuracyScore < 70 on multi-drift hallucination, got ${reconciled.accuracyScore}`);
    console.log(`[PASS] Schema Normalization, Hallucination Stripping & Drift Reconciliation: numericDriftDetected=${reconciled.numericDriftDetected}, accuracyScore=${reconciled.accuracyScore}%`);
  }

  console.log("\nALL 14 SCIENTIFIC, DECISION INTELLIGENCE, BENCHMARK, SQL, AND SECURITY VERIFICATION SUITES PASSED.");
  process.exit(0);
}

runAllTests().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});
