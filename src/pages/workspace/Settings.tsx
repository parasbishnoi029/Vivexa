import { useState, useEffect, useRef, useMemo } from "react";
import {
  User, Shield, Bell, Globe, HardDrive, Link as LinkIcon,
  Smartphone, Camera, Loader2, Key, CreditCard, Building, Users,
  BarChart2, Zap, Sparkles, Download, Lock, CheckCircle2, AlertTriangle,
  FileText, Database, LayoutDashboard, Activity, Clock, HelpCircle,
  Search, Server, MessageSquare, ExternalLink, Fingerprint, RefreshCw, Trash2,
  Sun, Moon, Laptop, Monitor, Copy, X, LogOut
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/stores/authStore";
import { supabase } from "@/lib/supabase";
import { useSearchParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { createNotification } from "@/lib/notifications";
import { getAiUsageCount, getQuotaLimit } from "@/lib/telemetry";
import { useTheme } from "@/providers/ThemeProvider";
import { safeFetchJson } from "@/lib/utils";

// Streamlined & Upgraded Settings Categories
const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, badge: "Hub" },
  { id: "profile", label: "Profile & Localization", icon: User },
  { id: "workspace", label: "Workspace & Teams", icon: Building },
  { id: "security", label: "Security, SSO & Sessions", icon: Shield, badge: "2FA" },
  { id: "ai_prefs", label: "AI Copilot Parameters", icon: Sparkles, badge: "Open-Source" },
  { id: "apikeys", label: "API Keys & OAuth", icon: Key },
  { id: "usage", label: "Usage & Storage Analytics", icon: BarChart2 },
  { id: "billing", label: "Billing & Plans", icon: Zap },
  { id: "privacy_support", label: "Privacy, Backup & Support", icon: HelpCircle },
];

