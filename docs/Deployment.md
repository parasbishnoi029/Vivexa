# Vivexa Deployment Guide

Vivexa runs as a unified Node.js + Python 3.11 service (serving the built React 19 SPA and `/api/v1` Express routes on port `3000`), backed by PostgreSQL and optional Redis, S3/R2/GCS Parquet storage, local Ollama, or BYO Enterprise LLM endpoints.

---

## Prerequisites

- **Node.js 20+** (Docker container uses **Node 22**)
- **Python 3.11+** (optional packages in `server/services/requirements.txt`; stdlib fallbacks are built in)
- **PostgreSQL 15+** (strongly recommended for production; SQL migrations live in `migrations/`)
- **Optional**:
  - **Redis** (`REDIS_URL`) for distributed rate limits and scheduler locks across replicas
  - **S3 / R2 / GCS** (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) for external Parquet dataset snapshots instead of DB JSONB
  - **LLM Provider**: Local **Ollama** (`OLLAMA_HOST`), free-tier **Groq / OpenRouter / Hugging Face**, or **BYO Enterprise** OpenAI-compatible gateway (`ENTERPRISE_LLM_BASE_URL`)

---

## Environment Variables

Copy `.env.example` to `.env` and configure production secrets:

```env
# Primary database (TLS verified by default; optionally supply custom CA PEM)
DATABASE_URL=postgres://user:pass@host:5432/vivexa?sslmode=require
DATABASE_CA_CERT=

# Core security secrets (use strong random 32+ byte values)
SESSION_SECRET=
LOCAL_AUTH_SECRET=
AUDIT_SIGNING_SECRET=
CONNECTOR_ENCRYPTION_KEY=
APP_URL=https://analytics.yourdomain.com
ALLOW_DEV_DEMO_AUTH=false

# Privacy & compute tuning
LLM_ALLOW_SAMPLE_ROWS=false
PYTHON_WORKER_POOL_SIZE=2

# Choose at least one LLM runtime:
OLLAMA_HOST=http://127.0.0.1:11434
# OR BYO Enterprise OpenAI-compatible endpoint:
# ENTERPRISE_LLM_BASE_URL=https://your-gateway.internal/v1
# ENTERPRISE_LLM_API_KEY=
# ENTERPRISE_LLM_MODEL=
# OR free open-source API keys (GROQ_API_KEY, OPENROUTER_API_KEY, HF_API_KEY)
```

---

## Local Build & Start

```bash
npm ci
npm run build
npm start
```

`npm run build` bundles the Vite frontend into `dist/` and compiles `server.ts` with `esbuild`. `npm start` starts the production Express server on port `3000`.

---

## Docker Deployment

The root `Dockerfile` builds a multi-stage Node 22 + Python 3.11 container (`server/services/scientific_worker.py` and `server/services/scientific/` included):

```bash
docker build -t vivexa .
docker run -d -p 3000:3000 --env-file .env --name vivexa vivexa
```

Or with Docker Compose:

```bash
docker-compose up --build -d
```

---

## Self-Hosting & Security Notes

- **Certifications**: Vivexa does **not** hold SOC 2, ISO 27001, HIPAA/BAA, or PCI DSS certifications. Self-host inside your own VPC with `OLLAMA_HOST` or a zero-retention **BYO Enterprise LLM** endpoint and `LLM_ALLOW_SAMPLE_ROWS=false` for sensitive data.
- **PostgreSQL TLS**: `postgresPool.ts` defaults to `rejectUnauthorized: true`; provide `DATABASE_CA_CERT` (or `PGSSLROOTCERT`) if your database uses a private or cloud-provider CA.
- **Multi-Replica Coordination**: Set `DATABASE_URL` (and optionally `REDIS_URL`) so scheduler locks and background job claims (`FOR UPDATE SKIP LOCKED`) do not duplicate across containers.
