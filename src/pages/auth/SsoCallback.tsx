import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { Logo } from "@/components/ui/Logo";
import { AppBackground } from "@/components/layout/AppBackground";

export default function SsoCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setLocalSession } = useAuthStore();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let active = true;

    async function completeSsoLogin() {
      const errorParam = searchParams.get("error");
      const errorDesc = searchParams.get("error_description");
      if (errorParam) {
        if (!active) return;
        setStatus("error");
        setErrorMsg(errorDesc || errorParam);
        return;
      }

      const ssoCode = searchParams.get("sso_code");
      const oidcCode = searchParams.get("code");
      const oidcState = searchParams.get("state");

      try {
        let resp: Response;
        if (ssoCode) {
          resp = await fetch("/api/v1/sso/exchange", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ssoCode }),
          });
        } else if (oidcCode && oidcState) {
          resp = await fetch("/api/v1/sso/oidc/callback", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: oidcCode, state: oidcState }),
          });
        } else {
          if (!active) return;
          setStatus("error");
          setErrorMsg("Missing SSO callback authorization code or state parameters.");
          return;
        }

        const payload = await resp.json().catch(() => ({}));
        if (!resp.ok || !payload?.success || !payload?.data?.user || !payload?.data?.session) {
          if (!active) return;
          setStatus("error");
          setErrorMsg(payload?.error || "Enterprise SSO verification failed.");
          return;
        }

        if (!active) return;
        setLocalSession(payload.data.user, payload.data.session);
        setStatus("success");
        setTimeout(() => {
          navigate("/workspace", { replace: true });
        }, 400);
      } catch (err: any) {
        if (!active) return;
        setStatus("error");
        setErrorMsg(err?.message || "Network error completing Enterprise SSO login.");
      }
    }

    completeSsoLogin();
    return () => {
      active = false;
    };
  }, [searchParams, navigate, setLocalSession]);

  return (
    <AppBackground centered>
      <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#111114] p-8 text-center space-y-5">
        <div className="flex justify-center">
          <Logo size="md" />
        </div>

        {status === "loading" && (
          <div className="space-y-3 py-4">
            <Loader2 className="h-7 w-7 animate-spin text-zinc-300 mx-auto" />
            <h1 className="text-lg font-semibold text-zinc-50">Verifying Enterprise SSO</h1>
            <p className="text-sm text-zinc-400">
              Validating cryptographic identity assertion and establishing your workspace session.
            </p>
          </div>
        )}

        {status === "success" && (
          <div className="space-y-3 py-4">
            <ShieldCheck className="h-8 w-8 text-emerald-400 mx-auto" />
            <h1 className="text-lg font-semibold text-zinc-50">SSO Verified</h1>
            <p className="text-sm text-zinc-400">Redirecting to your Vivexa workspace...</p>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-4 py-2">
            <ShieldAlert className="h-8 w-8 text-rose-400 mx-auto" />
            <h1 className="text-lg font-semibold text-zinc-50">SSO Authentication Failed</h1>
            <p className="text-sm text-rose-300 bg-rose-950/30 border border-rose-900/50 rounded-lg p-3">
              {errorMsg}
            </p>
            <Link
              to="/login"
              className="inline-flex items-center justify-center rounded-lg bg-zinc-100 hover:bg-white px-4 py-2 text-sm font-medium text-zinc-950 transition-colors"
            >
              Return to Sign In
            </Link>
          </div>
        )}
      </div>
    </AppBackground>
  );
}