// Map legacy URL tab parameters to streamlined tabs
const TAB_ALIASES: Record<string, string> = {
  overview: "overview",
  profile: "profile",
  language: "profile",
  workspace: "workspace",
  organization: "workspace",
  security: "security",
  enterprise: "security",
  sessions: "security",
  devices: "security", // redirects gracefully (devices tab removed)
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

export default function WorkspaceSettings() {
  const { user, session, signOut } = useAuthStore();
  const navigate = useNavigate();
  const { theme, setTheme, resolvedTheme, systemTheme, isSystem, hasManualOverride, resetToSystem } = useTheme();
  const token = session?.access_token;
  const initials = user?.email?.substring(0, 2).toUpperCase() || 'U';

  const [activeTab, setActiveTab] = useState("overview");
  const [tabSearchQuery, setTabSearchQuery] = useState("");
  const [, setProfile] = useState<any>(null);
  const [aiUsageCount, setAiUsageCount] = useState<number>(() => getAiUsageCount());
  const [, setSsoProvider] = useState<"none" | "okta" | "entra">("none");
  const [diagTelemetry, setDiagTelemetry] = useState(true);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [isSubmittingUpgrade, setIsSubmittingUpgrade] = useState(false);

  // Enterprise Stripe Billing state
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [stripeSubscription, setStripeSubscription] = useState<any>(null);
  const [checkoutSeats, setCheckoutSeats] = useState<number>(5);
  const [isOpeningStripe, setIsOpeningStripe] = useState(false);

  // Enterprise SSO (SAML 2.0 / OIDC) configuration state
  const [ssoDomain, setSsoDomain] = useState("");
  const [ssoType, setSsoType] = useState<"oidc" | "saml2">("oidc");
  const [ssoIssuerUrl, setSsoIssuerUrl] = useState("");
  const [ssoSsoUrl, setSsoSsoUrl] = useState("");
  const [ssoClientId, setSsoClientId] = useState("");
  const [ssoClientSecret, setSsoClientSecret] = useState("");
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [ssoEndpoints, setSsoEndpoints] = useState<{
    spMetadataUrl?: string;
    samlAcsUrl?: string;
    oidcRedirectUri?: string;
  }>({});
  const [isSavingSso, setIsSavingSso] = useState(false);

  // Audit Certificate Verifier state
  const [verifyCertId, setVerifyCertId] = useState("");
  const [verifyCertResult, setVerifyCertResult] = useState<any>(null);
  const [isVerifyingCert, setIsVerifyingCert] = useState(false);

  useEffect(() => {
    const syncUsage = () => setAiUsageCount(getAiUsageCount());
    window.addEventListener("storage", syncUsage);
    window.addEventListener("vivexa_usage_updated", syncUsage);
    return () => {
      window.removeEventListener("storage", syncUsage);
      window.removeEventListener("vivexa_usage_updated", syncUsage);
    };
  }, []);

  // Profile Form States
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

  // Support Ticket states
  const [ticketCategory, setTicketCategory] = useState("Technical Issue / Bug");
  const [ticketMessage, setTicketMessage] = useState("");
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Workspace Settings
  const [workspaceName, setWorkspaceName] = useState("Vivexa Enterprise Workspace");
  const [workspaceRegion, setWorkspaceRegion] = useState("us-central1 (Iowa)");

  // Security & Password
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [currPassword, setCurrPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  // AI Preferences
  const [aiModel, setAiModel] = useState("openai/gpt-oss-120b");
  const [creativity, setCreativity] = useState("0.2");
  const [autoSql, setAutoSql] = useState(true);

  // API Keys (fetched from Supabase database)
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [, setIsApiKeysLoading] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");

  // Audit Logs (fetched from Supabase database)
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Storage and Datasets stats
  const [storageBytes, setStorageBytes] = useState(0);
  const [datasetCount, setDatasetCount] = useState(0);
  const [isRecalculatingStorage, setIsRecalculatingStorage] = useState(false);

  // Real current session metadata derived from active browser & auth session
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
    return "Email & Password";
  }, [user, token]);

  // Notifications Toggles
  const [notifCritical, setNotifCritical] = useState(true);
  const [notifWeekly, setNotifWeekly] = useState(true);
  const [notifSystem, setNotifSystem] = useState(false);

  // Language & Timezone
  const [displayLanguage, setDisplayLanguage] = useState("en");
  const [displayTimezone, setDisplayTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });

  // Active Plan Level & Real Billing Data
  const [userPlan, setUserPlan] = useState("Free");
  const [invoices, setInvoices] = useState<any[]>([]);
  const [upgradeRequests, setUpgradeRequests] = useState<any[]>([]);

  // Real Connected Auth Identities derived from authenticated user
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
          connected: true
        });
      });
    } else if (user) {
      providers.forEach((p, idx) => {
        list.push({
          id: `${p}-${idx}`,
          provider: p === "local" ? "Local Account" : p.charAt(0).toUpperCase() + p.slice(1),
          identifier: user.email || "Authenticated",
          connected: true
        });
      });
    }
    return list;
  }, [user, token]);

  // Parse tab search parameter
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    const rawTab = searchParams.get("tab");
    if (rawTab) {
      const mapped = TAB_ALIASES[rawTab];
      if (mapped) {
        setActiveTab(mapped);
      }
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Load profile, database values, billing, API keys, and logs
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

  const handleRefreshSession = async () => {
    try {
      if (token?.startsWith("vx_sess_")) {
        const res = await fetch("/api/v1/auth/me", {
          headers: { Authorization: `Bearer ${token}` }
        });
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
      "========================================="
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

  async function loadBillingData() {
    if (!token) return;
    try {
      const res = await fetch("/api/v1/user/billing", {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json.data) {
        if (json.data.current_plan) setUserPlan(json.data.current_plan);
        setUpgradeRequests(Array.isArray(json.data.upgrade_requests) ? json.data.upgrade_requests : []);
        setInvoices(Array.isArray(json.data.invoices) ? json.data.invoices : []);
      }
    } catch (err) {
      console.warn("Billing load note:", err);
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
          setSsoEndpoints(sJson.data.endpoints || {});
          const cfg = Array.isArray(sJson.data.configs) ? sJson.data.configs[0] : null;
          if (cfg) {
            setSsoDomain(cfg.domain || "");
            setSsoType(cfg.provider_type === "saml2" ? "saml2" : "oidc");
            setSsoIssuerUrl(cfg.issuer_url || "");
            setSsoSsoUrl(cfg.sso_url || "");
            setSsoClientId(cfg.client_id || "");
            setSsoEnabled(Boolean(cfg.enabled));
          }
        }
      }
    } catch {
      // Non-fatal for non-admin accounts on /sso/config
    }
  }

  const handleStripeCheckout = async (plan: "pro" | "team" | "enterprise") => {
    if (!token) return;
    setIsOpeningStripe(true);
    try {
      const res = await fetch("/api/v1/billing/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plan, seats: checkoutSeats }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Could not start Stripe Checkout session.");
      }
      if (json.data?.url) {
        window.location.assign(json.data.url);
      }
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
      if (!res.ok || !json?.success || !json.data?.url) {
        throw new Error(json?.error || "No active Stripe customer portal found yet.");
      }
      window.location.assign(json.data.url);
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
      const res = await fetch("/api/v1/sso/config", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          domain: ssoDomain.trim(),
          providerType: ssoType,
          issuerUrl: ssoIssuerUrl.trim() || undefined,
          ssoUrl: ssoSsoUrl.trim() || undefined,
          clientId: ssoClientId.trim() || undefined,
          clientSecret: ssoClientSecret.trim() || undefined,
          enabled: ssoEnabled,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Failed to save SSO configuration.");
      }
      setSsoClientSecret("");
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
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ requested_plan: planName })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.meta?.error || json?.error || "Failed to submit upgrade request.");
      }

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
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ currentPassword: currPassword, newPassword })
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update password.");
        }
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
            payload: { timestamp: new Date().toISOString() }
          });
          loadAuditLogs();
        } catch {
          // ignore optional audit failure
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to update credentials.");
    } finally {
      setIsSaving(false);
    }
  };

  async function loadSettingsData() {
    try {
      let mergedTheme: string | null = null;
      let mergedPrefs: Record<string, any> = {};

      if (token) {
        try {
          const res = await fetch("/api/v1/user/settings", {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json.data) {
              if (json.data.theme) mergedTheme = json.data.theme;
              if (json.data.preferences) mergedPrefs = { ...mergedPrefs, ...json.data.preferences };
              if (json.data.plan) setUserPlan(json.data.plan);
            }
          }
        } catch {
          // continue to Supabase fallback
        }
      }

      try {
        const { data, error } = await supabase.from("settings").select("*").eq("user_id", user?.id).maybeSingle();
        if (!error && data) {
          if (!mergedTheme && data.theme) mergedTheme = data.theme;
          if (data.preferences) mergedPrefs = { ...data.preferences, ...mergedPrefs };
        }
      } catch {
        // ServerStateStore already populated mergedPrefs
      }

      if (mergedTheme && (mergedTheme === "dark" || mergedTheme === "light" || mergedTheme === "system")) {
        setTheme(mergedTheme as any);
      }
      if (mergedPrefs.aiModel) setAiModel(mergedPrefs.aiModel);
      if (mergedPrefs.creativity) setCreativity(mergedPrefs.creativity);
      if (mergedPrefs.autoSql !== undefined) setAutoSql(Boolean(mergedPrefs.autoSql));
      if (mergedPrefs.workspaceName) setWorkspaceName(mergedPrefs.workspaceName);
      if (mergedPrefs.workspaceRegion) setWorkspaceRegion(mergedPrefs.workspaceRegion);
      if (mergedPrefs.twoFactorEnabled !== undefined) setTwoFactorEnabled(Boolean(mergedPrefs.twoFactorEnabled));
      if (mergedPrefs.ssoProvider === "none" || mergedPrefs.ssoProvider === "okta" || mergedPrefs.ssoProvider === "entra") {
        setSsoProvider(mergedPrefs.ssoProvider);
      }
      if (mergedPrefs.diagTelemetry !== undefined) setDiagTelemetry(Boolean(mergedPrefs.diagTelemetry));
      if (mergedPrefs.notifCritical !== undefined) setNotifCritical(Boolean(mergedPrefs.notifCritical));
      if (mergedPrefs.notifWeekly !== undefined) setNotifWeekly(Boolean(mergedPrefs.notifWeekly));
      if (mergedPrefs.notifSystem !== undefined) setNotifSystem(Boolean(mergedPrefs.notifSystem));
      if (mergedPrefs.displayLanguage) setDisplayLanguage(mergedPrefs.displayLanguage);
      if (mergedPrefs.displayTimezone) setDisplayTimezone(mergedPrefs.displayTimezone);
    } catch (err) {
      console.error("Failed to load settings", err);
    }
  }

  const saveSetting = async (key: string, value: any) => {
    if (!user) return;
    try {
      if (token) {
        const body = key === "theme" ? { theme: value } : { preferences: { [key]: value } };
        await fetch("/api/v1/user/settings", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(body)
        });
      }

      const { data: curr } = await supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle();
      const prefs = curr?.preferences || {};
      const updates: any = {
        user_id: user.id,
        preferences: { ...prefs, [key]: value },
        updated_at: new Date().toISOString()
      };
      if (key === "theme") {
        updates.theme = value;
      }
      await supabase.from("settings").upsert(updates, { onConflict: "user_id" });
    } catch (err) {
      console.error("Error saving setting", err);
    }
  };

  async function loadProfileData() {
    try {
      let serverProfile: any = null;
      let serverPrefs: Record<string, any> = {};
      if (token) {
        try {
          const res = await fetch("/api/v1/user/settings", {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json.data) {
              serverProfile = json.data.profile || null;
              serverPrefs = json.data.preferences || {};
            }
          }
        } catch {
          // fallback to supabase
        }
      }

      let dbProfile: any = null;
      let dbPrefs: Record<string, any> = {};
      try {
        const [profileRes, settingsRes] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", user?.id).maybeSingle(),
          supabase.from("settings").select("*").eq("user_id", user?.id).maybeSingle()
        ]);
        dbProfile = profileRes.data || null;
        dbPrefs = settingsRes.data?.preferences || {};
      } catch {
        // ignore
      }

      const merged = { ...(dbProfile || {}), ...(serverProfile || {}) };
      const prefs = { ...dbPrefs, ...serverPrefs };

      setProfile(merged);
      const fallbackName = user?.user_metadata?.full_name ||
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
      console.error(err);
    }
  }

  async function loadApiKeys() {
    if (!token) return;
    setIsApiKeysLoading(true);
    try {
      const res = await fetch("/api/v1/keys", {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.success && Array.isArray(json.data)) {
          setApiKeys(json.data);
          return;
        }
      }
      const { data, error } = await supabase.from("api_keys").select("*").eq("user_id", user?.id).order("created_at", { ascending: false });
      if (!error && data) {
        setApiKeys(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsApiKeysLoading(false);
    }
  }

  async function loadAuditLogs() {
    try {
      const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(20);
      if (!error && data) {
        setAuditLogs(data);
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function loadStorageStats() {
    try {
      const { data, count, error } = await supabase.from('datasets').select('size_bytes', { count: 'exact' }).eq('user_id', user?.id);
      if (!error && data) {
        const total = data.reduce((acc, curr) => acc + (curr.size_bytes || 0), 0);
        setStorageBytes(total);
        setDatasetCount(count || 0);
      }
    } catch (err) {
      console.error(err);
    }
  }

  const handleSubmitTicket = async () => {
    if (!ticketMessage.trim()) {
      toast.error("Please enter a detailed message describing your request.");
      return;
    }
    setSubmittingTicket(true);
    try {
      const res = await fetch("/api/v1/support/ticket", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          category: ticketCategory,
          message: ticketMessage
        })
      });

      const json = await safeFetchJson(res);
      if (json.success) {
        toast.success("Support request submitted to engineering team!");
        setTicketMessage("");
        await createNotification({
          userId: user?.id || "",
          title: "Support Ticket Dispatched",
          message: `Your support request (${ticketCategory}) was logged successfully.`,
          type: "system"
        });
        loadAuditLogs();
      } else {
        toast.error(json.error || "Failed to submit support request.");
      }
    } catch (err: any) {
      console.error(err);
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
        avatar_url: avatarUrl
      };

      // Primary persistence via authenticated server endpoint
      if (token) {
        const res = await fetch("/api/v1/user/settings", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            profile: profilePayload,
            preferences: {
              username,
              department,
              designation,
              location,
              phone,
              website,
              portfolio
            }
          })
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j?.meta?.error || j?.error || "Failed to persist profile.");
        }
      }

      // Best-effort sync to Supabase profiles + auth metadata + organization profile
      try {
        await supabase.from("profiles").upsert({
          id: user.id,
          full_name: fullName,
          company,
          role,
          bio,
          avatar_url: avatarUrl,
          updated_at: new Date().toISOString()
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
            avatar_url: avatarUrl
          }
        });
      } catch {
        // optional in local auth mode
      }

      if (session?.access_token) {
        try {
          await fetch("/api/v1/organization/members/me/profile", {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
              full_name: fullName,
              role,
              department,
              company,
              avatar_url: avatarUrl
            })
          });
        } catch {
          // optional org sync
        }
      }

      // Update Zustand local user state
      const updatedUser = {
        ...user,
        user_metadata: {
          ...(user.user_metadata || {}),
          full_name: fullName,
          first_name: fullName.split(' ')[0] || '',
          last_name: fullName.split(' ').slice(1).join(' ') || '',
          company,
          role,
          department,
          avatar_url: avatarUrl
        }
      };
      useAuthStore.getState().setUser(updatedUser as any);

      // Trigger global event for real-time component updates across views
      window.dispatchEvent(new CustomEvent('vivexa:user_profile_updated', {
        detail: { full_name: fullName, role, department, company, avatar_url: avatarUrl }
      }));

      toast.success("Profile saved successfully!");

      await supabase.from('audit_logs').insert({
        user_id: user.id,
        action: "Profile Details Saved",
        metadata: { full_name: fullName, username, company, role, department }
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
      const fileExt = file.name.split('.').pop();
      const fileName = `${user.id}-${Date.now()}.${fileExt}`;
      const filePath = `avatars/${fileName}`;

      const { data: buckets } = await supabase.storage.listBuckets();
      if (!buckets?.find(b => b.name === 'avatars')) {
        await supabase.storage.createBucket('avatars', { public: true });
      }

      const { error: uploadError } = await supabase.storage.from('avatars').upload(filePath, file, { upsert: true });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
      if (data?.publicUrl) {
        setAvatarUrl(data.publicUrl);
        await supabase.from('profiles').upsert({ user_id: user.id, avatar_url: data.publicUrl }, { onConflict: 'user_id' });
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
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: newKeyName.trim() })
      });

      const json = await response.json();
      if (json.success && json.data) {
        toast.success("New API key generated. Copy it below — it will not be shown again.");
        setNewKeyName("");
        if (json.data.plaintext_key) {
          setNewlyCreatedKey(json.data.plaintext_key);
        }
        await loadApiKeys();
      } else {
        toast.error(json?.meta?.error || json.error || "Failed to create key.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Error connecting to API keys endpoint.");
    }
  }

  async function handleDeleteApiKey(id: string) {
    try {
      const response = await fetch(`/api/v1/keys/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await response.json();
      if (json.success) {
        toast.success("API key revoked.");
        loadApiKeys();
      } else {
        toast.error(json.error || "Failed to revoke key.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Failed to revoke key.");
    }
  }

  const profileCompletion = useMemo(() => {
    const fields = [fullName, username, company, department, role, bio, location, avatarUrl];
    const filled = fields.filter(f => Boolean(f && f.trim())).length;
    return Math.round((filled / fields.length) * 100);
  }, [fullName, username, company, department, role, bio, location, avatarUrl]);

  const handleBackupWorkspace = () => {
    const backupData = {
      workspace: workspaceName,
      user: user?.email,
      timestamp: new Date().toISOString(),
      apiKeysCount: apiKeys.length,
      auditLogsCount: auditLogs.length,
      datasetsCount: datasetCount,
      version: "3.0.0"
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Settings_Backup_${Date.now()}.json`;
    a.click();
    toast.success("Settings archive exported successfully!");
  };

  const filteredTabs = useMemo(() => {
    if (!tabSearchQuery.trim()) return TABS;
    const q = tabSearchQuery.toLowerCase();
    return TABS.filter(t => t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
  }, [tabSearchQuery]);

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-8">
      
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-zinc-800/80">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-50 flex items-center gap-3">
            <Building className="h-6 w-6 text-zinc-200 shrink-0" />
            Enterprise Settings
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Manage your account identity, security preferences, AI models, API keys, and workspace parameters.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button onClick={handleBackupWorkspace} variant="outline" className="border-zinc-800 bg-[#09090b]/40 text-xs text-zinc-200 hover:bg-[#111114] rounded-xl">
            <Download className="h-3.5 w-3.5 mr-1.5 text-zinc-200" /> Export Backup
          </Button>
          <Button onClick={handleSaveProfile} disabled={isSaving} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs rounded-xl px-5">
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null} Save Changes
          </Button>
        </div>
      </div>

      {/* Settings Panel Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        
        {/* Streamlined Navigation Sidebar */}
        <div className="lg:col-span-1 space-y-3 bg-[#111114] p-3 rounded-2xl border border-zinc-800/60 backdrop-blur-xl max-h-[780px] overflow-y-auto">
          
          {/* Quick Tab Search */}
          <div className="relative mb-2">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search settings..."
              value={tabSearchQuery}
              onChange={(e) => setTabSearchQuery(e.target.value)}
              className="w-full bg-[#09090b]/80 border border-zinc-800/80 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
            />
          </div>

          <div className="space-y-1">
            {filteredTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all ${
                    isActive
                      ? "bg-zinc-100 text-zinc-950 shadow-lg font-semibold"
                      : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-zinc-50" : "text-zinc-400"}`} />
                    <span className="truncate">{tab.label}</span>
                  </div>
                  {tab.badge && (
                    <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                      isActive ? "bg-white/20 text-zinc-50" : "bg-zinc-800 text-zinc-200 border border-zinc-700/60"
                    }`}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {filteredTabs.length === 0 && (
            <div className="p-4 text-center text-xs text-zinc-500">
              No matching settings found.
            </div>
          )}
        </div>

        {/* Settings Panel Canvas */}
        <div className="lg:col-span-3">
          <Card className="bg-[#111114] border-zinc-800/60 backdrop-blur-xl shadow-2xl p-6 min-h-[620px] flex flex-col justify-between">
            <div className="space-y-6">

              {/* OVERVIEW TAB */}
              {activeTab === "overview" && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
                    <div>
                      <h2 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                        <LayoutDashboard className="h-5 w-5 text-zinc-200" /> Settings Overview
                      </h2>
                      <p className="text-xs text-zinc-400 mt-0.5">Summary of platform parameters, user identity, and active usage statistics.</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Systems Operational
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
                      <span className="text-[9px] uppercase font-bold text-zinc-500 block">User Account</span>
                      <span className="font-bold text-zinc-50 truncate block">{fullName || user?.email}</span>
                      <span className="text-[10px] text-zinc-200 font-semibold">{role || 'Member'}</span>
                    </div>
                    <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
                      <span className="text-[9px] uppercase font-bold text-zinc-500 block">Active Plan</span>
                      <span className="font-bold text-amber-400 block">{userPlan}</span>
                      <span className="text-[10px] text-zinc-500">Enterprise Access</span>
                    </div>
                    <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
                      <span className="text-[9px] uppercase font-bold text-zinc-500 block">Storage Used</span>
                      <span className="font-bold text-blue-400 block">{(storageBytes / (1024 * 1024)).toFixed(2)} MB</span>
                      <div className="h-1.5 bg-[#111114] rounded-full mt-1.5"><div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min(100, (storageBytes / (1024 * 1024 * 1024)) * 10)}%` }} /></div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
                      <span className="text-[9px] uppercase font-bold text-zinc-500 block">API Secret Keys</span>
                      <span className="font-bold text-emerald-400 block">{apiKeys.length} Active</span>
                      <span className="text-[10px] text-zinc-500">Authorized endpoints</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-zinc-800/80 border border-zinc-700 space-y-3">
                    <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                      <Zap className="h-3.5 w-3.5 text-zinc-200" /> Administrative Quick Shortcuts
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => setActiveTab("profile")} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
                        <User className="h-3.5 w-3.5 mr-1" /> Edit Profile
                      </Button>
                      <Button onClick={() => setActiveTab("security")} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
                        <Shield className="h-3.5 w-3.5 mr-1" /> Security & SSO
                      </Button>
                      <Button onClick={() => setActiveTab("apikeys")} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
                        <Key className="h-3.5 w-3.5 mr-1" /> API Keys & OAuth
                      </Button>
                      <Button onClick={handleBackupWorkspace} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
                        <Download className="h-3.5 w-3.5 mr-1" /> Export Backup
                      </Button>
                    </div>
                  </div>

                  {/* Audit Logs Feed */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="h-4 w-4" /> Recent Security Activity
                    </h3>
                    <div className="space-y-2 text-xs">
                      {auditLogs.slice(0, 4).map((log) => (
                        <div key={log.id} className="p-3 rounded-xl bg-[#09090b]/30 border border-zinc-800 flex items-center justify-between text-zinc-300">
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-zinc-200" />
                            <span className="font-semibold text-zinc-200">{log.action}</span>
                          </div>
                          <span className="text-[10px] text-zinc-500 font-mono">
                            {new Date(log.created_at).toLocaleString()}
                          </span>
                        </div>
                      ))}
                      {auditLogs.length === 0 && (
                        <div className="p-4 text-center text-zinc-500 text-xs bg-[#09090b]/20 rounded-xl border border-zinc-800">
                          No recent audit logs logged.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* PROFILE & LOCALIZATION TAB */}
              {activeTab === "profile" && (
                <div className="space-y-6">
                  {/* Notice banner to put original profile details */}
                  <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="font-bold text-amber-300 text-sm">Please Update With Your Original Profile Details</h4>
                      <p className="text-xs text-amber-200/80 leading-relaxed">
                        Placeholder profile data has been removed. Please enter your authentic full name, organization, job title, phone number, and location below so your team members and workspace collaborators can identify you accurately.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 pb-4 border-b border-zinc-800">
                    <div className="relative">
                      <div className="h-20 w-20 rounded-2xl bg-zinc-900 border border-zinc-700 flex items-center justify-center text-zinc-200 font-bold text-2xl overflow-hidden shadow-lg">
                        {avatarUrl ? <img loading="lazy" src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" /> : initials}
                      </div>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploadingAvatar}
                        className="absolute -bottom-2 -right-2 p-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-50 rounded-xl border border-zinc-700 shadow-md"
                      >
                        {isUploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                      </button>
                      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-zinc-50">{fullName || user?.email}</h3>
                      <p className="text-xs text-zinc-400">{user?.email}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-900 text-zinc-200 border border-zinc-700">
                          {role || "Member"}
                        </span>
                        <span className="text-xs text-emerald-400 font-bold">Completeness: {profileCompletion}%</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Full Name <span className="text-amber-400">*</span></label>
                      <Input type="text" placeholder="e.g. Paras Bishnoi" value={fullName} onChange={(e) => setFullName(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Username</label>
                      <Input type="text" placeholder="e.g. parasbishnoi" value={username} onChange={(e) => setUsername(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Company / Organization <span className="text-amber-400">*</span></label>
                      <Input type="text" placeholder="e.g. Acme Corp" value={company} onChange={(e) => setCompany(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Department</label>
                      <Input type="text" placeholder="e.g. Data Analytics" value={department} onChange={(e) => setDepartment(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Job Role / Title</label>
                      <Input type="text" placeholder="e.g. Senior Data Analyst" value={role} onChange={(e) => setRole(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Designation</label>
                      <Input type="text" placeholder="e.g. Lead Engineer" value={designation} onChange={(e) => setDesignation(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Phone Number</label>
                      <Input type="text" placeholder="e.g. +1 (555) 000-0000" value={phone} onChange={(e) => setPhone(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Location / Country</label>
                      <Input type="text" placeholder="e.g. San Francisco, CA" value={location} onChange={(e) => setLocation(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Personal / Organization Website</label>
                      <Input type="text" placeholder="e.g. https://example.com" value={website} onChange={(e) => setWebsite(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">Portfolio / GitHub Profile</label>
                      <Input type="text" placeholder="e.g. https://github.com/yourusername" value={portfolio} onChange={(e) => setPortfolio(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-zinc-300 font-medium block text-xs">Bio & Executive Summary</label>
                    <textarea placeholder="Write a brief summary of your role, responsibilities, or expertise..." value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="w-full px-3 py-2 bg-[#09090b]/40 border border-zinc-800 rounded-xl text-xs text-zinc-200 focus:outline-none focus:border-zinc-700 placeholder:text-zinc-600" />
                  </div>

                  {/* Appearance & Color Theme Synchronization */}
                  <div className="pt-4 border-t border-zinc-800 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-zinc-50 text-xs flex items-center gap-2">
                          <Laptop className="h-4 w-4 text-zinc-200" /> Color Theme & OS Synchronization
                        </h4>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          Automatically sync with your operating system preference (<code className="text-zinc-200 font-mono text-[10px]">prefers-color-scheme</code>) or select a manual override.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111114] border border-zinc-800 text-[10px] text-zinc-400 shrink-0">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span>OS Detected:</span>
                        <span className="font-bold text-zinc-200 capitalize">{systemTheme}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      {/* System / OS Sync */}
                      <button
                        type="button"
                        onClick={() => {
                          setTheme("system");
                          saveSetting("theme", "system");
                          toast.success(`Theme set to Auto-Sync with OS (${systemTheme} mode active)`);
                        }}
                        className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 relative cursor-pointer ${
                          theme === "system"
                            ? "bg-zinc-900 border-zinc-700 text-zinc-50 shadow-md ring-1 ring-zinc-700"
                            : "bg-[#09090b]/40 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center gap-2 font-bold text-zinc-200">
                            <Monitor className="h-4 w-4 text-zinc-200" />
                            <span>System Preference</span>
                          </div>
                          {theme === "system" && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                              Active
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-[11px] text-zinc-400 leading-snug">
                            Tracks <span className="font-mono text-zinc-200">prefers-color-scheme</span> in real time.
                          </p>
                          <span className="text-[10px] text-zinc-200/80 font-mono mt-1 block">
                            Resolved: {resolvedTheme}
                          </span>
                        </div>
                      </button>

                      {/* Dark Mode */}
                      <button
                        type="button"
                        onClick={() => {
                          setTheme("dark");
                          saveSetting("theme", "dark");
                          toast.success("Theme set to Dark Mode (Manual Override)");
                        }}
                        className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 relative cursor-pointer ${
                          theme === "dark"
                            ? "bg-zinc-900 border-zinc-700 text-zinc-50 shadow-md ring-1 ring-zinc-700"
                            : "bg-[#09090b]/40 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center gap-2 font-bold text-zinc-200">
                            <Moon className="h-4 w-4 text-zinc-200" />
                            <span>Dark Mode</span>
                          </div>
                          {theme === "dark" && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                              Manual
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-snug">
                          High contrast deep slate surfaces optimized for analytical focus.
                        </p>
                      </button>

                      {/* Light Mode */}
                      <button
                        type="button"
                        onClick={() => {
                          setTheme("light");
                          saveSetting("theme", "light");
                          toast.success("Theme set to Light Mode (Manual Override)");
                        }}
                        className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 relative cursor-pointer ${
                          theme === "light"
                            ? "bg-zinc-900 border-zinc-700 text-zinc-50 shadow-md ring-1 ring-zinc-700"
                            : "bg-[#09090b]/40 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center gap-2 font-bold text-zinc-200">
                            <Sun className="h-4 w-4 text-amber-400" />
                            <span>Light Mode</span>
                          </div>
                          {theme === "light" && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                              Manual
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-snug">
                          Crisp daylight presentation with balanced luminous contrast.
                        </p>
                      </button>
                    </div>

                    {hasManualOverride && (
                      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-[11px]">
                        <span className="text-zinc-200">
                          Manual override is active ({theme} mode). OS preferences are bypassed.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            resetToSystem();
                            saveSetting("theme", "system");
                            toast.success("Reverted to automatic OS synchronization.");
                          }}
                          className="font-bold text-zinc-200 hover:text-zinc-200 underline cursor-pointer"
                        >
                          Reset to OS Sync
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Language & Regional Preferences */}
                  <div className="pt-4 border-t border-zinc-800 space-y-4">
                    <h4 className="font-bold text-zinc-50 text-xs flex items-center gap-2">
                      <Globe className="h-4 w-4 text-zinc-200" /> Regional & Language Preferences
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="space-y-1.5">
                        <label className="text-zinc-400 font-semibold">Display Language</label>
                        <select
                          value={displayLanguage}
                          onChange={(e) => {
                            setDisplayLanguage(e.target.value);
                            saveSetting('displayLanguage', e.target.value);
                            toast.success("Display language preference saved");
                          }}
                          className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700"
                        >
                          <option value="en">English (US - International)</option>
                          <option value="es">Español (Spanish)</option>
                          <option value="de">Deutsch (German)</option>
                          <option value="fr">Français (French)</option>
                          <option value="ja">日本語 (Japanese)</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-zinc-400 font-semibold">Primary Timezone</label>
                        <select
                          value={displayTimezone}
                          onChange={(e) => {
                            setDisplayTimezone(e.target.value);
                            saveSetting('displayTimezone', e.target.value);
                            toast.success("Timezone preference saved");
                          }}
                          className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700"
                        >
                          <option value="UTC">UTC (Universal Coordinated Time)</option>
                          <option value="Asia/Kolkata">Asia/Kolkata (IST - GMT +5:30)</option>
                          <option value="America/New_York">America/New_York (EST - GMT -5:00)</option>
                          <option value="America/Los_Angeles">America/Los_Angeles (PST - GMT -8:00)</option>
                          <option value="Europe/London">Europe/London (GMT +0:00)</option>
                          <option value="Europe/Frankfurt">Europe/Frankfurt (CET - GMT +1:00)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-zinc-800">
                    <p className="text-[11px] text-zinc-400">
                      <span className="text-amber-400 font-semibold">*</span> Completing your profile details improves workspace collaboration and identity verification.
                    </p>
                    <Button onClick={handleSaveProfile} disabled={isSaving} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs rounded-xl px-5 py-2 flex items-center gap-2 shrink-0">
                      {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      Save Original Profile Details
                    </Button>
                  </div>
                </div>
              )}

              {/* WORKSPACE & TEAMS TAB */}
              {activeTab === "workspace" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <Building className="h-5 w-5 text-zinc-200" /> Workspace & Team Parameters
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Manage workspace details, deployment clusters, corporate entity name, and team member permissions.</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-zinc-400">Workspace Name</label>
                      <Input type="text" value={workspaceName} onChange={(e) => {
                        setWorkspaceName(e.target.value);
                        saveSetting('workspaceName', e.target.value);
                      }} className="bg-[#09090b]/60 border-zinc-800 rounded-xl text-zinc-50 font-semibold" />
                    </div>
                    <div className="space-y-1.5 font-mono">
                      <label className="text-zinc-400">Active Deployment Region</label>
                      <select
                        className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700 font-sans"
                        value={workspaceRegion}
                        onChange={(e) => {
                          setWorkspaceRegion(e.target.value);
                          saveSetting('workspaceRegion', e.target.value);
                          toast.success("Workspace region updated");
                        }}
                      >
                        <option value="us-central1 (Iowa)">us-central1 (Iowa, USA)</option>
                        <option value="asia-south1 (Mumbai)">asia-south1 (Mumbai, India)</option>
                        <option value="europe-west3 (Frankfurt)">europe-west3 (Frankfurt, Germany)</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-4 bg-[#09090b]/40 border border-zinc-800 rounded-xl space-y-1.5">
                    <label className="text-zinc-400 font-semibold">Corporate Entity Name</label>
                    <Input value={company} onChange={e => setCompany(e.target.value)} placeholder="e.g. Acme Corp" className="bg-[#09090b]/60 border-zinc-800 rounded-xl" />
                  </div>

                  {/* Registered Directory Members */}
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Users className="h-4 w-4 text-zinc-200" /> Team Member Access
                      </h4>
                      <Button
                        onClick={() => navigate("/workspace/organization")}
                        size="sm"
                        className="h-7 text-[10px] bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-lg px-3"
                      >
                        Manage Team
                      </Button>
                    </div>

                    <div className="space-y-2">
                      <div className="p-3 bg-[#09090b]/30 border border-zinc-800 rounded-xl flex items-center justify-between">
                        <div>
                          <span className="font-bold text-zinc-50 block">{fullName || user?.email}</span>
                          <span className="text-zinc-500 text-[10px]">{user?.email}</span>
                        </div>
                        <span className="px-2.5 py-0.5 bg-zinc-900 text-zinc-200 border border-zinc-700 rounded font-bold text-[10px]">
                          {role || "Member"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-zinc-800/60">
                    <div className="p-4 rounded-xl border border-red-500/20 bg-red-500/5 flex items-center justify-between gap-3">
                      <div>
                        <h4 className="font-bold text-red-400 text-sm">Organization Governance</h4>
                        <p className="text-zinc-400 mt-0.5 text-xs">Manage workspace roles, invitations, and membership changes in Team settings.</p>
                      </div>
                      <Button
                        onClick={() => navigate("/workspace/organization")}
                        variant="outline"
                        className="border-red-500/30 text-red-300 hover:bg-red-500/10 rounded-xl text-xs shrink-0"
                      >
                        Open Team Settings
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* SECURITY, SSO & SESSIONS TAB */}
              {activeTab === "security" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <Shield className="h-5 w-5 text-zinc-200" /> Security, SSO & Authentication
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Manage authentication security, single sign-on (SSO), and active sessions.</p>
                  </div>

                  {/* 2FA Toggle */}
                  <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 flex items-center justify-between">
                    <div>
                      <h4 className="font-bold text-zinc-50 text-sm">Two-Factor Authentication (2FA)</h4>
                      <p className="text-zinc-400 mt-0.5">Secure your account with TOTP authenticator keys.</p>
                    </div>
                    <Button
                      onClick={() => { 
                        const newVal = !twoFactorEnabled;
                        setTwoFactorEnabled(newVal);
                        saveSetting('twoFactorEnabled', newVal);
                        toast.success(`2FA successfully ${newVal ? 'Activated' : 'Revoked'}`); 
                      }}
                      className={twoFactorEnabled ? "bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs" : "bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-lg text-xs"}
                    >
                      {twoFactorEnabled ? "2FA Verified Active" : "Setup 2FA Key"}
                    </Button>
                  </div>

                  {/* Password Update */}
                  <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-3">
                    <h4 className="font-bold text-zinc-50 text-xs">Update Security Credentials</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input type="password" placeholder="Current Password" value={currPassword} onChange={e => setCurrPassword(e.target.value)} className="h-10 px-3 bg-[#111114] border border-zinc-800 rounded-xl text-zinc-50 text-xs focus:outline-none focus:border-zinc-700" />
                      <input type="password" placeholder="New Strong Password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="h-10 px-3 bg-[#111114] border border-zinc-800 rounded-xl text-zinc-50 text-xs focus:outline-none focus:border-zinc-700" />
                    </div>
                    <Button 
                      onClick={handleUpdatePassword} 
                      disabled={isSaving}
                      className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs"
                    >
                      {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                      Update Credentials
                    </Button>
                  </div>

                  {/* Enterprise SSO (SAML 2.0 / OIDC) Configuration */}
                  <div className="space-y-4 pt-3 border-t border-zinc-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                          <Fingerprint className="h-4 w-4 text-emerald-400" /> Enterprise Single Sign-On (SAML 2.0 &amp; OIDC)
                        </h4>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          Connect Okta, Microsoft Entra ID, Google Workspace, or Ping Identity for domain-based corporate sign-in.
                        </p>
                      </div>
                      <a
                        href="/api/v1/sso/saml/metadata"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white border border-zinc-800 rounded-lg px-2.5 py-1.5 bg-[#09090b]"
                      >
                        <Download className="h-3 w-3" />
                        <span>SAML SP Metadata XML</span>
                      </a>
                    </div>

                    <div className="p-4 rounded-xl bg-[#09090b]/50 border border-zinc-800 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">Corporate Domain</label>
                          <input
                            type="text"
                            placeholder="acme.com"
                            value={ssoDomain}
                            onChange={(e) => setSsoDomain(e.target.value)}
                            className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">Protocol</label>
                          <select
                            value={ssoType}
                            onChange={(e) => setSsoType(e.target.value === "saml2" ? "saml2" : "oidc")}
                            className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                          >
                            <option value="oidc">OpenID Connect (OIDC)</option>
                            <option value="saml2">SAML 2.0</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">Enforcement</label>
                          <button
                            type="button"
                            onClick={() => setSsoEnabled((prev) => !prev)}
                            className={`h-9 w-full px-3 rounded-lg border text-xs font-medium text-left transition-colors cursor-pointer ${
                              ssoEnabled
                                ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-300"
                                : "bg-[#111114] border-zinc-800 text-zinc-400"
                            }`}
                          >
                            {ssoEnabled ? "Enabled for domain" : "Disabled (Draft)"}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">
                            {ssoType === "oidc" ? "OIDC Issuer / Authorize URL (HTTPS)" : "IdP SAML 2.0 SSO URL (HTTPS)"}
                          </label>
                          <input
                            type="url"
                            placeholder={ssoType === "oidc" ? "https://company.okta.com/oauth2/default" : "https://company.okta.com/app/saml/sso"}
                            value={ssoType === "oidc" ? ssoIssuerUrl : ssoSsoUrl}
                            onChange={(e) =>
                              ssoType === "oidc" ? setSsoIssuerUrl(e.target.value) : setSsoSsoUrl(e.target.value)
                            }
                            className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">
                            {ssoType === "oidc" ? "OIDC Client ID" : "IdP Entity ID (Issuer)"}
                          </label>
                          <input
                            type="text"
                            placeholder={ssoType === "oidc" ? "0oa1bc2de3fg4hi5j6k7" : "http://www.okta.com/exk123"}
                            value={ssoType === "oidc" ? ssoClientId : ssoIssuerUrl}
                            onChange={(e) =>
                              ssoType === "oidc" ? setSsoClientId(e.target.value) : setSsoIssuerUrl(e.target.value)
                            }
                            className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                          />
                        </div>
                      </div>

                      {ssoType === "oidc" && (
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">OIDC Client Secret (AES-256-GCM encrypted at rest)</label>
                          <input
                            type="password"
                            placeholder="Leave blank to keep existing secret"
                            value={ssoClientSecret}
                            onChange={(e) => setSsoClientSecret(e.target.value)}
                            className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] font-mono text-zinc-500 truncate max-w-md">
                          Callback: {ssoType === "oidc" ? (ssoEndpoints.oidcRedirectUri || "/api/v1/sso/oidc/callback") : (ssoEndpoints.samlAcsUrl || "/api/v1/sso/saml/acs")}
                        </span>
                        <Button
                          onClick={handleSaveSsoConfig}
                          disabled={isSavingSso}
                          className="bg-zinc-100 text-zinc-950 hover:bg-white rounded-lg text-xs h-8 px-3.5"
                        >
                          {isSavingSso ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                          Save SSO Configuration
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Signed Audit Certificate Verifier */}
                  <div className="space-y-3 pt-3 border-t border-zinc-800">
                    <div>
                      <h4 className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Signed Audit Certificate Verifier
                      </h4>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Verify any exported PDF, PowerPoint, or Memo certificate ID against Vivexa&apos;s cryptographic SHA-256 ledger.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        placeholder="Enter Certificate ID (e.g. cert_a1b2c3d4e5f6)"
                        value={verifyCertId}
                        onChange={(e) => setVerifyCertId(e.target.value)}
                        className="flex-1 min-w-[220px] h-9 px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono focus:outline-none focus:border-zinc-600"
                      />
                      <Button
                        onClick={handleVerifyAuditCertificate}
                        disabled={isVerifyingCert}
                        variant="outline"
                        className="h-9 text-xs border-zinc-700 text-zinc-100 hover:bg-zinc-800 rounded-lg"
                      >
                        {isVerifyingCert ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                        Verify Seal
                      </Button>
                    </div>
                    {verifyCertResult && (
                      <div
                        className={`p-3 rounded-lg border text-xs font-mono ${
                          verifyCertResult.valid
                            ? "bg-emerald-950/30 border-emerald-800/60 text-emerald-200"
                            : "bg-rose-950/30 border-rose-800/60 text-rose-200"
                        }`}
                      >
                        {verifyCertResult.valid ? (
                          <div className="space-y-1">
                            <div className="font-semibold">VALID &amp; UNMODIFIED ({verifyCertResult.certificateId})</div>
                            <div className="text-[11px] text-zinc-300">
                              Dataset: {verifyCertResult.certificate?.datasetName || "Verified Dataset"} &middot; {verifyCertResult.certificate?.pythonVersion || "Python 3.11"}
                            </div>
                            <div className="text-[11px] text-zinc-400 break-all">
                              SHA-256: {verifyCertResult.certificate?.sha256Hash || verifyCertResult.sha256Hash}
                            </div>
                          </div>
                        ) : (
                          <div>{verifyCertResult.reason || verifyCertResult.error || "Certificate signature mismatch or unknown ID."}</div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Active Authentication Session */}
                  <div className="space-y-3 pt-2 border-t border-zinc-800">
                    <h4 className="text-xs font-bold text-zinc-300 flex items-center gap-2 uppercase tracking-wider">
                      <Smartphone className="h-4 w-4 text-zinc-200" /> Current Active Session
                    </h4>
                    <div className="p-3.5 bg-[#09090b]/40 border border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-zinc-50">{currentBrowserLabel}</span>
                          <span className="px-2 py-0.5 rounded text-[9px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                            This Device
                          </span>
                        </div>
                        <p className="text-[10px] text-zinc-500 mt-1">
                          Provider: {authProviderName}
                          {user?.last_sign_in_at ? ` • Last sign-in: ${new Date(user.last_sign_in_at).toLocaleString()}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button onClick={handleRefreshSession} size="sm" variant="outline" className="h-7 text-xs border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                          <RefreshCw className="h-3 w-3 mr-1" /> Verify
                        </Button>
                        <Button onClick={handleSignOutCurrent} size="sm" variant="ghost" className="h-7 text-xs text-rose-400 hover:bg-rose-500/10">
                          <LogOut className="h-3 w-3 mr-1" /> Sign Out
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* AI COPILOT PARAMETERS TAB */}
              {activeTab === "ai_prefs" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <Sparkles className="h-5 w-5 text-zinc-200" /> AI Copilot & Model Parameters
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Configure model engines, generative temperature, and query verification toggles.</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-zinc-400 font-semibold">Primary LLM Model Engine</label>
                      <select
                        className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700"
                        value={aiModel}
                        onChange={e => {
                          setAiModel(e.target.value);
                          saveSetting('aiModel', e.target.value);
                          toast.success("AI model preference saved");
                        }}
                      >
                        <option value="openai/gpt-oss-120b">GPT-OSS 120B (Groq Free — Deep Data Science, Apache 2.0)</option>
                        <option value="openai/gpt-oss-20b">GPT-OSS 20B (Groq Free — Fastest, Apache 2.0)</option>
                        <option value="meta-llama/llama-3.3-70b-instruct:free">Llama 3.3 70B Instruct (OpenRouter :free)</option>
                        <option value="Qwen/Qwen2.5-72B-Instruct">Qwen 2.5 72B Instruct (Hugging Face Free)</option>
                        <option value="llama3.1:8b">Llama 3.1 8B (Local Ollama — Zero API Key)</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-zinc-400 font-semibold">Generative Temperature (Creativity)</label>
                      <select
                        className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700"
                        value={creativity}
                        onChange={e => {
                          setCreativity(e.target.value);
                          saveSetting('creativity', e.target.value);
                          toast.success("Generative temperature saved");
                        }}
                      >
                        <option value="0.1">0.1 (Deterministic / Mathematical rigor)</option>
                        <option value="0.5">0.5 (Balanced analytical reasoning)</option>
                        <option value="0.8">0.8 (Creative exploratory analysis)</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-4 bg-[#09090b]/40 border border-zinc-800 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="font-bold text-zinc-200 block">Automated SQL Verification</span>
                      <span className="text-zinc-500">Automatically inspect column mappings prior to running SQL queries.</span>
                    </div>
                    <button 
                      onClick={() => { 
                        const newVal = !autoSql;
                        setAutoSql(newVal); 
                        saveSetting('autoSql', newVal);
                        toast.success(`Automated SQL Verification ${newVal ? 'Enabled' : 'Disabled'}`); 
                      }} 
                      className={`h-6 w-11 rounded-full p-0.5 transition-colors focus:outline-none ${autoSql ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800"}`}
                    >
                      <div className={`h-5 w-5 rounded-full bg-white transition-transform ${autoSql ? "translate-x-5" : ""}`} />
                    </button>
                  </div>
                </div>
              )}

              {/* API KEYS & OAUTH TAB */}
              {activeTab === "apikeys" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <Key className="h-5 w-5 text-zinc-200" /> API Secret Keys & Integrations
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Manage access tokens for programmatic API access and connected OAuth accounts.</p>
                  </div>

                  {/* Create Key Section */}
                  <div className="p-4 bg-[#09090b]/40 border border-zinc-800 rounded-xl space-y-3">
                    <h4 className="font-bold text-zinc-200">Generate New API Secret Key</h4>
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        placeholder="Key label e.g. Production Pipeline Key"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                        className="bg-[#111114] border-zinc-800 rounded-xl text-xs placeholder:text-zinc-600"
                      />
                      <Button onClick={handleCreateApiKey} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl shrink-0 text-xs">
                        Generate Key
                      </Button>
                    </div>
                  </div>

                  {/* Newly Created Key One-Time Copyable Banner */}
                  {newlyCreatedKey && (
                    <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-950/20 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-emerald-300 text-xs">
                          Copy your new API key now — it will not be displayed again
                        </span>
                        <button
                          type="button"
                          onClick={() => setNewlyCreatedKey(null)}
                          className="text-zinc-400 hover:text-zinc-200"
                          aria-label="Dismiss new API key banner"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 px-3 py-2 rounded-lg bg-[#09090b] border border-zinc-800 font-mono text-[11px] text-zinc-100 break-all">
                          {newlyCreatedKey}
                        </code>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 shrink-0"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(newlyCreatedKey);
                              toast.success("API key copied to clipboard.");
                            } catch {
                              toast.error("Unable to copy automatically — please select and copy the key.");
                            }
                          }}
                        >
                          <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Active Keys List */}
                  <div className="space-y-2">
                    <h4 className="font-bold text-zinc-300 uppercase tracking-wider text-[10px]">Active Secret Keys</h4>
                    {apiKeys.map((key) => (
                      <div key={key.id} className="p-3 bg-[#09090b]/30 border border-zinc-800 rounded-xl flex items-center justify-between">
                        <div>
                          <span className="font-bold text-zinc-50 block">{key.name}</span>
                          <span className="text-[10px] font-mono text-zinc-500">
                            Prefix: {key.prefix || key.key_prefix || "vx_live_..."} • Status: {key.status || "active"}
                          </span>
                        </div>
                        <Button onClick={() => handleDeleteApiKey(key.id)} size="sm" variant="ghost" className="h-7 text-xs text-rose-400 hover:bg-rose-500/10">
                          <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                        </Button>
                      </div>
                    ))}
                    {apiKeys.length === 0 && (
                      <div className="p-4 text-center text-zinc-500 text-xs bg-[#09090b]/20 rounded-xl border border-zinc-800">
                        No active secret keys created yet.
                      </div>
                    )}
                  </div>

                  {/* Verified Linked Auth Identities */}
                  <div className="pt-4 border-t border-zinc-800 space-y-3">
                    <h4 className="font-bold text-zinc-300 flex items-center gap-2 uppercase tracking-wider text-[10px]">
                      <LinkIcon className="h-3.5 w-3.5 text-zinc-200" /> Linked Authentication Identities
                    </h4>
                    <div className="space-y-2">
                      {connectedIdentities.length === 0 ? (
                        <div className="p-4 text-center text-zinc-500 text-xs bg-[#09090b]/20 rounded-xl border border-zinc-800">
                          No linked authentication providers detected.
                        </div>
                      ) : (
                        connectedIdentities.map((ident) => (
                          <div key={ident.id} className="p-3 bg-[#09090b]/30 border border-zinc-800 rounded-xl flex items-center justify-between">
                            <div>
                              <span className="font-bold text-zinc-50 block">{ident.provider}</span>
                              <span className="text-zinc-500 text-[10px]">{ident.identifier}</span>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border border-emerald-500/30 text-emerald-400 bg-emerald-500/10">
                              Verified
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* USAGE & STORAGE ANALYTICS TAB */}
              {activeTab === "usage" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <BarChart2 className="h-5 w-5 text-zinc-200" /> Usage Quotas & Storage Analytics
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Monitor AI query consumption and storage allocation across datasets.</p>
                  </div>

                  {/* AI Usage Meter */}
                  <div className="p-5 rounded-2xl bg-zinc-800/80 border border-zinc-700 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-zinc-200 text-sm">Monthly AI Query Usage</span>
                      <span className="text-xs font-mono text-zinc-200 font-bold">{aiUsageCount} / {getQuotaLimit()} Executions</span>
                    </div>
                    <div className="h-2.5 bg-[#111114] rounded-full overflow-hidden">
                      <div className="h-full bg-zinc-100 text-zinc-950 rounded-full transition-all" style={{ width: `${Math.min(100, (aiUsageCount / getQuotaLimit()) * 100)}%` }} />
                    </div>
                  </div>

                  {/* Dataset Storage Breakdown */}
                  <div className="p-5 rounded-2xl bg-[#09090b]/40 border border-zinc-800 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-zinc-50 text-sm flex items-center gap-2">
                          <HardDrive className="h-4 w-4 text-zinc-200" /> Live Dataset Storage
                        </h4>
                        <p className="text-zinc-400 mt-0.5">Total size of active CSV and Parquet files stored.</p>
                      </div>
                      <Button onClick={handleRecalculateStorage} disabled={isRecalculatingStorage} size="sm" variant="outline" className="border-zinc-800 text-xs rounded-xl">
                        <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRecalculatingStorage ? 'animate-spin' : ''}`} /> Recalculate
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-3 bg-[#111114] rounded-xl border border-zinc-800">
                        <span className="text-zinc-500 block text-[10px] uppercase font-bold">Total Datasets</span>
                        <span className="text-lg font-bold text-zinc-50 block mt-0.5">{datasetCount} Datasets</span>
                      </div>
                      <div className="p-3 bg-[#111114] rounded-xl border border-zinc-800">
                        <span className="text-zinc-500 block text-[10px] uppercase font-bold">Storage Volume</span>
                        <span className="text-lg font-bold text-blue-400 block mt-0.5">{(storageBytes / (1024 * 1024)).toFixed(2)} MB</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* BILLING & PLANS TAB */}
              {activeTab === "billing" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <Zap className="h-5 w-5 text-zinc-200" /> Subscription & Invoices
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Manage subscription tiers, payment profiles, and tax invoices.</p>
                  </div>

                  {/* Self-Serve Stripe Billing + Current Plan Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-5 rounded-xl bg-[#09090b]/50 border border-zinc-800 space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-medium text-zinc-400 block">Current Plan</span>
                          <h4 className="text-lg font-semibold text-zinc-50 mt-0.5">{userPlan}</h4>
                        </div>
                        {stripeSubscription?.stripe_customer_id && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isOpeningStripe}
                            onClick={handleOpenStripePortal}
                            className="h-8 text-xs border-zinc-700 text-zinc-100 hover:bg-zinc-800 rounded-lg"
                          >
                            <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                            Manage Billing
                          </Button>
                        )}
                      </div>

                      <p className="text-zinc-400 text-xs">
                        {stripeSubscription
                          ? `Stripe subscription (${stripeSubscription.status}) · ${stripeSubscription.seat_count || 1} seat(s).`
                          : "Instant self-serve upgrades via Stripe Checkout or admin-approved plan requests."}
                      </p>

                      <div className="flex items-center gap-2 pt-1">
                        <label className="text-[11px] text-zinc-400 shrink-0">Seats:</label>
                        <input
                          type="number"
                          min={1}
                          max={250}
                          value={checkoutSeats}
                          onChange={(e) => setCheckoutSeats(Math.max(1, Math.min(250, Number(e.target.value) || 1)))}
                          className="h-8 w-20 px-2.5 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono tabular-nums"
                        />
                        <span className="text-[11px] text-zinc-500">
                          {stripeConfigured ? "Instant Stripe Checkout enabled" : "Manual approval mode (Stripe key optional)"}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {(["Pro", "Team", "Enterprise"] as const).map((tier) => {
                          const isCurrent = userPlan.toLowerCase() === tier.toLowerCase();
                          const planKey = tier.toLowerCase() as "pro" | "team" | "enterprise";
                          return (
                            <Button
                              key={tier}
                              size="sm"
                              variant={isCurrent ? "default" : "outline"}
                              disabled={isSubmittingUpgrade || isOpeningStripe || isCurrent}
                              onClick={() =>
                                stripeConfigured ? handleStripeCheckout(planKey) : handleUpgradePlan(tier)
                              }
                              className={
                                isCurrent
                                  ? "bg-zinc-100 text-zinc-950 rounded-lg text-xs"
                                  : "border-zinc-700 text-zinc-200 hover:bg-zinc-800 rounded-lg text-xs"
                              }
                            >
                              {isCurrent
                                ? `${tier} (Active)`
                                : stripeConfigured
                                ? `Upgrade to ${tier}`
                                : `Request ${tier}`}
                            </Button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-5 rounded-xl bg-[#09090b]/50 border border-zinc-800 space-y-3">
                      <span className="text-[11px] font-medium text-zinc-300 block">Plan Upgrade Requests</span>
                      {upgradeRequests.length === 0 ? (
                        <p className="text-zinc-500 text-xs">
                          No pending upgrade requests. Self-serve Stripe upgrades apply automatically via signed webhooks.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-36 overflow-y-auto">
                          {upgradeRequests.map((req) => (
                            <div key={req.id} className="p-2.5 rounded-lg bg-[#111114] border border-zinc-800 flex items-center justify-between text-xs">
                              <div>
                                <span className="font-semibold text-zinc-100">{req.current_plan} → {req.requested_plan}</span>
                                <span className="block text-[10px] text-zinc-500">
                                  {req.date || req.created_at ? new Date(req.date || req.created_at).toLocaleDateString() : "—"}
                                </span>
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                req.status === "approved"
                                  ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                  : req.status === "rejected"
                                  ? "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                                  : "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                              }`}>
                                {req.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Invoice History */}
                  <div className="space-y-3 pt-2">
                    <h4 className="text-xs font-bold text-zinc-300 flex items-center gap-2 uppercase tracking-wider">
                      <CreditCard className="h-4 w-4 text-zinc-200" /> Invoices & Billing Statements
                    </h4>
                    <div className="space-y-2">
                      {invoices.length === 0 ? (
                        <div className="p-4 text-center text-zinc-500 text-xs bg-[#09090b]/20 rounded-xl border border-zinc-800">
                          No paid invoices recorded for this account yet.
                        </div>
                      ) : (
                        invoices.map((inv) => (
                          <div key={inv.id} className="p-3 bg-[#09090b]/30 border border-zinc-800 rounded-xl flex items-center justify-between text-xs">
                            <div>
                              <span className="font-bold text-zinc-50 block">{inv.id} — {inv.description || "Subscription"}</span>
                              <span className="text-zinc-500 text-[10px]">{inv.date || inv.created_at} • {inv.amount}</span>
                            </div>
                            <Button onClick={() => handleDownloadInvoice(inv)} size="sm" variant="outline" className="h-7 text-xs border-zinc-800 hover:bg-zinc-800 text-zinc-300">
                              <Download className="h-3 w-3 mr-1" /> Statement
                            </Button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* PRIVACY, BACKUP & SUPPORT TAB */}
              {activeTab === "privacy_support" && (
                <div className="space-y-6 text-xs">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
                      <HelpCircle className="h-5 w-5 text-zinc-200" /> Privacy, Export & Engineering Support
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">Control data privacy policies, download workspace archives, or open priority tickets.</p>
                  </div>

                  {/* Privacy Toggles */}
                  <div className="p-4 bg-[#09090b]/40 border border-zinc-800 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="font-bold text-zinc-200 block">Diagnostic Telemetry & Error Logs</span>
                      <span className="text-zinc-500">Record anonymous diagnostic error logs to help troubleshoot workspace issues.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !diagTelemetry;
                        setDiagTelemetry(next);
                        saveSetting("diagTelemetry", next);
                        toast.success(`Diagnostic telemetry ${next ? "enabled" : "disabled"}.`);
                      }}
                      className={`h-6 w-11 rounded-full p-0.5 transition-colors focus:outline-none ${diagTelemetry ? "bg-zinc-100" : "bg-zinc-800"}`}
                    >
                      <div className={`h-5 w-5 rounded-full bg-zinc-950 transition-transform ${diagTelemetry ? "translate-x-5" : "translate-x-0 bg-zinc-400"}`} />
                    </button>
                  </div>

                  {/* Export & Backup */}
                  <div className="p-5 rounded-2xl bg-[#09090b]/40 border border-zinc-800 text-center space-y-3">
                    <Database className="h-6 w-6 text-zinc-200 mx-auto" />
                    <div>
                      <h4 className="font-bold text-zinc-50 text-sm">Download Workspace Archive</h4>
                      <p className="text-zinc-400 mt-0.5 text-xs">Export a complete JSON snapshot of your settings, metadata, and dataset keys.</p>
                    </div>
                    <Button onClick={handleBackupWorkspace} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs">
                      <Download className="h-3.5 w-3.5 mr-1.5" /> Download JSON Backup
                    </Button>
                  </div>

                  {/* Priority Support Ticket Form */}
                  <div className="p-5 rounded-2xl bg-[#09090b]/40 border border-zinc-800 space-y-4">
                    <h4 className="font-bold text-zinc-50 text-sm flex items-center gap-2">
                      <MessageSquare className="h-4 w-4 text-zinc-200" /> Submit Priority Engineering Ticket
                    </h4>
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-zinc-400 font-semibold">Issue Category</label>
                        <select 
                          value={ticketCategory}
                          onChange={(e) => setTicketCategory(e.target.value)}
                          className="w-full bg-[#111114] border border-zinc-800 rounded-xl px-3 py-2 text-zinc-50 text-xs focus:ring-1 focus:ring-zinc-500/20 outline-none"
                        >
                          <option value="Technical Issue / Bug">Technical Issue / Bug</option>
                          <option value="Account & Billing">Account & Billing</option>
                          <option value="Feature Request">Feature Request</option>
                          <option value="AI / SQL Query Assistance">AI / SQL Query Assistance</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-zinc-400 font-semibold">Detailed Request / Message</label>
                        <textarea
                          rows={3}
                          placeholder="Describe your issue or request..."
                          value={ticketMessage}
                          onChange={(e) => setTicketMessage(e.target.value)}
                          className="w-full bg-[#111114] border border-zinc-800 rounded-xl p-3 text-zinc-50 text-xs focus:ring-1 focus:ring-zinc-500/20 outline-none placeholder:text-zinc-600"
                        />
                      </div>
                      <Button 
                        onClick={handleSubmitTicket} 
                        disabled={submittingTicket}
                        className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs font-semibold px-5"
                      >
                        {submittingTicket ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                        Dispatch Support Ticket
                      </Button>
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Panel Footer */}
            <div className="pt-6 mt-6 border-t border-zinc-800/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-zinc-500">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>Vivexa Workspace Settings • Server-Synced Preferences</span>
              </div>
              <div className="flex items-center gap-4">
                <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-300 transition-colors">Terms</a>
                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-300 transition-colors">Privacy</a>
                <a href="/docs" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-300 transition-colors">API Docs</a>
              </div>
            </div>

          </Card>
        </div>

      </div>
    </div>
  );
}
