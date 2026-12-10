import { useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { AppBackground } from "@/components/layout/AppBackground";
import { Loader2, CheckCircle2, ArrowLeft, ExternalLink, Copy, Check, Home } from "lucide-react";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [resetUrl, setResetUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !email.includes('@')) {
      setStatus("error");
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setIsLoading(true);
    setStatus("idle");
    setErrorMessage("");
    setResetUrl(null);

    try {
      const response = await fetch("/api/v1/auth/forgot-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          redirectTo: `${window.location.origin}/reset-password`,
        }),
      });

      const resJson = await response.json();
      setIsLoading(false);

      if (response.ok && resJson.success) {
        setStatus("success");
        if (resJson.data?.reset_url || resJson.reset_url) {
          setResetUrl(resJson.data?.reset_url || resJson.reset_url);
        }
      } else {
        setStatus("error");
        setErrorMessage(resJson.error || resJson.meta?.error || "Failed to send password reset email. Please try again.");
      }
    } catch (err: any) {
      setIsLoading(false);
      setStatus("error");
      setErrorMessage(err.message || "An unexpected error occurred. Please try again.");
    }
  };

  const copyResetUrl = () => {
    if (resetUrl) {
      navigator.clipboard.writeText(resetUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <AppBackground>
      {/* Top Navigation Back to Home */}
      <div className="w-full max-w-md mx-auto mb-6 flex items-center justify-between">
        <Link
          to="/"
          id="forgot-password-back-to-home-btn"
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-zinc-800/80 bg-[#111114] hover:bg-slate-850 hover:border-zinc-700 text-xs font-semibold text-zinc-300 hover:text-zinc-50 transition-all shadow-sm group backdrop-blur-md"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-zinc-400 group-hover:text-zinc-200 transition-transform group-hover:-translate-x-1" />
          <span>Back to Home</span>
        </Link>
        <span className="text-[11px] font-mono text-zinc-500">Vivexa Security</span>
      </div>

      <div className="flex flex-col items-center mb-8">
        <Link to="/" className="flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-800/80 text-zinc-200 font-bold text-2xl shadow-inner border border-zinc-700 mb-6 hover:scale-105 transition-transform" title="Return to Vivexa Home">
          V
        </Link>
        <h2 className="text-3xl font-bold tracking-tight text-zinc-50 mb-2">
          Reset password
        </h2>
        <p className="text-sm text-zinc-400">
          Enter your registered email address to receive password recovery instructions.
        </p>
      </div>

      <div className="backdrop-blur-xl bg-[#111114] border border-zinc-800/60 rounded-2xl shadow-2xl p-8 relative overflow-hidden max-w-md w-full mx-auto">
        <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-indigo-500/50 to-transparent" />
        
        {status === "error" && errorMessage && (
          <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm leading-relaxed">
            {errorMessage}
          </div>
        )}

        {status === "success" ? (
          <div className="flex flex-col items-center py-4">
            <div className="h-14 w-14 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mb-4 text-emerald-400">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-semibold text-zinc-50 mb-2">Check your email</h3>
            <p className="text-sm text-zinc-400 text-center mb-6 leading-relaxed">
              We've dispatched password recovery instructions to <span className="text-zinc-200 font-medium">{email}</span>. Please check your inbox or spam folder.
            </p>

            {resetUrl && (
              <div className="w-full mb-6 p-4 rounded-xl bg-zinc-800/80 border border-zinc-700 text-left">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                    Testing Mode / Instant Access
                  </span>
                  <button
                    onClick={copyResetUrl}
                    type="button"
                    className="text-xs text-zinc-400 hover:text-zinc-50 flex items-center gap-1 transition-colors"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copied" : "Copy Link"}
                  </button>
                </div>
                <p className="text-xs text-zinc-400 mb-3">
                  Click below to open the reset password screen directly:
                </p>
                <a
                  href={resetUrl}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-200 px-3 py-2 text-xs font-medium transition-all shadow-sm"
                >
                  Proceed to Reset Password <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            <Link
              to="/login"
              className="w-full flex h-10 items-center justify-center rounded-lg bg-zinc-800 border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-700 hover:text-zinc-50 transition-all"
            >
              Return to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium text-zinc-300">
                Email address
              </label>
              <input
                id="email"
                type="email"
                required
                placeholder="info.vivexa@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-zinc-700 bg-[#09090b]/50 px-3 py-2 text-sm text-slate-50 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-500/20 focus:border-zinc-700 transition-all"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading || !email}
              className="w-full relative flex h-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-950 px-4 py-2 text-sm font-medium shadow-sm hover:bg-zinc-200 focus:outline-none focus:ring-2 focus:ring-zinc-500/20 focus:ring-offset-2 focus:ring-offset-slate-900 transition-all disabled:opacity-70 disabled:cursor-not-allowed overflow-hidden"
            >
              <AnimatePresence mode="wait">
                {isLoading ? (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="absolute flex items-center justify-center"
                  >
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </motion.div>
                ) : (
                  <motion.span
                    key="text"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                  >
                    Send recovery email
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </form>
        )}
      </div>
      
      <div className="mt-8 flex flex-col items-center gap-3">
        <Link to="/login" className="inline-flex items-center text-sm font-medium text-zinc-400 hover:text-zinc-50 transition-colors">
          <ArrowLeft className="h-4 w-4 mr-2" /> Back to sign in
        </Link>
        <Link
          to="/"
          id="forgot-bottom-home-link"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          <Home className="h-3.5 w-3.5" />
          <span>Return to main homepage</span>
        </Link>
      </div>
    </AppBackground>
  );
}
