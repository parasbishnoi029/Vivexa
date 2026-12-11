import assert from "node:assert/strict";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { validateReadOnlySql } from "../server/routes/connectors";
import { E2BExecutionConnector } from "../server/services/E2BExecutionConnector";
import { encryptConnectorSecret, decryptConnectorSecret } from "../server/utils/secretVault";
import { arrowFlightEngine } from "../server/services/arrowFlightEngine";
import { ServerStateStore } from "../server/services/ServerStateStore";
import { isUserAdmin } from "../server/utils/rbac";
import { resolveUserPlanTier } from "../server/limits";
import { verifyStripeWebhookSignature } from "../server/routes/billing";
import { validateExternalHttpsUrl } from "../server/routes/sso";
import { resolveConfinedLakePath } from "../server/services/parquetObjectStore";
import { distributedRateLimiter } from "../server/services/distributedRateLimiter";

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";

async function runTest(name: string, fn: () => Promise<void>) {
  const start = performance.now();
  try {
    await fn();
    console.log(`✅ [PASS] ${name} (${(performance.now() - start).toFixed(1)}ms)`);
  } catch (err: any) {
    console.error(`❌ [FAIL] ${name}:`, err?.message || err);
    throw err;
  }
}

async function main() {
  console.log(`\nRunning Vivexa HTTP Security, RBAC, Connector & ExcelJS Integration Suite against ${BASE_URL}\n`);

  // 1. Health endpoint reachable
  await runTest("1. Public /api/v1/health returns 200 OK", async () => {
    const res = await fetch(`${BASE_URL}/api/v1/health`);
    assert.equal(res.status, 200, "Health endpoint must return 200");
    const json: any = await res.json();
    assert.equal(json.status, "healthy");
  });

  // 2. Protected routes reject unauthenticated callers with 401
  await runTest("2. Unauthenticated requests to protected APIs return 401", async () => {
    const protectedEndpoints = [
      { method: "GET", path: "/api/v1/auth/me" },
      { method: "GET", path: "/api/v1/organization/workspace" },
      { method: "GET", path: "/api/v1/telemetry/metrics" },
      { method: "GET", path: "/api/v1/admin/users" },
      { method: "GET", path: "/api/v1/connectors" },
      { method: "POST", path: "/api/v1/enterprise-compute/python/execute" },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${BASE_URL}${ep.path}`, {
        method: ep.method,
        headers: { "Content-Type": "application/json" },
        body: ep.method === "POST" ? JSON.stringify({ code: "print(1)" }) : undefined,
      });
      assert.equal(
        res.status,
        401,
        `Expected 401 Unauthorized for ${ep.method} ${ep.path}, received ${res.status}`
      );
    }
  });

  // 3. Forged demo token rejected when ALLOW_DEV_DEMO_AUTH is not enabled
  await runTest("3. Hardcoded demo-token-12345 is rejected by default", async () => {
    const res = await fetch(`${BASE_URL}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer demo-token-12345" },
    });
    assert.equal(res.status, 401, "demo-token-12345 must be rejected unless explicitly enabled in dev");
  });

  // 4. Register a standard member account & verify least-privilege RBAC + mass-assignment immunity
  let memberToken = "";
  const testEmail = `sec_test_${crypto.randomBytes(4).toString("hex")}@example.com`;
  const testPassword = `Vx!SecTest_${crypto.randomBytes(6).toString("hex")}`;

  await runTest("4. Self-registration assigns Member role (never Admin/Owner) & blocks admin routes (403)", async () => {
    const regRes = await fetch(`${BASE_URL}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: testPassword,
        firstName: "Security",
        lastName: "Tester",
        role: "Super Admin", // Attempt privilege escalation on registration
      }),
    });
    assert.ok(regRes.status === 200 || regRes.status === 201, `Expected 200/201 on registration, got ${regRes.status}`);
    const regJson: any = await regRes.json();
    memberToken = regJson?.data?.session?.access_token || regJson?.session?.access_token || "";
    assert.ok(memberToken.startsWith("vx_sess_"), "Registration must return a signed local session token");
    const assignedRole =
      regJson?.data?.user?.user_metadata?.role ||
      regJson?.data?.user?.role ||
      regJson?.user?.user_metadata?.role ||
      regJson?.user?.role;
    assert.equal(assignedRole, "Member", "Self-registered user must always receive Member role");

    // Verify 403 on admin & telemetry endpoints
    for (const adminPath of ["/api/v1/admin/users", "/api/v1/admin/projects", "/api/v1/admin/datasets", "/api/v1/telemetry/metrics"]) {
      const adminRes = await fetch(`${BASE_URL}${adminPath}`, {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      assert.equal(adminRes.status, 403, `Member must receive 403 on ${adminPath}`);
    }
  });

  // 5. Mass-assignment protection on PATCH /api/v1/user/settings
  await runTest("5. Mass-assignment via PATCH /api/v1/user/settings cannot escalate role to Super Admin", async () => {
    const patchRes = await fetch(`${BASE_URL}/api/v1/user/settings`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        profile: { full_name: "Security Tester", role: "Super Admin" },
        role: "Super Admin",
        plan: "Enterprise",
      }),
    });
    assert.equal(patchRes.status, 200);

    const adminCheck = await fetch(`${BASE_URL}/api/v1/admin/users`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(adminCheck.status, 403, "User must STILL be forbidden from /api/v1/admin/users after settings PATCH");
  });

  // 6. SSRF blocking on /api/v1/auth/verify-recovery & read-only Google Sheets / Postgres connectors
  await runTest("6. SSRF attempts blocked on auth recovery and data connectors", async () => {
    const ssrfRecovery = await fetch(
      `${BASE_URL}/api/v1/auth/verify-recovery?link=${encodeURIComponent("http://169.254.169.254/latest/meta-data/")}`,
      { redirect: "manual" }
    );
    const recoveryLoc = ssrfRecovery.headers.get("location") || "";
    assert.ok(
      (ssrfRecovery.status === 302 && recoveryLoc.endsWith("/forgot-password")) ||
        [400, 403, 429].includes(ssrfRecovery.status),
      `verify-recovery must reject or redirect SSRF URLs to /forgot-password (got ${ssrfRecovery.status}, location=${recoveryLoc})`
    );

    const ssrfSheets = await fetch(`${BASE_URL}/api/v1/connectors/google-sheets/fetch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        sheetUrl: "http://169.254.169.254/latest/meta-data/",
      }),
    });
    assert.equal(ssrfSheets.status, 403, "Google Sheets connector must block non-docs.google.com URLs");

    const ssrfPg = await fetch(`${BASE_URL}/api/v1/connectors/postgres/query`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        connectionString: "postgresql://user:pass@169.254.169.254:5432/meta",
        sql: "SELECT 1",
      }),
    });
    assert.equal(ssrfPg.status, 403, "Postgres connector must block cloud metadata IP 169.254.169.254");
  });

  // 7. Read-only connector SQL validator rejects DDL/DML/chaining and allows valid SELECT/WITH
  await runTest("7. Read-only connector SQL validator enforces SELECT/WITH only", async () => {
    assert.equal(validateReadOnlySql("SELECT region, SUM(revenue) FROM sales GROUP BY region").valid, true);
    assert.equal(validateReadOnlySql("WITH cte AS (SELECT 1 AS a) SELECT * FROM cte").valid, true);
    assert.equal(validateReadOnlySql("DROP TABLE users").valid, false);
    assert.equal(validateReadOnlySql("SELECT 1; DELETE FROM users").valid, false);
    assert.equal(validateReadOnlySql("SELECT pg_read_file('/etc/passwd')").valid, false);
    assert.equal(validateReadOnlySql("INSERT INTO logs VALUES (1)").valid, false);
  });

  // 8. Pyodide-first policy blocks arbitrary host-subprocess Python when E2B_API_KEY is unset
  await runTest("8. Server blocks arbitrary host-subprocess Python by default (Pyodide-Browser-WASM policy)", async () => {
    const pyRes = await fetch(`${BASE_URL}/api/v1/enterprise-compute/python/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({ code: "print(2 + 2)" }),
    });
    assert.equal(pyRes.status, 403, "Host-subprocess Python must return 403 when E2B_API_KEY is unset");
    const pyJson: any = await pyRes.json();
    assert.equal(pyJson.useClientPyodide, true);
    assert.equal(pyJson.engine, "Pyodide-Browser-WASM-Required");

    const fleet = E2BExecutionConnector.getPodFleetStatus();
    assert.equal(fleet.hostSubprocessDisabled, true);
  });

  // 9. ExcelJS round-trip verification (confirming full migration off vulnerable xlsx)
  await runTest("9. ExcelJS workbook write & parse round-trip succeeds without xlsx", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("VerifiedAudit");
    ws.addRow(["Region", "Revenue", "PValue"]);
    ws.addRow(["North", 125000, 0.0012]);
    ws.addRow(["South", 98400, 0.0145]);

    const buffer = await wb.xlsx.writeBuffer();
    const readWb = new ExcelJS.Workbook();
    await readWb.xlsx.load(buffer as any);
    const readWs = readWb.getWorksheet("VerifiedAudit");
    assert.ok(readWs, "Worksheet should reload cleanly");
    assert.equal(readWs!.rowCount, 3);
    assert.equal(readWs!.getRow(2).getCell(1).value, "North");
    assert.equal(readWs!.getRow(2).getCell(2).value, 125000);
  });

  // 10. AES-256-GCM encrypted connector vault round-trip & tamper detection
  await runTest("10. AES-256-GCM connector vault encrypts/decrypts and rejects tampered ciphertext", async () => {
    const payload = {
      connectionString: "postgresql://ro_user:super_secret_pw@db.internal:5432/finance",
      sql: "SELECT region, SUM(revenue) FROM sales GROUP BY region",
    };
    const sealed = encryptConnectorSecret(payload);
    assert.ok(sealed.startsWith("v1:"), "Sealed secret must carry v1 envelope prefix");
    assert.ok(!sealed.includes("super_secret_pw"), "Plaintext password must never appear in ciphertext");

    const opened = decryptConnectorSecret<typeof payload>(sealed);
    assert.deepEqual(opened, payload, "Decrypted payload must match original object");

    const parts = sealed.split(":");
    const rawCipher = Buffer.from(parts[3], "base64");
    rawCipher[0] = rawCipher[0] ^ 0xff;
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${rawCipher.toString("base64")}`;
    assert.throws(
      () => decryptConnectorSecret(tampered),
      "AES-256-GCM must reject tampered ciphertext"
    );
  });

  // 11. Cross-tenant SQL table isolation in ArrowFlightEngine
  await runTest("11. ArrowFlightEngine enforces strict cross-tenant SQL table isolation", async () => {
    const privateTable = `tenant_alpha_ledger_${crypto.randomBytes(3).toString("hex")}`;
    arrowFlightEngine.registerTable(
      privateTable,
      [
        { id: 1, account: "Enterprise-A", arr: 450000, tenant_id: "tenant_alpha" },
        { id: 2, account: "Enterprise-B", arr: 620000, tenant_id: "tenant_alpha" },
      ],
      { tenantId: "tenant_alpha", persistToDb: false }
    );

    const alphaRes = await arrowFlightEngine.executeQuery(
      `SELECT COUNT(*) AS cnt, SUM(arr) AS total_arr FROM ${privateTable}`,
      "tenant_alpha"
    );
    assert.equal(alphaRes.rowCount, 1);
    assert.equal(Number(alphaRes.rows[0].total_arr), 1070000);

    await assert.rejects(
      () => arrowFlightEngine.executeQuery(`SELECT * FROM ${privateTable}`, "tenant_beta"),
      /Access Denied: Cross-tenant table access blocked/
    );
    assert.throws(
      () => arrowFlightEngine.getFlightInfo(privateTable, "tenant_beta"),
      /Access Denied: Cross-tenant table access blocked/
    );
    const betaCatalog = arrowFlightEngine.getCatalog("tenant_beta");
    assert.ok(
      !betaCatalog.some((t) => t.tableName === privateTable),
      "Private table owned by tenant_alpha must not appear in tenant_beta catalog"
    );
  });

  // 12. Connector listing API and ServerStateStore never expose encrypted_secret or raw credentials
  await runTest("12. Connector listing API strips encrypted_secret and supports schedule updates", async () => {
    const testConnId = `conn_sec_${crypto.randomBytes(4).toString("hex")}`;
    const sanitized = ServerStateStore.saveDataConnector({
      id: testConnId,
      user_id: "sec_vault_unit_user",
      name: "Vault Redaction Test",
      connector_type: "postgres",
      config: { host: "db.example.com", database: "analytics" },
      encrypted_secret: encryptConnectorSecret({ connectionString: "postgresql://u:p@db.example.com/analytics", sql: "SELECT 1" }),
      schedule_cadence: "daily",
      created_at: new Date().toISOString(),
    });
    assert.equal((sanitized as any).encrypted_secret, undefined, "Sanitized connector must never expose encrypted_secret");
    assert.equal(sanitized.hasEncryptedCredentials, true);
    assert.equal(sanitized.schedule_cadence, "daily");
    ServerStateStore.deleteDataConnector("sec_vault_unit_user", testConnId);

    const listRes = await fetch(`${BASE_URL}/api/v1/connectors`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(listRes.status, 200);
    const listJson: any = await listRes.json();
    assert.equal(listJson.success, true);
    for (const c of listJson.data?.connectors || []) {
      assert.equal(c.encrypted_secret, undefined, "HTTP GET /api/v1/connectors must never return encrypted_secret");
    }
  });

  // 13. Bootstrap Super Admin / Enterprise override resists stale UUID Viewer/Free overrides
  await runTest("13. Bootstrap Super Admin override resists stale UUID Viewer/Free record while members stay restricted", async () => {
    const staleUuid = `stale-uuid-${crypto.randomBytes(4).toString("hex")}`;
    ServerStateStore.upsertUserOverride(staleUuid, {
      email: "parasbishnoi012@gmail.com",
      role: "Viewer",
      plan: "Free",
    });

    try {
      const effective = ServerStateStore.getEffectiveUserOverride(staleUuid, "parasbishnoi012@gmail.com");
      assert.equal(effective?.role, "Super Admin", "Bootstrap Super Admin role must override stale Viewer UUID record");
      assert.equal(effective?.plan, "Enterprise", "Bootstrap Enterprise plan must override stale Free UUID record");
      assert.equal(
        isUserAdmin({ id: staleUuid, email: "parasbishnoi012@gmail.com", role: "Viewer" }),
        true,
        "isUserAdmin must return true for bootstrap Super Admin even with stale Viewer record"
      );
      assert.equal(
        resolveUserPlanTier({ id: staleUuid, email: "parasbishnoi012@gmail.com", plan: "free" }),
        "enterprise",
        "resolveUserPlanTier must return enterprise for bootstrap Super Admin"
      );

      assert.equal(
        isUserAdmin({ id: "random-member-id", email: "member@example.com", role: "Viewer" }),
        false,
        "Standard Viewer user must never be treated as admin"
      );
      assert.equal(
        resolveUserPlanTier({ id: "random-member-id", email: "member@example.com", plan: "free" }),
        "free",
        "Standard Free user must remain on free tier"
      );
    } finally {
      ServerStateStore.deleteUserOverride(staleUuid);
    }
  });

  // 14. Signed Audit Certificate creation, public SHA-256 verification, and tamper detection
  await runTest("14. Signed Audit Certificates issue, verify publicly, and detect tampered hashes", async () => {
    const createRes = await fetch(`${BASE_URL}/api/v1/audit/certificates`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        reportTitle: "Q4 Board Financial Audit",
        datasetName: "q4_revenue.csv",
        datasetHash: crypto.createHash("sha256").update("q4_revenue_rows").digest("hex"),
        pythonVersion: "Python 3.11.9 (SciPy 1.13 / DuckDB 1.1)",
        pythonCode: "stats.pearsonr(df['spend'], df['revenue'])",
        sqlQueries: ["SELECT CORR(spend, revenue) FROM q4_revenue;"],
        verifiedMetrics: [{ label: "pearson_r", value: "0.9912" }],
      }),
    });
    assert.equal(createRes.status, 201, "Authenticated user must be able to mint a Signed Audit Certificate");
    const created: any = await createRes.json();
    const certObj = created?.data?.certificate;
    const certId = certObj?.id;
    const sha256Hash = certObj?.sha256Hash;
    assert.ok(typeof certId === "string" && certId.startsWith("cert_"));
    assert.equal(sha256Hash.length, 64);

    // Public verification without auth must succeed
    const verifyRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/${encodeURIComponent(certId)}/verify`);
    assert.equal(verifyRes.status, 200);
    const verifyJson: any = await verifyRes.json();
    assert.equal(verifyJson?.data?.valid, true);
    assert.equal(verifyJson?.data?.certificate?.sha256Hash, sha256Hash);

    // Tampered hash must be rejected with 409 Conflict
    const tamperRes = await fetch(
      `${BASE_URL}/api/v1/audit/certificates/${encodeURIComponent(certId)}/verify?sha256=${"0".repeat(64)}`
    );
    assert.equal(tamperRes.status, 409, "Tampered SHA-256 digest must return 409 Conflict");
    const tamperJson: any = await tamperRes.json();
    assert.equal(tamperJson?.data?.valid, false);
    assert.equal(tamperJson?.data?.tampered, true);
  });

  // 15. Stripe Billing Webhook HMAC-SHA256 verification & replay protection
  await runTest("15. Stripe webhook rejects unsigned requests and enforces HMAC-SHA256 + replay window", async () => {
    const unsignedRes = await fetch(`${BASE_URL}/api/v1/billing/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "evt_fake", type: "checkout.session.completed" }),
    });
    assert.ok(
      unsignedRes.status === 400 || unsignedRes.status === 503,
      `Unsigned Stripe webhook must be rejected (got ${unsignedRes.status})`
    );

    const secret = "whsec_unit_test_secret_value";
    const rawPayload = JSON.stringify({ id: "evt_123", type: "checkout.session.completed" });
    const nowTs = Math.floor(Date.now() / 1000);
    const validSig = crypto.createHmac("sha256", secret).update(`${nowTs}.${rawPayload}`, "utf8").digest("hex");
    assert.equal(
      verifyStripeWebhookSignature(rawPayload, `t=${nowTs},v1=${validSig}`, secret).valid,
      true,
      "Valid Stripe HMAC-SHA256 signature must verify"
    );
    assert.equal(
      verifyStripeWebhookSignature(rawPayload, `t=${nowTs},v1=${"a".repeat(64)}`, secret).valid,
      false,
      "Tampered Stripe HMAC-SHA256 signature must fail"
    );
    const expiredTs = nowTs - 900;
    const expiredSig = crypto.createHmac("sha256", secret).update(`${expiredTs}.${rawPayload}`, "utf8").digest("hex");
    assert.equal(
      verifyStripeWebhookSignature(rawPayload, `t=${expiredTs},v1=${expiredSig}`, secret).valid,
      false,
      "Expired Stripe webhook timestamp must fail replay check"
    );
  });

  // 16. Enterprise SSO RBAC, SAML Metadata XML, and Public Domain Discovery
  await runTest("16. Enterprise SSO enforces Admin RBAC on config and serves SAML 2.0 metadata & domain discovery", async () => {
    const memberSsoRes = await fetch(`${BASE_URL}/api/v1/sso/config`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        domain: "unauthorized-member.com",
        providerType: "oidc",
        issuerUrl: "https://idp.example.com",
        clientId: "client_123",
        enabled: true,
      }),
    });
    assert.equal(memberSsoRes.status, 403, "Standard Member must receive 403 when updating SSO config");

    const metadataRes = await fetch(`${BASE_URL}/api/v1/sso/saml/metadata`);
    assert.equal(metadataRes.status, 200);
    const xml = await metadataRes.text();
    assert.ok(xml.includes("EntityDescriptor") && xml.includes("AssertionConsumerService"), "SAML metadata must return valid XML");

    const discoverRes = await fetch(`${BASE_URL}/api/v1/sso/discover?email=alice@unconfigured-domain.test`);
    assert.equal(discoverRes.status, 200);
    const discoverJson: any = await discoverRes.json();
    assert.equal(discoverJson?.data?.enabled, false);

    // SSRF & HTTPS validation checks on IdP URLs
    assert.equal(validateExternalHttpsUrl("http://idp.example.com").valid, false, "HTTP SSO URLs must be rejected");
    assert.equal(validateExternalHttpsUrl("https://169.254.169.254/metadata").valid, false, "Metadata IP SSO URLs must be rejected");
    assert.equal(validateExternalHttpsUrl("https://acme.okta.com/oauth2/default").valid, true, "Public HTTPS IdP URL must be accepted");
  });

  // 17. Parquet Lake Path Confinement, Snapshot Staging & Connector Scheduler RBAC
  await runTest("17. Parquet lake enforces path confinement, stages snapshots, and restricts scheduler trigger to Admins", async () => {
    const safePath = resolveConfinedLakePath("../../etc/passwd");
    assert.ok(!safePath.includes("/etc/passwd"), "Path traversal must be neutralized inside confined lake dir");

    const lakeTable = `lake_stage_${crypto.randomBytes(3).toString("hex")}`;
    const snap = await arrowFlightEngine.registerTableWithLakeSnapshot(
      lakeTable,
      [
        { region: "NA", revenue: 120000, tenant_id: "tenant_lake_test" },
        { region: "EU", revenue: 95000, tenant_id: "tenant_lake_test" },
      ],
      { tenantId: "tenant_lake_test" }
    );
    assert.ok(snap && snap.datasetHash.length === 64, "Lake staging must produce a 64-char SHA-256 dataset hash");

    const schedTriggerRes = await fetch(`${BASE_URL}/api/v1/connectors/scheduler/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(schedTriggerRes.status, 403, "Member must receive 403 on global connector scheduler trigger");

    const schedStatusRes = await fetch(`${BASE_URL}/api/v1/connectors/scheduler/status`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(schedStatusRes.status, 200);
    const schedJson: any = await schedStatusRes.json();
    assert.equal(schedJson?.data?.maxRowsPerSync, 100000, "Connector sync limit must be lifted to 100,000 rows");
  });

  // 18. Distributed Rate Limiter sliding window check
  await runTest("18. Distributed rate limiter enforces sliding window caps cleanly", async () => {
    const id = `rl_${crypto.randomBytes(4).toString("hex")}`;
    const r1 = await distributedRateLimiter.consumeWindow("test_rl", id, 1, 60_000, 2);
    const r2 = await distributedRateLimiter.consumeWindow("test_rl", id, 1, 60_000, 2);
    const r3 = await distributedRateLimiter.consumeWindow("test_rl", id, 1, 60_000, 2);
    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
  });

  ServerStateStore.deleteLocalUser(testEmail);
  console.log("\n🎉 ALL 18 HTTP SECURITY, RBAC, AUDIT CERTIFICATES, STRIPE, SSO, PARQUET & SCHEDULER TESTS PASSED!\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("\n💥 HTTP Security Integration Suite failed:", err);
  process.exit(1);
});
