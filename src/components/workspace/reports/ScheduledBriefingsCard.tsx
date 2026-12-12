import { useEffect, useState } from "react";
import { CalendarClock, Play, Trash2, CheckCircle2, Mail, Webhook, Plus, Loader2, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface ScheduledBriefing {
  id: string;
  name: string;
  schedule_cadence: "manual" | "daily" | "weekly";
  cron_expression?: string | null;
  timezone?: string;
  dataset_table: string;
  prompt: string;
  webhook_url?: string | null;
  recipient_email?: string | null;
  last_run_at?: string | null;
  last_certificate_id?: string | null;
  last_summary?: string | null;
  last_status: string;
  created_at: string;
}

const CRON_PRESETS = [
  { label: "Monday 8:00 AM (Board)", value: "0 8 * * 1" },
  { label: "Weekdays 8:00 AM", value: "0 8 * * 1-5" },
  { label: "Daily 7:30 AM", value: "30 7 * * *" },
  { label: "1st of Month 9:00 AM", value: "0 9 1 * *" },
  { label: "Custom 5-Field Cron", value: "__custom__" },
];

const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "UTC",
];

interface ScheduledBriefingsCardProps {
  token: string | null | undefined;
  datasets: Array<{ id: string; name: string; lake_table_name?: string }>;
  onBriefingExecuted?: () => void;
}

