import { useEffect, useState } from "react";
import { Download, Loader2, ShieldAlert, Send, RefreshCw, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

export function EnterpriseComplianceCard() {
  const token = useAuthStore((s) => s.session?.access_token);

  const [retentionDays, setRetentionDays] = useState<number>(365);
  const [siemProvider, setSiemProvider] = useState<"datadog" | "splunk" | "generic_https">("generic_https");
  const [siemWebhookUrl, setSiemWebhookUrl] = useState("");
  const [siemToken, setSiemToken] = useState("");
  const [hasSiemToken, setHasSiemToken] = useState(false);
  const [siemEnabled, setSiemEnabled] = useState(false);
  const [scimEnabled, setScimEnabled] = useState(false);
  const [hasScimToken, setHasScimToken] = useState(false);
  const [scimTokenOnce, setScimTokenOnce] = useState<string | null>(null);
  const [scimEndpoint, setScimEndpoint] = useState("/api/v1/compliance/scim/v2/Users");

  const [isAdminLocked, setIsAdminLocked] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState<"csv" | "json" | null>(null);
  const [isTestingSiem, setIsTestingSiem] = useState(false);
  const [isEnforcing, setIsEnforcing] = useState(false);

  async function loadComplianceSettings() {
    if (!token) return;
    try {
      const res = await fetch("/api/v1/compliance/settings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 403) {
        setIsAdminLocked(true);
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json.data) {
        setIsAdminLocked(false);
        setRetentionDays(Number(json.data.retentionDays || 365));
        setSiemWebhookUrl(json.data.siemWebhookUrl || "");
        setSiemProvider(
          json.data.siemProvider === "datadog" || json.data.siemProvider === "splunk"
            ? json.data.siemProvider
            : "generic_https"
        );
        setSiemEnabled(Boolean(json.data.siemEnabled));
        setHasSiemToken(Boolean(json.data.hasSiemToken));
        setScimEnabled(Boolean(json.data.scimEnabled));
        setHasScimToken(Boolean(json.data.hasScimToken));
        if (json.data.scimEndpoint) setScimEndpoint(json.data.scimEndpoint);
      }
    } catch {
      // non-fatal
    }
  }

  useEffect(() => {
    loadComplianceSettings();
  }, [token]);

  async function handleExportAuditLogs(format: "csv" | "json") {
    if (!token) {
      toast.error("Sign in as a workspace administrator to export audit logs.");
      return;
    }
    setIsExporting(format);
    try {
      const res = await fetch(`/api/v1/compliance/audit-logs/export?format=${format}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || `Export failed (${res.status}). Admin access required.`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `vivexa-audit-logs-${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Immutable audit logs exported (${format.toUpperCase()}).`);
    } catch (err: any) {
      toast.error(err?.message || "Could not export audit logs.");
    } finally {
      setIsExporting(null);
    }
  }

  async function handleSaveCompliance(rotateScimToken = false) {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await fetch("/api/v1/compliance/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          retentionDays: Math.max(7, Math.min(3650, Number(retentionDays) || 365)),
          siemProvider,
          siemWebhookUrl: siemWebhookUrl.trim(),
          siemToken: siemToken.trim() || undefined,
          siemEnabled,
          scimEnabled,
          rotateScimToken,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Admin privileges required to update compliance settings.");
      }
      setSiemToken("");
      setHasSiemToken(Boolean(json.data?.hasSiemToken));
      setHasScimToken(Boolean(json.data?.hasScimToken));
      if (json.data?.scimTokenOnce) {
        setScimTokenOnce(json.data.scimTokenOnce);
        toast.success("SCIM 2.0 bearer token rotated. Copy it now — it will not be shown again.");
      } else {
        toast.success("Enterprise compliance, retention & SIEM settings saved.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to save compliance settings.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleTestSiem() {
    if (!token) return;
    setIsTestingSiem(true);
    try {
      const res = await fetch("/api/v1/compliance/siem/test", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          siemWebhookUrl: siemWebhookUrl.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "SIEM webhook test rejected.");
      }
      if (json.data?.forwarded) {
        toast.success(`Test event forwarded to SIEM (HTTP ${json.data.status || 200}).`);
      } else {
        toast.info(json.data?.reason || "SIEM destination validated; enable SIEM forwarding & save to dispatch live events.");
      }
    } catch (err: any) {
      toast.error(err?.message || "SIEM test failed.");
    } finally {
      setIsTestingSiem(false);
    }
  }

  async function handleEnforceRetention() {
    if (!token) return;
    setIsEnforcing(true);
    try {
      const res = await fetch("/api/v1/compliance/retention/enforce", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Could not enforce retention policy.");
      }
      toast.success(
        `Retention policy enforced (${json.data?.retentionDays} days · ${json.data?.purgedAuditLogs ?? 0} expired records purged).`
      );
    } catch (err: any) {
      toast.error(err?.message || "Retention enforcement failed.");
    } finally {
      setIsEnforcing(false);
    }
  }

  return (
    <div className="space-y-4 pt-3 border-t border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-emerald-400" />
            Enterprise Compliance, Retention, SIEM &amp; SCIM 2.0
          </h4>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Export immutable SOC 2 / ISO audit trails, enforce workspace retention windows, and connect SIEM or SCIM 2.0 provisioning.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isExporting !== null}
            onClick={() => handleExportAuditLogs("csv")}
            className="h-8 text-[11px] border-zinc-800 bg-[#09090b] text-zinc-200 hover:bg-zinc-800 rounded-lg whitespace-nowrap shrink-0"
          >
            {isExporting === "csv" ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : <Download className="h-3 w-3 mr-1.5" />}
            Export CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isExporting !== null}
            onClick={() => handleExportAuditLogs("json")}
            className="h-8 text-[11px] border-zinc-800 bg-[#09090b] text-zinc-200 hover:bg-zinc-800 rounded-lg whitespace-nowrap shrink-0"
          >
            {isExporting === "json" ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : <Download className="h-3 w-3 mr-1.5" />}
            Export JSON
          </Button>
        </div>
      </div>

      {isAdminLocked ? (
        <div className="p-3 rounded-lg bg-[#09090b]/50 border border-zinc-800 text-[11px] text-zinc-400">
          Admin or Super Admin privileges are required to modify workspace retention, SIEM forwarding, or SCIM 2.0 provisioning.
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-[#09090b]/50 border border-zinc-800 space-y-4">
          {/* Retention Policy Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">Audit Retention Window (Days)</label>
              <input
                type="number"
                min={7}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs font-mono tabular-nums focus:outline-none focus:border-zinc-600"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">SCIM 2.0 Directory Sync</label>
              <button
                type="button"
                onClick={() => setScimEnabled((v) => !v)}
                className={`h-9 w-full px-3 rounded-lg border text-xs font-medium text-left transition-colors cursor-pointer ${
                  scimEnabled
                    ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-300"
                    : "bg-[#111114] border-zinc-800 text-zinc-400"
                }`}
              >
                {scimEnabled ? "SCIM 2.0 Active" : "SCIM 2.0 Disabled"}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleEnforceRetention}
                disabled={isEnforcing}
                className="h-9 flex-1 text-xs border-zinc-700 text-zinc-200 hover:bg-zinc-800 rounded-lg whitespace-nowrap"
              >
                {isEnforcing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
                Enforce Now
              </Button>
            </div>
          </div>

          {/* SIEM Forwarding Row */}
          <div className="pt-3 border-t border-zinc-800/80 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">SIEM Provider</label>
                <select
                  value={siemProvider}
                  onChange={(e) =>
                    setSiemProvider(
                      e.target.value === "datadog" || e.target.value === "splunk" ? e.target.value : "generic_https"
                    )
                  }
                  className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                >
                  <option value="datadog">Datadog Logs (DD-API-KEY)</option>
                  <option value="splunk">Splunk HEC (Splunk Token)</option>
                  <option value="generic_https">Generic HTTPS Webhook</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">SIEM HTTPS Endpoint</label>
                <input
                  type="url"
                  value={siemWebhookUrl}
                  onChange={(e) => setSiemWebhookUrl(e.target.value)}
                  placeholder="https://http-intake.logs.datadoghq.com/api/v2/logs"
                  className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">SIEM Forwarding</label>
                <button
                  type="button"
                  onClick={() => setSiemEnabled((v) => !v)}
                  className={`h-9 w-full px-3 rounded-lg border text-xs font-medium text-left transition-colors cursor-pointer ${
                    siemEnabled
                      ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-300"
                      : "bg-[#111114] border-zinc-800 text-zinc-400"
                  }`}
                >
                  {siemEnabled ? "Enabled (Live Stream)" : "Disabled"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">
                  SIEM API / HEC Token {hasSiemToken ? "(Stored encrypted — leave blank to keep)" : "(AES-256-GCM encrypted at rest)"}
                </label>
                <input
                  type="password"
                  value={siemToken}
                  onChange={(e) => setSiemToken(e.target.value)}
                  placeholder="Enter SIEM token"
                  className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
                />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleTestSiem}
                  disabled={isTestingSiem}
                  className="h-9 text-xs border-zinc-700 text-zinc-200 hover:bg-zinc-800 rounded-lg whitespace-nowrap"
                >
                  {isTestingSiem ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Send className="h-3.5 w-3.5 mr-1.5" />}
                  Test SIEM Event
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleSaveCompliance(false)}
                  disabled={isSaving}
                  className="h-9 text-xs bg-zinc-100 text-zinc-950 hover:bg-white rounded-lg px-4 whitespace-nowrap"
                >
                  {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                  Save Compliance Policy
                </Button>
              </div>
            </div>
          </div>

          {/* SCIM Endpoint & Token Rotation */}
          <div className="pt-3 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="font-mono text-zinc-400 truncate">
              SCIM 2.0 Base: {scimEndpoint} {hasScimToken ? "· Token provisioned" : "· No token yet"}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving}
              onClick={() => handleSaveCompliance(true)}
              className="h-8 text-[11px] border-zinc-700 text-zinc-200 hover:bg-zinc-800 rounded-lg whitespace-nowrap"
            >
              <KeyRound className="h-3 w-3 mr-1.5" />
              Rotate SCIM Token
            </Button>
          </div>

          {scimTokenOnce && (
            <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/60 text-[11px] font-mono text-emerald-200 flex items-center justify-between gap-2">
              <span className="truncate">SCIM Bearer Token (shown once): {scimTokenOnce}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(scimTokenOnce);
                  toast.success("SCIM bearer token copied.");
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-700/60 text-emerald-200 hover:bg-emerald-900/40 shrink-0 cursor-pointer"
              >
                <Copy className="h-3 w-3" /> Copy
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
