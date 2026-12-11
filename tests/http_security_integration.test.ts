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
import { escapeCsvCellSafe } from "../server/routes/compliance";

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

  ServerStateStore.deleteLocalUser(testEmail);
  ServerStateStore.deleteLocalUser(testEmail2);
  console.log("\n🎉 ALL 28 HTTP SECURITY, RBAC, AUDIT CERTIFICATES, STRIPE, SSO/C14N, S3 PARQUET, REPORTS, COMPLIANCE & BRIEFING TESTS PASSED!\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("\n💥 HTTP Security Integration Suite failed:", err);
  process.exit(1);
});
