import { Link } from "react-router-dom";
import { ArrowRight, Check, Minus } from "lucide-react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { SixtySecondAuditWorkbench } from "@/components/landing/SixtySecondAuditWorkbench";
import { LiveAuditCertificateVerifier } from "@/components/landing/LiveAuditCertificateVerifier";

const CAPABILITIES = [
  {
    index: "01",
    title: "Data Cleaning & Read-Only Connectors",
    description:
      "Upload CSV, TSV, Excel (.xlsx via ExcelJS), or JSON—or pull up to 100,000 rows per sync via read-only SELECT queries from PostgreSQL, Snowflake, BigQuery, Databricks SQL, Amazon Redshift, MySQL, SQL Server, Google Sheets, and S3/GCS Parquet buckets. Clean missing values, duplicates, Z-score/IQR outliers, and schema types with cell-level Before to After diffs.",
    meta: "Postgres · Snowflake · BigQuery · Databricks · Redshift · MySQL · SQL Server · S3/GCS",
  },
  {
    index: "02",
    title: "Python Statistics Before AI Narrative",
    description:
      "Exact Student-t correlations, Benjamini-Hochberg FDR q-values, Fisher-F ANOVA, Welch's t-test, OLS regression, Chi-Square (Cramér's V), 80/20 walk-forward forecasting, and one-hot Ridge models compute in Python 3.11 before free or local open-source LLMs draft prose.",
    meta: "NumPy · SciPy · Statsmodels · Scikit-learn · Ollama / Groq / OpenRouter / BYO LLM",
  },
  {
    index: "03",
    title: "Browser WASM Notebooks & Analytical SQL",
    description:
      "Interactive notebooks run untrusted Python locally in browser WebAssembly (Pyodide) with host-subprocess execution disabled by default, or in ephemeral E2B Firecracker MicroVMs when configured. Read-only SQL runs via our In-Memory Arrow IPC Engine backed by DuckDB (Docker) or SQLite 3.40.1.",
    meta: "Pyodide WASM · E2B MicroVMs · DuckDB / SQLite · In-Memory Arrow IPC",
  },
  {
    index: "04",
    title: "Ed25519 Signed Report Receipts & Organization RBAC",
    description:
      "Export PDF, PowerPoint (.pptx), Excel (.xlsx), Markdown, and HTML memos. Workspace exports issue server-persisted Ed25519 asymmetric Signed Report Receipts verifiable offline via public JWKS (note: self-signed integrity receipts, not compliance certifications), paired with AES-256-GCM encryption, Organization RBAC, Stripe billing, and SAML 2.0 / OIDC SSO.",
    meta: "Ed25519 + JWKS · AES-256-GCM Vault · Org RBAC · SAML 2.0 / OIDC",
  },
];

const VERIFIED_BENCHMARKS = [
  {
    metric: "1e-12",
    label: "Special-function math parity",
    detail:
      "Exact Lentz continued-fraction betainc & gammaincc verified in tests (ANOVA F(2,6) = 27.0, p = 0.001000) and Fisher's Iris suite.",
  },
  {
    metric: "80 / 20",
    label: "Walk-forward forecast holdout",
    detail:
      "Holt-Winters, Fourier Harmonic, Double Exponential, and Linear models scored strictly out-of-sample on Box-Jenkins AirPassengers series.",
  },
  {
    metric: "100,000",
    label: "Max rows per connector sync",
    detail:
      "AST-validated (node-sql-parser) read-only SELECT / WITH queries wrapped with PostgreSQL READ ONLY transactions and cloud metadata SSRF blocking.",
  },
  {
    metric: "36 Checks",
    label: "HTTP security & RBAC suite",
    detail:
      "Automated test definitions covering 401/403 RBAC, Organization isolation, mass-assignment & IDOR defense, cross-tenant SQL, S3 Parquet hydration, SAML C14N, SCIM 2.0 Bearer auth, distributed locks, enterprise connector SSRF, and Ed25519 report receipt signing.",
  },
];

