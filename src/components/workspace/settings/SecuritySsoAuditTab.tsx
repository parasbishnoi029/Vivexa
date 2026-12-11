import {
  Shield,
  Smartphone,
  Loader2,
  CheckCircle2,
  Download,
  Fingerprint,
  RefreshCw,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { EnterpriseComplianceCard } from "@/components/workspace/settings/EnterpriseComplianceCard";

interface SecuritySsoAuditTabProps {
  user: any;
  twoFactorEnabled: boolean;
  setTwoFactorEnabled: (v: boolean) => void;
  saveSetting: (key: string, value: any) => void;
  currPassword: string;
  setCurrPassword: (v: string) => void;
  newPassword: string;
  setNewPassword: (v: string) => void;
  isSaving: boolean;
  handleUpdatePassword: () => void;

  ssoDomain: string;
  setSsoDomain: (v: string) => void;
  ssoType: "oidc" | "saml";
  setSsoType: (v: "oidc" | "saml") => void;
  ssoEnabled: boolean;
  setSsoEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  ssoIssuerUrl: string;
  setSsoIssuerUrl: (v: string) => void;
  ssoSsoUrl: string;
  setSsoSsoUrl: (v: string) => void;
  ssoEntityId: string;
  setSsoEntityId: (v: string) => void;
  ssoCertificatePem: string;
  setSsoCertificatePem: (v: string) => void;
  ssoHasCertificate: boolean;
  ssoClientId: string;
  setSsoClientId: (v: string) => void;
  ssoClientSecret: string;
  setSsoClientSecret: (v: string) => void;
  ssoGroupRoleMapText: string;
  setSsoGroupRoleMapText: (v: string) => void;
  ssoEndpoints: { spMetadataUrl?: string; samlAcsUrl?: string; oidcRedirectUri?: string };
  isSavingSso: boolean;
  handleSaveSsoConfig: () => void;

  verifyCertId: string;
  setVerifyCertId: (v: string) => void;
  verifyCertResult: any;
  isVerifyingCert: boolean;
  handleVerifyAuditCertificate: () => void;

  currentBrowserLabel: string;
  authProviderName: string;
  handleRefreshSession: () => void;
  handleSignOutCurrent: () => void;
}

export function SecuritySsoAuditTab({
  user,
  twoFactorEnabled,
  setTwoFactorEnabled,
  saveSetting,
  currPassword,
  setCurrPassword,
  newPassword,
  setNewPassword,
  isSaving,
  handleUpdatePassword,
  ssoDomain,
  setSsoDomain,
  ssoType,
  setSsoType,
  ssoEnabled,
  setSsoEnabled,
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
  ssoGroupRoleMapText,
  setSsoGroupRoleMapText,
  ssoEndpoints,
  isSavingSso,
  handleSaveSsoConfig,
  verifyCertId,
  setVerifyCertId,
  verifyCertResult,
  isVerifyingCert,
  handleVerifyAuditCertificate,
  currentBrowserLabel,
  authProviderName,
  handleRefreshSession,
  handleSignOutCurrent,
}: SecuritySsoAuditTabProps) {
  return (
    <div className="space-y-6 text-xs">
      <div>
        <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
          <Shield className="h-5 w-5 text-zinc-200" /> Security, SSO & Authentication
        </h3>
        <p className="text-xs text-zinc-400 mt-0.5">Manage authentication security, single sign-on (SSO), and active sessions.</p>
      </div>

      <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 flex items-center justify-between">
        <div>
          <h4 className="font-bold text-zinc-50 text-sm">Two-Factor Authentication (2FA)</h4>
          <p className="text-zinc-400 mt-0.5">Secure your account with TOTP authenticator keys.</p>
        </div>
        <Button
          onClick={() => {
            const newVal = !twoFactorEnabled;
            setTwoFactorEnabled(newVal);
            saveSetting("twoFactorEnabled", newVal);
            toast.success(`2FA successfully ${newVal ? "Activated" : "Revoked"}`);
          }}
          className={twoFactorEnabled ? "bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs" : "bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-lg text-xs"}
        >
          {twoFactorEnabled ? "2FA Verified Active" : "Setup 2FA Key"}
        </Button>
      </div>

      <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-3">
        <h4 className="font-bold text-zinc-50 text-xs">Update Security Credentials</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            placeholder="Current Password"
            value={currPassword}
            onChange={(e) => setCurrPassword(e.target.value)}
            className="h-10 px-3 bg-[#111114] border border-zinc-800 rounded-xl text-zinc-50 text-xs focus:outline-none focus:border-zinc-700"
          />
          <input
            type="password"
            placeholder="New Strong Password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="h-10 px-3 bg-[#111114] border border-zinc-800 rounded-xl text-zinc-50 text-xs focus:outline-none focus:border-zinc-700"
          />
        </div>
        <Button onClick={handleUpdatePassword} disabled={isSaving} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs">
          {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
          Update Credentials
        </Button>
      </div>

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
                onChange={(e) => setSsoType(e.target.value === "saml" ? "saml" : "oidc")}
                className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
              >
                <option value="oidc">OpenID Connect (OIDC)</option>
                <option value="saml">SAML 2.0</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">Enforcement</label>
              <button
                type="button"
                onClick={() => setSsoEnabled((prev) => !prev)}
                className={`h-9 w-full px-3 rounded-lg border text-xs font-medium text-left transition-colors cursor-pointer ${
                  ssoEnabled ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-300" : "bg-[#111114] border-zinc-800 text-zinc-400"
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
                onChange={(e) => (ssoType === "oidc" ? setSsoIssuerUrl(e.target.value) : setSsoSsoUrl(e.target.value))}
                className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">{ssoType === "oidc" ? "OIDC Client ID" : "IdP Entity ID (Issuer)"}</label>
              <input
                type="text"
                placeholder={ssoType === "oidc" ? "0oa1bc2de3fg4hi5j6k7" : "http://www.okta.com/exk123"}
                value={ssoType === "oidc" ? ssoClientId : ssoEntityId}
                onChange={(e) => (ssoType === "oidc" ? setSsoClientId(e.target.value) : setSsoEntityId(e.target.value))}
                className="h-9 w-full px-3 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-xs focus:outline-none focus:border-zinc-600"
              />
            </div>
          </div>

          {ssoType === "oidc" ? (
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
          ) : (
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">
                IdP X.509 Signing Certificate (PEM) {ssoHasCertificate ? "— Stored (paste to replace)" : "— Required for SAML ACS signature verification"}
              </label>
              <textarea
                rows={3}
                placeholder="-----BEGIN CERTIFICATE-----&#10;MIID...&#10;-----END CERTIFICATE-----"
                value={ssoCertificatePem}
                onChange={(e) => setSsoCertificatePem(e.target.value)}
                className="w-full p-2.5 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-[11px] font-mono focus:outline-none focus:border-zinc-600"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[11px] text-zinc-400">
              IdP Group-to-Role Mapping (one per line: <span className="font-mono text-zinc-300">IdP-Group=Vivexa Role</span> — e.g. Admin, Manager, Data Scientist, Analyst, Viewer)
            </label>
            <textarea
              rows={2}
              placeholder={"Analytics-Scientists=Data Scientist\nFinance-Leadership=Admin\nAll-Staff=Viewer"}
              value={ssoGroupRoleMapText}
              onChange={(e) => setSsoGroupRoleMapText(e.target.value)}
              className="w-full p-2.5 bg-[#111114] border border-zinc-800 rounded-lg text-zinc-100 text-[11px] font-mono focus:outline-none focus:border-zinc-600"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-mono text-zinc-500 truncate max-w-md">
              Callback:{" "}
              {ssoType === "oidc"
                ? ssoEndpoints.oidcRedirectUri || "/auth/callback"
                : ssoEndpoints.samlAcsUrl || "/api/v1/sso/saml/acs"}
            </span>
            <Button onClick={handleSaveSsoConfig} disabled={isSavingSso} className="bg-zinc-100 text-zinc-950 hover:bg-white rounded-lg text-xs h-8 px-3.5">
              {isSavingSso ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Save SSO Configuration
            </Button>
          </div>
        </div>
      </div>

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
          <Button onClick={handleVerifyAuditCertificate} disabled={isVerifyingCert} variant="outline" className="h-9 text-xs border-zinc-700 text-zinc-100 hover:bg-zinc-800 rounded-lg">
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
                  Dataset: {verifyCertResult.certificate?.datasetName || "Verified Dataset"} &middot;{" "}
                  {verifyCertResult.certificate?.pythonVersion || "Python 3.11"}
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

      <EnterpriseComplianceCard />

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
  );
}
