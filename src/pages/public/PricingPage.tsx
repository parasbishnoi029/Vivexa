import { Link } from "react-router-dom";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { AppBackground } from "@/components/layout/AppBackground";
import { SEOHead } from "@/components/seo/SEOHead";
import { Check, ArrowRight, Clock } from "lucide-react";

export default function PricingPage() {
  const plans = [
    {
      name: "Starter / Free",
      role: "Individual Analysts & Developers",
      desc: "For individual analysts and developers testing autonomous queries and datasets.",
      priceStatus: "Coming Soon",
      priceNote: "Public pricing launching soon",
      features: [
        "1 User Workspace Seat",
        "50 AI Queries / mo",
        "Up to 3 Uploaded Datasets",
        "250 MB Total Storage",
        "Standard SQL & Python Execution",
        "Community Discord & Documentation",
      ],
      cta: "Get Started",
      to: "/register",
      highlight: false,
    },
    {
      name: "Professional",
      role: "Analytics & Finance Teams",
      desc: "For growing analytics teams scaling AI-native decision intelligence.",
      priceStatus: "Coming Soon",
      priceNote: "Public pricing launching soon",
      features: [
        "Up to 15 User Seats & 5 Workspaces",
        "2,500 AI Analyst Queries / mo",
        "Up to 50 Datasets & 10GB Storage",
        "Advanced Neural Time-Series Models",
        "10 Concurrent Notebook Runs",
        "Collaborative Python & SQL Notebooks",
        "Priority 24/7 Support SLA",
      ],
      cta: "Join Early Access",
      to: "/register",
      highlight: true,
    },
    {
      name: "Enterprise Global",
      role: "Enterprises, Research & Healthcare",
      desc: "For Large Enterprises, Research Institutions & Healthcare requiring dedicated capacity.",
      priceStatus: "Coming Soon",
      priceNote: "Custom deployment & pricing announced soon",
      features: [
        "Unlimited User Seats & Datasets",
        "25,000 AI Analyst Queries / mo",
        "1TB Storage & 5GB Max File Size",
        "100 Concurrent Notebook Runs",
        "Dedicated Air-Gapped VPC / On-Prem",
        "Role-based access, SSO & audit logs",
        "Bring Your Own Key (BYOK) KMS",
        "Custom LLM Fine-Tuning & Connectors",
      ],
      cta: "Contact Enterprise Sales",
      to: "/book-demo",
      highlight: false,
    },
  ];

  return (
    <div className="relative min-h-screen bg-[#09090b] text-zinc-50 selection:bg-zinc-800/80">
      <SEOHead
        title="Plans & Pricing Coming Soon | Vivexa AI"
        description="Explore Vivexa's plan categories for individuals, analytics teams, and global enterprises. Detailed pricing is coming soon."
        keywords={[
          "Vivexa Pricing",
          "Enterprise AI Analytics Plans",
          "Business Intelligence Tiers",
          "AI Data Science Platform",
          "Decision Intelligence Platform",
        ]}
      />
      <AppBackground centered={false}>
        <PublicNavbar />

        <main className="pt-28 pb-20 relative z-10 max-w-7xl mx-auto px-6 lg:px-8 space-y-14">
          {/* Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <p className="text-xs font-mono uppercase tracking-widest text-zinc-400">
              Plans &amp; Categories &middot; Pricing Coming Soon
            </p>
            <h1 className="text-4xl sm:text-5xl font-semibold tracking-[-0.03em] leading-[1.1] text-zinc-50 [text-wrap:balance]">
              Plans Built for Every Role &amp; Scale
            </h1>
            <p className="text-zinc-400 text-sm sm:text-base leading-relaxed">
              We are finalizing transparent plan pricing across every tier. Explore what is included in each category below or request early access today.
            </p>
          </div>

          {/* Plan Category Cards (Prices Hidden Under Coming Soon) */}
          <div className="grid lg:grid-cols-3 gap-6 items-stretch">
            {plans.map((p) => (
              <div
                key={p.name}
                className={`rounded-2xl p-8 flex flex-col justify-between relative transition-colors ${
                  p.highlight
                    ? "bg-[#111114] border border-zinc-600"
                    : "bg-[#111114] border border-zinc-800"
                }`}
              >
                <div className="space-y-6">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        {p.role}
                      </span>
                      {p.highlight && (
                        <span className="text-[11px] font-mono text-emerald-400">
                          Recommended
                        </span>
                      )}
                    </div>
                    <h3 className="text-2xl font-semibold tracking-tight text-zinc-50">
                      {p.name}
                    </h3>
                    <p className="text-xs text-zinc-400 leading-relaxed">{p.desc}</p>
                  </div>

                  {/* Coming Soon Price Slot */}
                  <div className="py-3 border-y border-zinc-800/80 space-y-1">
                    <div className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-zinc-100">
                      <Clock className="h-5 w-5 text-zinc-400 shrink-0" />
                      <span>{p.priceStatus}</span>
                    </div>
                    <p className="text-xs font-mono text-zinc-500">{p.priceNote}</p>
                  </div>

                  <div className="space-y-3">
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
                    to={p.to}
                    className={`w-full py-3 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-colors ${
                      p.highlight
                        ? "bg-zinc-100 text-zinc-950 hover:bg-white"
                        : "bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800"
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
