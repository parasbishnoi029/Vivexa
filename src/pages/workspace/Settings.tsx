import { useMemo } from "react";
import {
  User,
  Shield,
  Building,
  Key,
  BarChart2,
  Zap,
  Sparkles,
  Download,
  LayoutDashboard,
  HelpCircle,
  Search,
  Loader2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useWorkspaceSettings } from "@/hooks/useWorkspaceSettings";
import { ProfileAndWorkspaceTabs } from "@/components/workspace/settings/ProfileAndWorkspaceTabs";
import { SecuritySsoAuditTab } from "@/components/workspace/settings/SecuritySsoAuditTab";
import { ApiKeysPrefsUsageBillingTabs } from "@/components/workspace/settings/ApiKeysPrefsUsageBillingTabs";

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

export default function WorkspaceSettings() {
  const s = useWorkspaceSettings();

  const filteredTabs = useMemo(() => {
    if (!s.tabSearchQuery.trim()) return TABS;
    const q = s.tabSearchQuery.toLowerCase();
    return TABS.filter((t) => t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
  }, [s.tabSearchQuery]);

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-8">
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
          <Button onClick={s.handleBackupWorkspace} variant="outline" className="border-zinc-800 bg-[#09090b]/40 text-xs text-zinc-200 hover:bg-[#111114] rounded-xl">
            <Download className="h-3.5 w-3.5 mr-1.5 text-zinc-200" /> Export Backup
          </Button>
          <Button onClick={s.handleSaveProfile} disabled={s.isSaving} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs rounded-xl px-5">
            {s.isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null} Save Changes
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-1 space-y-3 bg-[#111114] p-3 rounded-2xl border border-zinc-800/60 backdrop-blur-xl max-h-[780px] overflow-y-auto">
          <div className="relative mb-2">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search settings..."
              value={s.tabSearchQuery}
              onChange={(e) => s.setTabSearchQuery(e.target.value)}
              className="w-full bg-[#09090b]/80 border border-zinc-800/80 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
            />
          </div>

          <div className="space-y-1">
            {filteredTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = s.activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => s.setActiveTab(tab.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all ${
                    isActive ? "bg-zinc-100 text-zinc-950 shadow-lg font-semibold" : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-zinc-950" : "text-zinc-400"}`} />
                    <span className="truncate">{tab.label}</span>
                  </div>
                  {tab.badge && (
                    <span
                      className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                        isActive ? "bg-zinc-900/15 text-zinc-950" : "bg-zinc-800 text-zinc-200 border border-zinc-700/60"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {filteredTabs.length === 0 && (
            <div className="p-4 text-center text-xs text-zinc-500">No matching settings found.</div>
          )}
        </div>

        <div className="lg:col-span-3">
          <Card className="bg-[#111114] border-zinc-800/60 backdrop-blur-xl shadow-2xl p-6 min-h-[620px] flex flex-col justify-between">
            <div className="space-y-6">
              {(s.activeTab === "overview" || s.activeTab === "profile" || s.activeTab === "workspace") && (
                <ProfileAndWorkspaceTabs
                  activeTab={s.activeTab}
                  setActiveTab={s.setActiveTab}
                  navigate={s.navigate}
                  user={s.user}
                  initials={s.initials}
                  userPlan={s.userPlan}
                  storageBytes={s.storageBytes}
                  apiKeysCount={s.apiKeys.length}
                  auditLogs={s.auditLogs}
                  handleBackupWorkspace={s.handleBackupWorkspace}
                  fullName={s.fullName}
                  setFullName={s.setFullName}
                  username={s.username}
                  setUsername={s.setUsername}
                  company={s.company}
                  setCompany={s.setCompany}
                  department={s.department}
                  setDepartment={s.setDepartment}
                  role={s.role}
                  setRole={s.setRole}
                  designation={s.designation}
                  setDesignation={s.setDesignation}
                  phone={s.phone}
                  setPhone={s.setPhone}
                  location={s.location}
                  setLocation={s.setLocation}
                  website={s.website}
                  setWebsite={s.setWebsite}
                  portfolio={s.portfolio}
                  setPortfolio={s.setPortfolio}
                  bio={s.bio}
                  setBio={s.setBio}
                  avatarUrl={s.avatarUrl}
                  isSaving={s.isSaving}
                  isUploadingAvatar={s.isUploadingAvatar}
                  fileInputRef={s.fileInputRef}
                  handleAvatarUpload={s.handleAvatarUpload}
                  handleSaveProfile={s.handleSaveProfile}
                  profileCompletion={s.profileCompletion}
                  theme={s.theme}
                  setTheme={s.setTheme}
                  resolvedTheme={s.resolvedTheme}
                  systemTheme={s.systemTheme}
                  hasManualOverride={s.hasManualOverride}
                  resetToSystem={s.resetToSystem}
                  saveSetting={s.saveSetting}
                  displayLanguage={s.displayLanguage}
                  setDisplayLanguage={s.setDisplayLanguage}
                  displayTimezone={s.displayTimezone}
                  setDisplayTimezone={s.setDisplayTimezone}
                  workspaceName={s.workspaceName}
                  setWorkspaceName={s.setWorkspaceName}
                  workspaceRegion={s.workspaceRegion}
                  setWorkspaceRegion={s.setWorkspaceRegion}
                />
              )}

              {s.activeTab === "security" && (
                <SecuritySsoAuditTab
                  user={s.user}
                  twoFactorEnabled={s.twoFactorEnabled}
                  setTwoFactorEnabled={s.setTwoFactorEnabled}
                  saveSetting={s.saveSetting}
                  currPassword={s.currPassword}
                  setCurrPassword={s.setCurrPassword}
                  newPassword={s.newPassword}
                  setNewPassword={s.setNewPassword}
                  isSaving={s.isSaving}
                  handleUpdatePassword={s.handleUpdatePassword}
                  ssoDomain={s.ssoDomain}
                  setSsoDomain={s.setSsoDomain}
                  ssoType={s.ssoType}
                  setSsoType={s.setSsoType}
                  ssoEnabled={s.ssoEnabled}
                  setSsoEnabled={s.setSsoEnabled}
                  ssoIssuerUrl={s.ssoIssuerUrl}
                  setSsoIssuerUrl={s.setSsoIssuerUrl}
                  ssoSsoUrl={s.ssoSsoUrl}
                  setSsoSsoUrl={s.setSsoSsoUrl}
                  ssoEntityId={s.ssoEntityId}
                  setSsoEntityId={s.setSsoEntityId}
                  ssoCertificatePem={s.ssoCertificatePem}
                  setSsoCertificatePem={s.setSsoCertificatePem}
                  ssoHasCertificate={s.ssoHasCertificate}
                  ssoClientId={s.ssoClientId}
                  setSsoClientId={s.setSsoClientId}
                  ssoClientSecret={s.ssoClientSecret}
                  setSsoClientSecret={s.setSsoClientSecret}
                  ssoGroupRoleMapText={s.ssoGroupRoleMapText}
                  setSsoGroupRoleMapText={s.setSsoGroupRoleMapText}
                  ssoEndpoints={s.ssoEndpoints}
                  isSavingSso={s.isSavingSso}
                  handleSaveSsoConfig={s.handleSaveSsoConfig}
                  verifyCertId={s.verifyCertId}
                  setVerifyCertId={s.setVerifyCertId}
                  verifyCertResult={s.verifyCertResult}
                  isVerifyingCert={s.isVerifyingCert}
                  handleVerifyAuditCertificate={s.handleVerifyAuditCertificate}
                  currentBrowserLabel={s.currentBrowserLabel}
                  authProviderName={s.authProviderName}
                  handleRefreshSession={s.handleRefreshSession}
                  handleSignOutCurrent={s.handleSignOutCurrent}
                />
              )}

              {(s.activeTab === "ai_prefs" ||
                s.activeTab === "apikeys" ||
                s.activeTab === "usage" ||
                s.activeTab === "billing" ||
                s.activeTab === "privacy_support") && (
                <ApiKeysPrefsUsageBillingTabs
                  activeTab={s.activeTab}
                  saveSetting={s.saveSetting}
                  aiModel={s.aiModel}
                  setAiModel={s.setAiModel}
                  creativity={s.creativity}
                  setCreativity={s.setCreativity}
                  autoSql={s.autoSql}
                  setAutoSql={s.setAutoSql}
                  newKeyName={s.newKeyName}
                  setNewKeyName={s.setNewKeyName}
                  handleCreateApiKey={s.handleCreateApiKey}
                  newlyCreatedKey={s.newlyCreatedKey}
                  setNewlyCreatedKey={s.setNewlyCreatedKey}
                  apiKeys={s.apiKeys}
                  handleDeleteApiKey={s.handleDeleteApiKey}
                  connectedIdentities={s.connectedIdentities}
                  aiUsageCount={s.aiUsageCount}
                  storageBytes={s.storageBytes}
                  datasetCount={s.datasetCount}
                  isRecalculatingStorage={s.isRecalculatingStorage}
                  handleRecalculateStorage={s.handleRecalculateStorage}
                  userPlan={s.userPlan}
                  stripeConfigured={s.stripeConfigured}
                  stripeSubscription={s.stripeSubscription}
                  checkoutSeats={s.checkoutSeats}
                  setCheckoutSeats={s.setCheckoutSeats}
                  isOpeningStripe={s.isOpeningStripe}
                  isSubmittingUpgrade={s.isSubmittingUpgrade}
                  handleOpenStripePortal={s.handleOpenStripePortal}
                  handleStripeCheckout={s.handleStripeCheckout}
                  handleUpgradePlan={s.handleUpgradePlan}
                  upgradeRequests={s.upgradeRequests}
                  invoices={s.invoices}
                  handleDownloadInvoice={s.handleDownloadInvoice}
                  diagTelemetry={s.diagTelemetry}
                  setDiagTelemetry={s.setDiagTelemetry}
                  handleBackupWorkspace={s.handleBackupWorkspace}
                  ticketCategory={s.ticketCategory}
                  setTicketCategory={s.setTicketCategory}
                  ticketMessage={s.ticketMessage}
                  setTicketMessage={s.setTicketMessage}
                  submittingTicket={s.submittingTicket}
                  handleSubmitTicket={s.handleSubmitTicket}
                />
              )}
            </div>

            <div className="pt-6 mt-6 border-t border-zinc-800/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-zinc-500">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>Vivexa Workspace Settings • Server-Synced Preferences</span>
              </div>
              <div className="flex items-center gap-4">
                <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-300 transition-colors">
                  Terms
                </a>
                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-300 transition-colors">
                  Privacy
                </a>
                <a href="/docs" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-300 transition-colors">
                  API Docs
                </a>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
