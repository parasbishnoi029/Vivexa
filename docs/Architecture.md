# Vivexa System Architecture

This document describes the **actual current architecture** of **Vivexa**, an auditable two-step executive analytics platform powered by deterministic Python 3.11 math, open-weight or BYO Enterprise LLMs, PostgreSQL, and Ed25519 self-signed report integrity receipts.

---

## 1. High-Level System Architecture

```
+-------------------------------------------------------------------+
|                           Client Layer                            |
|     React 19 + Vite + Tailwind CSS + In-Browser DuckDB-Wasm       |
+-------------------------------------------------------------------+
                                  |
                     HTTPS / Bearer Token or X-API-Key
                                  v
+-------------------------------------------------------------------+
|               Express 4 API Server (server.ts)                    |
|   Helmet CSP • Rate Limits • Zod • Request Observability • RBAC   |
+-------------------------------------------------------------------+
       /              |               |                \
      v               v               v                 v
+------------+ +-------------+ +--------------+ +------------------+
| PostgreSQL | | Python 3.11 | |  LLM Router  | | Optional Redis / |
| (`pg` Pool | | Worker Pool | | Groq / OR /  | | S3 Parquet Store |
|  Verified  | | (1-4 procs) | | HF / Ollama  | | (Locks, Limits,  |
|   TLS/CA)  | | + FastAPI   | | + BYO Ent.   | |  Snapshots)      |
+------------+ +-------------+ +--------------+ +------------------+
```

---

## 2. Core Auditable Pipeline (4-Step Spine)

1. **Upload / Connect (`server/routes/connectors.ts`, `server/services/connectorSecurity.ts`)**
   - Supports CSV/Excel/Parquet uploads and external database/warehouse connectors.
   - Read-only SQL is AST-validated using `node-sql-parser` across PostgreSQL, MySQL, TransactSQL, and SQLite dialects (blocking DDL/DML/multi-statement/privileged functions).
   - Post-DNS SSRF blocking rejects private RFC-1918, loopback, link-local, and cloud metadata IPs.
   - Saved credentials are encrypted with **AES-256-GCM** (`server/utils/secretVault.ts`, 12-byte IV, 16-byte tag, `scryptSync`).

2. **Clean & Validate**
   - Deterministic deduplication, type coercion, outlier handling, and DuckDB-Wasm browser exploration.

3. **Two-Step Verified Analysis (`server/services/TwoStepOrchestratorService.ts`, `server/services/driftReconciliation.ts`)**
   - **Step 1 (Python 3.11 Ground Truth)**: `PythonCalculationEngine` dispatches requests to a bounded worker pool (`PYTHON_WORKER_POOL_SIZE`, default `2`, max `4`, queue cap `64`, single auto-retry on worker exit) running `server/services/scientific_worker.py` (uses NumPy/SciPy/Statsmodels/Scikit-learn when installed, with exact pure-Python Lentz continued-fraction fallbacks).
   - **Step 2 (Grounded Synthesis)**: `llmRouter` routes to free open-source providers (Groq, OpenRouter `:free`, Hugging Face), local self-hosted **Ollama**, or opt-in **BYO Enterprise** OpenAI-compatible endpoints (`ENTERPRISE_LLM_BASE_URL`). Outbound sample rows pass through `server/utils/piiRedactor.ts` or are omitted completely with `LLM_ALLOW_SAMPLE_ROWS=false`.
   - **Reconciliation Gate**: Validates **both** structured numeric claims (`structuredClaims`) and prose claims against Step 1 Python facts. Mismatched prose is flagged and quarantined behind Python's ground-truth summary.

4. **Signed Executive Report Receipts (`server/services/auditCertificateService.ts`)**
   - Canonical sorted JSON payload + SHA-256 digest + **Ed25519** signature.
   - Public RFC 7517 JWKS endpoint at `GET /api/v1/audit/certificates/.well-known/jwks.json`.
   - *Important*: Receipts prove integrity against post-export modification; they are **not** third-party compliance certifications.

---

## 3. Authentication, Identity & Billing

- **Local Auth (`server/routes/localAuth.ts`)**: `scrypt` password hashing with `crypto.timingSafeEqual` and signed bearer session tokens.
- **Enterprise SSO (`server/routes/sso.ts`)**: SAML 2.0 (`xml-crypto` Exclusive C14N) and OIDC with HMAC-SHA256 signed state.
- **SCIM 2.0 (`server/routes/compliance.ts`)**: Bearer-authenticated user provisioning.
- **Stripe Billing (`server/routes/billing.ts`)**: Raw-body HMAC-SHA256 webhook verification with 5-minute replay tolerance.

---

## 4. Storage & Distributed Coordination

- **Primary Database**: PostgreSQL (`server/db/postgresPool.ts`) with verified TLS by default (`DATABASE_CA_CERT` supported for custom CA certs) and SQL migrations in `migrations/`.
- **State Store**: `server/services/ServerStateStore.ts` logs structured warnings on any fallback; set `STRICT_POSTGRES_ONLY=true` to operate purely on PostgreSQL without local disk caching.
- **Multi-Replica Locks**: Scheduled connector syncs, briefings, and decision checkpoints use distributed locking (`server/services/distributedRateLimiter.ts` via Redis/Postgres) and `FOR UPDATE SKIP LOCKED` job claiming.

---

## 5. Known Architectural Limitations & Roadmap

- Vivexa currently holds **no third-party compliance certifications** (SOC 2, ISO 27001, HIPAA/BAA, PCI DSS) and has not completed an external penetration test.
- Legacy JSON/Supabase fallback paths in `ServerStateStore.ts` and `rows_json JSONB` dataset storage are scheduled for full migration to pure PostgreSQL + S3/Parquet object storage.
- Large UI workspace pages (`AIChat.tsx`, `Notebooks.tsx`, etc.) and `scientific_worker.py` are being incrementally decomposed into smaller modules.
