import React, { useCallback, useEffect, useState } from "react";
import {
  X,
  Plus,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  Code2,
  CheckCircle2,
} from "lucide-react";
import { getAuthHeaders } from "@/lib/workspaceApi";
import { toFiniteNumber } from "@/lib/advancedChartStats";

export interface VerifiedMetricDef {
  id: string;
  name: string;
  label: string;
  description: string;
  sqlExpression: string;
  yamlSpec: string;
  unit: string;
  owner: string;
  assertionRule: string;
  status: string;
  updatedAt: string;
}

interface VerifiedMetricLayerPanelProps {
  open: boolean;
  onClose: () => void;
  rows?: Record<string, unknown>[];
  numericCols?: string[];
  onApplyMetric?: (metric: VerifiedMetricDef) => void;
}

export const VerifiedMetricLayerPanel: React.FC<VerifiedMetricLayerPanelProps> = ({
  open,
  onClose,
  rows = [],
  numericCols = [],
  onApplyMetric,
}) => {
  const [metrics, setMetrics] = useState<VerifiedMetricDef[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showYamlId, setShowYamlId] = useState<string | null>(null);

  const [label, setLabel] = useState("");
  const [sqlExpression, setSqlExpression] = useState("");
  const [unit, setUnit] = useState("$");
  const [owner, setOwner] = useState("Finance Analytics");
  const [assertionRule, setAssertionRule] = useState("non_negative");
  const [description, setDescription] = useState("");

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/metrics", { headers: getAuthHeaders() });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to load metrics");
      setMetrics((json.data?.metrics || []) as VerifiedMetricDef[]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load metrics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadMetrics();
  }, [open, loadMetrics]);

  const evaluateAssertion = (metric: VerifiedMetricDef): { ok: boolean; detail: string } => {
    if (!rows.length || !numericCols.length) {
      return { ok: true, detail: "No active rows loaded for live check" };
    }
    const matchedCol =
      numericCols.find((c) => metric.sqlExpression.toLowerCase().includes(c.toLowerCase())) ||
      numericCols[0];
    const vals = rows.map((r) => toFiniteNumber(r[matchedCol])).filter((v) => Number.isFinite(v));
    if (!vals.length) return { ok: false, detail: `No finite values in ${matchedCol}` };

    if (metric.assertionRule === "non_negative") {
      const neg = vals.filter((v) => v < 0).length;
      return neg === 0
        ? { ok: true, detail: `Pass (${vals.length} rows ≥ 0 on ${matchedCol})` }
        : { ok: false, detail: `Fail (${neg} negative rows in ${matchedCol})` };
    }
    if (metric.assertionRule === "positive") {
      const nonPos = vals.filter((v) => v <= 0).length;
      return nonPos === 0
        ? { ok: true, detail: `Pass (${vals.length} rows > 0 on ${matchedCol})` }
        : { ok: false, detail: `Fail (${nonPos} rows ≤ 0 in ${matchedCol})` };
    }
    if (metric.assertionRule === "percentage_0_100") {
      const bad = vals.filter((v) => v < 0 || v > 100).length;
      return bad === 0
        ? { ok: true, detail: `Pass (all ${vals.length} values in 0–100%)` }
        : { ok: false, detail: `Fail (${bad} values outside 0–100%)` };
    }
    return { ok: true, detail: `Pass (${vals.length} finite rows on ${matchedCol})` };
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !sqlExpression.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          label: label.trim(),
          sqlExpression: sqlExpression.trim(),
          unit: unit.trim(),
          owner: owner.trim(),
          assertionRule,
          description: description.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to save metric");
      setLabel("");
      setSqlExpression("");
      setDescription("");
      await loadMetrics();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save metric");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/metrics/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to delete metric");
      setMetrics((prev) => prev.filter((m) => m.id !== id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete metric");
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-[#0d0d10] text-zinc-100 shadow-2xl"
        aria-label="Verified Metric Layer Panel"
      >
        <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sky-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Verified Metric Layer
            </div>
            <h3 className="mt-1 text-base font-semibold text-white">
              Single Source of Truth (SQL / YAML)
            </h3>
            <p className="text-xs text-zinc-400">
              Workspace-scoped governed definitions with automated data sanity checks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white"
            aria-label="Close metric layer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <div className="text-xs font-semibold text-zinc-200">Define Verified Metric</div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Label (e.g. Net Revenue Retention)"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
                className="rounded border border-zinc-700 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
              <input
                type="text"
                placeholder="Owner (e.g. Finance Ops)"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="rounded border border-zinc-700 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <textarea
              placeholder="SQL expression (e.g. SUM(revenue) - SUM(refunds))"
              value={sqlExpression}
              onChange={(e) => setSqlExpression(e.target.value)}
              rows={2}
              required
              className="w-full rounded border border-zinc-700 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-sky-300 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
            />
            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Unit ($, %, hrs)"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="rounded border border-zinc-700 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
              <select
                value={assertionRule}
                onChange={(e) => setAssertionRule(e.target.value)}
                className="rounded border border-zinc-700 bg-black/40 px-2.5 py-1.5 text-xs text-white focus:border-sky-500 focus:outline-none sm:col-span-2"
              >
                <option value="non_negative">Assert: Non-negative (≥ 0)</option>
                <option value="positive">Assert: Strictly positive (&gt; 0)</option>
                <option value="percentage_0_100">Assert: Percentage (0–100)</option>
                <option value="finite">Assert: Finite non-null values</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Business definition / note (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded border border-zinc-700 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Save Metric
              </button>
            </div>
          </form>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          {loading ? (
            <div className="flex items-center justify-center py-8 text-xs text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading verified metrics…
            </div>
          ) : metrics.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
              No verified metrics defined in this workspace yet. Add your first canonical KPI above.
            </div>
          ) : (
            <div className="space-y-2.5">
              {metrics.map((m) => {
                const check = evaluateAssertion(m);
                const yamlOpen = showYamlId === m.id;
                return (
                  <div key={m.id} className="rounded-lg border border-zinc-800 bg-[#111114] p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 font-semibold text-white">
                          <span>{m.label}</span>
                          {m.unit && <span className="font-mono text-[10px] text-zinc-400">({m.unit})</span>}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {m.name} · Owner: {m.owner || "Unassigned"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {onApplyMetric && (
                          <button
                            type="button"
                            onClick={() => onApplyMetric(m)}
                            className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-medium text-sky-300 hover:bg-sky-500/20"
                          >
                            Apply
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowYamlId(yamlOpen ? null : m.id)}
                          className="rounded border border-zinc-700 p-1 text-zinc-400 hover:text-white"
                          title="Toggle YAML spec"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(m.id)}
                          className="rounded border border-zinc-700 p-1 text-zinc-400 hover:border-rose-500/50 hover:text-rose-400"
                          title="Delete metric"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <pre className="mt-2 overflow-x-auto rounded bg-black/50 p-2 font-mono text-[11px] text-sky-300">
                      {m.sqlExpression}
                    </pre>

                    <div className={`mt-2 flex items-center gap-1.5 text-[11px] ${check.ok ? "text-emerald-400" : "text-amber-400"}`}>
                      {check.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      {check.detail}
                    </div>

                    {yamlOpen && (
                      <pre className="mt-2 overflow-x-auto rounded border border-zinc-800 bg-black/70 p-2.5 font-mono text-[10px] leading-relaxed text-zinc-300">
                        {m.yamlSpec}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
