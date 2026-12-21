# Vivexa Developer Guide

## Tech Stack

- **Frontend**: React 19, Vite, TypeScript 5.8, Tailwind CSS v4, Zustand, DuckDB-Wasm (`src/lib/duckdbEngine.ts`), Pyodide browser Python option.
- **Backend**: Node.js, Express 4 (`server.ts`), Helmet CSP, Zod validation, `pg` PostgreSQL pool (`server/db/postgresPool.ts`).
- **Python Scientific Compute**: Python 3.11 bounded worker pool (`server/services/PythonCalculationEngine.ts`) executing `server/services/scientific_worker.py` and `server/services/scientific/` (`math_special.py`, `stats_handlers.py`, `forecast_ml_handlers.py`), plus optional FastAPI offload (`server/services/scientific_fastapi.py`).
- **LLM Routing**: Multi-provider router (`server/services/llmRouter.ts`) supporting Groq, OpenRouter (`:free`), Hugging Face, local **Ollama**, and opt-in **BYO Enterprise** OpenAI-compatible gateways (`ENTERPRISE_LLM_*`).
- **Data Integrity & Security**:
  - AST SQL validation via `node-sql-parser` + post-DNS SSRF blocking (`server/services/connectorSecurity.ts`).
  - Outbound PII detection/redaction (`server/utils/piiRedactor.ts`) & `LLM_ALLOW_SAMPLE_ROWS` guard.
  - Programmatic claim & prose drift verification (`server/services/TwoStepOrchestratorService.ts`, `server/services/driftReconciliation.ts`).
  - Ed25519 Signed Report Receipts (`server/services/auditCertificateService.ts`).
  - AES-256-GCM connector credential vault (`server/utils/secretVault.ts`).

---

## Repository Structure

```text
├── src/
│   ├── components/       # Landing, Trust Center, Workspace UI (Dashboard, Analyst, Datasets)
│   ├── config/           # Workspace navigation & feature config
│   ├── lib/              # DuckDB-Wasm engine, Pyodide runner, API clients
│   ├── pages/            # Route views (Landing, TrustCenter, Benchmarks, Workspace, Admin)
│   └── stores/           # Client state management
├── server.ts             # Express 4 entry point & Vite dev middleware
├── server/
│   ├── db/               # PostgreSQL pool (verified TLS + CA cert) & schema helpers
│   ├── middleware/       # Auth, RBAC, rate limits, error handling
│   ├── routes/           # Express API routers mounted under /api/v1
│   ├── services/
│   │   ├── scientific/   # Modular Python math, stats, and forecast/ML handlers
│   │   ├── state/        # PostgreSQL state adapter & migration hydration
│   │   └── ...           # PythonCalculationEngine, TwoStepOrchestratorService, llmRouter, etc.
│   └── utils/            # PII redactor, AES-256-GCM vault, logger
├── migrations/           # PostgreSQL SQL migrations
├── tests/                # Node scientific tests, LLM router tests, HTTP security tests
└── docs/                 # Project documentation
```

---

## Development Workflow

```bash
npm install
cp .env.example .env
npm run dev
```

The dev server starts Express + Vite middleware together on port `3000`.

---

## Verification & Testing Commands

Run all four checks before opening a PR:

```bash
# 1. TypeScript type-checking
npm run lint

# 2. Statistical parity, Python worker & LLM router tests
npm test

# 3. HTTP security, RBAC, SSRF & AST SQL injection integration tests
npm run test:security

# 4. Production client + server build
npm run build

# 5. Python syntax verification
python3 -m py_compile server/services/scientific_worker.py server/services/scientific_fastapi.py server/services/scientific/*.py
```

---

## Authentication & Persistence Notes

- **Auth**: Passports/sessions use `scrypt` + `timingSafeEqual` (`server/routes/localAuth.ts`), SAML 2.0 / OIDC (`server/routes/sso.ts`), and SCIM 2.0 (`server/routes/compliance.ts`). Tokens are sent via `Authorization: Bearer <token>` or `X-API-Key`.
- **Persistence**: Production uses PostgreSQL (`DATABASE_URL`) as the single source of truth; `ServerStateStore.ts` only permits local JSON fallback in unconfigured local dev and emits structured error logs (`logger.error`) if any database write fails.
