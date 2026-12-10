import { useState } from "react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { AppBackground } from "@/components/layout/AppBackground";
import { SEOHead } from "@/components/seo/SEOHead";
import { Calendar, Clock, CheckCircle2, Building2, User, Mail, ShieldCheck, ArrowRight, Sparkles } from "lucide-react";
import { toast } from "sonner";

export default function BookDemoPage() {
  const [submitted, setSubmitted] = useState(false);
  const [formData, setFormData] = useState({
    fullName: "",
    workEmail: "",
    companyName: "",
    jobTitle: "CTO / CIO / Head of Data",
    companySize: "100-500",
    preferredDate: "2026-08-15",
    preferredTime: "10:00 AM EST",
    deploymentNeed: "VPC Cloud"
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.fullName || !formData.workEmail) {
      toast.error("Please fill in your name and work email.");
      return;
    }
    
    const toastId = toast.loading("Processing your demo request...");
    try {
      const res = await fetch("/api/v1/book-demo", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      });
      const data = await res.json();
      if (data.success) {
        setSubmitted(true);
        toast.success("Executive Demo Scheduled! Our founders will reach out shortly.", { id: toastId });
      } else {
        toast.error(data.error || data.meta?.error || "Failed to schedule demo.", { id: toastId });
      }
    } catch (err: any) {
      console.error("Failed to book demo:", err);
      toast.error("An unexpected network error occurred while booking.", { id: toastId });
    }
  };

  return (
    <div className="relative min-h-screen bg-[#09090b] text-zinc-50 selection:bg-zinc-800/80">
      <SEOHead
        title="Book an Executive 1-on-1 Demo | Vivexa AI"
        description="Schedule a technical walkthrough with Vivexa's founders. Explore how our autonomous decision intelligence platform fits into your enterprise data architecture."
        keywords={[
          "Book Vivexa Demo",
          "Enterprise AI Analytics Demo",
          "Decision Intelligence Walkthrough",
          "Talk to AI Researchers"
        ]}
      />
      <AppBackground centered={false}>
        <PublicNavbar />

        <main className="pt-28 pb-20 relative z-10 max-w-7xl mx-auto px-6 lg:px-8 space-y-12">
          {/* Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-bold">
              <Calendar className="h-4 w-4" /> Executive Walkthrough
            </div>
            <h1 className="text-4xl sm:text-6xl font-black tracking-tight">
              Book a <span className="text-zinc-50">1-on-1 Demo</span>
            </h1>
            <p className="text-zinc-400 text-sm sm:text-base leading-relaxed">
              Schedule a personalized technical walkthrough with Paras (CEO) or Karunya Sharma (CTO).
            </p>
          </div>

          <div className="grid lg:grid-cols-2 gap-8 items-start max-w-5xl mx-auto">
            {/* Form */}
            <div className="enterprise-card rounded-3xl p-8 shadow-2xl space-y-6">
              {submitted ? (
                <div className="text-center py-12 space-y-4">
                  <div className="h-16 w-16 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h3 className="text-2xl font-bold text-zinc-50">Demo Scheduled!</h3>
                  <p className="text-xs text-zinc-300 max-w-md mx-auto">
                    Thank you, {formData.fullName}. A calendar invitation has been dispatched to <span className="text-zinc-200 font-bold">{formData.workEmail}</span> for {formData.preferredDate} at {formData.preferredTime}.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-zinc-300 mb-1 block">Full Name</label>
                      <input
                        type="text"
                        required
                        placeholder="Paras Bishnoi"
                        value={formData.fullName}
                        onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs text-zinc-50 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-zinc-300 mb-1 block">Work Email</label>
                      <input
                        type="email"
                        required
                        placeholder="paras@company.com"
                        value={formData.workEmail}
                        onChange={(e) => setFormData({ ...formData, workEmail: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs text-zinc-50 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-zinc-300 mb-1 block">Company Name</label>
                      <input
                        type="text"
                        placeholder="Acme Enterprises"
                        value={formData.companyName}
                        onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs text-zinc-50 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-zinc-300 mb-1 block">Your Role</label>
                      <select
                        value={formData.jobTitle}
                        onChange={(e) => setFormData({ ...formData, jobTitle: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs text-zinc-50 focus:outline-none focus:border-zinc-700"
                      >
                        <option value="CTO / CIO / Head of Data">CTO / CIO / Head of Data</option>
                        <option value="Senior Data Scientist">Senior Data Scientist</option>
                        <option value="VP of Product / Analytics">VP of Product / Analytics</option>
                        <option value="Executive / Founder">Executive / Founder</option>
                        <option value="Engineering Manager">Engineering Manager</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-zinc-300 mb-1 block">Preferred Date</label>
                      <input
                        type="date"
                        value={formData.preferredDate}
                        onChange={(e) => setFormData({ ...formData, preferredDate: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs text-zinc-50 focus:outline-none focus:border-zinc-700"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-zinc-300 mb-1 block">Preferred Time</label>
                      <input
                        type="text"
                        value={formData.preferredTime}
                        onChange={(e) => setFormData({ ...formData, preferredTime: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs text-zinc-50 focus:outline-none focus:border-zinc-700"
                      />
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      className="w-full py-3 bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold text-xs rounded-xl shadow-lg transition-colors flex items-center justify-center gap-2"
                    >
                      Confirm Walkthrough <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Sidebar info */}
            <div className="space-y-6">
              <div className="enterprise-card rounded-3xl p-6 space-y-4">
                <div className="text-sm font-bold text-zinc-50">What We Cover in the Demo:</div>
                <div className="space-y-3 text-xs text-zinc-300">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-zinc-200 shrink-0 mt-0.5" />
                    <span>Live multi-table schema inference on your specific industry schemas</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-zinc-200 shrink-0 mt-0.5" />
                    <span>Air-gapped VPC and zero data retention deployment options</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-zinc-200 shrink-0 mt-0.5" />
                    <span>Custom model fine-tuning and proprietary connector integrations</span>
                  </div>
                </div>
              </div>

              <div className="p-6 bg-zinc-800/80 border border-zinc-700 rounded-3xl space-y-2">
                <div className="text-xs font-bold text-zinc-200">Direct Founder Access</div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  You will meet directly with IIT Jodhpur founding researchers to discuss technical architecture, custom SQL/Python plugins, and enterprise security SLAs.
                </p>
              </div>
            </div>
          </div>
        </main>

        <PublicFooter />
      </AppBackground>
    </div>
  );
}
