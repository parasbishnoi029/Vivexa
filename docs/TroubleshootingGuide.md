# Vivexa Troubleshooting Guide

## PostgreSQL Connection & TLS Errors
- If PostgreSQL fails with a self-signed or private CA certificate error, supply the provider's CA bundle via `DATABASE_CA_CERT` (inline PEM or file path) or `PGSSLROOTCERT`. TLS verification (`rejectUnauthorized: true`) is enabled by default for security.
- Confirm `DATABASE_URL` is reachable and check structured server logs (`logger.error`) for migration or query details.

## AI Analyst / LLM Requests Fail
- Verify at least one LLM runtime is configured in `.env`:
  - **Local**: `OLLAMA_HOST` running and model pulled (`llama3.1:8b` or `OLLAMA_MODEL`), or
  - **Cloud Free Tier**: `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `HF_API_KEY`, or
  - **BYO Enterprise**: `ENTERPRISE_LLM_BASE_URL`, `ENTERPRISE_LLM_API_KEY`, and `ENTERPRISE_LLM_MODEL` (public/allowed host; link-local/metadata IPs are blocked).
- If numeric claims are flagged/quarantined, review the Python Ground-Truth Facts ledger shown alongside the response—Vivexa blocks LLM prose that contradicts Python calculations.

## Python Worker Pool Timeouts or Restarts
- Vivexa manages `PYTHON_WORKER_POOL_SIZE` (1–4 persistent Python 3.11 workers, default 2) with automatic single-retry recovery on crash.
- Check `python3 --version` (requires 3.11+) and verify `server/services/scientific_worker.py` and `server/services/scientific/` are present on disk / in your Docker image.
- Run `npm test` to validate Python worker execution and statistical parity directly.

## Connector Query Blocked
- Read-only AST validation (`node-sql-parser`) rejects multi-statement SQL, DDL/DML (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`), and privileged functions.
- SSRF checks reject private/loopback/metadata IPs (`127.0.0.1`, `169.254.169.254`, RFC-1918) unless explicitly permitted for local development.

## Dataset Uploads & Missing State
- If `S3_BUCKET` is configured, Parquet snapshots are stored in object storage rather than PostgreSQL `rows_json`; ensure S3 credentials and endpoint permissions are valid.
- Verify you are signed into the expected workspace account and check browser DevTools Network logs for `401`/`403` responses.
