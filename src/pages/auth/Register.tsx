import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { AppBackground } from "@/components/layout/AppBackground";
import { Loader2, CheckCircle2, ShieldCheck, Sparkles, Building2, UserCheck, ArrowLeft, Home } from "lucide-react";
import { supabase, isSupabaseConfigured, isAuthNetworkError } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";
import { Logo } from "@/components/ui/Logo";
import { AUTH_CONFIG, isSocialLoginEnabled } from "@/config/authConfig";
import { validateInvitationToken, acceptWorkspaceInvitation } from "@/lib/invitations";
import { clientLogger } from "@/lib/clientLogger";
import HCaptcha from '@hcaptcha/react-hcaptcha';

export default function Register() {
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [supabaseReachable, setSupabaseReachable] = useState<boolean | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{
    id: string;
    workspace_name: string;
    role: string;
    department?: string;
    organization_id?: string;
    workspace_id?: string;
  } | null>(null);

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
      // Validate invite token asynchronously
      validateInvitationToken(inviteId).then((validData) => {
        if (validData && validData.is_valid) {
          setInviteInfo({
            id: validData.id,
            workspace_name: validData.workspace_name,
            role: validData.role,
            department: validData.department,
            organization_id: validData.organization_id || validData.workspace_id,
            workspace_id: validData.workspace_id
          });
          setFormData((prev) => ({
            ...prev,
            email: validData.email || prev.email,
            company: validData.workspace_name || prev.company
          }));
        }
      });
    }
    if (emailParam) {
      setFormData(prev => ({ ...prev, email: decodeURIComponent(emailParam) }));
    }
  }, []);

  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    company: "",
    email: "",
    password: "",
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const registerWithLocalServer = async () => {
    const resp = await fetch("/api/v1/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: formData.email,
        password: formData.password,
        firstName: formData.firstName,
        lastName: formData.lastName,
        company: inviteInfo?.workspace_name || formData.company,
      }),
    });
    const payload = await resp.json().catch(() => ({}));

    if (resp.ok && payload?.success && payload?.data?.user && payload?.data?.session) {
      setLocalSession(payload.data.user, payload.data.session);
      setIsLoading(false);
      setStatus("success");
      setTimeout(() => {
        navigate("/workspace");
      }, 600);
      return;
    }

    setIsLoading(false);
    setStatus("error");
    setErrorMessage(payload?.error || "Could not create account. Please check your details and try again.");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatus("idle");
    setErrorMessage("");

    if (!isSupabaseConfigured || supabaseReachable === false) {
      try {
        await registerWithLocalServer();
      } catch {
        setIsLoading(false);
        setStatus("error");
        setErrorMessage("Could not reach the authentication server. Please try again.");
      }
      return;
    }

    // Build user_metadata payload ensuring organization_id association
    const metadataPayload: Record<string, any> = {
      first_name: formData.firstName,
      last_name: formData.lastName,
      company: inviteInfo?.workspace_name || formData.company || `${formData.firstName}'s Workspace`,
    };

    if (inviteInfo) {
      metadataPayload.organization_id = inviteInfo.organization_id || inviteInfo.workspace_id;
      metadataPayload.workspace_id = inviteInfo.workspace_id;
      metadataPayload.role = inviteInfo.role;
      metadataPayload.department = inviteInfo.department;
      metadataPayload.invitation_id = inviteInfo.id;
    }

    let data: any = null;
    let error: any = null;
    try {
      const result = await supabase.auth.signUp({
        email: formData.email,
        password: formData.password,
        options: {
          captchaToken: captchaToken || undefined,
          emailRedirectTo: `${window.location.origin}/workspace`,
          data: metadataPayload
        }
      });
      data = result.data;
      error = result.error;
    } catch (err: any) {
      if (isAuthNetworkError(err)) {
        setSupabaseReachable(false);
        await registerWithLocalServer();
        return;
      }
      error = err;
    }

    if (error) {
      if (isAuthNetworkError(error)) {
        setSupabaseReachable(false);
        await registerWithLocalServer();
        return;
      }

      setIsLoading(false);
      setStatus("error");
      captchaRef.current?.resetCaptcha();
      setCaptchaToken(null);
      
      const errMessage = error.message?.toLowerCase() || "";
      let finalErrorMessage = error.message || "An unexpected error occurred during signup.";

      // 1. Connection / Network Errors
      if (errMessage.includes("fetch") || errMessage.includes("network") || errMessage.includes("failed to fetch")) {
        finalErrorMessage = "Network connection failed. Please check your internet connection and try again.";
      }
      // 2. Rate Limit Issues
      else if (errMessage.includes("rate limit") || error.status === 429) {
        finalErrorMessage = "Too many sign-up attempts. Please wait a few moments before trying again.";
      }
      // 3. User Already Exists
      else if (errMessage.includes("already registered") || errMessage.includes("user already exists")) {
        clientLogger.info("auth.register_existing_account_signin");
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
          email: formData.email,
          password: formData.password,
        });

        if (!signInError && signInData.session) {
          if (inviteInfo?.id) {
            try {
              await acceptWorkspaceInvitation(inviteInfo.id);
            } catch (_) {}
          }
          setStatus("success");
          setTimeout(() => {
            navigate("/workspace");
          }, 1000);
          return;
        } else {
          finalErrorMessage = "An account with this email already exists. Please navigate to the login page and sign in.";
        }
      }
      // 4. Invalid Password / Authentication formatting
      else if (errMessage.includes("password")) {
        finalErrorMessage = "Invalid password format. Please ensure your password meets the security requirements.";
      }
      // 5. SMTP / Email Delivery
      else if (errMessage.includes("smtp") || errMessage.includes("email")) {
        clientLogger.error("auth.register_email_delivery_failed", { error: error.message });
        finalErrorMessage = `Email Delivery Failed: ${error.message}. Please verify your Supabase SMTP settings.`;
      }

      setErrorMessage(finalErrorMessage);
      return;
    }

    // Auto-accept invitation if user registered with valid invite
    if (inviteInfo?.id) {
      try {
        await acceptWorkspaceInvitation(inviteInfo.id);
      } catch (acceptErr) {
        clientLogger.warn("auth.register_invite_accept_notice", { error: acceptErr instanceof Error ? acceptErr.message : String(acceptErr) });
      }
    }

    setIsLoading(false);

    if (!error) {
      // User is logged in, trigger welcome email and redirect to workspace
      fetch("/api/v1/auth/welcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formData.email, firstName: formData.firstName })
      }).catch(err => clientLogger.error("auth.register_welcome_email_failed", { error: err instanceof Error ? err.message : String(err) }));
      
      setStatus("success");
      setTimeout(() => {
        navigate("/workspace");
      }, 1000);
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

  return (
    <AppBackground>
      <div className="w-full max-w-[440px] mx-auto">
        <div className="mb-8 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center hover:opacity-90 transition-opacity">
            <Logo size="md" />
          </Link>
          <Link
            to="/"
            id="register-back-to-home-btn"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to home</span>
          </Link>
        </div>

        <div className="mb-6 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
            Create your workspace
          </h1>
          <p className="text-sm text-zinc-400">
            Start profiling and verifying datasets in minutes.
          </p>
        </div>

        <div className="bg-[#111114] border border-zinc-800 rounded-xl p-6 sm:p-7">
          {inviteInfo && (
            <div className="mb-5 p-3.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs flex items-start gap-2.5">
              <UserCheck className="h-4 w-4 text-zinc-300 shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-zinc-50">Team invitation</div>
                <p className="text-zinc-400 leading-relaxed mt-0.5">
                  Joining <span className="text-zinc-100 font-medium">{inviteInfo.workspace_name}</span> as{" "}
                  <span className="text-zinc-100 font-medium">{inviteInfo.role}</span>.
                </p>
              </div>
            </div>
          )}

          {status === "error" && errorMessage && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-950/35 border border-red-900/60 text-red-300 text-xs space-y-3">
              <p className="leading-relaxed">{errorMessage}</p>
              <div className="pt-2.5 border-t border-red-900/50 flex flex-wrap items-center justify-between gap-2">
                <span className="text-zinc-400">Testing or experiencing auth issues?</span>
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
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="first-name" className="block text-xs font-medium text-zinc-300">
                  First name
                </label>
                <input
                  id="first-name"
                  name="firstName"
                  type="text"
                  required
                  value={formData.firstName}
                  onChange={handleChange}
                  className="flex h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-zinc-500 transition-colors"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="last-name" className="block text-xs font-medium text-zinc-300">
                  Last name
                </label>
                <input
                  id="last-name"
                  name="lastName"
                  type="text"
                  required
                  value={formData.lastName}
                  onChange={handleChange}
                  className="flex h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-zinc-500 transition-colors"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="company" className="block text-xs font-medium text-zinc-300">
                Organization or team
              </label>
              <input
                id="company"
                name="company"
                type="text"
                placeholder="Acme Analytics"
                value={formData.company}
                onChange={handleChange}
                className="flex h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-medium text-zinc-300">
                Work email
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
              <label htmlFor="password" className="block text-xs font-medium text-zinc-300">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                value={formData.password}
                onChange={handleChange}
                className="flex h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>

            <div className="flex items-start gap-2.5 pt-1">
              <input
                id="accept-discipline-reg"
                type="checkbox"
                required
                className="mt-0.5 rounded border-zinc-700 bg-[#09090b] text-blue-500 focus:ring-blue-500/40 h-4 w-4 cursor-pointer"
              />
              <label htmlFor="accept-discipline-reg" className="text-xs text-zinc-400 leading-relaxed cursor-pointer select-none">
                I agree to Vivexa&apos;s{" "}
                <Link to="/terms" className="text-zinc-200 hover:underline">
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link to="/privacy" className="text-zinc-200 hover:underline">
                  Privacy Policy
                </Link>
                .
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
                    <span>Workspace created</span>
                  </motion.div>
                ) : (
                  <motion.span
                    key="text"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    Create account
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </form>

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
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-zinc-200 hover:text-zinc-50 transition-colors">
            Sign in
          </Link>
        </p>
      </div>
    </AppBackground>
  );
}