const COMPARISON_ROWS = [
  {
    capability: "Step 1 deterministic Python statistics before LLM drafting",
    vivexa: "Required before AI synthesis (Python 3.11)",
    bi: "Manual external scripts",
    chat: "Generated directly by LLM",
  },
  {
    capability: "Click any metric to inspect formula, Python, and SQL",
    vivexa: "Built into workbench & AI Analyst",
    bi: "Manual SQL trace",
    chat: "Not guaranteed",
  },
  {
    capability: "Self-signed SHA-256 / Ed25519 report receipt hash check",
    vivexa: "Server ledger on workspace exports",
    bi: "Static screenshots",
    chat: "None",
  },
  {
    capability: "Read-only warehouse connectors & background sync queue",
    vivexa: "Postgres, Snowflake, BigQuery, Databricks, Redshift, MySQL, SQL Server & S3/GCS",
    bi: "Separate ETL / add-on",
    chat: "Manual file uploads",
  },
  {
    capability: "Untrusted notebook isolation & open-source / local LLM routing",
    vivexa: "Pyodide WASM / E2B + Ollama / free-tier LLMs",
    bi: "Cloud-only managed runtime",
    chat: "Proprietary hosted model",
  },
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      <PublicNavbar />

      <main className="flex-1 pt-28 pb-24">
        {/* SECTION 1: HERO + INTERACTIVE BROWSER AUDIT WORKBENCH */}
        <section className="mx-auto max-w-6xl px-6">
          <div className="max-w-3xl">
            <p className="text-xs font-medium tracking-wide text-zinc-400 mb-5">
              Auditable, Zero-Hallucination Executive Analytics &middot; Upload/Connect &rarr; Python-Verified Analysis &rarr; Signed Report Receipt
            </p>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-[-0.035em] leading-[1.08] text-zinc-50 [text-wrap:balance]">
              From warehouse to verified board memo in 2 minutes.
            </h1>

            <p className="mt-6 text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl">
              Connect Snowflake, Postgres, or CSVs. Vivexa computes deterministic Python 3.11 statistics
              before open-source, local Ollama, or BYO enterprise LLMs draft prose, enforces programmatic
              numeric claim checks, and stamps every export with an Ed25519 Signed Report Receipt.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 hover:bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Start free workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>

              <a
                href="#workflow"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Test browser audit below</span>
              </a>
            </div>
          </div>

          <SixtySecondAuditWorkbench />
        </section>

        {/* SECTION 2: CORE CAPABILITIES (CLEAN 2x2 HAIRLINE GRID) */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">End-to-end architecture</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50 [text-wrap:balance]">
              From raw CSV or warehouse query to verifiable executive memo.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {CAPABILITIES.map((item) => (
              <div
                key={item.index}
                className="bg-[#111114] p-7 sm:p-8 flex flex-col justify-between gap-6"
              >
                <div className="space-y-3">
                  <span className="text-xs font-mono text-zinc-500 tabular-nums">
                    {item.index}
                  </span>
                  <h3 className="text-lg font-semibold text-zinc-50">{item.title}</h3>
                  <p className="text-sm text-zinc-400 leading-relaxed">{item.description}</p>
                </div>
                <div className="text-xs font-mono text-zinc-500 pt-4 border-t border-zinc-800/70">
                  {item.meta}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 3: VERIFIED TEST & ARCHITECTURE LEDGER (NO INVENTED CLAIMS) */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">Measured codebase specifications</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50 [text-wrap:balance]">
              Facts enforced by our automated statistical and security test suites.
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {VERIFIED_BENCHMARKS.map((item) => (
              <div key={item.label} className="bg-[#111114] p-6 space-y-2.5">
                <div className="text-2xl font-semibold font-mono text-zinc-50 tabular-nums">
                  {item.metric}
                </div>
                <div className="text-sm font-medium text-zinc-200">{item.label}</div>
                <p className="text-xs text-zinc-400 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>

          <LiveAuditCertificateVerifier />
        </section>

        {/* SECTION 4: ARCHITECTURAL COMPARISON TABLE */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">Why auditable analytics</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50 [text-wrap:balance]">
              Built for teams that inspect the math behind every decision.
            </h2>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800 bg-[#0d0d10] text-xs font-medium text-zinc-400">
                    <th className="py-3.5 px-5">Capability</th>
                    <th className="py-3.5 px-5 text-zinc-100">Vivexa</th>
                    <th className="py-3.5 px-5">Typical BI</th>
                    <th className="py-3.5 px-5">Unverified LLM Chat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 text-sm">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.capability} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3.5 px-5 text-zinc-200 font-medium">{row.capability}</td>
                      <td className="py-3.5 px-5 text-zinc-100">
                        <span className="inline-flex items-center gap-2">
                          <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span>{row.vivexa}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-zinc-400">{row.bi}</td>
                      <td className="py-3.5 px-5 text-zinc-500">
                        <span className="inline-flex items-center gap-1.5">
                          {row.chat === "None" ? (
                            <Minus className="h-3.5 w-3.5 text-zinc-600 shrink-0" />
                          ) : null}
                          <span>{row.chat}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* SECTION 5: FOCUSED CONVERSION BAND */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] px-7 py-10 sm:px-10 sm:py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-50 [text-wrap:balance]">
                Clean your data, audit the statistics, and export signed memos.
              </h2>
              <p className="text-sm text-zinc-400">
                Start on the free plan (250 AI calls/month, up to 5 datasets, 50 MB max upload)
                or schedule a technical walkthrough with the founders.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 hover:bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Create workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/book-demo"
                className="inline-flex items-center rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                Book walkthrough
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
