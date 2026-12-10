import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Minus } from "lucide-react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";

type PreviewTab = "profile" | "forecast" | "modeling" | "audit";

const PREVIEW_DATA: Record<
  PreviewTab,
  {
    label: string;
    step1Title: string;
    step1Runtime: string;
    metrics: Array<{ label: string; value: string; note: string }>;
    step2Summary: string;
    checks: string[];
  }
> = {
  profile: {
    label: "Data Profile",
    step1Title: "Python 3.11 · pandas / scipy.stats",
    step1Runtime: "48 ms",
    metrics: [
      { label: "Rows analyzed", value: "142,850", note: "18 columns" },
      { label: "Completeness", value: "99.4%", note: "842 nulls isolated" },
      { label: "Outliers (IQR)", value: "1.8%", note: "3 numeric columns" },
      { label: "Top correlation", value: "r = 0.84", note: "spend vs. net_revenue" },
    ],
    step2Summary:
      "Net revenue exhibits a strong linear relationship with paid acquisition spend (r = 0.84, p < 0.001). Null values are concentrated in legacy Q1 cohort attribution fields (0.59% of rows) and do not bias Q2–Q4 aggregates.",
    checks: [
      "All 4 reported figures match Step 1 Python output within 0.00% tolerance",
      "Sample size and null distribution explicitly cited before synthesis",
    ],
  },
  forecast: {
    label: "Forecasting",
    step1Title: "Python 3.11 · Holt-Winters / Fourier",
    step1Runtime: "74 ms",
    metrics: [
      { label: "Horizon", value: "12 weeks", note: "95% prediction interval" },
      { label: "Backtest MAPE", value: "3.42%", note: "8-week holdout" },
      { label: "Projected revenue", value: "$4.82M", note: "+11.6% vs. prior quarter" },
      { label: "Trend slope", value: "+$38.4K/wk", note: "R² = 0.91" },
    ],
    step2Summary:
      "Damped Holt-Winters outperforms naive and linear baselines on the 8-week holdout split (3.42% MAPE). Weekly revenue is projected to reach $4.82M over the next 12 weeks, with seasonal softness expected in week 7.",
    checks: [
      "Prediction intervals locked directly to Step 1 residual standard error",
      "Model selection justified by holdout error rather than in-sample fit",
    ],
  },
  modeling: {
    label: "Predictive ML",
    step1Title: "Python 3.11 · scikit-learn / Ridge & Forest",
    step1Runtime: "112 ms",
    metrics: [
      { label: "Validation R²", value: "0.874", note: "5-fold cross-validation" },
      { label: "RMSE", value: "412.6", note: "Holdout test split" },
      { label: "Top predictor", value: "usage_30d", note: "34.2% importance" },
      { label: "Target leakage", value: "0 flags", note: "Schema verified" },
    ],
    step2Summary:
      "30-day active product usage and seat expansion velocity account for 58.6% of total predictive variance in account renewal value. Cross-validated R² remains consistent across folds (0.861–0.884), indicating low overfitting risk.",
    checks: [
      "Feature importance weights locked verbatim to Step 1 cross-validation",
      "Zero unverified metrics introduced during executive narrative pass",
    ],
  },
  audit: {
    label: "Reconciliation",
    step1Title: "Deterministic Fact Reconciliation",
    step1Runtime: "14 ms",
    metrics: [
      { label: "Verified facts", value: "24 / 24", note: "100% grounded" },
      { label: "Numeric drift", value: "0", note: "Tolerance 0.01%" },
      { label: "Fidelity score", value: "99.6%", note: "Reconciled output" },
      { label: "Fallback mode", value: "Active", note: "Locks to Python if AI errs" },
    ],
    step2Summary:
      "Every summary passes through automated numeric reconciliation comparing AI output against the Step 1 Python facts ledger. If the language model is unavailable or introduces numeric drift, Vivexa locks the response to verified Python output.",
    checks: [
      "Step 1 Python ledger stored alongside every executive report and chart",
      "Full audit trail inspectable in one click across every workspace tool",
    ],
  },
};

const CAPABILITIES = [
  {
    index: "01",
    title: "Deterministic Python Engine",
    description:
      "Run exact statistical profiling, distribution tests, outlier checks, and correlation matrices using Python libraries before any AI model touches the data.",
    meta: "pandas · scipy · numpy",
  },
  {
    index: "02",
    title: "Time-Series Forecasting",
    description:
      "Compare Holt-Winters, Fourier harmonic, and regression models with holdout backtesting and calibrated confidence intervals.",
    meta: "Holdout MAPE · 95% intervals",
  },
  {
    index: "03",
    title: "Supervised Modeling",
    description:
      "Train regression and classification pipelines with cross-validation metrics, residual diagnostics, and transparent feature importance.",
    meta: "Cross-validated · Exportable",
  },
  {
    index: "04",
    title: "Reconciled Briefings",
    description:
      "Synthesize clear summaries and board-ready reports where every number is checked against the Step 1 Python ledger.",
    meta: "Zero numeric drift · PDF & slides",
  },
];