export function ScheduledBriefingsCard({ token, datasets, onBriefingExecuted }: ScheduledBriefingsCardProps) {
  const [briefings, setBriefings] = useState<ScheduledBriefing[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const [name, setName] = useState("Monday 8:00 AM CFO Board Briefing");
  const [cadence, setCadence] = useState<"weekly" | "daily" | "manual">("weekly");
  const [cronExpression, setCronExpression] = useState("0 8 * * 1");
  const [timezone, setTimezone] = useState("America/New_York");
  const [datasetTable, setDatasetTable] = useState("");
  const [prompt, setPrompt] = useState("Summarize KPIs, top variance drivers, and statistical anomalies for leadership.");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");

  useEffect(() => {
    if (!datasetTable && datasets.length > 0) {
      const first = datasets[0];
      setDatasetTable(first.lake_table_name || first.id.replace(/[^a-zA-Z0-9_]/g, "_"));
    }
  }, [datasets, datasetTable]);

  async function loadBriefings() {
    if (!token) return;
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/briefings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && Array.isArray(json.data?.briefings)) {
        setBriefings(json.data.briefings);
      }
    } catch {
      // non-fatal
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    loadBriefings();
  }, [token]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      toast.error("Sign in to schedule automated board briefings.");
      return;
    }
    const cleanTable = datasetTable.trim();
    if (!name.trim() || !cleanTable) {
      toast.error("Enter a briefing name and select or type a dataset table.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/v1/briefings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: name.trim(),
          scheduleCadence: cadence,
          cronExpression: cadence === "manual" ? undefined : cronExpression.trim() || undefined,
          timezone,
          datasetTable: cleanTable,
          prompt: prompt.trim(),
          webhookUrl: webhookUrl.trim() || undefined,
          recipientEmail: recipientEmail.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Could not create scheduled briefing.");
      }
      toast.success("Scheduled board briefing saved.");
      setIsFormOpen(false);
      setWebhookUrl("");
      setRecipientEmail("");
      await loadBriefings();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save scheduled briefing.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRunNow(id: string) {
    if (!token) return;
    setRunningId(id);
    try {
      const res = await fetch(`/api/v1/briefings/${encodeURIComponent(id)}/run`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Briefing execution failed.");
      }
      const certId = json.data?.certificateId;
      toast.success(`Board briefing executed & signed (${certId || "verified"})`);
      await loadBriefings();
      onBriefingExecuted?.();
    } catch (err: any) {
      toast.error(err?.message || "Could not execute briefing.");
    } finally {
      setRunningId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    try {
      const res = await fetch(`/api/v1/briefings/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Delete failed.");
      setBriefings((prev) => prev.filter((b) => b.id !== id));
      toast.success("Scheduled briefing removed.");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete briefing.");
    }
  }

  return (
    <Card className="bg-[#111114] border-zinc-800/80 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-50 flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-emerald-400 shrink-0" />
            Scheduled Board Briefings
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Run the 2-Step Python + AI pipeline on a cadence, issue a cryptographic Audit Certificate, and deliver to Slack or CFO email.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setIsFormOpen((v) => !v)}
          variant="outline"
          size="sm"
          className="h-8 text-xs border-zinc-700 bg-[#09090b] text-zinc-100 hover:bg-zinc-800 rounded-lg whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5 mr-1.5" />
          {isFormOpen ? "Close Form" : "Schedule Briefing"}
        </Button>
      </div>

      {isFormOpen && (
        <form onSubmit={handleCreate} className="pt-4 border-t border-zinc-800/80 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">Briefing Title</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Monday 8:00 AM CFO Board Briefing"
                className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:border-zinc-600"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">Cadence</label>
              <select
                value={cadence}
                onChange={(e) => setCadence(e.target.value as "weekly" | "daily" | "manual")}
                className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:border-zinc-600"
              >
                <option value="weekly">Weekly (Board Cadence)</option>
                <option value="daily">Daily Executive Pulse</option>
                <option value="manual">On-Demand Manual</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">Lakehouse Table</label>
              {datasets.length > 0 ? (
                <select
                  value={datasetTable}
                  onChange={(e) => setDatasetTable(e.target.value)}
                  className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 font-mono focus:outline-none focus:border-zinc-600"
                >
                  {datasets.map((ds) => {
                    const tbl = ds.lake_table_name || ds.id.replace(/[^a-zA-Z0-9_]/g, "_");
                    return (
                      <option key={ds.id} value={tbl}>
                        {ds.name} ({tbl})
                      </option>
                    );
                  })}
                </select>
              ) : (
                <input
                  type="text"
                  value={datasetTable}
                  onChange={(e) => setDatasetTable(e.target.value)}
                  placeholder="dataset_table_name"
                  className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 font-mono focus:outline-none focus:border-zinc-600"
                />
              )}
            </div>
          </div>

          {cadence !== "manual" && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Schedule Preset</label>
                <select
                  value={CRON_PRESETS.some((p) => p.value === cronExpression) ? cronExpression : "__custom__"}
                  onChange={(e) => {
                    if (e.target.value !== "__custom__") setCronExpression(e.target.value);
                  }}
                  className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:border-zinc-600"
                >
                  {CRON_PRESETS.map((p) => (
                    <option key={p.label} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Cron Expression (5-field)</label>
                <input
                  type="text"
                  value={cronExpression}
                  onChange={(e) => setCronExpression(e.target.value)}
                  placeholder="0 8 * * 1"
                  className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 font-mono focus:outline-none focus:border-zinc-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">IANA Timezone</label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 font-mono focus:outline-none focus:border-zinc-600"
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <Mail className="h-3 w-3 text-zinc-400" /> Executive Email Recipient (optional)
              </label>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="cfo@company.com"
                className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:border-zinc-600"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <Webhook className="h-3 w-3 text-zinc-400" /> Slack / HTTPS Webhook (optional)
              </label>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.slack.com/services/..."
                className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:border-zinc-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-zinc-400">Analytical Focus Prompt</label>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Highlight revenue deltas, margin anomalies, and statistical risks"
              className="h-9 w-full px-3 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-100 focus:outline-none focus:border-zinc-600"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsFormOpen(false)}
              className="h-8 text-xs text-zinc-400 hover:text-zinc-100"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              size="sm"
              className="h-8 text-xs bg-zinc-100 text-zinc-950 hover:bg-white rounded-lg px-4 whitespace-nowrap shrink-0"
            >
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Save Schedule
            </Button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="text-xs text-zinc-500 py-3">Loading scheduled briefings...</div>
      ) : briefings.length === 0 ? (
        <div className="text-xs text-zinc-500 py-3 border-t border-zinc-800/70">
          No recurring briefings configured yet. Schedule one to automatically run the 2-Step audit pipeline and email or post signed certificates.
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
          {briefings.map((b) => (
            <div key={b.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-zinc-100 truncate">{b.name}</span>
                  <span className="text-zinc-600" aria-hidden="true">·</span>
                  <span className="text-zinc-400 capitalize">{b.schedule_cadence}</span>
                  {b.cron_expression && (
                    <>
                      <span className="text-zinc-600" aria-hidden="true">·</span>
                      <span className="font-mono text-zinc-400">
                        {b.cron_expression} ({b.timezone || "UTC"})
                      </span>
                    </>
                  )}
                  <span className="text-zinc-600" aria-hidden="true">·</span>
                  <span className="font-mono text-zinc-400">{b.dataset_table}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                  <span>Status: {b.last_status}</span>
                  {b.last_run_at && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Last run {new Date(b.last_run_at).toLocaleString()}</span>
                    </>
                  )}
                  {b.recipient_email && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Email: {b.recipient_email}</span>
                    </>
                  )}
                  {b.last_certificate_id && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(b.last_certificate_id || "");
                          toast.success(`Copied certificate ID ${b.last_certificate_id}`);
                        }}
                        className="inline-flex items-center gap-1 font-mono text-emerald-400 hover:text-emerald-300 cursor-pointer"
                        title="Copy signed Audit Certificate ID"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>{b.last_certificate_id}</span>
                      </button>
                    </>
                  )}
                </div>
                {b.last_summary && (
                  <p className="text-[11px] text-zinc-400 line-clamp-2 pt-0.5">{b.last_summary}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleRunNow(b.id)}
                  disabled={runningId === b.id}
                  className="h-8 text-xs bg-zinc-100 text-zinc-950 hover:bg-white rounded-lg whitespace-nowrap shrink-0"
                >
                  {runningId === b.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Run Now
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => handleDelete(b.id)}
                  className="h-8 w-8 p-0 text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg"
                  title="Delete scheduled briefing"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
