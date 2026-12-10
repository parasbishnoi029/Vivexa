import { Link } from "react-router-dom";
import { ArrowRight, Check, Minus } from "lucide-react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { SixtySecondAuditWorkbench } from "@/components/landing/SixtySecondAuditWorkbench";

const CAPABILITIES = [
  {
    index: "01",
    title: "Auditable CSV, Excel & Warehouse Ingestion",
    description:
      "Drop CSV or ExcelJS workbooks—or run read-only SELECT queries against PostgreSQL, Google Sheets, Snowflake, and BigQuery—directly into DuckDB and Apache Arrow.",
    meta: "ExcelJS · DuckDB · Postgres · Snowflake · BigQuery",
  },
  {
    index: "02",
    title: "Deterministic Python Scientific Compute",
    description:
      "Exact Student-t correlations, Benjamini-Hochberg FDR q-values, Fisher-F ANOVA, walk-forward Holt-Winters backtesting, and Ridge regression run in Python before any LLM writes a word.",
    meta: "NumPy · SciPy · Statsmodels · Scikit-learn",
  },
  {
    index: "03",
    title: "Clickable Number Lineage",
    description:
      "Every metric in an executive briefing links directly to its exact mathematical formula, reproducible Python script, and DuckDB SQL query so PhDs and CFOs can verify every claim.",
    meta: "Zero numeric drift · Full formula audit trail",
  },
  {
    index: "04",
    title: "Browser WebAssembly Notebooks",
    description:
      "Interactive notebook Python executes client-side inside Pyodide WebAssembly by default—zero server compute risk and zero cost—with optional E2B Firecracker MicroVMs for enterprise teams.",
    meta: "Pyodide WASM · Read-only SQL · Free Open-Source LLMs",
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
    capability: "Click any number to inspect formula, Python & SQL",
    vivexa: "Built-in across reports",
    bi: "Manual trace",
    chat: "None",
  },
  {
    capability: "Untrusted notebook isolation",
    vivexa: "Browser Pyodide WASM / E2B",
    bi: "Not included",
    chat: "Hosted opaque container",
  },
  {
    capability: "Read-only Postgres, Sheets, Snowflake & BigQuery",
    vivexa: "Native SELECT-only connectors",
    bi: "Paid enterprise add-on",
    chat: "Manual CSV export",
  },
  {
    capability: "Exportable executive memos & ExcelJS workbooks",
    vivexa: "1-click Memo, PDF & XLSX",
    bi: "Static screenshots",
    chat: "Copy & paste",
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
              Auditable Analytics &middot; Python &amp; DuckDB Compute &middot; Clickable Lineage
            </p>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-[-0.035em] leading-[1.08] text-zinc-50 [text-wrap:balance]">
              Drop a spreadsheet. Get a verified audit and executive memo in 60 seconds.
            </h1>

            <p className="mt-6 text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl">
              Vivexa runs deterministic Python statistics and DuckDB SQL first, then synthesizes
              reconciled briefings where every single number clicks through to its exact formula,
              Python script, and SQL query.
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
                <span>Try live 60-second audit below</span>
              </a>
            </div>
          </div>

          <SixtySecondAuditWorkbench />
        </section>

        {/* SECTION 2: CORE CAPABILITIES (CLEAN 2x2 HAIRLINE GRID) */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">Core workflow</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50 [text-wrap:balance]">
              One focused pipeline from raw spreadsheet to board-ready briefing.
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
              Built for teams who verify every number before presenting.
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
                Audit your first dataset in under a minute.
              </h2>
              <p className="text-sm text-zinc-400">
                Upload a CSV or Excel workbook—or connect a read-only warehouse—and export a
                verified executive memo with clickable lineage.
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