const COMPARISON_ROWS = [
  {
    capability: "Exact Python statistical calculations",
    vivexa: "Step 1 deterministic",
    bi: "Manual scripts",
    chat: "Approximated",
  },
  {
    capability: "Numeric verification against source math",
    vivexa: "Automated reconciliation",
    bi: "Manual review",
    chat: "None",
  },
  {
    capability: "Forecasting & supervised ML in one workspace",
    vivexa: "Built-in",
    bi: "Separate tools",
    chat: "Ad-hoc snippets",
  },
  {
    capability: "Safe fallback when LLM is unavailable",
    vivexa: "Locks to Python output",
    bi: "N/A",
    chat: "Fails completely",
  },
  {
    capability: "Exportable executive reports & notebooks",
    vivexa: "Included",
    bi: "Enterprise add-on",
    chat: "Copy & paste",
  },
];

export default function Landing() {
  const [activeTab, setActiveTab] = useState<PreviewTab>("profile");
  const current = PREVIEW_DATA[activeTab];

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      <PublicNavbar />

      <main className="flex-1 pt-28 pb-24">
        {/* SECTION 1: HERO + INTERACTIVE 2-STEP PREVIEW */}
        <section className="mx-auto max-w-6xl px-6">
          <div className="max-w-3xl">
            <p className="text-xs font-medium tracking-wide text-zinc-400 mb-5">
              Two-Step Analytics &middot; Python 3.11 Computation &middot; Reconciled AI Synthesis
            </p>

            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-semibold tracking-[-0.035em] leading-[1.08] text-zinc-50">
              Numbers computed by Python. Briefings synthesized by AI.
            </h1>

            <p className="mt-6 text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl">
              Vivexa separates deterministic computation from language generation. Every forecast,
              statistical profile, and executive report runs in Python first, then passes through
              reconciled AI synthesis so you can trust every figure.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 hover:bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors"
              >
                <span>Start free workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                to="/product-tour"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors"
              >
                <span>Explore product tour</span>
              </Link>
            </div>
          </div>

          {/* Interactive Two-Step Pipeline Preview */}
          <div className="mt-14 rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            {/* Workbench Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 px-5 py-3 bg-[#0d0d10]">
              <div className="flex items-center gap-1 overflow-x-auto">
                {(Object.keys(PREVIEW_DATA) as PreviewTab[]).map((tabKey) => {
                  const isActive = activeTab === tabKey;
                  return (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setActiveTab(tabKey)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? "bg-zinc-800 text-zinc-50"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {PREVIEW_DATA[tabKey].label}
                    </button>
                  );
                })}
              </div>

              <div className="text-xs font-mono text-zinc-500 tabular-nums">
                {current.step1Title} &middot; {current.step1Runtime}
              </div>
            </div>

            {/* Preview Body */}
            <div className="p-6 space-y-6">
              {/* Step 1: Deterministic Python Metrics */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-medium text-zinc-400">
                    Step 1 &middot; Deterministic Python Output
                  </span>
                  <span className="text-xs font-mono text-zinc-500">Ground truth locked</span>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-800/80 rounded-lg overflow-hidden border border-zinc-800">
                  {current.metrics.map((metric) => (
                    <div key={metric.label} className="bg-[#0d0d10] p-4">
                      <div className="text-xs text-zinc-500">{metric.label}</div>
                      <div className="mt-1.5 text-xl font-semibold text-zinc-50 font-mono tabular-nums">
                        {metric.value}
                      </div>
                      <div className="mt-1 text-xs text-zinc-500">{metric.note}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Step 2: Reconciled AI Synthesis */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 border-t border-zinc-800/80">
                <div className="lg:col-span-7 space-y-2">
                  <div className="text-xs font-medium text-zinc-400">
                    Step 2 &middot; Reconciled Narrative Summary
                  </div>
                  <p className="text-sm text-zinc-200 leading-relaxed">
                    {current.step2Summary}
                  </p>
                </div>

                <div className="lg:col-span-5 space-y-2.5 lg:border-l lg:border-zinc-800/80 lg:pl-6">
                  <div className="text-xs font-medium text-zinc-400">
                    Verification Ledger
                  </div>
                  <ul className="space-y-2">
                    {current.checks.map((check) => (
                      <li
                        key={check}
                        className="flex items-start gap-2.5 text-xs text-zinc-300 leading-relaxed"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{check}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: CORE CAPABILITIES (CLEAN 2x2 HAIRLINE GRID) */}
        <section className="mx-auto max-w-6xl px-6 mt-24 sm:mt-28">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-medium text-zinc-500 mb-2">Core architecture</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              One workspace from raw CSV to verified decision brief.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {CAPABILITIES.map((item) => (
              <div key={item.index} className="bg-[#111114] p-7 sm:p-8 flex flex-col justify-between gap-6">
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
            <p className="text-xs font-medium text-zinc-500 mb-2">Why two steps</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              Built for analysts who verify their work.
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
                Start with your own dataset in minutes.
              </h2>
              <p className="text-sm text-zinc-400">
                Upload a CSV or Excel workbook, run deterministic Python profiling, and export a reconciled briefing.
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
