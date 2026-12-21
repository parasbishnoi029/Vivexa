<div align="center">

# Vivexa — Auditable, Zero-Hallucination Executive Analytics
### Deterministic Python 3.11 Math First • Open-Weight / BYO Enterprise LLM Synthesis Second • Ed25519 Signed Report Receipts

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-cyan.svg)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.x-lightgrey.svg)](https://expressjs.com/)
[![Python](https://img.shields.io/badge/Python-3.11-yellow.svg)](https://www.python.org/)
[![DuckDB-Wasm](https://img.shields.io/badge/DuckDB--Wasm-In--Browser-orange.svg)](https://duckdb.org/)

[Why Vivexa](#why-vivexa) • [Architecture](#architecture) • [Actual Implementation Status](#actual-implementation-status) • [Quickstart](#quickstart) • [Testing](#testing) • [Security Posture](#security-posture)

</div>

---

## Why Vivexa

Most AI analytics tools ask an LLM to calculate numbers directly—creating silent errors in board decks. **Vivexa enforces a two-step auditable workflow**:

1. **Upload / Connect**: Load CSV, Excel, Parquet, or query external databases via read-only AST-validated SQL (`node-sql-parser`) with post-DNS SSRF protection.
2. **Python-Verified Computation (Step 1)**: A bounded Python 3.11 worker pool (`server/services/scientific_worker.py`) computes descriptive stats, correlations (with Benjamini-Hochberg FDR q-values), ANOVA, OLS, forecasts, and exact p-values (using SciPy when available or exact Lentz continued-fraction stdlib math).
3. **Grounded Synthesis & Drift Audit (Step 2)**: An LLM (free open-source providers, local **Ollama**, or your own **BYO Enterprise OpenAI-compatible endpoint**) writes the executive narrative with PII-redacted sample rows (or zero sample rows via `LLM_ALLOW_SAMPLE_ROWS=false`). `TwoStepOrchestratorService` checks both prose and structured claims against Step 1 Python facts.
4. **Signed Executive Report Receipt**: Outputs are hashed with canonical JSON + SHA-256 and signed with **Ed25519** (publicly verifiable via `/api/v1/audit/certificates/.well-known/jwks.json`). *Note: This is a self-signed integrity receipt to detect post-export edits, not a third-party compliance certification.*

---

## Architecture

```
Client (React 19 + Vite + Tailwind + DuckDB-Wasm)
        │  HTTPS / Bearer Token or API Key
        ▼
Express 4 API Server (server.ts — Helmet CSP, Rate Limits, Zod)
   ├── PostgreSQL (`pg` Pool with verified TLS + optional custom CA cert)
   ├── Optional Redis (distributed rate limits & scheduler locks)
   ├── Bounded Python 3.11 Worker Pool (`scientific_worker.py`, optional FastAPI offload)
   ├── LLM Router (Groq / OpenRouter :free / Hugging Face / Local Ollama / BYO Enterprise)
   ├── Ed25519 Receipt Signer & RFC 7517 JWKS (`auditCertificateService.ts`)
   └── Optional S3/R2/GCS Parquet Snapshot Storage
```

---

## Actual Implementation Status

This table reflects the **real current codebase**—no roadmap vaporware:

| Capability | Status | Implementation |
| :--- | :--- | :--- |
| **Two-Step Python → LLM Pipeline** | **LIVE** | `server/services/TwoStepOrchestratorService.ts`, `PythonCalculationEngine.ts` (bounded pool + auto-retry) |
| **Live Python Parity Benchmarks** | **LIVE** | `server/services/reproducibleBenchmarks.ts` calling `scientific_worker.py` + separate synthetic drift-guard probes |
| **In-Browser DuckDB-Wasm SQL** | **LIVE** | `src/lib/duckdbEngine.ts` |
| **Read-Only SQL AST Guard & SSRF** | **LIVE** | `server/services/connectorSecurity.ts` (`node-sql-parser` + post-DNS IP checks) |
| **PII Redaction & Zero-Row Mode** | **LIVE** | `server/utils/piiRedactor.ts`, `LLM_ALLOW_SAMPLE_ROWS=false` |
| **Auth, RBAC, API Keys** | **LIVE** | `scrypt` + `timingSafeEqual` (`server/routes/localAuth.ts`), API key SHA-256 hashing |
| **SAML 2.0 / OIDC SSO & SCIM 2.0** | **LIVE** | `server/routes/sso.ts` (`xml-crypto`), `server/routes/compliance.ts` |
| **Stripe Billing & Webhooks** | **LIVE** | Raw-body HMAC-SHA256 verification with replay window (`server/routes/billing.ts`) |
| **Connector Credential Vault** | **LIVE** | AES-256-GCM (12-byte IV, 16-byte tag, `scryptSync`) (`server/utils/secretVault.ts`) |
| **Ed25519 Report Integrity Receipts** | **LIVE** | `server/services/auditCertificateService.ts` + `/.well-known/jwks.json` |
| **BYO Enterprise LLM Endpoints** | **LIVE** | Opt-in OpenAI-compatible gateway (`ENTERPRISE_LLM_BASE_URL`, `ENTERPRISE_LLM_API_KEY`, `ENTERPRISE_LLM_MODEL`) |
| **Third-Party Compliance Certs** | **NONE** | No SOC 2, ISO 27001, HIPAA/BAA, PCI DSS, or external pentest yet (future roadmap) |

---

## Quickstart

### Prerequisites
- Node.js 20+ (Docker image uses Node 22)
- Python 3.11+ (optional scientific acceleration packages listed in `server/services/requirements.txt`)
- PostgreSQL 15+ (recommended for production)

### Setup
```bash
git clone https://github.com/parasbishnoi029/Vivexa-Ai.git
cd Vivexa-Ai
cp .env.example .env
npm install
npm run dev
```
Server runs on `http://localhost:3000`.

### Production Build
```bash
npm run build
npm start
```

### Multi-Stage Docker Container (Node 22 + Python 3.11 Scientific Stack)
```bash
docker build -t vivexa .
docker run -p 3000:3000 --env-file .env vivexa
```

---

## Testing

```bash
# TypeScript typecheck
npm run lint

# Scientific accuracy & LLM router tests
npm test

# HTTP security integration tests
npm run test:security

# Production build (Vite client + esbuild server)
npm run build
```

---

## Security Posture

- Vivexa does **not** hold SOC 2, ISO 27001, HIPAA, or PCI DSS certifications yet.
- For sensitive deployments, run self-hosted with `OLLAMA_HOST` (local open-weight models) or your own BYO enterprise endpoint, enable `LLM_ALLOW_SAMPLE_ROWS=false`, configure `DATABASE_URL` with verified TLS (and `DATABASE_CA_CERT` if using a private CA), and set strong secrets (`SESSION_SECRET`, `LOCAL_AUTH_SECRET`, `AUDIT_SIGNING_SECRET`, `CONNECTOR_ENCRYPTION_KEY`).
- See [SECURITY.md](./SECURITY.md) for disclosure details.

---

## License

MIT License — see [LICENSE](./LICENSE).
