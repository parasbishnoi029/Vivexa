import {
  Sparkles,
  Key,
  BarChart2,
  Zap,
  HelpCircle,
  HardDrive,
  Database,
  Download,
  ExternalLink,
  CreditCard,
  MessageSquare,
  RefreshCw,
  Trash2,
  Copy,
  X,
  Link as LinkIcon,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { getQuotaLimit } from "@/lib/telemetry";

interface ApiKeysPrefsUsageBillingTabsProps {
  activeTab: string;
  saveSetting: (key: string, value: any) => void;

  aiModel: string;
  setAiModel: (v: string) => void;
  creativity: string;
  setCreativity: (v: string) => void;
  autoSql: boolean;
  setAutoSql: (v: boolean) => void;

  newKeyName: string;
  setNewKeyName: (v: string) => void;
  handleCreateApiKey: () => void;
  newlyCreatedKey: string | null;
  setNewlyCreatedKey: (v: string | null) => void;
  apiKeys: any[];
  handleDeleteApiKey: (id: string) => void;
  connectedIdentities: { id: string; provider: string; identifier: string; connected: boolean }[];

  aiUsageCount: number;
  storageBytes: number;
  datasetCount: number;
  isRecalculatingStorage: boolean;
  handleRecalculateStorage: () => void;

  userPlan: string;
  stripeConfigured: boolean;
  stripeSubscription: any;
  checkoutSeats: number;
  setCheckoutSeats: (v: number) => void;
  isOpeningStripe: boolean;
  isSubmittingUpgrade: boolean;
  handleOpenStripePortal: () => void;
  handleStripeCheckout: (plan: "pro" | "team" | "enterprise") => void;
  handleUpgradePlan: (planName: string) => void;
  upgradeRequests: any[];
  invoices: any[];
  handleDownloadInvoice: (inv: any) => void;

  diagTelemetry: boolean;
  setDiagTelemetry: (v: boolean) => void;
  handleBackupWorkspace: () => void;
  ticketCategory: string;
  setTicketCategory: (v: string) => void;
  ticketMessage: string;
  setTicketMessage: (v: string) => void;
  submittingTicket: boolean;
  handleSubmitTicket: () => void;
}

export function ApiKeysPrefsUsageBillingTabs(props: ApiKeysPrefsUsageBillingTabsProps) {
  const {
    activeTab,
    saveSetting,
    aiModel,
    setAiModel,
    creativity,
    setCreativity,
    autoSql,
    setAutoSql,
    newKeyName,
    setNewKeyName,
    handleCreateApiKey,
    newlyCreatedKey,
    setNewlyCreatedKey,
    apiKeys,
    handleDeleteApiKey,
    connectedIdentities,
    aiUsageCount,
    storageBytes,
    datasetCount,
    isRecalculatingStorage,
    handleRecalculateStorage,
    userPlan,
    stripeConfigured,
    stripeSubscription,
    checkoutSeats,
    setCheckoutSeats,
    isOpeningStripe,
    isSubmittingUpgrade,
    handleOpenStripePortal,
    handleStripeCheckout,
    handleUpgradePlan,
    upgradeRequests,
    invoices,
    handleDownloadInvoice,
    diagTelemetry,
    setDiagTelemetry,
    handleBackupWorkspace,
    ticketCategory,
    setTicketCategory,
    ticketMessage,
    setTicketMessage,
    submittingTicket,
    handleSubmitTicket,
  } = props;

  if (activeTab === "ai_prefs") {
    return (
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
              onChange={(e) => {
                setAiModel(e.target.value);
                saveSetting("aiModel", e.target.value);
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
              onChange={(e) => {
                setCreativity(e.target.value);
                saveSetting("creativity", e.target.value);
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
              saveSetting("autoSql", newVal);
              toast.success(`Automated SQL Verification ${newVal ? "Enabled" : "Disabled"}`);
            }}
            className={`h-6 w-11 rounded-full p-0.5 transition-colors focus:outline-none ${autoSql ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800"}`}
          >
            <div className={`h-5 w-5 rounded-full bg-white transition-transform ${autoSql ? "translate-x-5" : ""}`} />
          </button>
        </div>
      </div>
    );
  }

  if (activeTab === "apikeys") {
    return (
      <div className="space-y-6 text-xs">
        <div>
          <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
            <Key className="h-5 w-5 text-zinc-200" /> API Secret Keys & Integrations
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">Manage access tokens for programmatic API access and connected OAuth accounts.</p>
        </div>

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
    );
  }

  if (activeTab === "usage") {
    return (
      <div className="space-y-6 text-xs">
        <div>
          <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
            <BarChart2 className="h-5 w-5 text-zinc-200" /> Usage Quotas & Storage Analytics
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">Monitor AI query consumption and storage allocation across datasets.</p>
        </div>

        <div className="p-5 rounded-2xl bg-zinc-800/80 border border-zinc-700 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-zinc-200 text-sm">Monthly AI Query Usage</span>
            <span className="text-xs font-mono text-zinc-200 font-bold">
              {aiUsageCount} / {getQuotaLimit()} Executions
            </span>
          </div>
          <div className="h-2.5 bg-[#111114] rounded-full overflow-hidden">
            <div className="h-full bg-zinc-100 text-zinc-950 rounded-full transition-all" style={{ width: `${Math.min(100, (aiUsageCount / getQuotaLimit()) * 100)}%` }} />
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#09090b]/40 border border-zinc-800 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-bold text-zinc-50 text-sm flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-zinc-200" /> Live Dataset Storage
              </h4>
              <p className="text-zinc-400 mt-0.5">Total size of active CSV and Parquet files stored.</p>
            </div>
            <Button onClick={handleRecalculateStorage} disabled={isRecalculatingStorage} size="sm" variant="outline" className="border-zinc-800 text-xs rounded-xl">
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRecalculatingStorage ? "animate-spin" : ""}`} /> Recalculate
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
    );
  }

  if (activeTab === "billing") {
    return (
      <div className="space-y-6 text-xs">
        <div>
          <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
            <Zap className="h-5 w-5 text-zinc-200" /> Subscription & Invoices
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">Manage subscription tiers, payment profiles, and tax invoices.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-[#09090b]/50 border border-zinc-800 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[11px] font-medium text-zinc-400 block">Current Plan</span>
                <h4 className="text-lg font-semibold text-zinc-50 mt-0.5">{userPlan}</h4>
              </div>
              {stripeSubscription?.stripe_customer_id && (
                <Button size="sm" variant="outline" disabled={isOpeningStripe} onClick={handleOpenStripePortal} className="h-8 text-xs border-zinc-700 text-zinc-100 hover:bg-zinc-800 rounded-lg">
                  <ExternalLink className="h-3.5 w-3.5 mr-1.5" /> Manage Billing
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
                    onClick={() => (stripeConfigured ? handleStripeCheckout(planKey) : handleUpgradePlan(tier))}
                    className={
                      isCurrent
                        ? "bg-zinc-100 text-zinc-950 rounded-lg text-xs"
                        : "border-zinc-700 text-zinc-200 hover:bg-zinc-800 rounded-lg text-xs"
                    }
                  >
                    {isCurrent ? `${tier} (Active)` : stripeConfigured ? `Upgrade to ${tier}` : `Request ${tier}`}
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
                      <span className="font-semibold text-zinc-100">
                        {req.current_plan} → {req.requested_plan}
                      </span>
                      <span className="block text-[10px] text-zinc-500">
                        {req.date || req.created_at ? new Date(req.date || req.created_at).toLocaleDateString() : "—"}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        req.status === "approved"
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          : req.status === "rejected"
                          ? "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                          : "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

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
                    <span className="font-bold text-zinc-50 block">
                      {inv.id} — {inv.description || "Subscription"}
                    </span>
                    <span className="text-zinc-500 text-[10px]">
                      {inv.date || inv.created_at} • {inv.amount}
                    </span>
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
    );
  }

  if (activeTab === "privacy_support") {
    return (
      <div className="space-y-6 text-xs">
        <div>
          <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-zinc-200" /> Privacy, Export & Engineering Support
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">Control data privacy policies, download workspace archives, or open priority tickets.</p>
        </div>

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
            <Button onClick={handleSubmitTicket} disabled={submittingTicket} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs font-semibold px-5">
              {submittingTicket ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Dispatch Support Ticket
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
