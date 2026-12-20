import assert from "node:assert/strict";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { execFileSync } from "node:child_process";
import express from "express";
import { validateReadOnlySql } from "../server/routes/connectors";
import { E2BExecutionConnector } from "../server/services/E2BExecutionConnector";
import { encryptConnectorSecret, decryptConnectorSecret } from "../server/utils/secretVault";
import { arrowFlightEngine } from "../server/services/arrowFlightEngine";
import { ServerStateStore } from "../server/services/ServerStateStore";
import { isUserAdmin } from "../server/utils/rbac";
import { resolveUserPlanTier } from "../server/limits";
import { verifyStripeWebhookSignature } from "../server/routes/billing";
import { SignedXml } from "xml-crypto";
import { validateExternalHttpsUrl, ssoPublicRouter, verifySamlXmlSignatureAndExtractClaims, resolveMappedRoleFromGroups } from "../server/routes/sso";
import { resolveConfinedLakePath, buildS3SigV4Request, downloadBufferFromS3, hydrateParquetObjectToLocalLake } from "../server/services/parquetObjectStore";
import { distributedRateLimiter } from "../server/services/distributedRateLimiter";
import { PurePostgresStore } from "../server/services/purePostgresStore";
import { escapeCsvCellSafe, scimRouter } from "../server/routes/compliance";
import { isValidCronExpression, isValidIanaTimezone, matchesCronAtTimestamp } from "../server/services/cronSchedule";
import { buildBriefingPdfBuffer } from "../server/services/briefingPdfGenerator";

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

  // 13. Bootstrap Super Admin / Enterprise override via ADMIN_EMAILS resists stale UUID Viewer/Free overrides
  await runTest("13. ADMIN_EMAILS bootstrap override resists stale UUID Viewer/Free record while members stay restricted", async () => {
    const prevAdminEmails = process.env.ADMIN_EMAILS;
    const bootstrapEmail = "admin.bootstrap@example.com";
    process.env.ADMIN_EMAILS = bootstrapEmail;
    const staleUuid = `stale-uuid-${crypto.randomBytes(4).toString("hex")}`;
    ServerStateStore.upsertUserOverride(staleUuid, {
      email: bootstrapEmail,
      role: "Viewer",
      plan: "Free",
    });

    try {
      const effective = ServerStateStore.getEffectiveUserOverride(staleUuid, bootstrapEmail);
      assert.equal(effective?.role, "Super Admin", "Bootstrap Super Admin role must override stale Viewer UUID record");
      assert.equal(effective?.plan, "Enterprise", "Bootstrap Enterprise plan must override stale Free UUID record");
      assert.equal(
        isUserAdmin({ id: staleUuid, email: bootstrapEmail, role: "Viewer" }),
        true,
        "isUserAdmin must return true for configured ADMIN_EMAILS even with stale Viewer record"
      );
      assert.equal(
        resolveUserPlanTier({ id: staleUuid, email: bootstrapEmail, plan: "free" }),
        "enterprise",
        "resolveUserPlanTier must return enterprise for configured ADMIN_EMAILS"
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
      if (prevAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = prevAdminEmails;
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

  // 19. Private RFC-1918 & loopback SSRF blocking on Postgres connector
  await runTest("19. Postgres connector rejects RFC-1918 private networks and loopback hosts with 403", async () => {
    const privateHosts = ["10.0.0.1", "192.168.1.1", "172.16.0.1", "127.0.0.1"];
    for (const host of privateHosts) {
      const res = await fetch(`${BASE_URL}/api/v1/connectors/postgres/query`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          connectionString: `postgresql://user:pass@${host}:5432/prod`,
          sql: "SELECT 1",
        }),
      });
      assert.equal(res.status, 403, `Expected 403 SSRF block for private/loopback host ${host}, got ${res.status}`);
    }
  });

  // 20. SAML 2.0 XML signature verification & single-use sso_code exchange
  await runTest("20. SAML 2.0 ACS verifies RSA-SHA256 XML signatures, rejects tampered XML, and exchanges single-use code", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const samlDomain = `saml-verify-${crypto.randomBytes(3).toString("hex")}.example.com`;
    const userEmail = `alice@${samlDomain}`;
    const rawResponseXml =
      `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_resp1">` +
      `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_assert1">` +
      `<saml:Issuer>https://idp.${samlDomain}/entity</saml:Issuer>` +
      `<saml:Subject><saml:NameID>${userEmail}</saml:NameID></saml:Subject>` +
      `</saml:Assertion></samlp:Response>`;

    const sig = new SignedXml({
      privateKey,
      signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
      canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
    });
    sig.addReference({
      xpath: "//*[local-name(.)='Assertion']",
      digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
      transforms: [
        "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
        "http://www.w3.org/2001/10/xml-exc-c14n#",
      ],
    });
    sig.computeSignature(rawResponseXml, {
      location: { reference: "//*[local-name(.)='Issuer']", action: "after" },
    });
    const signedResponseXml = sig.getSignedXml();

    const validCheck = verifySamlXmlSignatureAndExtractClaims(signedResponseXml, publicKey);
    assert.equal(validCheck.valid, true, `Valid signed SAML assertion must verify: ${validCheck.reason || ""}`);
    assert.equal(validCheck.email, userEmail);

    const tamperedXml = signedResponseXml.replace(userEmail, `mallory@${samlDomain}`);
    const tamperedCheck = verifySamlXmlSignatureAndExtractClaims(tamperedXml, publicKey);
    assert.equal(tamperedCheck.valid, false, "Tampered SAML NameID must fail XML DigestValue/Signature check");

    // Mount ssoPublicRouter on ephemeral Express port to verify full HTTP ACS -> 302 sso_code -> /exchange
    ServerStateStore.upsertSsoConfig({
      domain: samlDomain,
      organization_id: "org_saml_test",
      provider_type: "saml",
      display_name: "SAML Test Corp",
      sso_url: `https://idp.${samlDomain}/sso`,
      entity_id: `https://idp.${samlDomain}/entity`,
      certificate_pem: publicKey,
      enabled: true,
      updated_at: new Date().toISOString(),
    });

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    app.use("/api/v1/sso", ssoPublicRouter);
    const srv = await new Promise<import("http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = srv.address() as import("net").AddressInfo;
    const localSsoBase = `http://127.0.0.1:${addr.port}/api/v1/sso`;

    try {
      const unsignedRes = await fetch(`${localSsoBase}/saml/acs`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          SAMLResponse: Buffer.from(`<samlp:Response><saml:Assertion><saml:Subject><saml:NameID>${userEmail}</saml:NameID></saml:Subject></saml:Assertion></samlp:Response>`).toString("base64"),
        }).toString(),
        redirect: "manual",
      });
      assert.equal(unsignedRes.status, 401, "Unsigned SAML XML must be rejected with 401");

      const validAcsRes = await fetch(`${localSsoBase}/saml/acs`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          SAMLResponse: Buffer.from(signedResponseXml).toString("base64"),
          RelayState: samlDomain,
        }).toString(),
        redirect: "manual",
      });
      assert.equal(validAcsRes.status, 302, "Valid SAML ACS post must redirect to /auth/callback?sso_code=...");
      const location = validAcsRes.headers.get("location") || "";
      const ssoCode = new URL(location).searchParams.get("sso_code") || "";
      assert.ok(ssoCode.startsWith("vx_sso_"), "Redirect must include one-time sso_code");

      const exchRes = await fetch(`${localSsoBase}/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ssoCode }),
      });
      assert.equal(exchRes.status, 200);
      const exchJson: any = await exchRes.json();
      assert.ok(exchJson?.data?.session?.access_token?.startsWith("vx_sess_"), "Exchange must return signed vx_sess_ token");

      const replayRes = await fetch(`${localSsoBase}/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ssoCode }),
      });
      assert.equal(replayRes.status, 401, "Replaying single-use ssoCode must return 401");
    } finally {
      srv.close();
      ServerStateStore.deleteLocalUser(userEmail);
    }
  });

  // 21. OIDC callback rejects tampered/forged state on live server
  await runTest("21. OIDC callback rejects forged state with 401", async () => {
    const res = await fetch(`${BASE_URL}/api/v1/sso/oidc/callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "fake_auth_code", state: "forged-tampered-state" }),
    });
    assert.equal(res.status, 401, "Tampered OIDC state must be rejected with 401");
  });

  // 22. NODE_ENV=production fail-fast check in strict self-hosted mode + managed Cloud Run graceful boot
  await runTest("22. Production boot fails fast in strict mode when secrets are missing & boots cleanly on managed Cloud Run", async () => {
    let exitCode = 0;
    let combinedOutput = "";
    try {
      execFileSync(
        process.execPath,
        ["--import", "tsx", "-e", "import('./server.ts').then(m => m.assertProductionSecurityConfig())"],
        {
          env: {
            ...process.env,
            NODE_ENV: "production",
            VIVEXA_SKIP_AUTO_START: "true",
            K_SERVICE: "",
            K_REVISION: "",
            AUDIT_SIGNING_SECRET: "",
            SESSION_SECRET: "",
            LOCAL_AUTH_SECRET: "",
          },
          stdio: "pipe",
          timeout: 15000,
        }
      );
    } catch (err: any) {
      exitCode = err.status || 1;
      combinedOutput = `${err.stdout?.toString() || ""}${err.stderr?.toString() || ""}`;
    }
    assert.notEqual(exitCode, 0, "Strict production boot check without secrets must exit non-zero");
    assert.ok(
      combinedOutput.includes("FATAL SECURITY CONFIGURATION"),
      `Expected FATAL SECURITY CONFIGURATION error, got: ${combinedOutput}`
    );

    // Managed Cloud Run revision without custom secrets must pass startup checks with 256-bit random runtime keys
    execFileSync(
      process.execPath,
      ["--import", "tsx", "-e", "import('./server.ts').then(m => m.assertProductionSecurityConfig())"],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          VIVEXA_SKIP_AUTO_START: "true",
          K_SERVICE: "vivexa",
          K_REVISION: "vivexa-00087-test",
          STRICT_PRODUCTION_SECRETS: "",
          AUDIT_SIGNING_SECRET: "",
          SESSION_SECRET: "",
          LOCAL_AUTH_SECRET: "",
        },
        stdio: "pipe",
        timeout: 15000,
      }
    );
  });

  // 23. Direct async Postgres/cache per-user state getters & tier resolution
  await runTest("23. Async per-user state getters (settings, API keys, SSO configs, plan tier) stay consistent across updates", async () => {
    const { resolveUserPlanTierAsync } = await import("../server/limits");
    const uid = `async-test-${crypto.randomBytes(4).toString("hex")}`;
    const email = `${uid}@example.com`;
    ServerStateStore.upsertUserSettings(uid, {
      theme: "light",
      plan: "Pro",
      profile: { full_name: "Async Verifier" },
    });
    const settings = await ServerStateStore.getUserSettingsAsync(uid);
    assert.equal(settings?.plan, "Pro");
    assert.equal(settings?.theme, "light");

    const tier = await resolveUserPlanTierAsync({ id: uid, email });
    assert.equal(tier, "pro", "resolveUserPlanTierAsync must reflect Pro settings immediately");

    const keys = await ServerStateStore.getApiKeysAsync(uid);
    assert.ok(Array.isArray(keys), "getApiKeysAsync must return an array");

    const ssoConfigs = await ServerStateStore.listSsoConfigsAsync();
    assert.ok(Array.isArray(ssoConfigs), "listSsoConfigsAsync must return sanitized configs");

    ServerStateStore.deleteUserOverride(uid);
  });

  // 24. S3/R2 SigV4 GET Readback, Cross-Bucket SSRF Rejection & Lake Hydration Confinement
  await runTest("24. S3/R2 SigV4 GET signer, cross-bucket SSRF rejection & lake hydration path confinement", async () => {
    const emptySha256 = crypto.createHash("sha256").update(Buffer.alloc(0)).digest("hex");
    const signedGet = buildS3SigV4Request({
      method: "GET",
      endpoint: "https://s3.us-east-1.amazonaws.com",
      region: "us-east-1",
      bucket: "vivexa-lake-prod",
      objectKey: "tenant_alpha/table_1.parquet",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      payloadHash: emptySha256,
    });
    assert.ok(signedGet, "buildS3SigV4Request must return signed URL + headers");
    assert.ok(signedGet!.url.endsWith("/vivexa-lake-prod/tenant_alpha/table_1.parquet"));
    assert.ok(signedGet!.headers.Authorization.startsWith("AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/"));
    assert.equal(signedGet!.headers["x-amz-content-sha256"], emptySha256);

    // Cross-bucket URI must fail closed (return null) when S3 bucket doesn't match or S3 not configured
    const crossBucketResult = await downloadBufferFromS3("s3://evil-attacker-bucket/secret.parquet");
    assert.equal(crossBucketResult, null, "Cross-bucket or unconfigured S3 URI readback must fail closed");

    // Path traversal file:// URI outside lake directory must fail closed (return null)
    const traversalResult = await hydrateParquetObjectToLocalLake("file:///etc/passwd");
    assert.equal(traversalResult, null, "Parquet lake hydration must reject file:// URIs outside confined lake dir");
  });

  // 25. SAML 2.0 Exclusive C14N XSW Attack Defense, XXE Blocking & IdP Group-to-Role Mapping
  await runTest("25. SAML 2.0 Exclusive C14N defeats XML Signature Wrapping (XSW), XXE & maps IdP groups to roles", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const victimEmail = "legit.analyst@acme.example.com";
    const spoofedEmail = "evil.admin@acme.example.com";
    const baseXml =
      `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_resp_xsw">` +
      `<saml:Assertion ID="_signed_assert">` +
      `<saml:Issuer>https://idp.acme.example.com/entity</saml:Issuer>` +
      `<saml:Subject><saml:NameID>${victimEmail}</saml:NameID></saml:Subject>` +
      `<saml:AttributeStatement>` +
      `<saml:Attribute Name="groups"><saml:AttributeValue>Analytics-Scientists</saml:AttributeValue><saml:AttributeValue>All-Staff</saml:AttributeValue></saml:Attribute>` +
      `</saml:AttributeStatement>` +
      `</saml:Assertion></samlp:Response>`;

    const signer = new SignedXml({
      privateKey,
      signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
      canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
    });
    signer.addReference({
      xpath: "//*[local-name(.)='Assertion']",
      digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
      transforms: [
        "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
        "http://www.w3.org/2001/10/xml-exc-c14n#",
      ],
    });
    signer.computeSignature(baseXml, {
      location: { reference: "//*[local-name(.)='Issuer']", action: "after" },
    });
    const signedXml = signer.getSignedXml();

    // XSW attack: prepend an unsigned Assertion with spoofed admin email BEFORE the legitimately signed Assertion
    const xswWrappedXml = signedXml.replace(
      "<saml:Assertion",
      `<saml:Assertion ID="_evil_unsigned"><saml:Subject><saml:NameID>${spoofedEmail}</saml:NameID></saml:Subject></saml:Assertion><saml:Assertion`
    );

    const xswResult = verifySamlXmlSignatureAndExtractClaims(xswWrappedXml, publicKey);
    assert.equal(xswResult.valid, true, `Signed reference inside XSW document verifies, but MUST only trust signed subtree: ${xswResult.reason || ""}`);
    assert.equal(xswResult.email, victimEmail, "XSW defense MUST extract email strictly from signed subtree, NEVER spoofed unsigned assertion");
    assert.notEqual(xswResult.email, spoofedEmail);
    assert.ok(xswResult.groups?.includes("Analytics-Scientists"), "Signed SAML groups must be extracted");

    // Verify IdP Group-to-Role mapping picks highest-priority mapped role
    const mappedRole = resolveMappedRoleFromGroups(xswResult.groups, {
      "All-Staff": "Viewer",
      "Analytics-Scientists": "Data Scientist",
    });
    assert.equal(mappedRole, "Data Scientist");

    // XXE DOCTYPE must be rejected
    const xxeRes = verifySamlXmlSignatureAndExtractClaims(
      `<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>${signedXml}`,
      publicKey
    );
    assert.equal(xxeRes.valid, false, "XXE DOCTYPE SAML XML must be rejected");
  });

  // Register a fresh regular Member user for Tests #26 & #27 so the strict 30 req/min Free-tier rate limit stays enforced
  const testEmail2 = `sec_test_2_${crypto.randomBytes(4).toString("hex")}@example.com`;
  let memberToken2 = "";
  {
    const reg2 = await fetch(`${BASE_URL}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail2,
        password: `Vx!SecTest2_${crypto.randomBytes(6).toString("hex")}`,
        firstName: "Security",
        lastName: "MemberTwo",
      }),
    });
    assert.ok(reg2.status === 200 || reg2.status === 201, `Expected 200/201 registering second member, got ${reg2.status}`);
    const reg2Json: any = await reg2.json();
    memberToken2 = reg2Json?.data?.session?.access_token || reg2Json?.session?.access_token || "";
    assert.ok(memberToken2.startsWith("vx_sess_"), "Second member registration must return access token");
  }

  // 26. Pure-Postgres Store CRUD, Compliance RBAC, CSV Formula Injection Escaping & SIEM SSRF
  await runTest("26. Pure-Postgres store, Compliance RBAC, CSV formula escaping & SIEM webhook SSRF protection", async () => {
    // CSV formula injection defense
    assert.equal(escapeCsvCellSafe("=HYPERLINK(\"http://evil\",\"click\")"), `"'=HYPERLINK(""http://evil"",""click"")"`);
    assert.equal(escapeCsvCellSafe("+SUM(A1:A2)"), `'+SUM(A1:A2)`);
    assert.equal(escapeCsvCellSafe("normal_value"), "normal_value");

    // PurePostgresStore CRUD round-trip
    const proj = await PurePostgresStore.createProject({
      user_id: "pure_pg_user_1",
      name: "Pure PG Financial Audit",
      description: "Zero-Supabase project record",
      status: "active",
    });
    assert.ok(proj.id);
    const fetchedProj = await PurePostgresStore.getProject(proj.id);
    assert.equal(fetchedProj?.name, "Pure PG Financial Audit");
    await PurePostgresStore.deleteProject(proj.id);

    // Compliance RBAC: regular member must receive 403 on admin compliance endpoints
    const nonAdminExport = await fetch(`${BASE_URL}/api/v1/compliance/audit-logs/export?format=csv`, {
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(nonAdminExport.status, 403, "Non-admin user must be denied compliance audit log export with 403");

    const nonAdminScim = await fetch(`${BASE_URL}/api/v1/compliance/scim/v2/Users`, {
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(nonAdminScim.status, 403, "Non-admin user must be denied SCIM 2.0 provisioning with 403");

    // SIEM webhook private IP SSRF block
    const siemUnauth = await fetch(`${BASE_URL}/api/v1/compliance/siem/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${memberToken2}` },
      body: JSON.stringify({ webhookUrl: "https://10.0.0.1/siem-hook" }),
    });
    assert.ok(siemUnauth.status === 403 || siemUnauth.status === 400, "Non-admin or private SIEM webhook must be blocked");
  });

  // 27. Scheduled Board Briefings Execution & Public Sample Audit Certificate Live Verifier
  await runTest("27. Scheduled Board Briefings execute verified SQL -> Signed Audit Certificate & Public Sample Verifier passes", async () => {
    // 1. Public sample certificate endpoint + verification round-trip (no auth required)
    const sampleRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/sample`);
    assert.equal(sampleRes.status, 200, "Public sample audit certificate endpoint must return 200");
    const sampleJson: any = await sampleRes.json();
    const sampleCertId: string = sampleJson?.data?.certificateId;
    assert.ok(sampleCertId?.startsWith("cert_"), "Sample endpoint must return a valid cert_ ID");

    const verifySampleRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/${encodeURIComponent(sampleCertId)}/verify`);
    assert.equal(verifySampleRes.status, 200);
    const verifySampleJson: any = await verifySampleRes.json();
    assert.equal(verifySampleJson?.data?.valid, true, "Sample audit certificate must cryptographically verify as authentic");

    // 2. Upload a real CSV dataset and run a Scheduled Board Briefing against it
    const form = new FormData();
    const csvBlob = new Blob(["dept,spend\nEng,42000\nSales,31000\nEng,18000\n"], { type: "text/csv" });
    form.append("file", csvBlob, "briefing_test.csv");
    form.append("name", "Briefing Test Dataset");

    const upRes = await fetch(`${BASE_URL}/api/v1/datasets/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${memberToken2}` },
      body: form,
    });
    assert.equal(upRes.status, 201, `Expected 201 uploading briefing CSV, got ${upRes.status}`);
    const upJson: any = await upRes.json();
    const datasetId = upJson?.data?.id || upJson?.data?.dataset?.id;
    assert.ok(datasetId, "Dataset upload must return dataset ID");
    const tableName = upJson?.data?.lake_table_name || String(datasetId).replace(/[^a-zA-Z0-9_]/g, "_");

    const createBrRes = await fetch(`${BASE_URL}/api/v1/briefings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
      },
      body: JSON.stringify({
        name: "Weekly Dept Spend Board Briefing",
        datasetTable: tableName,
        scheduleCadence: "weekly",
        prompt: "Summarize total spend by department",
      }),
    });
    assert.equal(createBrRes.status, 201, `Expected 201 creating briefing, got ${createBrRes.status}`);
    const createBrJson: any = await createBrRes.json();
    const briefingId = createBrJson?.data?.briefing?.id;
    assert.ok(briefingId, "Briefing creation must return briefing ID");

    const runBrRes = await fetch(`${BASE_URL}/api/v1/briefings/${briefingId}/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(runBrRes.status, 200, `Expected 200 executing briefing, got ${runBrRes.status}`);
    const runBrJson: any = await runBrRes.json();
    const issuedCertId = runBrJson?.data?.certificateId;
    assert.ok(issuedCertId?.startsWith("cert_"), "Running a scheduled briefing must issue a signed Audit Certificate");

    const verifyIssuedRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/${encodeURIComponent(issuedCertId)}/verify`);
    assert.equal(verifyIssuedRes.status, 200);
    const verifyIssuedJson: any = await verifyIssuedRes.json();
    assert.equal(verifyIssuedJson?.data?.valid, true, "Briefing-issued Audit Certificate must verify as authentic");
    assert.ok(runBrJson?.data?.reportId?.startsWith("rep_"), "Running a scheduled briefing must also save a Pure-Postgres report snapshot");
  });

  // 28. Pure-Postgres Reports CRUD, Cross-User Ownership Isolation (IDOR) & Briefing Email Header Validation
  await runTest("28. Pure-Postgres /api/v1/reports CRUD, strict cross-user ownership isolation & briefing email validation", async () => {
    // 1. User 2 saves an executive report into Pure-Postgres
    const saveRepRes = await fetch(`${BASE_URL}/api/v1/reports`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
      },
      body: JSON.stringify({
        title: "Q4 Confidential CFO Variance Memo",
        format: "Board Presentation & Deck",
        content_json: { executive_summary: "Verified EBITDA variance +11.4%" },
      }),
    });
    assert.equal(saveRepRes.status, 201, `Expected 201 saving report, got ${saveRepRes.status}`);
    const saveRepJson: any = await saveRepRes.json();
    const reportId = saveRepJson?.data?.report?.id;
    assert.ok(reportId?.startsWith("rep_"), "Saved report must return rep_ ID");

    // 2. Owner can fetch and list their report
    const getOwnRes = await fetch(`${BASE_URL}/api/v1/reports/${encodeURIComponent(reportId)}`, {
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(getOwnRes.status, 200);
    const getOwnJson: any = await getOwnRes.json();
    assert.equal(getOwnJson?.data?.report?.title, "Q4 Confidential CFO Variance Memo");

    // 3. Cross-user IDOR isolation: User 1 (memberToken) MUST get 404 on User 2's report GET and DELETE
    const otherGetRes = await fetch(`${BASE_URL}/api/v1/reports/${encodeURIComponent(reportId)}`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(otherGetRes.status, 404, "Different user must not read another user's saved executive report");

    const otherDelRes = await fetch(`${BASE_URL}/api/v1/reports/${encodeURIComponent(reportId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(otherDelRes.status, 404, "Different user must not delete another user's saved executive report");

    // 4. Owner can cleanly delete their report
    const ownDelRes = await fetch(`${BASE_URL}/api/v1/reports/${encodeURIComponent(reportId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(ownDelRes.status, 200);

    // 5. Briefing rejects CRLF email header injection / malformed email
    const badEmailRes = await fetch(`${BASE_URL}/api/v1/briefings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
      },
      body: JSON.stringify({
        name: "Injected Header Test",
        datasetTable: "safe_table",
        scheduleCadence: "weekly",
        recipientEmail: "cfo@company.com\r\nBcc: attacker@evil.com",
      }),
    });
    assert.equal(badEmailRes.status, 400, "CRLF email header injection in briefing recipientEmail must be rejected with 400");
  });

  // 29. SCIM 2.0 External Bearer Token Auth (crypto.timingSafeEqual) & RFC 7644 PUT/PATCH Lifecycle
  await runTest("29. SCIM 2.0 external Bearer token auth (timingSafeEqual) & RFC 7644 user filter/PATCH/PUT lifecycle", async () => {
    // 1. Live server SCIM mount must evaluate vx_scim_ token BEFORE requireAuth (returns 403 disabled or 401 invalid, never 404)
    const liveScimRes = await fetch(`${BASE_URL}/api/v1/compliance/scim/v2/Users`, {
      headers: { Authorization: "Bearer vx_scim_invalid_probe_token" },
    });
    assert.ok(
      liveScimRes.status === 403 || liveScimRes.status === 401,
      `Live SCIM endpoint must reject invalid/disabled vx_scim_ bearer token with 401/403, got ${liveScimRes.status}`
    );

    // 2. Full RFC 7644 lifecycle over ephemeral HTTP server mounting scimRouter
    const scimApp = express();
    scimApp.use(express.json());
    scimApp.use("/scim/v2", scimRouter);
    const scimServer = await new Promise<import("http").Server>((resolve) => {
      const s = scimApp.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const addr = scimServer.address() as import("net").AddressInfo;
      const scimBase = `http://127.0.0.1:${addr.port}/scim/v2`;
      const rawScimToken = `vx_scim_${crypto.randomBytes(16).toString("hex")}`;
      const encryptedScimToken = encryptConnectorSecret({ token: rawScimToken });

      // Enable SCIM + store encrypted token
      await PurePostgresStore.upsertComplianceSettings("default_org", {
        scim_enabled: true,
        encrypted_scim_token: encryptedScimToken,
      });

      // Wrong SCIM token -> 401
      const wrongTok = await fetch(`${scimBase}/Users`, {
        headers: { Authorization: `Bearer vx_scim_${"0".repeat(32)}` },
      });
      assert.equal(wrongTok.status, 401, "Wrong vx_scim_ token must return 401");

      // Provision user via POST /Users
      const scimEmail = `scim_okta_${crypto.randomBytes(4).toString("hex")}@corp.example.com`;
      const createRes = await fetch(`${scimBase}/Users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/scim+json",
          Authorization: `Bearer ${rawScimToken}`,
        },
        body: JSON.stringify({
          userName: scimEmail,
          name: { givenName: "Okta", familyName: "Analyst" },
          active: true,
          roles: [{ value: "Analyst" }],
        }),
      });
      assert.equal(createRes.status, 201, `SCIM POST /Users must return 201, got ${createRes.status}`);
      const created: any = await createRes.json();
      assert.equal(created.userName, scimEmail);
      assert.equal(created.active, true);
      assert.ok(created.id, "SCIM POST /Users must return a resource id");

      // Filter lookup via GET /Users?filter=userName eq "..."
      const filterRes = await fetch(
        `${scimBase}/Users?filter=${encodeURIComponent(`userName eq "${scimEmail}"`)}`,
        { headers: { Authorization: `Bearer ${rawScimToken}` } }
      );
      assert.equal(filterRes.status, 200);
      const filterJson: any = await filterRes.json();
      assert.equal(filterJson.totalResults, 1, "SCIM filter must match exactly 1 user");

      // RFC 7644 PATCH deactivation (active: false)
      const patchRes = await fetch(`${scimBase}/Users/${encodeURIComponent(created.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/scim+json",
          Authorization: `Bearer ${rawScimToken}`,
        },
        body: JSON.stringify({
          schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
          Operations: [{ op: "replace", path: "active", value: false }],
        }),
      });
      assert.equal(patchRes.status, 200, `SCIM PATCH /Users/:id must return 200, got ${patchRes.status}`);
      const patched: any = await patchRes.json();
      assert.equal(patched.active, false, "SCIM PATCH must deactivate user (active=false)");

      // RFC 7644 PUT role update & reactivation
      const putRes = await fetch(`${scimBase}/Users/${encodeURIComponent(created.id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/scim+json",
          Authorization: `Bearer ${rawScimToken}`,
        },
        body: JSON.stringify({
          userName: scimEmail,
          active: true,
          roles: [{ value: "Data Scientist" }],
        }),
      });
      assert.equal(putRes.status, 200);
      const putJson: any = await putRes.json();
      assert.equal(putJson.active, true);
      assert.equal(putJson.roles?.[0]?.value, "Data Scientist");

      // Clean up provisioned user
      const delRes = await fetch(`${scimBase}/Users/${encodeURIComponent(created.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${rawScimToken}` },
      });
      assert.equal(delRes.status, 204);
      ServerStateStore.deleteLocalUser(scimEmail);

      // Disable SCIM -> 403 even with valid token
      await PurePostgresStore.upsertComplianceSettings("default_org", {
        scim_enabled: false,
      });
      const disabledRes = await fetch(`${scimBase}/Users`, {
        headers: { Authorization: `Bearer ${rawScimToken}` },
      });
      assert.equal(disabledRes.status, 403, "Disabled SCIM must reject valid bearer token with 403");
    } finally {
      scimServer.close();
    }
  });

  // 30. Distributed Lock Mutual Exclusion, Cron + IANA Timezone, PDF Briefing Attachment & Pure-Postgres Extended Parity
  await runTest("30. Distributed locks, Cron/IANA timezone scheduler, PDF board memo generator & Pure-Postgres parity", async () => {
    // 1. Distributed lock mutual exclusion
    const lockKey = `test_briefing_lock_${crypto.randomBytes(4).toString("hex")}`;
    const token1 = await distributedRateLimiter.acquireDistributedLock(lockKey, 15_000);
    assert.ok(token1, "First replica must acquire distributed lock");

    const token2 = await distributedRateLimiter.acquireDistributedLock(lockKey, 15_000);
    assert.equal(token2, null, "Second replica must NOT acquire already-held distributed lock");

    await distributedRateLimiter.releaseDistributedLock(lockKey, token1);
    const token3 = await distributedRateLimiter.acquireDistributedLock(lockKey, 15_000);
    assert.ok(token3, "Lock must be acquirable again after release");
    await distributedRateLimiter.releaseDistributedLock(lockKey, token3);

    // 2. Timezone-aware 5-field Cron parser
    assert.equal(isValidCronExpression("0 8 * * 1"), true);
    assert.equal(isValidCronExpression("invalid cron"), false);
    assert.equal(isValidIanaTimezone("America/New_York"), true);
    assert.equal(isValidIanaTimezone("Not/A_Real_Zone"), false);
    // 2026-06-01T12:00:00Z is Monday 08:00 EDT (America/New_York)
    const mondayMorningMs = Date.parse("2026-06-01T12:00:00Z");
    assert.equal(matchesCronAtTimestamp("0 8 * * 1", mondayMorningMs, "America/New_York"), true);
    assert.equal(matchesCronAtTimestamp("0 8 * * 1", mondayMorningMs, "UTC"), false);

    // 3. Real PDF board memo buffer generation
    const pdfBuf = buildBriefingPdfBuffer({
      title: "Q4 CFO Executive Memo",
      datasetTable: "revenue_q4",
      generatedAt: "2026-06-01T12:00:00Z",
      pipelineUsed: "Python 3.11 + Two-Step Audit",
      certificateId: "cert_test_pdf_001",
      sha256Hash: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      verifyPath: "/api/v1/audit/certificates/cert_test_pdf_001/verify",
      summary: "Verified Q4 EBITDA margin expanded 240bps across EMEA and North America.",
      metrics: [
        { label: "Total Revenue", value: "$14,250,000" },
        { label: "Verified Rows", value: 1420 },
      ],
    });
    const pdfText = pdfBuf.toString("latin1");
    assert.ok(pdfText.startsWith("%PDF-1.4"), "Generated PDF must begin with %PDF-1.4 header");
    assert.ok(pdfText.includes("cert_test_pdf_001"), "Generated PDF must embed Audit Certificate ID");
    assert.ok(pdfText.includes("%%EOF"), "Generated PDF must terminate cleanly with %%EOF");

    // 4. Pure-Postgres Extended Endpoints (Notebooks, Workspaces, Sharing) live over HTTP
    const nbCreate = await fetch(`${BASE_URL}/api/v1/notebook/saved`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${memberToken2}` },
      body: JSON.stringify({
        name: "Pure PG Audit Notebook",
        cells: [{ id: "c1", language: "python", code: "print(2 + 2)" }],
      }),
    });
    assert.equal(nbCreate.status, 201, `POST /api/v1/notebook/saved expected 201, got ${nbCreate.status}`);
    const nbJson: any = await nbCreate.json();
    const nbId = nbJson?.data?.notebook?.id || nbJson?.data?.id;
    assert.ok(nbId?.startsWith("nb_"), "Saved notebook must return nb_ ID");

    const nbDel = await fetch(`${BASE_URL}/api/v1/notebook/saved/${encodeURIComponent(nbId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(nbDel.status, 200);

    const wsRes = await fetch(`${BASE_URL}/api/v1/organization/workspaces`, {
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(wsRes.status, 200, "GET /api/v1/organization/workspaces must succeed in Pure-Postgres mode");
  });

  // 31. Enterprise Connectors (Databricks, Redshift, MySQL, SQL Server, S3/GCS) SSRF & Read-Only SQL Defenses + /trust Route
  await runTest("31. Databricks, Redshift, MySQL, SQL Server & S3/GCS connectors enforce SSRF + read-only SQL & /trust returns 200", async () => {
    const authJsonHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${memberToken2}`,
    };

    // Databricks: private cloud metadata SSRF blocked (403) + DROP TABLE blocked (400)
    const dbxSsrf = await fetch(`${BASE_URL}/api/v1/connectors/databricks/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        host: "169.254.169.254",
        warehouseId: "wh_12345678",
        accessToken: "dapi_test_token_123456",
        sql: "SELECT 1",
      }),
    });
    assert.equal(dbxSsrf.status, 403, `Databricks metadata IP must return 403, got ${dbxSsrf.status}`);

    const dbxWrite = await fetch(`${BASE_URL}/api/v1/connectors/databricks/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        host: "adb-12345.azuredatabricks.net",
        warehouseId: "wh_12345678",
        accessToken: "dapi_test_token_123456",
        sql: "DROP TABLE finance_ledger",
      }),
    });
    assert.equal(dbxWrite.status, 400, "Databricks write SQL must return 400");

    // Redshift: RFC-1918 IP blocked (403) + DELETE blocked (400)
    const rsSsrf = await fetch(`${BASE_URL}/api/v1/connectors/redshift/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        host: "10.0.0.12",
        database: "dev",
        username: "ro_user",
        sql: "SELECT 1",
      }),
    });
    assert.equal(rsSsrf.status, 403, `Redshift RFC-1918 IP must return 403, got ${rsSsrf.status}`);

    const rsWrite = await fetch(`${BASE_URL}/api/v1/connectors/redshift/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        host: "example.com",
        database: "dev",
        username: "ro_user",
        sql: "DELETE FROM sales",
      }),
    });
    assert.equal(rsWrite.status, 400, "Redshift write SQL must return 400");

    // MySQL: loopback IP blocked (403) + UPDATE blocked (400)
    const mySsrf = await fetch(`${BASE_URL}/api/v1/connectors/mysql/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        host: "127.0.0.1",
        database: "analytics",
        username: "ro",
        sql: "SELECT 1",
      }),
    });
    assert.equal(mySsrf.status, 403, `MySQL loopback IP must return 403, got ${mySsrf.status}`);

    const myWrite = await fetch(`${BASE_URL}/api/v1/connectors/mysql/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        host: "example.com",
        database: "analytics",
        username: "ro",
        sql: "UPDATE transactions SET amount = 0",
      }),
    });
    assert.equal(myWrite.status, 400, "MySQL write SQL must return 400");

    // SQL Server: metadata IP blocked (403) + EXEC xp_cmdshell blocked (400)
    const msSsrf = await fetch(`${BASE_URL}/api/v1/connectors/mssql/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        server: "169.254.169.254",
        database: "erp",
        username: "ro",
        sql: "SELECT 1",
      }),
    });
    assert.equal(msSsrf.status, 403, `SQL Server metadata IP must return 403, got ${msSsrf.status}`);

    const msWrite = await fetch(`${BASE_URL}/api/v1/connectors/mssql/query`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        server: "example.com",
        database: "erp",
        username: "ro",
        sql: "EXEC xp_cmdshell 'whoami'",
      }),
    });
    assert.equal(msWrite.status, 400, "SQL Server xp_cmdshell must return 400");

    // S3 / GCS Parquet Browser: custom private endpoint SSRF blocked (403)
    const s3Ssrf = await fetch(`${BASE_URL}/api/v1/connectors/object-storage/list`, {
      method: "POST",
      headers: authJsonHeaders,
      body: JSON.stringify({
        provider: "s3",
        bucket: "finance-lakehouse",
        endpoint: "https://10.0.0.5",
      }),
    });
    assert.equal(s3Ssrf.status, 403, `S3 custom private endpoint must return 403, got ${s3Ssrf.status}`);

    // Public Security & Trust Center page route serves HTTP 200
    const trustRes = await fetch(`${BASE_URL}/trust`);
    assert.equal(trustRes.status, 200, `GET /trust must return 200, got ${trustRes.status}`);
  });

  // 32. Organization / Team RBAC, Invitations, Shared Assets & Cross-Tenant Isolation
  const orgTestEmail3 = `sec_org_outsider_${crypto.randomBytes(4).toString("hex")}@example.com`;
  await runTest("32. Organization RBAC: Personal Workspace, Invitations, Viewer Read-Only, Owner Guard & Cross-Tenant Isolation", async () => {
    // User A (memberToken) gets an auto-provisioned Personal Workspace with zero friction
    const wsRes = await fetch(`${BASE_URL}/api/v1/organization/workspaces`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(wsRes.status, 200, `GET /organization/workspaces must return 200, got ${wsRes.status}`);
    const wsJson: any = await wsRes.json();
    const initialWorkspaces = Array.isArray(wsJson?.data) ? wsJson.data : [];
    assert.ok(initialWorkspaces.length >= 1, "User must auto-receive a Personal Workspace");
    const personalWs = initialWorkspaces.find((w: any) => w.is_personal === true);
    assert.ok(personalWs?.id, "Auto-provisioned workspace must be marked is_personal=true");

    // Inviting teammates into a Personal Workspace must be rejected (400)
    const personalInviteRes = await fetch(`${BASE_URL}/api/v1/organization/invite`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": personalWs.id,
      },
      body: JSON.stringify({ workspace_id: personalWs.id, email: testEmail2, role: "analyst" }),
    });
    assert.equal(
      personalInviteRes.status,
      400,
      `Inviting into a Personal Workspace must return 400, got ${personalInviteRes.status}`
    );

    // Deleting a Personal Workspace must be rejected (400)
    const delPersonalRes = await fetch(`${BASE_URL}/api/v1/organization/workspaces/${encodeURIComponent(personalWs.id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(
      delPersonalRes.status,
      400,
      `Deleting a Personal Workspace must return 400, got ${delPersonalRes.status}`
    );

    // User A creates a Team Organization
    const createOrgRes = await fetch(`${BASE_URL}/api/v1/organization/workspaces`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({ name: "Vivexa Team Isolation QA", industry: "Enterprise Analytics" }),
    });
    assert.ok(
      createOrgRes.status === 200 || createOrgRes.status === 201,
      `POST /organization/workspaces must succeed, got ${createOrgRes.status}`
    );
    const createOrgJson: any = await createOrgRes.json();
    const teamOrgId = createOrgJson?.data?.id || createOrgJson?.workspace?.id;
    assert.ok(teamOrgId, "Created Team Organization must return an id");
    assert.equal(createOrgJson?.data?.is_personal, false, "Created Team Organization must have is_personal=false");

    // User A creates a shared project & shared notebook inside the Team Organization
    const createProjRes = await fetch(`${BASE_URL}/api/v1/projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({
        name: "Shared Org Forecast Initiative",
        description: "Team-scoped project for RBAC verification",
        industry: "Finance",
      }),
    });
    assert.ok(
      createProjRes.status === 200 || createProjRes.status === 201,
      `Owner must be able to create org project, got ${createProjRes.status}`
    );
    const createProjJson: any = await createProjRes.json();
    const sharedProjectId = createProjJson?.data?.id || createProjJson?.id;
    assert.ok(sharedProjectId, "Shared project must return an id");

    const createNbRes = await fetch(`${BASE_URL}/api/v1/notebook/saved`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({
        title: "Shared Org SQL Notebook",
        cells: [{ id: "c1", type: "sql", code: "SELECT 1 AS ok" }],
      }),
    });
    assert.equal(createNbRes.status, 201, `Owner must save org notebook, got ${createNbRes.status}`);
    const createNbJson: any = await createNbRes.json();
    const sharedNotebookId = createNbJson?.data?.notebook?.id;
    assert.ok(sharedNotebookId, "Shared notebook must return an id");

    // User A invites User B (testEmail2) as Viewer, then rotates/resends invite token
    const inviteRes = await fetch(`${BASE_URL}/api/v1/organization/invite`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({
        workspace_id: teamOrgId,
        email: testEmail2,
        role: "viewer",
      }),
    });
    assert.ok(
      inviteRes.status === 200 || inviteRes.status === 201,
      `Owner must be able to invite member, got ${inviteRes.status}`
    );
    const inviteJson: any = await inviteRes.json();
    const initialInviteId = inviteJson?.data?.invitation?.id || inviteJson?.invitation?.id;
    assert.ok(initialInviteId, "Invite response must return invitation id");

    const resendRes = await fetch(
      `${BASE_URL}/api/v1/organization/invitations/${encodeURIComponent(initialInviteId)}/resend`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${memberToken}`,
          "X-Workspace-Id": teamOrgId,
        },
      }
    );
    assert.equal(resendRes.status, 200, `Resending invite must return 200, got ${resendRes.status}`);
    const resendJson: any = await resendRes.json();
    const inviteId = resendJson?.data?.invitation?.id;
    assert.ok(inviteId && inviteId !== initialInviteId, "Resend must rotate invitation token");

    // Public invitation validation endpoint returns valid org metadata for rotated token
    const validateRes = await fetch(`${BASE_URL}/api/v1/organization/invitations/validate/${encodeURIComponent(inviteId)}`);
    assert.equal(validateRes.status, 200, `Public invite validate must return 200, got ${validateRes.status}`);
    const validateJson: any = await validateRes.json();
    assert.equal(validateJson?.data?.is_valid, true, "Rotated invitation must validate as active");
    assert.equal(validateJson?.data?.workspace_name, "Vivexa Team Isolation QA");

    // Register User C (outsider) to verify cross-tenant isolation & email mismatch protection
    const reg3 = await fetch(`${BASE_URL}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: orgTestEmail3,
        password: testPassword,
        firstName: "Outsider",
        lastName: "User",
      }),
    });
    assert.ok(reg3.status === 200 || reg3.status === 201, "Outsider user registration must succeed");
    const reg3Json: any = await reg3.json();
    const outsiderToken = reg3Json?.data?.session?.access_token || reg3Json?.session?.access_token;
    assert.ok(outsiderToken, "Outsider token required");

    // Outsider cannot accept User B's invitation (email mismatch -> 400/403/404)
    const wrongAccept = await fetch(`${BASE_URL}/api/v1/organization/invitations/${encodeURIComponent(inviteId)}/accept`, {
      method: "POST",
      headers: { Authorization: `Bearer ${outsiderToken}` },
    });
    assert.ok(
      wrongAccept.status === 400 || wrongAccept.status === 403 || wrongAccept.status === 404,
      `Outsider accepting another email's invite must be rejected, got ${wrongAccept.status}`
    );

    // Outsider receives 403 when querying Team Organization data, projects, or notebooks
    const outsiderOrgData = await fetch(`${BASE_URL}/api/v1/organization/data?workspace_id=${encodeURIComponent(teamOrgId)}`, {
      headers: { Authorization: `Bearer ${outsiderToken}` },
    });
    assert.equal(outsiderOrgData.status, 403, `Outsider must receive 403 on org data, got ${outsiderOrgData.status}`);

    const outsiderProjects = await fetch(`${BASE_URL}/api/v1/projects`, {
      headers: {
        Authorization: `Bearer ${outsiderToken}`,
        "X-Workspace-Id": teamOrgId,
      },
    });
    assert.equal(outsiderProjects.status, 403, `Outsider must receive 403 on org projects list, got ${outsiderProjects.status}`);

    const outsiderNotebooks = await fetch(`${BASE_URL}/api/v1/notebook/saved`, {
      headers: {
        Authorization: `Bearer ${outsiderToken}`,
        "X-Workspace-Id": teamOrgId,
      },
    });
    assert.equal(outsiderNotebooks.status, 403, `Outsider must receive 403 on org notebooks, got ${outsiderNotebooks.status}`);

    const outsiderSingleProj = await fetch(`${BASE_URL}/api/v1/projects/${encodeURIComponent(sharedProjectId)}`, {
      headers: { Authorization: `Bearer ${outsiderToken}` },
    });
    assert.equal(outsiderSingleProj.status, 403, `Outsider must receive 403 on org project detail, got ${outsiderSingleProj.status}`);

    // User B accepts rotated invitation and joins as Viewer
    const acceptRes = await fetch(`${BASE_URL}/api/v1/organization/invitations/${encodeURIComponent(inviteId)}/accept`, {
      method: "POST",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(acceptRes.status, 200, `Invited user must accept invite cleanly, got ${acceptRes.status}`);

    // User B (Viewer) CAN read shared org projects & shared org notebooks
    const viewerProjectsRes = await fetch(`${BASE_URL}/api/v1/projects`, {
      headers: {
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
    });
    assert.equal(viewerProjectsRes.status, 200, `Viewer must be able to read shared org projects, got ${viewerProjectsRes.status}`);
    const viewerProjectsJson: any = await viewerProjectsRes.json();
    const viewerProjects = Array.isArray(viewerProjectsJson?.data) ? viewerProjectsJson.data : [];
    assert.ok(
      viewerProjects.some((p: any) => p.id === sharedProjectId),
      "Viewer must see Owner's shared org project"
    );

    const viewerNotebooksRes = await fetch(`${BASE_URL}/api/v1/notebook/saved`, {
      headers: {
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
    });
    assert.equal(viewerNotebooksRes.status, 200, `Viewer must read shared org notebooks, got ${viewerNotebooksRes.status}`);
    const viewerNotebooksJson: any = await viewerNotebooksRes.json();
    const viewerNotebooks = Array.isArray(viewerNotebooksJson?.data?.notebooks) ? viewerNotebooksJson.data.notebooks : [];
    assert.ok(
      viewerNotebooks.some((n: any) => n.id === sharedNotebookId),
      "Viewer must see Owner's shared org notebook"
    );

    // User B (Viewer) is BLOCKED (403) from writing/deleting org assets, inviting members, editing settings, or deleting org
    const viewerCreateProj = await fetch(`${BASE_URL}/api/v1/projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({ name: "Unauthorized Viewer Project" }),
    });
    assert.equal(viewerCreateProj.status, 403, `Viewer POST /projects must return 403, got ${viewerCreateProj.status}`);

    const viewerDeleteProj = await fetch(`${BASE_URL}/api/v1/projects/${encodeURIComponent(sharedProjectId)}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
    });
    assert.equal(viewerDeleteProj.status, 403, `Viewer DELETE /projects/:id must return 403, got ${viewerDeleteProj.status}`);

    const viewerSaveNb = await fetch(`${BASE_URL}/api/v1/notebook/saved`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({ title: "Viewer Unauthorized Notebook", cells: [] }),
    });
    assert.equal(viewerSaveNb.status, 403, `Viewer POST /notebook/saved must return 403, got ${viewerSaveNb.status}`);

    const viewerInvite = await fetch(`${BASE_URL}/api/v1/organization/invite`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({ workspace_id: teamOrgId, email: orgTestEmail3, role: "analyst" }),
    });
    assert.equal(viewerInvite.status, 403, `Viewer POST /organization/invite must return 403, got ${viewerInvite.status}`);

    const viewerSettings = await fetch(`${BASE_URL}/api/v1/organization/settings`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken2}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({ workspace_id: teamOrgId, name: "Hijacked Name" }),
    });
    assert.equal(viewerSettings.status, 403, `Viewer PATCH /organization/settings must return 403, got ${viewerSettings.status}`);

    const viewerDelOrg = await fetch(`${BASE_URL}/api/v1/organization/workspaces/${encodeURIComponent(teamOrgId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(viewerDelOrg.status, 403, `Non-owner DELETE /organization/workspaces/:id must return 403, got ${viewerDelOrg.status}`);

    // Owner protection: Owner cannot be downgraded or removed
    const orgDataRes = await fetch(`${BASE_URL}/api/v1/organization/data?workspace_id=${encodeURIComponent(teamOrgId)}`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(orgDataRes.status, 200);
    const orgDataJson: any = await orgDataRes.json();
    const membersList = orgDataJson?.data?.members || orgDataJson?.members || [];
    const ownerMember = membersList.find((m: any) => m.role === "owner");
    const userBMember = membersList.find((m: any) => m.email?.toLowerCase() === testEmail2.toLowerCase());
    assert.ok(ownerMember?.id, "Organization members list must include the owner");
    assert.ok(userBMember?.id, "Organization members list must include User B");

    const downgradeOwnerRes = await fetch(`${BASE_URL}/api/v1/organization/members/${encodeURIComponent(ownerMember.id)}/role`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({ role: "viewer" }),
    });
    assert.equal(downgradeOwnerRes.status, 400, `Downgrading workspace Owner must return 400, got ${downgradeOwnerRes.status}`);

    const removeOwnerRes = await fetch(`${BASE_URL}/api/v1/organization/members/${encodeURIComponent(ownerMember.id)}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": teamOrgId,
      },
    });
    assert.equal(removeOwnerRes.status, 400, `Removing workspace Owner must return 400, got ${removeOwnerRes.status}`);

    // Ownership transfer: User A transfers ownership to User B -> User B becomes Owner and can delete the Team Org
    const transferRes = await fetch(`${BASE_URL}/api/v1/organization/transfer-ownership`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${memberToken}`,
        "X-Workspace-Id": teamOrgId,
      },
      body: JSON.stringify({ workspace_id: teamOrgId, target_member_id: userBMember.id }),
    });
    assert.equal(transferRes.status, 200, `Owner transferring ownership must return 200, got ${transferRes.status}`);

    // Former owner (now Admin) can NO LONGER delete the organization (403)
    const oldOwnerDelRes = await fetch(`${BASE_URL}/api/v1/organization/workspaces/${encodeURIComponent(teamOrgId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(oldOwnerDelRes.status, 403, `Former owner (now Admin) deleting org must return 403, got ${oldOwnerDelRes.status}`);

    // New Owner (User B) cleanly deletes the Team Organization (200)
    const newOwnerDelRes = await fetch(`${BASE_URL}/api/v1/organization/workspaces/${encodeURIComponent(teamOrgId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(newOwnerDelRes.status, 200, `New owner deleting Team Organization must return 200, got ${newOwnerDelRes.status}`);
  });

  // 33. Ed25519 JWKS, Strict CSP, X-Request-Id, Live Benchmarks, Admin Observability RBAC & Postgres Workspace Collab
  await runTest("33. Ed25519 JWKS, CSP header, Request-ID, Reproducible Benchmarks & Workspace Collab API", async () => {
    const jwksRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/.well-known/jwks.json`);
    assert.equal(jwksRes.status, 200, `JWKS endpoint must return 200, got ${jwksRes.status}`);
    assert.ok(jwksRes.headers.get("content-security-policy"), "Strict CSP header must be present");
    assert.ok(jwksRes.headers.get("x-request-id"), "X-Request-Id header must be present");
    const jwksBody = (await jwksRes.json()) as any;
    assert.ok(Array.isArray(jwksBody.keys) && jwksBody.keys[0]?.crv === "Ed25519", "JWKS must expose an Ed25519 key");

    const benchRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/benchmarks`);
    assert.equal(benchRes.status, 200, `Benchmarks endpoint must return 200, got ${benchRes.status}`);
    const benchBody = (await benchRes.json()) as any;
    assert.equal(benchBody?.data?.summary?.passedCases, benchBody?.data?.summary?.totalCases, "All reference math checks must pass");
    assert.equal(benchBody?.data?.summary?.driftCatchRatePct, 100, "Reconciliation gate must catch 100% of numeric drift probes");

    // Non-admin blocked from observability metrics endpoint
    const metricsRes = await fetch(`${BASE_URL}/api/v1/admin/observability/metrics`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(metricsRes.status, 403, `Non-admin accessing observability metrics must return 403, got ${metricsRes.status}`);

    // Unauthenticated blocked from workspace-collab
    const unauthWidgetRes = await fetch(`${BASE_URL}/api/v1/workspace-collab/widgets`);
    assert.equal(unauthWidgetRes.status, 401, "Unauthenticated widget list must return 401");

    // Member saves & reads a widget, then deletes it cleanly
    const wId = `widget_sec_test_${Date.now()}`;
    const putWidgetRes = await fetch(`${BASE_URL}/api/v1/workspace-collab/widgets/${wId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ title: "Security Test KPI", chartType: "bar" }),
    });
    assert.equal(putWidgetRes.status, 200, `Saving widget must return 200, got ${putWidgetRes.status}`);

    const listRes = await fetch(`${BASE_URL}/api/v1/workspace-collab/widgets`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as any;
    assert.ok(listBody?.data?.widgets?.some((w: any) => w.id === wId), "Saved widget must be returned");

    // Cross-user cannot delete another user's private widget
    const otherDelRes = await fetch(`${BASE_URL}/api/v1/workspace-collab/widgets/${wId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(otherDelRes.status, 404, `Cross-user widget delete must return 404, got ${otherDelRes.status}`);

    // Owner cleans up widget
    const ownerDelRes = await fetch(`${BASE_URL}/api/v1/workspace-collab/widgets/${wId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(ownerDelRes.status, 200, `Owner widget delete must return 200, got ${ownerDelRes.status}`);
  });

  // 34. Verified Metric Layer CRUD, Cross-User Isolation & Ed25519 Point Lineage Signing
  await runTest("34. Verified Metric Layer auth, cross-user isolation, CRUD & Ed25519 point signing", async () => {
    const unauthRes = await fetch(`${BASE_URL}/api/v1/metrics`);
    assert.equal(unauthRes.status, 401, "Unauthenticated metrics list must return 401");

    const createRes = await fetch(`${BASE_URL}/api/v1/metrics`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({
        label: "Net Revenue Retention",
        sqlExpression: "SUM(expansion_mrr - churn_mrr) / NULLIF(SUM(start_mrr), 0) * 100",
        unit: "%",
        owner: "Finance Ops",
        assertionRule: "non_negative",
      }),
    });
    assert.equal(createRes.status, 201, `Creating verified metric must return 201, got ${createRes.status}`);
    const createJson = (await createRes.json()) as any;
    const metricId = createJson?.data?.metric?.id;
    assert.ok(metricId, "Created metric must return an id");
    assert.ok(createJson?.data?.metric?.yamlSpec?.includes("version: 1"), "Metric must include generated YAML spec");

    const listRes = await fetch(`${BASE_URL}/api/v1/metrics`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as any;
    assert.ok(listJson?.data?.metrics?.some((m: any) => m.id === metricId), "Created metric must appear in owner list");

    // Cross-user cannot delete another user's metric
    const otherDelRes = await fetch(`${BASE_URL}/api/v1/metrics/${encodeURIComponent(metricId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken2}` },
    });
    assert.equal(otherDelRes.status, 404, `Cross-user metric delete must return 404, got ${otherDelRes.status}`);

    // Owner cleans up metric
    const ownDelRes = await fetch(`${BASE_URL}/api/v1/metrics/${encodeURIComponent(metricId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(ownDelRes.status, 200, `Owner metric delete must return 200, got ${ownDelRes.status}`);

    // Ed25519 Point Lineage Receipt Signing + Public Verification
    const signRes = await fetch(`${BASE_URL}/api/v1/metrics/sign-point`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({
        datasetName: "Q4 Revenue Bridge",
        label: "North America Expansion",
        metric: "Waterfall Delta",
        value: 420000,
        sqlQuery: "SELECT region, SUM(revenue) FROM revenue_q4 GROUP BY 1;",
        pythonFormula: "df_b.groupby('region')['revenue'].sum() - df_a.groupby('region')['revenue'].sum()",
        rowCount: 412,
        excludedNulls: 3,
      }),
    });
    assert.equal(signRes.status, 201, `Signing point lineage must return 201, got ${signRes.status}`);
    const signJson = (await signRes.json()) as any;
    const certId = signJson?.data?.certificateId;
    assert.ok(certId?.startsWith("cert_"), "Point receipt must mint a cert_ id");
    assert.ok(String(signJson?.data?.signature || "").startsWith("ed25519:"), "Point receipt signature must be Ed25519");

    const verifyRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/${encodeURIComponent(certId)}/verify`);
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as any;
    assert.equal(verifyJson?.data?.valid, true, "Signed chart point receipt must verify cryptographically");
  });

  await runTest("35. Decision Ledger (/api/v1/decisions) auth, CRUD isolation & signed Ed25519 anomaly receipt", async () => {
    // Unauthenticated rejected with 401
    const unauthRes = await fetch(`${BASE_URL}/api/v1/decisions`);
    assert.equal(unauthRes.status, 401, `Unauthenticated GET /decisions must return 401, got ${unauthRes.status}`);

    // Register isolated owner token so per-user RPM cap is untouched across the 35-test suite
    const decEmail = `dec_test_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const decPass = `Vx!DecTest_${crypto.randomBytes(6).toString("hex")}`;
    const regRes = await fetch(`${BASE_URL}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: decEmail, password: decPass, firstName: "Decision", lastName: "Owner" }),
    });
    assert.ok(regRes.status === 200 || regRes.status === 201, `Registering decOwner must succeed, got ${regRes.status}`);
    const regJson = (await regRes.json()) as any;
    const decToken = regJson?.data?.session?.access_token || regJson?.session?.access_token || "";
    assert.ok(decToken.startsWith("vx_sess_"));

    try {
      // Create decision
      const createRes = await fetch(`${BASE_URL}/api/v1/decisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${decToken}` },
        body: JSON.stringify({
          title: "Q4 Pricing Tier Experiment",
          metricName: "net_mrr",
          expectedLiftPct: 12,
          owner: "RevOps",
          status: "tracking",
          baselineValue: 1000,
          currentValue: 1140,
          pValue: 0.012,
        }),
      });
      assert.equal(createRes.status, 201, `Creating decision must return 201, got ${createRes.status}`);
      const createJson = (await createRes.json()) as any;
      const decId = createJson?.data?.decision?.id;
      assert.ok(decId?.startsWith("dec_"), "Decision must return dec_ id");

      // List contains created decision
      const listRes = await fetch(`${BASE_URL}/api/v1/decisions`, {
        headers: { Authorization: `Bearer ${decToken}` },
      });
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as any;
      assert.ok(listJson?.data?.decisions?.some((d: any) => d.id === decId), "Created decision must appear in owner list");

      // Cross-user delete must return 404
      const crossDelRes = await fetch(`${BASE_URL}/api/v1/decisions/${encodeURIComponent(decId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${memberToken2}` },
      });
      assert.equal(crossDelRes.status, 404, `Cross-user decision delete must return 404, got ${crossDelRes.status}`);

      // Owner delete returns 200
      const ownDelRes = await fetch(`${BASE_URL}/api/v1/decisions/${encodeURIComponent(decId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${decToken}` },
      });
      assert.equal(ownDelRes.status, 200, `Owner decision delete must return 200, got ${ownDelRes.status}`);

      // Signed Ed25519 anomaly alert receipt
      const receiptRes = await fetch(`${BASE_URL}/api/v1/decisions/anomaly-receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${decToken}` },
        body: JSON.stringify({
          metricName: "net_mrr",
          datasetName: "Enterprise Revenue",
          deltaText: "+14.0% (p=0.012)",
          qualitySummary: "412 rows scanned; finite check passed",
          topDrivers: ["North America: +18.2%", "Enterprise: +11.5%"],
        }),
      });
      assert.equal(receiptRes.status, 201, `Anomaly receipt must return 201, got ${receiptRes.status}`);
      const receiptJson = (await receiptRes.json()) as any;
      const certId = receiptJson?.data?.certificateId;
      assert.ok(certId?.startsWith("cert_"), "Anomaly receipt must mint a cert_ id");
      assert.ok(String(receiptJson?.data?.signature || "").startsWith("ed25519:"), "Anomaly receipt signature must be Ed25519");
      assert.ok(String(receiptJson?.data?.slackMarkdown || "").includes("Vivexa Verified Anomaly Receipt"), "Must return copyable Slack markdown");

      const verifyRes = await fetch(`${BASE_URL}/api/v1/audit/certificates/${encodeURIComponent(certId)}/verify`);
      assert.equal(verifyRes.status, 200);
      const verifyJson = (await verifyRes.json()) as any;
      assert.equal(verifyJson?.data?.valid, true, "Signed anomaly receipt certificate must verify cryptographically");

      // 30/60/90-day checkpoint evaluator endpoint
      const evalRes = await fetch(`${BASE_URL}/api/v1/decisions/evaluate-checkpoints`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${decToken}` },
      });
      assert.equal(evalRes.status, 200, `Checkpoint evaluation must return 200, got ${evalRes.status}`);
      const evalJson = (await evalRes.json()) as any;
      assert.equal(evalJson?.success, true);
      assert.equal(typeof evalJson?.data?.evaluatedCount, "number");
    } finally {
      ServerStateStore.deleteLocalUser(decEmail);
    }
  });

  await runTest("36. Warehouse SQL pushdown planner (/api/v1/enterprise-compute/pushdown-plan) auth, dialect validation & identifier sanitization", async () => {
    // 1. Unauthenticated must be rejected with 401
    const unauthRes = await fetch(`${BASE_URL}/api/v1/enterprise-compute/pushdown-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dialect: "snowflake",
        tableName: "analytics.revenue",
        dimensionCol: "region",
        measureCol: "arr",
      }),
    });
    assert.equal(unauthRes.status, 401, `Unauthenticated pushdown-plan must return 401, got ${unauthRes.status}`);

    // Register isolated user so RPM cap is untouched
    const pdEmail = `pushdown_test_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const pdPass = `Vx!PushTest_${crypto.randomBytes(6).toString("hex")}`;
    const regRes = await fetch(`${BASE_URL}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: pdEmail, password: pdPass, firstName: "Pushdown", lastName: "Tester" }),
    });
    assert.ok(regRes.status === 200 || regRes.status === 201, `Registering pushdown user must succeed, got ${regRes.status}`);
    const regJson = (await regRes.json()) as any;
    const pdToken = regJson?.data?.session?.access_token || regJson?.session?.access_token || "";
    assert.ok(pdToken.startsWith("vx_sess_"));

    try {
      // 2. Unsupported dialect -> 400
      const badDialect = await fetch(`${BASE_URL}/api/v1/enterprise-compute/pushdown-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${pdToken}` },
        body: JSON.stringify({
          dialect: "oracle_untrusted",
          tableName: "revenue",
          dimensionCol: "region",
          measureCol: "arr",
        }),
      });
      assert.equal(badDialect.status, 400, "Invalid dialect must return 400");

      // 3. Large dataset (>=100K rows) triggers warehouse_pushdown with Snowflake double-quoting & safe identifier stripping
      const sfRes = await fetch(`${BASE_URL}/api/v1/enterprise-compute/pushdown-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${pdToken}` },
        body: JSON.stringify({
          dialect: "snowflake",
          tableName: "prod.revenue_fact; DROP TABLE users;--",
          dimensionCol: "region",
          measureCol: "arr",
          agg: "SUM",
          dateCol: "closed_at",
          limit: 25,
          estimatedRowCount: 500000,
        }),
      });
      assert.equal(sfRes.status, 200, `Snowflake pushdown plan must return 200, got ${sfRes.status}`);
      const sfJson = (await sfRes.json()) as any;
      assert.equal(sfJson?.data?.strategy, "warehouse_pushdown");
      assert.ok(String(sfJson?.data?.sql || "").includes('"prod"."revenue_factDROPTABLEusers"'), "SQL identifier must be sanitized and double-quoted");
      assert.ok(!String(sfJson?.data?.sql || "").includes("; DROP"), "SQL injection payload must be stripped");

      // 4. Small dataset (<100K rows) keeps in_memory_ipc with BigQuery backtick quoting
      const bqRes = await fetch(`${BASE_URL}/api/v1/enterprise-compute/pushdown-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${pdToken}` },
        body: JSON.stringify({
          dialect: "bigquery",
          tableName: "finance.mrr_daily",
          dimensionCol: "segment",
          measureCol: "mrr",
          agg: "AVG",
          estimatedRowCount: 5000,
        }),
      });
      assert.equal(bqRes.status, 200);
      const bqJson = (await bqRes.json()) as any;
      assert.equal(bqJson?.data?.strategy, "in_memory_ipc");
      assert.ok(String(bqJson?.data?.sql || "").includes("`finance`.`mrr_daily`"), "BigQuery SQL must use backtick identifiers");
    } finally {
      ServerStateStore.deleteLocalUser(pdEmail);
    }
  });

  ServerStateStore.deleteLocalUser(testEmail);
  ServerStateStore.deleteLocalUser(testEmail2);
  ServerStateStore.deleteLocalUser(orgTestEmail3);
  console.log("\n🎉 ALL 36 HTTP SECURITY, RBAC, ORGANIZATION ISOLATION, METRIC LAYER, DECISION LEDGER, ED25519 RECEIPTS, JWKS, CSP, BENCHMARKS, COLLAB, STRIPE, SSO/C14N, SCIM 2.0, CONNECTORS, S3 PARQUET, BRIEFING & PUSHDOWN TESTS PASSED!\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("\n💥 HTTP Security Integration Suite failed:", err);
  process.exit(1);
});
