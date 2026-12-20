import React, { useCallback, useEffect, useState } from "react";
import { X, BookmarkCheck, Trash2, ShieldAlert, Copy, Check, Plus } from "lucide-react";
import { getAuthHeaders } from "@/lib/workspaceApi";
import { toFiniteNumber, welchTTest } from "@/lib/advancedChartStats";

interface DecisionEntry {
  id: string;
  title: string;
  decisionDate: string;
  metricName: string;
  expectedLiftPct: number;
  owner: string;
  status: string;
  notes: string;
  baselineValue: number | null;
  currentValue: number | null;
  pValue: number | null;
  createdAt: string;
}

interface DecisionLedgerPanelProps {
  open: boolean;
  onClose: () => void;
  rows: Record<string, unknown>[];
  measureCol: string;
  dimCol?: string;
  datasetName?: string;
  workspaceId?: string | null;
}

export const DecisionLedgerPanel: React.FC<DecisionLedgerPanelProps> = ({
  open,
  onClose,
  rows,
  measureCol,
  dimCol,
  datasetName = "Workspace Dataset",
  workspaceId = null,
}) => {
  const [decisions, setDecisions] = useState<DecisionEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [expectedLiftPct, setExpectedLiftPct] = useState("10");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const [receipt, setReceipt] = useState<{
    certificateId: string;
    slackMarkdown: string;
    verifyUrl: string;
  } | null>(null);
  const [signingReceipt, setSigningReceipt] = useState(false);
  const [copied, setCopied] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [checkpointSummary, setCheckpointSummary] = useState<string | null>(null);

  const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";

  const loadDecisions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/decisions${qs}`, { headers: getAuthHeaders() });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load decisions");
      setDecisions(Array.isArray(json?.data?.decisions) ? json.data.decisions : []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unable to load decision ledger");
    } finally {
      setLoading(false);
    }
  }, [qs]);

  useEffect(() => {
    if (open) loadDecisions();
  }, [open, loadDecisions]);

  if (!open) return null;

  const computePrePostStats = () => {
    const vals = rows.map((r) => toFiniteNumber(r[measureCol])).filter((v) => Number.isFinite(v));
    if (vals.length < 4) return { baselineValue: null, currentValue: null, pValue: null, deltaPct: 0 };
    const mid = Math.floor(vals.length / 2);
    const a = vals.slice(0, mid);
    const b = vals.slice(mid);
    const mA = a.reduce((s, v) => s + v, 0) / a.length;
    const mB = b.reduce((s, v) => s + v, 0) / b.length;
    const t = welchTTest(a, b);
    const deltaPct = mA !== 0 ? ((mB - mA) / Math.abs(mA)) * 100 : 0;
    return {
      baselineValue: Number(mA.toFixed(2)),
      currentValue: Number(mB.toFixed(2)),
      pValue: Number(t.pValue.toFixed(4)),
      deltaPct: Number(deltaPct.toFixed(1)),
    };
  };

  const handlePinDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const stats = computePrePostStats();
      const status =
        stats.pValue !== null && stats.pValue < 0.05
          ? stats.deltaPct >= 0
            ? "validated"
            : "reverted"
          : "tracking";
      const res = await fetch(`/api/v1/decisions${qs}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          title: title.trim(),
          metricName: measureCol || "metric",
          expectedLiftPct: Number(expectedLiftPct) || 0,
          notes: notes.trim(),
          status,
          baselineValue: stats.baselineValue,
          currentValue: stats.currentValue,
          pValue: stats.pValue,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to save decision");
      setTitle("");
      setNotes("");
      await loadDecisions();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to save decision");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/decisions/${encodeURIComponent(id)}${qs}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to delete decision");
      setDecisions((prev) => prev.filter((d) => d.id !== id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  };

  const handleGenerateReceipt = async () => {
    setSigningReceipt(true);
    setError(null);
    try {
      const stats = computePrePostStats();
      const topDrivers: string[] = [];
      if (dimCol && rows.length) {
        const totals = new Map<string, number>();
        for (const r of rows) {
          const k = String(r[dimCol] ?? "Other");
          const v = toFiniteNumber(r[measureCol]);
          if (Number.isFinite(v)) totals.set(k, (totals.get(k) || 0) + v);
        }
        Array.from(totals.entries())
          .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
          .slice(0, 3)
          .forEach(([k, v]) => topDrivers.push(`${k}: ${v.toFixed(1)}`));
      }

      const deltaText =
        stats.baselineValue !== null
          ? `${stats.deltaPct >= 0 ? "+" : ""}${stats.deltaPct}% (${stats.baselineValue} → ${stats.currentValue}, p=${stats.pValue})`
          : "Monitoring baseline";

      const res = await fetch(`/api/v1/decisions/anomaly-receipt${qs}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          metricName: measureCol || "metric",
          datasetName,
          deltaText,
          qualitySummary: `${rows.length} rows scanned; finite check passed`,
          topDrivers,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to sign receipt");
      setReceipt({
        certificateId: json.data.certificateId,
        slackMarkdown: json.data.slackMarkdown,
        verifyUrl: json.data.verifyUrl,
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to generate receipt");
    } finally {
      setSigningReceipt(false);
    }
  };

  const handleCopySlack = async () => {
    if (!receipt) return;
    await navigator.clipboard.writeText(receipt.slackMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="relative flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-[#09090b] text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <BookmarkCheck className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100">Decision Ledger</h2>
              <p className="text-xs text-zinc-500">Track pre/post Welch lift &amp; sign Slack anomaly receipts</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close Decision Ledger"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Pin Decision Form */}
          <form onSubmit={handlePinDecision} className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <div className="text-xs font-medium text-zinc-200">Pin Business Decision</div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Q2 Self-Serve Pricing Update (+12% tier)"
              className="w-full rounded-md border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:border-sky-500 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">Tracked Metric</span>
                <input
                  value={measureCol || "metric"}
                  readOnly
                  className="w-full rounded-md border border-zinc-800 bg-[#09090b]/60 px-2.5 py-1.5 text-xs text-zinc-400"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">Expected Lift %</span>
                <input
                  type="number"
                  value={expectedLiftPct}
                  onChange={(e) => setExpectedLiftPct(e.target.value)}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-100 focus:border-sky-500 focus:outline-none"
                />
              </label>
            </div>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional hypothesis or rollback threshold"
              className="w-full rounded-md border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="flex w-full items-center justify-center gap-1.5 rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {saving ? "Pinning..." : "Pin & Compute Pre/Post Lift"}
            </button>
          </form>

          {/* Verified Anomaly Receipt */}
          <div className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-medium text-zinc-200">Slack / Email Anomaly Receipt</span>
              </div>
              <button
                type="button"
                onClick={handleGenerateReceipt}
                disabled={signingReceipt}
                className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
              >
                {signingReceipt ? "Signing..." : "Generate Signed Receipt"}
              </button>
            </div>
            {receipt && (
              <div className="space-y-2">
                <pre className="max-h-40 overflow-auto rounded-md border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-300">
                  {receipt.slackMarkdown}
                </pre>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono text-zinc-500">Cert: {receipt.certificateId}</span>
                  <button
                    type="button"
                    onClick={handleCopySlack}
                    className="flex items-center gap-1 text-sky-400 hover:text-sky-300"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copied" : "Copy Slack Markdown"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Saved Decisions */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Pinned Decisions ({decisions.length})
              </div>
              <button
                type="button"
                disabled={evaluating}
                onClick={async () => {
                  setEvaluating(true);
                  setCheckpointSummary(null);
                  setError(null);
                  try {
                    const res = await fetch(`/api/v1/decisions/evaluate-checkpoints${qs}`, {
                      method: "POST",
                      headers: getAuthHeaders(),
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json?.error || "Checkpoint evaluation failed");
                    const d = json.data;
                    setCheckpointSummary(
                      `Evaluated ${d.evaluatedCount} decision(s): ${d.triggeredCount} alert(s) triggered${d.receiptCertificateId ? ` · Cert ${d.receiptCertificateId}` : ""}.`
                    );
                  } catch (e: unknown) {
                    setError(e instanceof Error ? e.message : "Failed to evaluate checkpoints");
                  } finally {
                    setEvaluating(false);
                  }
                }}
                className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
              >
                {evaluating ? "Evaluating..." : "Evaluate 30/60/90d"}
              </button>
            </div>
            {checkpointSummary && (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-mono text-[11px] text-emerald-300">
                {checkpointSummary}
              </div>
            )}
            {loading ? (
              <div className="py-6 text-center text-xs text-zinc-500">Loading ledger...</div>
            ) : decisions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                No decisions pinned yet. Pin a launch, pricing change, or campaign to measure real lift.
              </div>
            ) : (
              decisions.map((d) => {
                const lift =
                  d.baselineValue && d.currentValue !== null && d.baselineValue !== 0
                    ? Number((((d.currentValue - d.baselineValue) / Math.abs(d.baselineValue)) * 100).toFixed(1))
                    : null;
                const varianceVsTarget = lift !== null ? Number((lift - d.expectedLiftPct).toFixed(1)) : null;
                const ageDays = Math.max(
                  0,
                  Math.floor((Date.now() - Date.parse(d.decisionDate || d.createdAt)) / 86_400_000)
                );
                return (
                  <div
                    key={d.id}
                    className="space-y-2 rounded-lg border border-zinc-800 bg-[#111114] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">{d.title}</div>
                        <div className="text-[11px] text-zinc-500">
                          {d.metricName} · Target {d.expectedLiftPct >= 0 ? "+" : ""}
                          {d.expectedLiftPct}% · {d.decisionDate} ({ageDays}d elapsed)
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete(d.id)}
                        className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-rose-400"
                        aria-label="Delete decision"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-0.5 text-[11px]">
                      <span
                        className={`font-medium capitalize ${
                          d.status === "validated"
                            ? "text-emerald-400"
                            : d.status === "reverted"
                              ? "text-rose-400"
                              : "text-amber-400"
                        }`}
                      >
                        {d.status}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-300">
                        {lift !== null ? `${lift >= 0 ? "+" : ""}${lift}% actual` : "Pending"}
                        {varianceVsTarget !== null
                          ? ` (${varianceVsTarget >= 0 ? "+" : ""}${varianceVsTarget}pp vs plan)`
                          : ""}
                        {d.pValue !== null ? ` · p=${d.pValue.toFixed(4)}` : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums">
                      {[30, 60, 90].map((win) => (
                        <span
                          key={win}
                          className={`rounded border px-1.5 py-0.5 ${
                            ageDays >= win
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                              : "border-zinc-800 bg-[#09090b] text-zinc-500"
                          }`}
                        >
                          {win}d {ageDays >= win ? "check" : `in ${win - ageDays}d`}
                        </span>
                      ))}
                    </div>
                    {d.notes && <p className="text-[11px] text-zinc-400">{d.notes}</p>}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
