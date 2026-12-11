import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { AppBackground } from "@/components/layout/AppBackground";
import { Loader2, CheckCircle2, ShieldCheck, ArrowLeft, UserPlus, Building2 } from "lucide-react";
import { supabase, isSupabaseConfigured, isAuthNetworkError } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";
import { Logo } from "@/components/ui/Logo";
import { AUTH_CONFIG, isSocialLoginEnabled } from "@/config/authConfig";
import HCaptcha from '@hcaptcha/react-hcaptcha';

export default function Login() {
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingSso, setIsCheckingSso] = useState(false);
  const [ssoNotice, setSsoNotice] = useState("");
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [needsLocalAccount, setNeedsLocalAccount] = useState(false);
  const [supabaseReachable, setSupabaseReachable] = useState<boolean | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<HCaptcha>(null);
  const navigate = useNavigate();
  const { user, loginAsDemo, setLocalSession } = useAuthStore();

  useEffect(() => {
    if (user) {
      navigate('/workspace');
    }
  }, [user, navigate]);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/auth/status")
      .then((r) => r.json())
      .then((res) => {
        if (active && res?.data) {
          setSupabaseReachable(Boolean(res.data.supabaseReachable));
        }
      })
      .catch(() => {
        if (active) setSupabaseReachable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteId = params.get("invite_id");
    const emailParam = params.get("email");

    if (inviteId) {
      localStorage.setItem("pending_invite_id", inviteId);
    }
    if (emailParam) {
      setFormData(prev => ({ ...prev, email: decodeURIComponent(emailParam) }));
    }
  }, []);

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const signInWithLocalServer = async () => {
    const resp = await fetch("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: formData.email,
        password: formData.password,
      }),
    });
    const payload = await resp.json().catch(() => ({}));

    if (resp.ok && payload?.success && payload?.data?.user && payload?.data?.session) {
      setLocalSession(payload.data.user, payload.data.session);
      setIsLoading(false);
      setStatus("success");
      setTimeout(() => {
        navigate('/workspace');
      }, 600);
      return;
    }

    setIsLoading(false);
    setStatus("error");
    if (payload?.code === "ACCOUNT_NOT_FOUND") {
      setNeedsLocalAccount(true);
      setErrorMessage(
        "The external Supabase auth server is currently unreachable, and no local workspace account exists for this email yet."
      );
    } else {
      setErrorMessage(payload?.error || payload?.message || "Invalid email or password.");
    }
  };

  const handleCreateLocalAccountAndSignIn = async () => {
    setIsLoading(true);
    setStatus("idle");
    setErrorMessage("");
    setNeedsLocalAccount(false);
    try {
      const resp = await fetch("/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email,
          password: formData.password,
        }),
      });
      const payload = await resp.json().catch(() => ({}));
      if (resp.ok && payload?.success && payload?.data?.user && payload?.data?.session) {
        setLocalSession(payload.data.user, payload.data.session);
        setIsLoading(false);
        setStatus("success");
        setTimeout(() => {
          navigate('/workspace');
        }, 500);
        return;
      }
      setIsLoading(false);
      setStatus("error");
      setErrorMessage(payload?.error || "Could not create workspace account. Ensure password is at least 6 characters.");
    } catch {
      setIsLoading(false);
      setStatus("error");
      setErrorMessage("Could not reach the authentication server. Please try again.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatus("idle");
    setErrorMessage("");
    setNeedsLocalAccount(false);

    // If external Supabase Auth is unconfigured or already detected unreachable, authenticate via local server
    if (!isSupabaseConfigured || supabaseReachable === false) {
      try {
        await signInWithLocalServer();
      } catch {
        setIsLoading(false);
        setStatus("error");
        setErrorMessage("Unable to connect to authentication server. Please try again.");
      }
      return;
    }

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: formData.email,
        password: formData.password,
        options: {
          captchaToken: captchaToken || undefined,
        }
      });

      if (error) {
        if (isAuthNetworkError(error)) {
          setSupabaseReachable(false);
          await signInWithLocalServer();
          return;
        }

        setIsLoading(false);
        setStatus("error");
        captchaRef.current?.resetCaptcha();
        setCaptchaToken(null);

        const errMessage = error.message?.toLowerCase() || "";
        let finalMsg = error.message;

        if (errMessage.includes("captcha")) {
          finalMsg = "Captcha verification required or token expired. Please complete the security check below.";
        }

        setErrorMessage(finalMsg);
        return;
      }

      setIsLoading(false);
      setStatus("success");
      setTimeout(() => {
        navigate('/workspace');
      }, 800);
    } catch (err: any) {
      if (isAuthNetworkError(err)) {
        setSupabaseReachable(false);
        try {
          await signInWithLocalServer();
          return;
        } catch {
          // fall through to generic error
        }
      }
      setIsLoading(false);
      setStatus("error");
      captchaRef.current?.resetCaptcha();
      setCaptchaToken(null);
      setErrorMessage(err?.message || "Unable to complete sign in. Please try again.");
    }
  };

  const handleSocialLogin = async (provider: 'google' | 'github') => {
    setIsLoading(true);
    setStatus("idle");
    setErrorMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/workspace`,
        }
      });
      if (error) throw error;
    } catch (err: any) {
      setIsLoading(false);
      setStatus("error");
      setErrorMessage(err.message || `Failed to sign in with ${provider}`);
    }
  };

  const handleEnterpriseSso = async () => {
    const email = formData.email.trim();
    if (!email || !email.includes("@")) {
      setSsoNotice("Enter your work email above first so Vivexa can discover your organization's SAML 2.0 or OIDC provider.");
      return;
    }
    setIsCheckingSso(true);
    setSsoNotice("");
    try {
      const resp = await fetch(`/api/v1/sso/discover?email=${encodeURIComponent(email)}`);
      const json = await resp.json().catch(() => ({}));
      if (resp.ok && json?.success && json.data?.enabled && json.data?.loginUrl) {
        window.location.assign(json.data.loginUrl);
        return;
      }
      setSsoNotice(
        `No Enterprise SSO (SAML 2.0 / OIDC) configuration is currently enabled for "${email.split("@")[1]}". Workspace admins can configure SSO in Settings → Security.`
      );
    } catch {
      setSsoNotice("Unable to query SSO discovery endpoint right now. Please sign in with email and password.");
    } finally {
      setIsCheckingSso(false);
    }
  };

  return (
    <AppBackground>
      <div className="w-full max-w-[400px] mx-auto">
        <div className="mb-8 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center hover:opacity-90 transition-opacity">
            <Logo size="md" />
          </Link>
          <Link
            to="/"
            id="login-back-to-home-btn"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to home</span>
          </Link>
        </div>

        <div className="mb-6 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
            Sign in to Vivexa
          </h1>
          <p className="text-sm text-zinc-400">
            Enter your credentials to access your analytics workspace.
          </p>
        </div>

        <div className="bg-[#111114] border border-zinc-800 rounded-xl p-6 sm:p-7">
          {status === "error" && errorMessage && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-950/35 border border-red-900/60 text-red-300 text-xs space-y-3">
              <p className="leading-relaxed">{errorMessage}</p>
              {needsLocalAccount && formData.email && formData.password && (
                <div className="pt-2.5 border-t border-red-900/50 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-zinc-300">Create a local workspace account now?</span>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleCreateLocalAccountAndSignIn}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-100 hover:bg-white text-zinc-950 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Register &amp; Sign in
                  </button>
                </div>
              )}
              <div className="pt-2.5 border-t border-red-900/50 flex flex-wrap items-center justify-between gap-2">
                <span className="text-zinc-400">Testing or locked out?</span>
                <button
                  type="button"
                  onClick={() => loginAsDemo()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 border border-zinc-700 rounded-md text-xs font-medium transition-colors cursor-pointer"
                >
                  Continue as Demo Admin
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-medium text-zinc-300">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@company.com"
                value={formData.email}
                onChange={handleChange}
                className="flex h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="block text-xs font-medium text-zinc-300">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={formData.password}
                onChange={handleChange}
                className="flex h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="remember"
                className="h-4 w-4 rounded border-zinc-700 bg-[#09090b] text-blue-500 focus:ring-blue-500/40"
              />
              <label htmlFor="remember" className="text-xs text-zinc-400 select-none">
                Keep me signed in for 30 days
              </label>
            </div>

            {supabaseReachable !== false && (
              <div className="flex flex-col items-center justify-center py-2 space-y-2">
                <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Security verification</span>
                </div>
                <HCaptcha
                  ref={captchaRef}
                  sitekey={import.meta.env.VITE_HCAPTCHA_SITE_KEY || "10000000-ffff-ffff-ffff-000000000001"}
                  onVerify={(token) => setCaptchaToken(token)}
                  onExpire={() => setCaptchaToken(null)}
                  onError={() => {
                    setCaptchaToken(null);
                    setErrorMessage("Captcha verification failed. Please try again.");
                  }}
                  theme="dark"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || (supabaseReachable !== false && !captchaToken)}
              className="w-full relative flex h-10 items-center justify-center rounded-lg bg-zinc-100 hover:bg-white px-4 py-2 text-sm font-medium text-zinc-950 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              <AnimatePresence mode="wait">
                {isLoading ? (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center justify-center"
                  >
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </motion.div>
                ) : status === "success" ? (
                  <motion.div
                    key="success"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center justify-center gap-1.5 text-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Signed in</span>
                  </motion.div>
                ) : (
                  <motion.span
                    key="text"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    Sign in
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-zinc-800/80 space-y-2.5">
            <button
              type="button"
              disabled={isCheckingSso}
              onClick={handleEnterpriseSso}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#09090b] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:border-zinc-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCheckingSso ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Building2 className="h-3.5 w-3.5 text-zinc-400" />
              )}
              <span>Continue with Enterprise SSO (SAML 2.0 / OIDC)</span>
            </button>
            {ssoNotice && (
              <p className="text-[11px] leading-relaxed text-zinc-400 bg-[#09090b] border border-zinc-800 rounded-lg p-2.5">
                {ssoNotice}
              </p>
            )}
          </div>

          {isSocialLoginEnabled() && (
            <>
              <div className="mt-5 relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-zinc-800" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-[#111114] px-2 text-zinc-500">Or continue with</span>
                </div>
              </div>

              <div
                className={`mt-5 grid ${
                  AUTH_CONFIG.googleEnabled && AUTH_CONFIG.githubEnabled ? "grid-cols-2" : "grid-cols-1"
                } gap-2.5`}
              >
                {AUTH_CONFIG.googleEnabled && (
                  <button
                    type="button"
                    onClick={() => handleSocialLogin("google")}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#09090b] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:border-zinc-700 transition-colors cursor-pointer"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                      <path d="M12.0003 4.75C13.7703 4.75 15.3553 5.36002 16.6053 6.54998L20.0303 3.125C17.9502 1.19 15.2353 0 12.0003 0C7.31028 0 3.25527 2.69 1.28027 6.60998L5.27028 9.70498C6.21525 6.86002 8.87028 4.75 12.0003 4.75Z" fill="#EA4335" />
                      <path d="M23.49 12.275C23.49 11.49 23.415 10.73 23.3 10H12V14.51H18.47C18.18 15.99 17.34 17.25 16.08 18.1L19.945 21.1C22.2 19.01 23.49 15.92 23.49 12.275Z" fill="#4285F4" />
                      <path d="M5.26498 14.2949C5.02498 13.5699 4.88501 12.7999 4.88501 11.9999C4.88501 11.1999 5.01998 10.4299 5.26498 9.7049L1.275 6.60986C0.46 8.22986 0 10.0599 0 11.9999C0 13.9399 0.46 15.7699 1.28 17.3899L5.26498 14.2949Z" fill="#FBBC05" />
                      <path d="M12.0004 24.0001C15.2404 24.0001 17.9654 22.935 19.9454 21.095L16.0804 18.095C15.0054 18.82 13.6204 19.245 12.0004 19.245C8.8704 19.245 6.21537 17.135 5.26538 14.29L1.27539 17.385C3.25539 21.31 7.3104 24.0001 12.0004 24.0001Z" fill="#34A853" />
                    </svg>
                    Google
                  </button>
                )}
                {AUTH_CONFIG.githubEnabled && (
                  <button
                    type="button"
                    onClick={() => handleSocialLogin("github")}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#09090b] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:border-zinc-700 transition-colors cursor-pointer"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.579.688.481C19.137 20.164 22 16.418 22 12c0-5.523-4.477-10-10-10z" />
                    </svg>
                    GitHub
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-zinc-500">
          Don&apos;t have an account?{" "}
          <Link to="/register" className="font-medium text-zinc-200 hover:text-zinc-50 transition-colors">
            Create a workspace
          </Link>
        </p>
      </div>
    </AppBackground>
  );
}
