import React, { useMemo, useState } from "react";
import {
  X,
  ShieldCheck,
  Copy,
  Check,
  GitBranch,
  Database,
  Code2,
  Loader2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  computeRootCauseDrivers,
  shortHashSync,
} from "@/lib/advancedChartStats";
import { getAuthHeaders } from "@/lib/workspaceApi";

export interface AuditPointPayload {
  label: string;
  metric: string;
  value: string | number;
  sqlQuery: string;
  pythonFormula: string;
  rowCount: number;
  excludedNulls?: number;
  datasetName?: string;
  dimensionCol?: string;
  measureCol?: string;
  dateCol?: string | null;
}

interface SignedReceipt {
  certificateId: string;
  sha256Hash: string;
  signature: string;
  signatureAlgorithm: string;
  keyId: string;
  verifyUrl: string;
  jwksUrl: string;
  createdAt: string;
}

interface ChartLineageDrawerProps {
  point: AuditPointPayload | null;
  rows: Record<string, unknown>[];
  availableDimensions?: string[];
  onClose: () => void;
}

export const ChartLineageDrawer: React.FC<ChartLineageDrawerProps> = ({
  point,
  rows,
  availableDimensions = [],
  onClose,
}) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SignedReceipt | null>(null);

  const deterministicHash = useMemo(() => {
    if (!point) return "";
    return shortHashSync(
      `${point.datasetName || "dataset"}|${point.label}|${point.metric}|${point.value}|${point.sqlQuery}|${point.rowCount}`
    );
  }, [point]);

  const drivers = useMemo(() => {
    if (!point || !rows.length || !point.measureCol) return [];
    const dims = availableDimensions.filter((d) => d && d !== point.measureCol);
    if (!dims.length) return [];
    return computeRootCauseDrivers(rows, dims, point.measureCol, point.dateCol || null, 6);
  }, [point, rows, availableDimensions]);

  if (!point) return null;

  const copyText = (field: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const handleSignEd25519 = async () => {
    setSigning(true);
    setSignError(null);
    try {
      const res = await fetch("/api/v1/metrics/sign-point", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          datasetName: point.datasetName || "Workspace Dataset",
          label: point.label,
          metric: point.metric,
          value: point.value,
          sqlQuery: point.sqlQuery,
          pythonFormula: point.pythonFormula,
          rowCount: point.rowCount,
          excludedNulls: point.excludedNulls ?? 0,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Failed to sign point lineage certificate");
      }
      setReceipt(json.data as SignedReceipt);
    } catch (err: unknown) {
      setSignError(err instanceof Error ? err.message : "Signing failed");
    } finally {
      setSigning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div
        className="fixed inset-0"
        onClick={() => {
          setReceipt(null);
          setSignError(null);
          onClose();
        }}
        aria-hidden="true"
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-zinc-800 bg-[#0d0d10] text-zinc-100 shadow-2xl"
        aria-label="Audit This Point Lineage Drawer"
      >
        <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0 pr-3">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Point Lineage Audit
            </div>
            <h3 className="mt-1 truncate text-base font-semibold text-white">
              {point.label}
            </h3>
            <p className="text-xs text-zinc-400">{point.metric}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setReceipt(null);
              setSignError(null);
              onClose();
            }}
            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-white"
            aria-label="Close lineage drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">Value</div>
              <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                {typeof point.value === "number" ? point.value.toLocaleString() : point.value}
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">Included Rows</div>
              <div className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                {point.rowCount.toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">Excluded Nulls</div>
              <div className="mt-1 font-mono text-sm font-semibold text-amber-400 tabular-nums">
                {(point.excludedNulls ?? 0).toLocaleString()}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <Database className="h-3.5 w-3.5 text-sky-400" />
                SQL Lineage Query
              </span>
              <button
                type="button"
                onClick={() => copyText("sql", point.sqlQuery)}
                className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
              >
                {copiedField === "sql" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedField === "sql" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded bg-black/50 p-2.5 font-mono text-[11px] leading-relaxed text-sky-300">
              {point.sqlQuery}
            </pre>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <Code2 className="h-3.5 w-3.5 text-violet-400" />
                Python Formula
              </span>
              <button
                type="button"
                onClick={() => copyText("py", point.pythonFormula)}
                className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
              >
                {copiedField === "py" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedField === "py" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded bg-black/50 p-2.5 font-mono text-[11px] leading-relaxed text-violet-300">
              {point.pythonFormula}
            </pre>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Deterministic Hash Preview
                </div>
                <div className="mt-1 font-mono text-xs text-zinc-300">fnv1a:{deterministicHash}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignEd25519()}
                disabled={signing}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-60"
              >
                {signing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                {receipt ? "Re-sign Receipt" : "Sign Ed25519 Receipt"}
              </button>
            </div>
            {signError && (
              <p className="mt-2 text-xs text-rose-400">{signError}</p>
            )}
            {receipt && (
              <div className="mt-3 space-y-1.5 rounded border border-emerald-500/30 bg-emerald-950/20 p-2.5 text-[11px]">
                <div className="flex items-center justify-between text-emerald-300 font-semibold">
                  <span>Signed ({receipt.signatureAlgorithm})</span>
                  <span className="font-mono text-[10px]">{receipt.keyId}</span>
                </div>
                <div className="font-mono text-[10px] text-zinc-300 break-all">
                  Cert: {receipt.certificateId}
                </div>
                <div className="font-mono text-[10px] text-zinc-400 break-all">
                  SHA-256: {receipt.sha256Hash}
                </div>
                <div className="font-mono text-[10px] text-zinc-400 break-all">
                  Sig: {receipt.signature.slice(0, 44)}…
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => copyText("sig", `${receipt.certificateId} | ${receipt.sha256Hash} | ${receipt.signature}`)}
                    className="text-[11px] font-medium text-emerald-400 hover:underline"
                  >
                    {copiedField === "sig" ? "Receipt copied" : "Copy full receipt"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {drivers.length > 0 && (
            <div className="rounded-lg border border-zinc-800 bg-[#111114] p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <GitBranch className="h-3.5 w-3.5 text-amber-400" />
                Why Did This Change? (Root-Cause Drivers)
              </div>
              <div className="mt-2.5 divide-y divide-zinc-800/80">
                {drivers.map((d, i) => {
                  const isUp = d.delta >= 0;
                  return (
                    <div key={`${d.dimension}-${d.segment}-${i}`} className="flex items-center justify-between py-2 text-xs">
                      <div className="min-w-0 pr-2">
                        <div className="truncate font-medium text-zinc-200">{d.segment}</div>
                        <div className="text-[10px] text-zinc-500">
                          {d.dimension} · Welch p = {d.pValue.toFixed(3)}{" "}
                          {d.significant ? "(sig.)" : "(n.s.)"}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums">
                        {isUp ? (
                          <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <TrendingDown className="h-3.5 w-3.5 text-rose-400" />
                        )}
                        <span className={isUp ? "text-emerald-400" : "text-rose-400"}>
                          {isUp ? "+" : ""}
                          {d.delta.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
