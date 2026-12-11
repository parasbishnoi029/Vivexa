import { Link } from "react-router-dom";
import { ArrowRight, Check, Minus } from "lucide-react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { SixtySecondAuditWorkbench } from "@/components/landing/SixtySecondAuditWorkbench";

const CAPABILITIES = [
  {
    index: "01",
    title: "Upload or Connect Live Data (100k+ Rows)",
    description:
      "Drop CSV or ExcelJS workbooks—or run scheduled, read-only SELECT syncs from PostgreSQL, Google Sheets, Snowflake, and BigQuery—staged as columnar Parquet and queried natively by DuckDB.",
    meta: "ExcelJS · S3/R2 Parquet · DuckDB · Postgres · Snowflake · BigQuery",
  },
  {
    index: "02",
    title: "Deterministic Python Statistics First",
    description:
      "Exact Student-t correlations, Benjamini-Hochberg FDR q-values, Fisher-F ANOVA, Holt-Winters backtesting, and Ridge regression run in compiled Python before any narrative is drafted.",
    meta: "NumPy · SciPy · Statsmodels · Scikit-learn",
  },
  {
    index: "03",
    title: "Click Any Number for Python & SQL",
    description:
      "Every metric in an executive briefing links directly to its exact mathematical formula, reproducible Python script, and DuckDB SQL query—plus interactive Pyodide WebAssembly verification in-browser.",
    meta: "Zero numeric drift · Pyodide WASM · Clickable lineage",
  },
  {
    index: "04",
    title: "Cryptographically Signed Board Memos",
    description:
      "Export executive PDFs, PowerPoint decks, and Excel workbooks stamped with a tamper-evident SHA-256 Audit Certificate covering dataset hash, Python version, code, and outputs—ready for corporate SSO teams.",
    meta: "SHA-256 Audit Certificate · SAML 2.0 / OIDC SSO · Self-Serve Stripe",
  },
];

const COMPARISON_ROWS = [
  {
    capability: "Exact Python statistical & causal verification",
    vivexa: "Step 1 deterministic (SciPy / Statsmodels)",
    bi: "Manual external scripts",
    chat: "Approximated by LLM",
  },
  {
    capability: "Click any number to inspect exact Python & SQL",
    vivexa: "Built-in across every memo",
    bi: "Manual trace",
    chat: "None",
  },
  {
    capability: "Tamper-evident SHA-256 Audit Certificate on exports",
    vivexa: "Embedded in PDF, PPTX & XLSX",
    bi: "Static screenshots",
    chat: "None",
  },
  {
    capability: "Read-only Parquet lakehouse + scheduled warehouse syncs",
    vivexa: "DuckDB Parquet + Postgres/Snowflake/BigQuery",
    bi: "Paid enterprise add-on",
    chat: "Manual CSV export",
  },
  {
    capability: "Corporate SSO (SAML 2.0 / OIDC) & isolated notebooks",
    vivexa: "Built-in SSO + Pyodide WASM / E2B",
    bi: "Complex IT setup",
    chat: "Hosted opaque container",
  },
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      <PublicNavbar />

      <main className="flex-1 pt-28 pb-24">
        {/* SECTION 1: HERO + LIVE 60-SECOND AUDITABLE WORKBENCH */}
        <section className="mx-auto max-w-6xl px-6">
          <div className="max-w-3xl">
            <p className="text-xs font-medium tracking-wide text-zinc-400 mb-5">
              The Auditable AI Analyst &middot; Verified Python &amp; SQL &middot; Signed Board Memos
            </p>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-[-0.035em] leading-[1.08] text-zinc-50 [text-wrap:balance]">
              The Auditable AI Analyst for board-ready memos in 60 seconds.
            </h1>

            <p className="mt-6 text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl">
              Upload or connect your data, get statistically verified findings where every single
              number links to exact Python &amp; SQL, and export a cryptographically signed
              board-ready memo in 60 seconds.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 hover:bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors"
              >
                <span>Start free workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>

              <a
                href="#workflow"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors"
              >
                <span>Try the 60-second audit below</span>
              </a>
            </div>
          </div>

          <SixtySecondAuditWorkbench />
        </section>

        {/* SECTION 2: CORE CAPABILITIES (CLEAN 2x2 HAIRLINE GRID) */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">How the audit loop works</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50 [text-wrap:balance]">
              From raw table to cryptographically signed executive memo.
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

        {/* SECTION 3: ARCHITECTURAL COMPARISON TABLE */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">Why auditable analytics</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              Built for finance, ops, and data teams who sign their name on every number.
            </h2>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800 bg-[#0d0d10] text-xs font-medium text-zinc-400">
                    <th className="py-3.5 px-5">Capability</th>
                    <th className="py-3.5 px-5 text-zinc-100">Vivexa</th>
                    <th className="py-3.5 px-5">Legacy BI</th>
                    <th className="py-3.5 px-5">Raw LLM Chat</th>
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

        {/* SECTION 4: FOCUSED CONVERSION BAND */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] px-7 py-10 sm:px-10 sm:py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-50">
                Produce your first signed executive memo in 60 seconds.
              </h2>
              <p className="text-sm text-zinc-400">
                Drop a spreadsheet or connect a read-only warehouse, inspect every metric&apos;s
                Python &amp; SQL lineage, and export a tamper-evident PDF or deck.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 hover:bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors"
              >
                <span>Create workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/book-demo"
                className="inline-flex items-center rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors"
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
