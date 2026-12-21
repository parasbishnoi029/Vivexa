# Vivexa Administrator Guide

## Overview

Workspace and platform administrators manage organization members, SSO/SCIM identity sync, Stripe billing, LLM routing policy, and system health directly inside Vivexa and via PostgreSQL/environment configuration.

---

## Admin Access & RBAC

- **Platform Bootstrap**: Configure `ADMIN_EMAILS` in your environment so designated admin accounts retain bootstrap privileges while role changes in PostgreSQL are enforced per workspace (`Owner`, `Admin`, `Analyst`, `Viewer`).
- **Member Management**: Invite users, adjust RBAC roles, bulk-manage seats, transfer ownership, and review workspace audit logs directly in **Workspace Settings / Admin**.
- **Enterprise Provisioning**: Configure **SAML 2.0 / OIDC SSO** (`/api/v1/sso`) and **SCIM 2.0** directory sync (`/api/v1/compliance/scim/v2`) without external database console edits.

---

## Plan & Billing Operations

- Self-serve upgrades, downgrades, and invoices are handled automatically via **Stripe Checkout & Customer Portal** (`server/routes/billing.ts`) using signed webhook events (`STRIPE_WEBHOOK_SECRET`).
- Configure price IDs (`STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM`, `STRIPE_PRICE_ENTERPRISE`) in `.env` for automated tier provisioning.

---

## Data Governance, Privacy & LLM Policy

- **Zero-Sample-Row Mode**: Set `LLM_ALLOW_SAMPLE_ROWS=false` in `.env` so only aggregated Python statistics—never sample rows—are sent to external LLMs.
- **PII Redaction**: Even when sample rows are enabled, `server/utils/piiRedactor.ts` masks emails, phone numbers, SSNs, credit cards, and sensitive keys before any outbound prompt.
- **Model Routing**: Run local open-weight models with `OLLAMA_HOST`, free open-source providers, or your own compliant **BYO Enterprise** OpenAI-compatible gateway (`ENTERPRISE_LLM_BASE_URL`, `ENTERPRISE_LLM_API_KEY`, `ENTERPRISE_LLM_MODEL`).

---

## Monitoring, Database & Security Posture

- **Observability**: Monitor live request latency, cache hit ratios, worker pool status, and error logs via `/api/v1/admin/observability/metrics` and structured JSON server logs.
- **PostgreSQL & Backups**: Configure `DATABASE_URL` with TLS verification (`DATABASE_CA_CERT` if using a private CA) and manage automated PostgreSQL backups through your database host. Use S3/R2/GCS (`S3_BUCKET`) for external Parquet snapshots.
- **Compliance Transparency**: Do not represent Vivexa as SOC 2, ISO 27001, HIPAA, or PCI DSS certified. Vivexa currently holds **zero external compliance certifications**; sensitive organizations should deploy self-hosted with local Ollama or BYO Enterprise LLMs.
