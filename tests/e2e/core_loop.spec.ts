import { test, expect } from "@playwright/test";

test.describe("Vivexa Core 4-Step Audit Loop & Public Verifier", () => {
  test("Homepage renders benchmark claims and Live Public Audit Certificate Verifier passes", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Confirm homepage headline and updated 28/28 security benchmark card
    await expect(page.getByText(/28\s*\/\s*28/)).toBeVisible();

    // Locate the Live Public Audit Certificate Verifier and click "Verify Sample Certificate"
    const sampleBtn = page.getByRole("button", { name: /Verify Sample Certificate/i });
    await expect(sampleBtn).toBeVisible();
    await sampleBtn.click();

    // Wait for cryptographic verification result from live server
    await expect(page.getByText(/VERIFIED AUTHENTIC/i)).toBeVisible({ timeout: 15_000 });
  });

  test("End-to-End Customer Journey: Upload CSV -> Clean -> Run 2-Step Audit -> Export Signed Memo -> Verify Certificate ID", async ({
    page,
    request,
  }) => {
    const uniqueId = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const email = `e2e_${uniqueId}@example.com`;
    const password = `E2eStrong!${uniqueId}`;

    // 1. Register a fresh user via local auth endpoint
    const regRes = await request.post("/api/v1/auth/register", {
      data: {
        email,
        password,
        firstName: "Playwright",
        lastName: "Analyst",
      },
    });
    expect([200, 201]).toContain(regRes.status());
    const regBody = await regRes.json();
    const token: string = regBody?.data?.session?.access_token || regBody?.session?.access_token;
    expect(token).toBeTruthy();

    // 2. Upload CSV dataset via multipart upload (Pure-Postgres / Parquet lake pipeline)
    const csvContent = [
      "region,revenue,churn_flag,customers",
      "North America,125000,0,410",
      "Europe,98500,1,320",
      "APAC,84200,0,295",
      "North America,125000,0,410",
      "Europe,,1,320",
    ].join("\n");

    const uploadRes = await request.post("/api/v1/datasets/upload", {
      headers: { Authorization: `Bearer ${token}` },
      multipart: {
        file: {
          name: `q4_revenue_${uniqueId}.csv`,
          mimeType: "text/csv",
          buffer: Buffer.from(csvContent, "utf8"),
        },
        name: `Q4 Revenue E2E ${uniqueId}`,
      },
    });
    expect(uploadRes.status()).toBe(201);
    const uploaded = await uploadRes.json();
    const datasetId: string = uploaded?.data?.id;
    expect(datasetId).toBeTruthy();

    // 3. Clean dataset via real Parquet/DuckDB pipeline (deduplication + median imputation)
    const cleanRes = await request.post(`/api/v1/datasets/${datasetId}/cleanse`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        operations: {
          removeDuplicates: true,
          handleMissing: "median",
          dropNullRows: false,
        },
      },
    });
    expect(cleanRes.status()).toBe(200);
    const cleaned = await cleanRes.json();
    expect(cleaned?.data?.summary?.rows_after).toBeGreaterThan(0);

    // 4. Run 2-Step Scientific Audit (Python 3.11 Deterministic Compute -> AI Synthesis Reconciliation)
    const auditRows = [
      { region: "North America", revenue: 125000, churn_flag: 0, customers: 410 },
      { region: "Europe", revenue: 98500, churn_flag: 1, customers: 320 },
      { region: "APAC", revenue: 84200, churn_flag: 0, customers: 295 },
      { region: "LATAM", revenue: 61800, churn_flag: 0, customers: 210 },
    ];
    const twoStepRes = await request.post("/api/v1/pipeline/two-step", {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        taskType: "executive_report",
        datasetName: `Q4 Revenue E2E ${uniqueId}`,
        rows: auditRows,
        userGoal: "Audit Q4 revenue distribution and churn risk by region",
      },
    });
    expect(twoStepRes.status()).toBe(200);
    const twoStepBody = await twoStepRes.json();
    const envelope = twoStepBody?.data?.twoStepPipeline;
    expect(envelope?.step1_python?.status).toBe("completed");
    expect(envelope?.final_result?.verifiedMetrics?.length).toBeGreaterThan(0);

    // 5. Issue Signed Executive Memo Audit Certificate & persist report to Pure-Postgres
    const certRes = await request.post("/api/v1/audit/certificates", {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        reportTitle: `Q4 Signed Memo ${uniqueId}`,
        datasetName: `Q4 Revenue E2E ${uniqueId}`,
        rowCount: auditRows.length,
        columnCount: 4,
        verifiedMetrics: envelope.final_result.verifiedMetrics.slice(0, 4).map((m: any) => ({
          label: m.label,
          value: m.value,
        })),
        formulas: [{ label: "2-Step Audit", formula: "Step 1 Python 3.11 + Step 2 AI Reconciliation" }],
        sqlQueries: [`SELECT region, SUM(revenue) FROM "${datasetId}" GROUP BY region`],
      },
    });
    expect([200, 201]).toContain(certRes.status());
    const certBody = await certRes.json();
    const certId: string = certBody?.data?.certificate?.id || certBody?.data?.id;
    expect(certId).toMatch(/^cert_/);

    const reportSaveRes = await request.post("/api/v1/reports", {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        datasetId,
        title: `Q4 Signed Memo ${uniqueId}`,
        certificateId: certId,
        content_json: {
          executive_summary: envelope.final_result.summary,
          verified_metrics: envelope.final_result.verifiedMetrics,
          audit_certificate_id: certId,
        },
      },
    });
    expect(reportSaveRes.status()).toBe(201);

    // 6. Verify the newly issued Memo Certificate ID live in the browser on the Homepage Verifier
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const certInput = page.getByLabel("Audit Certificate ID");
    await expect(certInput).toBeVisible();
    await certInput.fill(certId);
    await page.getByRole("button", { name: /Verify Cryptographic Seal/i }).click();

    await expect(page.getByTestId("certificate-verify-result")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("certificate-verify-result")).toContainText(/VERIFIED AUTHENTIC/i);
    await expect(page.getByTestId("certificate-verify-result")).toContainText(certId);
  });
});
