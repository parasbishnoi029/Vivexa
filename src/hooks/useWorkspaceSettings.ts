import React, { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { supabase } from "@/lib/supabase";
import { createNotification } from "@/lib/notifications";
import { getAiUsageCount } from "@/lib/telemetry";
import { useTheme } from "@/providers/ThemeProvider";
import { safeFetchJson } from "@/lib/utils";
import { clientLogger } from "@/lib/clientLogger";

export const SETTINGS_TAB_ALIASES: Record<string, string> = {
  overview: "overview",
  profile: "profile",
  language: "profile",
  workspace: "workspace",
  organization: "workspace",
  security: "security",
  enterprise: "security",
  sessions: "security",
  devices: "security",
  ai_prefs: "ai_prefs",
  apikeys: "apikeys",
  accounts: "apikeys",
  usage: "usage",
  storage: "usage",
  subscription: "billing",
  billing: "billing",
  notifications: "privacy_support",
  privacy: "privacy_support",
  backup: "privacy_support",
  support: "privacy_support",
};

export function useWorkspaceSettings() {
  const { user, session, signOut } = useAuthStore();
  const navigate = useNavigate();
  const themeCtx = useTheme();
  const token = session?.access_token;
  const initials = user?.email?.substring(0, 2).toUpperCase() || "U";

  const [activeTab, setActiveTab] = useState("overview");
  const [tabSearchQuery, setTabSearchQuery] = useState("");
  const [aiUsageCount, setAiUsageCount] = useState<number>(() => getAiUsageCount());
  const [diagTelemetry, setDiagTelemetry] = useState(true);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [isSubmittingUpgrade, setIsSubmittingUpgrade] = useState(false);

  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [stripeSubscription, setStripeSubscription] = useState<any>(null);
  const [checkoutSeats, setCheckoutSeats] = useState<number>(5);
  const [isOpeningStripe, setIsOpeningStripe] = useState(false);

  const [ssoDomain, setSsoDomain] = useState("");
  const [ssoType, setSsoType] = useState<"oidc" | "saml">("oidc");
  const [ssoIssuerUrl, setSsoIssuerUrl] = useState("");
  const [ssoSsoUrl, setSsoSsoUrl] = useState("");
  const [ssoEntityId, setSsoEntityId] = useState("");
  const [ssoCertificatePem, setSsoCertificatePem] = useState("");
  const [ssoHasCertificate, setSsoHasCertificate] = useState(false);
  const [ssoClientId, setSsoClientId] = useState("");
  const [ssoClientSecret, setSsoClientSecret] = useState("");
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [ssoGroupRoleMapText, setSsoGroupRoleMapText] = useState("");
  const [ssoEndpoints, setSsoEndpoints] = useState<{
    spMetadataUrl?: string;
    samlAcsUrl?: string;
    oidcRedirectUri?: string;
  }>({});
  const [isSavingSso, setIsSavingSso] = useState(false);

  const [verifyCertId, setVerifyCertId] = useState("");
  const [verifyCertResult, setVerifyCertResult] = useState<any>(null);
  const [isVerifyingCert, setIsVerifyingCert] = useState(false);

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [department, setDepartment] = useState("");
  const [role, setRole] = useState("");
  const [designation, setDesignation] = useState("");
  const [bio, setBio] = useState("");
  const [location, setLocation] = useState("");
  const [website, setWebsite] = useState("");
  const [portfolio, setPortfolio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [ticketCategory, setTicketCategory] = useState("Technical Issue / Bug");
  const [ticketMessage, setTicketMessage] = useState("");
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const [workspaceName, setWorkspaceName] = useState("Vivexa Enterprise Workspace");
  const [workspaceRegion, setWorkspaceRegion] = useState("us-central1 (Iowa)");

  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [currPassword, setCurrPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [aiModel, setAiModel] = useState("openai/gpt-oss-120b");
  const [creativity, setCreativity] = useState("0.2");
  const [autoSql, setAutoSql] = useState(true);

  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [storageBytes, setStorageBytes] = useState(0);
  const [datasetCount, setDatasetCount] = useState(0);
  const [isRecalculatingStorage, setIsRecalculatingStorage] = useState(false);

  const [displayLanguage, setDisplayLanguage] = useState("en");
  const [displayTimezone, setDisplayTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });

  const [userPlan, setUserPlan] = useState("Free");
  const [invoices, setInvoices] = useState<any[]>([]);
  const [upgradeRequests, setUpgradeRequests] = useState<any[]>([]);

  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    const syncUsage = () => setAiUsageCount(getAiUsageCount());
    window.addEventListener("storage", syncUsage);
    window.addEventListener("vivexa_usage_updated", syncUsage);
    return () => {
      window.removeEventListener("storage", syncUsage);
      window.removeEventListener("vivexa_usage_updated", syncUsage);
    };
  }, []);

  useEffect(() => {
    const rawTab = searchParams.get("tab");
    if (rawTab) {
      const mapped = SETTINGS_TAB_ALIASES[rawTab];
      if (mapped) setActiveTab(mapped);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (user) {
      loadProfileData();
      loadSettingsData();
      loadApiKeys();
      loadBillingData();
      loadStripeAndSsoConfig();
      loadAuditLogs();
      loadStorageStats();
    }
  }, [user, token]);

  const currentBrowserLabel = useMemo(() => {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    let browser = "Web Browser";
    if (ua.includes("Edg/")) browser = "Microsoft Edge";
    else if (ua.includes("Chrome/")) browser = "Google Chrome";
    else if (ua.includes("Firefox/")) browser = "Mozilla Firefox";
    else if (ua.includes("Safari/")) browser = "Safari";

    let osName = "Unknown OS";
    if (ua.includes("Mac OS X")) osName = "macOS";
    else if (ua.includes("Windows")) osName = "Windows";
    else if (ua.includes("Linux")) osName = "Linux";
    else if (ua.includes("iPhone") || ua.includes("iPad")) osName = "iOS";
    else if (ua.includes("Android")) osName = "Android";
    return `${browser} on ${osName}`;
  }, []);

  const authProviderName = useMemo(() => {
    const prov = (user as any)?.app_metadata?.provider || (token?.startsWith("vx_sess_") ? "local" : "email");
    if (prov === "local") return "Local Server Session";
    if (prov === "google") return "Google OAuth";
    if (prov === "github") return "GitHub OAuth";
    if (prov === "saml" || prov === "oidc") return `Enterprise ${String(prov).toUpperCase()} SSO`;
    return "Email & Password";
  }, [user, token]);

  const connectedIdentities = useMemo(() => {
    const list: { id: string; provider: string; identifier: string; connected: boolean }[] = [];
    const identities = Array.isArray((user as any)?.identities) ? (user as any).identities : [];
    const providers: string[] = Array.isArray((user as any)?.app_metadata?.providers)
      ? (user as any).app_metadata.providers
      : [(user as any)?.app_metadata?.provider || (token?.startsWith("vx_sess_") ? "local" : "email")];

    if (identities.length > 0) {
      identities.forEach((ident: any, idx: number) => {
        list.push({
          id: ident.id || `${ident.provider}-${idx}`,
          provider: String(ident.provider || "email").toUpperCase(),
          identifier: ident.identity_data?.email || user?.email || "Authenticated",
          connected: true,
        });
      });
    } else if (user) {
      providers.forEach((p, idx) => {
        list.push({
          id: `${p}-${idx}`,
          provider: p === "local" ? "Local Account" : p.charAt(0).toUpperCase() + p.slice(1),
          identifier: user.email || "Authenticated",
          connected: true,
        });
      });
    }
    return list;
  }, [user, token]);

  const profileCompletion = useMemo(() => {
    const fields = [fullName, username, company, department, role, bio, location, avatarUrl];
    return Math.round((fields.filter((f) => Boolean(f && f.trim())).length / fields.length) * 100);
  }, [fullName, username, company, department, role, bio, location, avatarUrl]);

  async function loadBillingData() {
    if (!token) return;
    try {
      const res = await fetch("/api/v1/user/billing", { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json.data) {
        if (json.data.current_plan) setUserPlan(json.data.current_plan);
        setUpgradeRequests(Array.isArray(json.data.upgrade_requests) ? json.data.upgrade_requests : []);
        setInvoices(Array.isArray(json.data.invoices) ? json.data.invoices : []);
      }
    } catch {
      // non-fatal
    }
  }

  async function loadStripeAndSsoConfig() {
    if (!token) return;
    try {
      const [billingRes, ssoRes] = await Promise.all([
        fetch("/api/v1/billing/status", { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        fetch("/api/v1/sso/config", { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
      ]);
      if (billingRes?.ok) {
        const bJson = await billingRes.json().catch(() => null);
        if (bJson?.success && bJson.data) {
          setStripeConfigured(Boolean(bJson.data.stripeConfigured));
          setStripeSubscription(bJson.data.subscription || null);
        }
      }
      if (ssoRes?.ok) {
        const sJson = await ssoRes.json().catch(() => null);
        if (sJson?.success && sJson.data) {
          setSsoEndpoints({
            spMetadataUrl: sJson.data.spMetadataUrl || sJson.data.endpoints?.spMetadataUrl,
            samlAcsUrl: sJson.data.acsUrl || sJson.data.endpoints?.samlAcsUrl,
            oidcRedirectUri: sJson.data.oidcRedirectUri || sJson.data.endpoints?.oidcRedirectUri,
          });
          const cfg = Array.isArray(sJson.data.configs) ? sJson.data.configs[0] : null;
          if (cfg) {
            setSsoDomain(cfg.domain || "");
            setSsoType(cfg.provider_type === "saml" || cfg.provider_type === "saml2" ? "saml" : "oidc");
            setSsoIssuerUrl(cfg.issuer_url || "");
            setSsoSsoUrl(cfg.sso_url || "");
            setSsoEntityId(cfg.entity_id || "");
            setSsoHasCertificate(Boolean(cfg.hasCertificate));
            setSsoClientId(cfg.client_id || "");
            setSsoEnabled(Boolean(cfg.enabled));
            if (cfg.group_role_map && typeof cfg.group_role_map === "object") {
              const lines = Object.entries(cfg.group_role_map).map(([grp, r]) => `${grp}=${r}`);
              setSsoGroupRoleMapText(lines.join("\n"));
            }
          }
        }
      }
    } catch {
      // Non-fatal for non-admin accounts
    }
  }

  async function loadSettingsData() {
    try {
      let mergedTheme: string | null = null;
      let mergedPrefs: Record<string, any> = {};
      if (token) {
        try {
          const res = await fetch("/api/v1/user/settings", { headers: { Authorization: `Bearer ${token}` } });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json.data) {
              if (json.data.theme) mergedTheme = json.data.theme;
              if (json.data.preferences) mergedPrefs = { ...mergedPrefs, ...json.data.preferences };
              if (json.data.plan) setUserPlan(json.data.plan);
            }
          }
        } catch {
          // continue
        }
      }
      try {
        const { data, error } = await supabase.from("settings").select("*").eq("user_id", user?.id).maybeSingle();
        if (!error && data) {
          if (!mergedTheme && data.theme) mergedTheme = data.theme;
          if (data.preferences) mergedPrefs = { ...data.preferences, ...mergedPrefs };
        }
      } catch {
        // ServerStateStore already populated
      }
      if (mergedTheme === "dark" || mergedTheme === "light" || mergedTheme === "system") themeCtx.setTheme(mergedTheme as any);
      if (mergedPrefs.aiModel) setAiModel(mergedPrefs.aiModel);
      if (mergedPrefs.creativity) setCreativity(mergedPrefs.creativity);
      if (mergedPrefs.autoSql !== undefined) setAutoSql(Boolean(mergedPrefs.autoSql));
      if (mergedPrefs.workspaceName) setWorkspaceName(mergedPrefs.workspaceName);
      if (mergedPrefs.workspaceRegion) setWorkspaceRegion(mergedPrefs.workspaceRegion);
      if (mergedPrefs.twoFactorEnabled !== undefined) setTwoFactorEnabled(Boolean(mergedPrefs.twoFactorEnabled));
      if (mergedPrefs.diagTelemetry !== undefined) setDiagTelemetry(Boolean(mergedPrefs.diagTelemetry));
      if (mergedPrefs.displayLanguage) setDisplayLanguage(mergedPrefs.displayLanguage);
      if (mergedPrefs.displayTimezone) setDisplayTimezone(mergedPrefs.displayTimezone);
    } catch (err) {
      clientLogger.error("workspace_settings_load_failed", { error: String(err) });
    }
  }

  async function loadProfileData() {
    try {
      let serverProfile: any = null;
      let serverPrefs: Record<string, any> = {};
      if (token) {
        try {
          const res = await fetch("/api/v1/user/settings", { headers: { Authorization: `Bearer ${token}` } });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json.data) {
              serverProfile = json.data.profile || null;
              serverPrefs = json.data.preferences || {};
            }
          }
        } catch {
          // fallback
        }
      }
      let dbProfile: any = null;
      let dbPrefs: Record<string, any> = {};
      try {
        const [profileRes, settingsRes] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", user?.id).maybeSingle(),
          supabase.from("settings").select("*").eq("user_id", user?.id).maybeSingle(),
        ]);
        dbProfile = profileRes.data || null;
        dbPrefs = settingsRes.data?.preferences || {};
      } catch {
        // ignore
      }
      const merged = { ...(dbProfile || {}), ...(serverProfile || {}) };
      const prefs = { ...dbPrefs, ...serverPrefs };
      const fallbackName =
        user?.user_metadata?.full_name ||
        (user?.user_metadata?.first_name ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ""}`.trim() : "");
      setFullName(merged.full_name || fallbackName);
      setUsername(merged.username || prefs.username || user?.email?.split("@")[0] || "");
      setCompany(merged.company || user?.user_metadata?.company || "");
      setRole(merged.role || user?.user_metadata?.role || "");
      setDepartment(merged.department || prefs.department || "");
      setDesignation(merged.designation || prefs.designation || "");
      setBio(merged.bio || "");
      setLocation(merged.location || prefs.location || "");
      setPhone(merged.phone || prefs.phone || "");
      setWebsite(merged.website || prefs.website || "");
      setPortfolio(merged.portfolio || prefs.portfolio || "");
      setAvatarUrl(merged.avatar_url || user?.user_metadata?.avatar_url || "");
    } catch (err) {
      clientLogger.error("workspace_settings_action_failed", { error: String(err) });
    }
  }

  async function loadApiKeys() {
    if (!token) return;
    try {
      const res = await fetch("/api/v1/keys", { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const json = await res.json();
        if (json?.success && Array.isArray(json.data)) {
          setApiKeys(json.data);
          return;
        }
      }
      const { data, error } = await supabase.from("api_keys").select("*").eq("user_id", user?.id).order("created_at", { ascending: false });
      if (!error && data) setApiKeys(data);
    } catch (err) {
      clientLogger.error("workspace_settings_action_failed", { error: String(err) });
    }
  }

  async function loadAuditLogs() {
    try {
      const { data, error } = await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(20);
      if (!error && data) setAuditLogs(data);
    } catch (err) {
      clientLogger.error("workspace_settings_action_failed", { error: String(err) });
    }
  }

  async function loadStorageStats() {
    try {
      const { data, count, error } = await supabase.from("datasets").select("size_bytes", { count: "exact" }).eq("user_id", user?.id);
      if (!error && data) {
        setStorageBytes(data.reduce((acc, curr) => acc + (curr.size_bytes || 0), 0));
        setDatasetCount(count || 0);
      }
    } catch (err) {
      clientLogger.error("workspace_settings_action_failed", { error: String(err) });
    }
  }

  const saveSetting = async (key: string, value: any) => {
    if (!user) return;
    try {
      if (token) {
        const body = key === "theme" ? { theme: value } : { preferences: { [key]: value } };
        await fetch("/api/v1/user/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        });
      }
      const { data: curr } = await supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle();
      const prefs = curr?.preferences || {};
      const updates: any = {
        user_id: user.id,
        preferences: { ...prefs, [key]: value },
        updated_at: new Date().toISOString(),
      };
      if (key === "theme") updates.theme = value;
      await supabase.from("settings").upsert(updates, { onConflict: "user_id" });
    } catch (err) {
      clientLogger.error("workspace_settings_save_failed", { error: String(err) });
    }
  };

  const handleRefreshSession = async () => {
    try {
      if (token?.startsWith("vx_sess_")) {
        const res = await fetch("/api/v1/auth/me", { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error("Session expired. Please sign in again.");
        toast.success("Active server session verified.");
      } else {
        const { error } = await supabase.auth.refreshSession();
        if (error) throw error;
        toast.success("Authentication session refreshed.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Unable to refresh session.");
    }
  };

  const handleSignOutCurrent = async () => {
    await signOut();
    navigate("/login");
  };

  const handleRecalculateStorage = async () => {
    setIsRecalculatingStorage(true);
    try {
      await loadStorageStats();
      toast.success("Storage usage synchronized from database.");
    } finally {
      setIsRecalculatingStorage(false);
    }
  };

  const handleDownloadInvoice = (inv: any) => {
    const doc = [
      "=========================================",
      "VIVEXA PLATFORMS - BILLING STATEMENT",
      "=========================================",
      `Reference:     ${inv.id}`,
      `Date:          ${inv.date || inv.created_at || "N/A"}`,
      `Account:       ${fullName || user?.email || "Account Holder"}`,
      `Company:       ${company || "N/A"}`,
      `Plan Tier:     ${userPlan}`,
      `Description:   ${inv.description || "Subscription"}`,
      `Amount:        ${inv.amount || "—"}`,
      `Status:        ${inv.status || "Recorded"}`,
      "=========================================",
    ].join("\n");
    const blob = new Blob([doc], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Statement_${inv.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Statement ${inv.id} downloaded.`);
  };

  const handleStripeCheckout = async (plan: "pro" | "team" | "enterprise") => {
    if (!token) return;
    setIsOpeningStripe(true);
    try {
      const res = await fetch("/api/v1/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ plan, seats: checkoutSeats }),
      });
      const json = await res.json().catch(() => ({}));
      const targetUrl = json?.data?.checkoutUrl || json?.data?.url;
      if (!res.ok || !json?.success || !targetUrl) {
        throw new Error(json?.error || "Could not start Stripe Checkout session.");
      }
      window.location.assign(targetUrl);
    } catch (err: any) {
      toast.error(err?.message || "Stripe checkout unavailable. Submit a plan request below instead.");
    } finally {
      setIsOpeningStripe(false);
    }
  };

  const handleOpenStripePortal = async () => {
    if (!token) return;
    setIsOpeningStripe(true);
    try {
      const res = await fetch("/api/v1/billing/portal", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      const targetUrl = json?.data?.portalUrl || json?.data?.url;
      if (!res.ok || !json?.success || !targetUrl) {
        throw new Error(json?.error || "No active Stripe customer portal found yet.");
      }
      window.location.assign(targetUrl);
    } catch (err: any) {
      toast.error(err?.message || "Could not open Stripe Billing Portal.");
    } finally {
      setIsOpeningStripe(false);
    }
  };

  const handleSaveSsoConfig = async () => {
    if (!token) return;
    if (!ssoDomain.trim()) {
      toast.error("Enter a verified corporate domain (e.g. company.com).");
      return;
    }
    setIsSavingSso(true);
    try {
      const parsedGroupRoleMap: Record<string, string> = {};
      for (const line of ssoGroupRoleMapText.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.includes("=")) continue;
        const eqIdx = trimmed.indexOf("=");
        const groupKey = trimmed.slice(0, eqIdx).trim();
        const roleVal = trimmed.slice(eqIdx + 1).trim();
        if (groupKey && roleVal) {
          parsedGroupRoleMap[groupKey] = roleVal;
        }
      }

      const res = await fetch("/api/v1/sso/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          domain: ssoDomain.trim(),
          providerType: ssoType,
          issuerUrl: ssoType === "oidc" ? ssoIssuerUrl.trim() || undefined : undefined,
          ssoUrl: ssoType === "saml" ? ssoSsoUrl.trim() || undefined : undefined,
          entityId: ssoType === "saml" ? ssoEntityId.trim() || undefined : undefined,
          certificatePem: ssoType === "saml" ? ssoCertificatePem.trim() || undefined : undefined,
          clientId: ssoType === "oidc" ? ssoClientId.trim() || undefined : undefined,
          clientSecret: ssoType === "oidc" ? ssoClientSecret.trim() || undefined : undefined,
          groupRoleMap: parsedGroupRoleMap,
          enabled: ssoEnabled,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to save SSO configuration.");
      setSsoClientSecret("");
      setSsoCertificatePem("");
      toast.success(`Enterprise ${ssoType.toUpperCase()} SSO saved for ${ssoDomain.trim()}.`);
      await loadStripeAndSsoConfig();
    } catch (err: any) {
      toast.error(err?.message || "Admin privileges required to configure Enterprise SSO.");
    } finally {
      setIsSavingSso(false);
    }
  };

  const handleVerifyAuditCertificate = async () => {
    const id = verifyCertId.trim();
    if (!id) {
      toast.error("Enter an Audit Certificate ID (e.g. cert_...).");
      return;
    }
    setIsVerifyingCert(true);
    setVerifyCertResult(null);
    try {
      const res = await fetch(`/api/v1/audit/certificates/${encodeURIComponent(id)}/verify`);
      const json = await res.json().catch(() => ({}));
      setVerifyCertResult(json?.data || { valid: false, error: json?.error || "Certificate not found." });
    } catch {
      setVerifyCertResult({ valid: false, error: "Could not reach verification endpoint." });
    } finally {
      setIsVerifyingCert(false);
    }
  };

  const handleUpgradePlan = async (planName: string) => {
    if (!user || !token) {
      toast.error("Please sign in to submit a plan upgrade request.");
      return;
    }
    setIsSubmittingUpgrade(true);
    try {
      const res = await fetch("/api/v1/user/upgrade-request", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ requested_plan: planName }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.meta?.error || json?.error || "Failed to submit upgrade request.");
      toast.success(`Upgrade request for ${planName} submitted for admin review.`);
      await loadBillingData();
      loadAuditLogs();
    } catch (err: any) {
      toast.error(err.message || "Failed to submit upgrade request.");
    } finally {
      setIsSubmittingUpgrade(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (!newPassword || newPassword.length < 8) {
      toast.error("New password must be at least 8 characters long.");
      return;
    }
    setIsSaving(true);
    try {
      if (token?.startsWith("vx_sess_")) {
        if (!currPassword) {
          toast.error("Please enter your current password.");
          setIsSaving(false);
          return;
        }
        const res = await fetch("/api/v1/auth/change-password", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ currentPassword: currPassword, newPassword }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.error || "Failed to update password.");
      } else {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
      }
      toast.success("Password updated successfully.");
      setCurrPassword("");
      setNewPassword("");
      if (user) {
        try {
          await supabase.from("audit_logs").insert({
            user_id: user.id,
            action: "Password Updated",
            resource_type: "auth",
            payload: { timestamp: new Date().toISOString() },
          });
          loadAuditLogs();
        } catch {
          // optional
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to update credentials.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitTicket = async () => {
    if (!ticketMessage.trim()) {
      toast.error("Please enter a detailed message describing your request.");
      return;
    }
    setSubmittingTicket(true);
    try {
      const res = await fetch("/api/v1/support/ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ category: ticketCategory, message: ticketMessage }),
      });
      const json = await safeFetchJson(res);
      if (json.success) {
        toast.success("Support request submitted to engineering team!");
        setTicketMessage("");
        await createNotification({
          userId: user?.id || "",
          title: "Support Ticket Dispatched",
          message: `Your support request (${ticketCategory}) was logged successfully.`,
          type: "system",
        });
        loadAuditLogs();
      } else {
        toast.error(json.error || "Failed to submit support request.");
      }
    } catch {
      toast.error("An unexpected error occurred while sending support ticket.");
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!user) return;
    setIsSaving(true);
    try {
      const profilePayload = {
        full_name: fullName,
        username,
        company,
        department,
        role,
        designation,
        phone,
        location,
        website,
        portfolio,
        bio,
        avatar_url: avatarUrl,
      };
      if (token) {
        const res = await fetch("/api/v1/user/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            profile: profilePayload,
            preferences: { username, department, designation, location, phone, website, portfolio },
          }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j?.meta?.error || j?.error || "Failed to persist profile.");
        }
      }
      try {
        await supabase.from("profiles").upsert({
          id: user.id,
          full_name: fullName,
          company,
          role,
          bio,
          avatar_url: avatarUrl,
          updated_at: new Date().toISOString(),
        });
      } catch {
        // already persisted via server endpoint
      }
      try {
        const nameParts = fullName.trim().split(" ");
        await supabase.auth.updateUser({
          data: {
            full_name: fullName,
            first_name: nameParts[0] || "",
            last_name: nameParts.slice(1).join(" ") || "",
            company,
            role,
            department,
            designation,
            avatar_url: avatarUrl,
          },
        });
      } catch {
        // optional
      }
      if (session?.access_token) {
        try {
          await fetch("/api/v1/organization/members/me/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ full_name: fullName, role, department, company, avatar_url: avatarUrl }),
          });
        } catch {
          // optional
        }
      }
      const updatedUser = {
        ...user,
        user_metadata: {
          ...(user.user_metadata || {}),
          full_name: fullName,
          first_name: fullName.split(" ")[0] || "",
          last_name: fullName.split(" ").slice(1).join(" ") || "",
          company,
          role,
          department,
          avatar_url: avatarUrl,
        },
      };
      useAuthStore.getState().setUser(updatedUser as any);
      window.dispatchEvent(
        new CustomEvent("vivexa:user_profile_updated", {
          detail: { full_name: fullName, role, department, company, avatar_url: avatarUrl },
        })
      );
      toast.success("Profile saved successfully!");
      await supabase.from("audit_logs").insert({
        user_id: user.id,
        action: "Profile Details Saved",
        metadata: { full_name: fullName, username, company, role, department },
      });
      loadAuditLogs();
    } catch (err: any) {
      toast.error(err.message || "Failed to save profile");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setIsUploadingAvatar(true);
    try {
      const fileExt = file.name.split(".").pop();
      const filePath = `avatars/${user.id}-${Date.now()}.${fileExt}`;
      const { data: buckets } = await supabase.storage.listBuckets();
      if (!buckets?.find((b) => b.name === "avatars")) {
        await supabase.storage.createBucket("avatars", { public: true });
      }
      const { error: uploadError } = await supabase.storage.from("avatars").upload(filePath, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("avatars").getPublicUrl(filePath);
      if (data?.publicUrl) {
        setAvatarUrl(data.publicUrl);
        await supabase.from("profiles").upsert({ user_id: user.id, avatar_url: data.publicUrl }, { onConflict: "user_id" });
        toast.success("Avatar updated successfully!");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to upload avatar");
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  async function handleCreateApiKey() {
    if (!newKeyName.trim()) {
      toast.error("Please provide a name for your API secret key.");
      return;
    }
    try {
      const response = await fetch("/api/v1/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newKeyName.trim() }),
      });
      const json = await response.json();
      if (json.success && json.data) {
        toast.success("New API key generated. Copy it below — it will not be shown again.");
        setNewKeyName("");
        if (json.data.plaintext_key) setNewlyCreatedKey(json.data.plaintext_key);
        await loadApiKeys();
      } else {
        toast.error(json?.meta?.error || json.error || "Failed to create key.");
      }
    } catch {
      toast.error("Error connecting to API keys endpoint.");
    }
  }

  async function handleDeleteApiKey(id: string) {
    try {
      const response = await fetch(`/api/v1/keys/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await response.json();
      if (json.success) {
        toast.success("API key revoked.");
        loadApiKeys();
      } else {
        toast.error(json.error || "Failed to revoke key.");
      }
    } catch {
      toast.error("Failed to revoke key.");
    }
  }

  const handleBackupWorkspace = () => {
    const backupData = {
      workspace: workspaceName,
      user: user?.email,
      timestamp: new Date().toISOString(),
      apiKeysCount: apiKeys.length,
      auditLogsCount: auditLogs.length,
      datasetsCount: datasetCount,
      version: "3.0.0",
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Settings_Backup_${Date.now()}.json`;
    a.click();
    toast.success("Settings archive exported successfully!");
  };

  return {
    user,
    navigate,
    initials,
    ...themeCtx,
    activeTab,
    setActiveTab,
    tabSearchQuery,
    setTabSearchQuery,
    aiUsageCount,
    diagTelemetry,
    setDiagTelemetry,
    newlyCreatedKey,
    setNewlyCreatedKey,
    isSubmittingUpgrade,
    stripeConfigured,
    stripeSubscription,
    checkoutSeats,
    setCheckoutSeats,
    isOpeningStripe,
    ssoDomain,
    setSsoDomain,
    ssoType,
    setSsoType,
    ssoIssuerUrl,
    setSsoIssuerUrl,
    ssoSsoUrl,
    setSsoSsoUrl,
    ssoEntityId,
    setSsoEntityId,
    ssoCertificatePem,
    setSsoCertificatePem,
    ssoHasCertificate,
    ssoClientId,
    setSsoClientId,
    ssoClientSecret,
    setSsoClientSecret,
    ssoEnabled,
    setSsoEnabled,
    ssoGroupRoleMapText,
    setSsoGroupRoleMapText,
    ssoEndpoints,
    isSavingSso,
    verifyCertId,
    setVerifyCertId,
    verifyCertResult,
    isVerifyingCert,
    fullName,
    setFullName,
    username,
    setUsername,
    phone,
    setPhone,
    company,
    setCompany,
    department,
    setDepartment,
    role,
    setRole,
    designation,
    setDesignation,
    bio,
    setBio,
    location,
    setLocation,
    website,
    setWebsite,
    portfolio,
    setPortfolio,
    avatarUrl,
    isSaving,
    isUploadingAvatar,
    fileInputRef,
    ticketCategory,
    setTicketCategory,
    ticketMessage,
    setTicketMessage,
    submittingTicket,
    workspaceName,
    setWorkspaceName,
    workspaceRegion,
    setWorkspaceRegion,
    twoFactorEnabled,
    setTwoFactorEnabled,
    currPassword,
    setCurrPassword,
    newPassword,
    setNewPassword,
    aiModel,
    setAiModel,
    creativity,
    setCreativity,
    autoSql,
    setAutoSql,
    apiKeys,
    newKeyName,
    setNewKeyName,
    auditLogs,
    storageBytes,
    datasetCount,
    isRecalculatingStorage,
    displayLanguage,
    setDisplayLanguage,
    displayTimezone,
    setDisplayTimezone,
    userPlan,
    invoices,
    upgradeRequests,
    currentBrowserLabel,
    authProviderName,
    connectedIdentities,
    profileCompletion,
    saveSetting,
    handleRefreshSession,
    handleSignOutCurrent,
    handleRecalculateStorage,
    handleDownloadInvoice,
    handleStripeCheckout,
    handleOpenStripePortal,
    handleSaveSsoConfig,
    handleVerifyAuditCertificate,
    handleUpgradePlan,
    handleUpdatePassword,
    handleSubmitTicket,
    handleSaveProfile,
    handleAvatarUpload,
    handleCreateApiKey,
    handleDeleteApiKey,
    handleBackupWorkspace,
  };
}
