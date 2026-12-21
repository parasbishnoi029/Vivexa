# Vivexa User Guide

Vivexa is built around one primary workflow: **Auditable, Zero-Hallucination Executive Analytics** (`Upload / Connect -> Python-Verified Analysis -> Signed Report Receipt`).

---

## 1. Account Sign-In & Registration

1. Visit the Vivexa homepage and click **Get Started** or **Sign in**.
2. Register with your name, work email, and password (hashed with `scrypt`), or sign in with your organization's configured **SAML 2.0 / OIDC SSO** provider.

---

## 2. Core Workflow: 3-Step Auditable Analysis

### Step 1 — Upload or Connect Data
- **File Upload (`/workspace/datasets`)**: Upload CSV, Excel, JSON, or Parquet files. Explore schemas and run ad-hoc SQL locally in your browser using **DuckDB-Wasm**.
- **Database Connectors (`/workspace/connectors`)**: Connect external SQL sources using read-only **AST-validated** queries (`SELECT` / `WITH` only) with encrypted credential storage.

### Step 2 — Run Python-Verified Analysis
- Open **Dashboard** or **AI Analyst** (`/workspace/ai-chat`).
- **Two-Step Execution**:
  1. Vivexa computes all statistics, correlations (with FDR-adjusted q-values), ANOVA, regressions, and forecasts deterministically inside **Python 3.11**.
  2. The configured LLM writes the executive narrative strictly grounded in those Python numbers using PII-redacted summaries.
  3. **Drift Gate**: If the LLM prose diverges from the computed Python ledger, Vivexa flags and quarantines the drifted prose automatically so no fabricated numbers reach your brief.
- Secondary analytical modules (**Multi-Expert Consensus**, **ML Strategy**, **Domain Intelligence**, and **Hypothesis Lab**) are available under the **More Labs (4)** toggle when deeper exploration is needed.

### Step 3 — Export & Verify Signed Report Receipt
- Generate an executive report from **Executive Reports** or the Analyst view.
- Each receipt includes a SHA-256 canonical digest and an **Ed25519 signature** verifiable at `/trust` or `/api/v1/audit/certificates/:id/verify`.
- *Honest disclosure*: Receipts verify that a report has not been altered after export; they are not third-party compliance certifications (Vivexa holds no SOC 2, ISO 27001, HIPAA, or PCI DSS certificates).

---

## 3. Billing & Plans

- Manage your workspace plan from **Settings -> Billing**, powered by self-serve **Stripe** checkout and customer portal sessions (`Free`, `Pro`, `Team`, and `Enterprise` tiers).
- Administrators can view system health, audit logs, and RBAC memberships under the Workspace Admin views.
