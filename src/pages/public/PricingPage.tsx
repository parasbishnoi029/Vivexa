import { useState } from "react";
import { Link } from "react-router-dom";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { AppBackground } from "@/components/layout/AppBackground";
import { SEOHead } from "@/components/seo/SEOHead";
import { Check, Zap, Shield, Sparkles, HelpCircle, ArrowRight, Calculator } from "lucide-react";

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const [teamSize, setTeamSize] = useState(10);

  const plans = [
    {
      name: "Starter / Free",
      desc: "For individual analysts and developers testing autonomous queries and datasets.",
      priceMonthly: "$0",
      priceAnnual: "$0",
      features: [
        "1 User Workspace Seat",
        "50 AI Queries / mo",
        "Up to 3 Uploaded Datasets",
        "250 MB Total Storage",
        "Standard SQL & Python Execution",
        "Community Discord & Documentation"
      ],
      cta: "Get Started Free",
      highlight: false
    },
    {
      name: "Professional",
      desc: "For growing analytics teams scaling AI-native decision intelligence.",
      priceMonthly: "$199",
      priceAnnual: "$159",
      features: [
        "Up to 15 User Seats & 5 Workspaces",
        "2,500 AI Analyst Queries / mo",
        "Up to 50 Datasets & 10GB Storage",
        "Advanced Neural Time-Series Models",
        "10 Concurrent Notebook Runs",
        "Collaborative Python & SQL Notebooks",
        "Priority 24/7 Support SLA"
      ],
      cta: "Start Pro Trial",
      highlight: true
    },
    {
      name: "Enterprise Global",
      desc: "For Large Enterprises, Research Institutions & Healthcare requiring dedicated capacity.",
      priceMonthly: "Custom",
      priceAnnual: "Custom",
      features: [
        "Unlimited User Seats & Datasets",
        "25,000 AI Analyst Queries / mo",
        "1TB Storage & 5GB Max File Size",
        "100 Concurrent Notebook Runs",
        "Dedicated Air-Gapped VPC / On-Prem",
        "SOC2, GDPR, HIPAA BAA Agreements",
        "Bring Your Own Key (BYOK) KMS",
        "Custom LLM Fine-Tuning & Connectors"
      ],
      cta: "Contact Enterprise Sales",
      highlight: false
    }
  ];

  return (
    <div className="relative min-h-screen bg-[#09090b] text-zinc-50 selection:bg-zinc-800/80">
      <SEOHead
        title="Predictable Enterprise Pricing | Vivexa AI"
        description="Explore transparent pricing plans for Vivexa's AI Decision Intelligence Operating System. From free developer tier to enterprise air-gapped deployments."
        keywords={[
          "Vivexa Pricing",
          "Enterprise AI Analytics Cost",
          "Business Intelligence Subscription",
          "AI Data Science Pricing",
          "Decision Intelligence Platform ROI"
        ]}
      />
      <AppBackground centered={false}>
        <PublicNavbar />

        <main className="pt-28 pb-20 relative z-10 max-w-7xl mx-auto px-6 lg:px-8 space-y-16">
          {/* Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-bold">
              <Zap className="h-4 w-4" /> Transparent Enterprise Pricing
            </div>
            <h1 className="text-4xl sm:text-6xl font-black tracking-tight">
              Predictable Plans for <span className="text-zinc-50">Every Scale</span>
            </h1>
            <p className="text-zinc-400 text-sm sm:text-base leading-relaxed">
              No hidden query fees. Unlimited datasets. Cancel or upgrade anytime with zero lock-in.
            </p>

            {/* Billing Toggle */}
            <div className="flex items-center justify-center gap-3 pt-4">
              <span className={`text-xs font-bold ${!annual ? "text-zinc-50" : "text-zinc-400"}`}>Monthly Billing</span>
              <button
                onClick={() => setAnnual(!annual)}
                aria-label="Toggle annual billing"
                className="w-12 h-6 bg-zinc-100 text-zinc-950 rounded-full p-1 transition-colors relative"
              >
                <div className={`h-4 w-4 bg-white rounded-full transition-transform duration-200 ${annual ? "translate-x-6" : ""}`} />
              </button>
              <span className={`text-xs font-bold ${annual ? "text-zinc-50" : "text-zinc-400"} flex items-center gap-1.5`}>
                Annual Billing <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">Save 20%</span>
              </span>
            </div>
          </div>

          {/* Pricing Cards */}
          <div className="grid lg:grid-cols-3 gap-8 items-stretch">
            {plans.map((p, i) => (
              <div
                key={i}
                className={`rounded-3xl p-8 flex flex-col justify-between relative transition-all duration-200 ${
                  p.highlight
                    ? "bg-[#111114] border-2 border-zinc-700 shadow-2xl"
                    : "enterprise-card"
                }`}
              >
                {p.highlight && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-zinc-100 text-zinc-950 text-[11px] font-black uppercase tracking-wider">
                    Recommended
                  </div>
                )}

                <div className="space-y-6">
                  <div>
                    <h3 className="text-2xl font-black text-zinc-50">{p.name}</h3>
                    <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{p.desc}</p>
                  </div>

                  <div className="flex items-baseline gap-1">
                    <span className="text-4xl font-black text-zinc-50">
                      {annual ? p.priceAnnual : p.priceMonthly}
                    </span>
                    {p.priceMonthly !== "Custom" && (
                      <span className="text-xs text-zinc-400 font-medium">/ user / month</span>
                    )}
                  </div>

                  <div className="space-y-3 pt-4 border-t border-zinc-800">
                    {p.features.map((f, idx) => (
                      <div key={idx} className="flex items-center gap-3 text-xs text-zinc-200">
                        <Check className="h-4 w-4 text-emerald-400 shrink-0" />
                        <span>{f}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-8">
                  <Link
                    to={p.priceMonthly === "Custom" ? "/book-demo" : "/register"}
                    className={`w-full py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors ${
                      p.highlight
                        ? "bg-zinc-100 text-zinc-950 hover:bg-zinc-200 shadow-lg"
                        : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700"
                    }`}
                  >
                    {p.cta} <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </main>

        <PublicFooter />
      </AppBackground>
    </div>
  );
}
