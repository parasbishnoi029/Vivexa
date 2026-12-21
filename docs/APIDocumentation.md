# Vivexa API Documentation

All API routes are served under `/api/v1` from the Express 4 server (`server.ts`). Protected routes require either:
- `Authorization: Bearer <session_token>` (issued by local `scrypt` auth, OIDC, or SAML 2.0), or
- `X-API-Key: <api_key>` (SHA-256 hashed API keys managed under `/api/v1/keys`).

---

## Public Endpoints

### `GET /api/v1/health`
Returns server status and core dependency health.

### `GET /api/v1/audit/certificates/.well-known/jwks.json`
Returns the RFC 7517 Ed25519 public key set used to verify Signed Report Receipts.

### `GET /api/v1/audit/certificates/public-key`
Returns the active PEM-encoded Ed25519 public key for independent receipt signature verification.

### `GET /api/v1/audit/certificates/:id/verify`
Verifies an issued Ed25519 Signed Report Receipt (`id` + optional hash query) against the stored canonical payload digest.
> **Note**: Signed Report Receipts detect post-export edits to a report payload; they are not third-party compliance certifications.

### `GET /api/v1/audit/certificates/benchmarks`
Executes live Python 3.11 parity benchmarks via `PythonCalculationEngine` (`server/services/scientific_worker.py`) alongside separated synthetic drift-guard probes.

### `POST /api/v1/billing/webhook`
Stripe webhook endpoint using raw JSON body parsing and HMAC-SHA256 signature verification (`Stripe-Signature`) with a 5-minute replay tolerance.

---

## Authentication & Enterprise Identity

| Route Prefix | Purpose |
| :--- | :--- |
| `/api/v1/auth` | Local registration, login, password reset, email verification, and session lookup (`server/routes/localAuth.ts`) |
| `/api/v1/sso` | Public SAML 2.0 (`xml-crypto` Exclusive C14N) and OIDC login/callback flows + admin SSO settings (`server/routes/sso.ts`) |
| `/api/v1/compliance/scim/v2` | Bearer-authenticated SCIM 2.0 provisioning endpoints (`server/routes/compliance.ts`) |
| `/api/v1/keys` | Create, list, and revoke workspace API keys |

---

## Core Auditable Analytics Endpoints (Authenticated)

### `POST /api/v1/pipeline/*` (`server/routes/twoStepPipeline.ts`)
Runs Vivexa's two-step auditable pipeline:
1. **Step 1**: Dispatches deterministic dataset stats, correlations, ANOVA, OLS, and forecasts to the bounded Python 3.11 worker pool (`scientific_worker.py`).
2. **Step 2**: Sends only PII-redacted summaries (or zero sample rows when `LLM_ALLOW_SAMPLE_ROWS=false`) to the configured LLM (`llmRouter.ts`).
3. **Drift Gate**: Validates `structuredClaims` and prose against Step 1 Python facts and quarantines drifted prose if mismatched.

### `POST /api/v1/gemini/analyze` & `POST /api/v1/gemini/generate-report` (`server/routes/aiAnalystReports.ts`)
Legacy-prefixed analyst routes backed by `llmRouter` (Groq / OpenRouter `:free` / Hugging Face / Ollama / BYO Enterprise OpenAI-compatible endpoints) and Python ground-truth verification.

### Other Core Resource Mounts (Authenticated)
| Route Prefix | Purpose |
| :--- | :--- |
| `/api/v1/datasets` | Dataset ingestion, schema profiling, DuckDB/Parquet staging, and metadata |
| `/api/v1/projects` | Project workspaces and organization scoping |
| `/api/v1/connectors` | AST-validated (`node-sql-parser`) read-only external DB/warehouse queries & AES-256-GCM credential vault |
| `/api/v1/audit/certificates` | Issue and inspect Ed25519 Signed Report Receipts |
| `/api/v1/reports` & `/api/v1/briefings` | Executive report generation and scheduled briefings |
| `/api/v1/metrics` & `/api/v1/decisions` | Governed semantic metric definitions and decision checkpoint ledger |
| `/api/v1/forecast` & `/api/v1/notebook` | Python forecasting endpoints and analytical notebooks |
| `/api/v1/enterprise-compute` | E2B Firecracker sandboxed execution orchestration |
| `/api/v1/billing` & `/api/v1/organization` | Stripe subscription management, RBAC members, invitations, and settings |
| `/api/v1/admin` & `/api/v1/admin/observability/metrics` | Admin platform management and system telemetry |
