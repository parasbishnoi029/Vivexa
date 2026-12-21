import { useState, useEffect, useCallback } from "react";
import { Play, Download, Copy, Check, KeyRound, RefreshCw } from "lucide-react";

interface BenchmarkCase {
  id: string;
  suite?: "python_parity" | "synthetic_drift_guard";
  category: string;
  dataset: string;
  groundTruthLabel: string;
  groundTruthValue: number;
  computedValue: number;
  absError: number;
  tolerance: number;
  engineUsed?: string;
  passed: boolean;
  reconciliationBlockedDrift: boolean;
  driftDetectedCount: number;
  durationMs: number;
}

interface BenchmarkReport {
  generatedAt: string;
  methodology: string;
  summary: {
    totalCases: number;
    passedCases: number;
    pythonParityCases?: number;
    pythonParityPassed?: number;
    driftGuardCases?: number;
    driftCatchRatePct: number;
    maxAbsError: number;
    totalDurationMs: number;
  };
  cases: BenchmarkCase[];
}

interface JwksResponse {
  issuer: string;
  activeKeyId: string;
  keys: Array<{
    kty: string;
    crv: string;
    x: string;
    kid: string;
    alg: string;
    use: string;
  }>;
}

export function ReproducibleBenchmarkSection() {
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [jwks, setJwks] = useState<JwksResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedJwks, setCopiedJwks] = useState(false);

  const runBenchmarks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [benchRes, jwksRes] = await Promise.all([
        fetch("/api/v1/audit/certificates/benchmarks"),
        fetch("/api/v1/audit/certificates/.well-known/jwks.json"),
      ]);
      if (!benchRes.ok) throw new Error(`Benchmark suite returned HTTP ${benchRes.status}`);
      const benchJson = await benchRes.json();
      if (benchJson?.success && benchJson?.data) {
        setReport(benchJson.data);
      }
      if (jwksRes.ok) {
        const jwksJson = await jwksRes.json();
        setJwks(jwksJson);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to run live verification benchmark.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    runBenchmarks();
  }, [runBenchmarks]);

  const handleDownloadJson = () => {
    if (!report) return;
    const bundle = { benchmarkReport: report, ed25519Jwks: jwks };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vivexa-reproducible-benchmark-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyJwks = async () => {
    if (!jwks) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(jwks, null, 2));
      setCopiedJwks(true);
      setTimeout(() => setCopiedJwks(false), 2000);
    } catch {
      // Clipboard API restricted
    }
  };

  return (
    <section id="reproducible-benchmarks" className="mx-auto max-w-6xl px-6 mt-20">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-zinc-500 mb-2">
            Reproducible Verification Benchmark &middot; Live Server Execution
          </p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
            Deterministic math vs. simulated numeric drift.
          </h2>
          <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
            Every click executes live statistical reference checks against Vivexa&apos;s Two-Step reconciliation gate
            and verifies asymmetric Ed25519 public key availability for offline audit checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={runBenchmarks}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-white disabled:opacity-60 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            {loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{loading ? "Running..." : "Re-run Live Suite"}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            disabled={!report}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 disabled:opacity-50 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Proof JSON</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-900/60 bg-red-950/30 p-4 text-xs text-red-200">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            <div className="bg-[#111114] p-5 space-y-1">
              <p className="text-xl font-semibold font-mono text-zinc-50 tabular-nums">
                {report.summary.pythonParityPassed ?? report.summary.passedCases} /{" "}
                {report.summary.pythonParityCases ?? report.summary.totalCases}
              </p>
              <p className="text-xs font-medium text-zinc-200">Live Python 3.11 parity checks</p>
              <p className="text-[11px] text-zinc-500">Executed via scientific_worker.py</p>
            </div>
            <div className="bg-[#111114] p-5 space-y-1">
              <p className="text-xl font-semibold font-mono text-emerald-400 tabular-nums">
                {report.summary.driftCatchRatePct}%
              </p>
              <p className="text-xs font-medium text-zinc-200">Synthetic drift probes caught</p>
              <p className="text-[11px] text-zinc-500">Structured + prose reconciliation gate</p>
            </div>
            <div className="bg-[#111114] p-5 space-y-1">
              <p className="text-xl font-semibold font-mono text-zinc-50 tabular-nums">
                {report.summary.maxAbsError}
              </p>
              <p className="text-xs font-medium text-zinc-200">Max absolute error</p>
              <p className="text-[11px] text-zinc-500">Across live suite run</p>
            </div>
            <div className="bg-[#111114] p-5 space-y-1">
              <p className="text-xl font-semibold font-mono text-zinc-50 tabular-nums">
                {report.summary.totalDurationMs} ms
              </p>
              <p className="text-xs font-medium text-zinc-200">Suite execution time</p>
              <p className="text-[11px] text-zinc-500">
                Ran {new Date(report.generatedAt).toLocaleTimeString()}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0c0c0f] text-zinc-400 border-b border-zinc-800">
                  <tr>
                    <th className="px-5 py-3.5 font-medium whitespace-nowrap">Benchmark Case</th>
                    <th className="px-5 py-3.5 font-medium whitespace-nowrap">Ground Truth</th>
                    <th className="px-5 py-3.5 font-medium whitespace-nowrap">Computed</th>
                    <th className="px-5 py-3.5 font-medium whitespace-nowrap">Abs Error</th>
                    <th className="px-5 py-3.5 font-medium whitespace-nowrap">Drift Probe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {report.cases.map((c) => (
                    <tr key={c.id} className="hover:bg-zinc-900/40">
                      <td className="px-5 py-4">
                        <p className="font-medium text-zinc-100">{c.dataset}</p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {c.category} &middot; {c.groundTruthLabel}
                          {c.engineUsed ? ` · ${c.engineUsed}` : ""}
                        </p>
                      </td>
                      <td className="px-5 py-4 font-mono tabular-nums text-zinc-300">{c.groundTruthValue}</td>
                      <td className="px-5 py-4 font-mono tabular-nums text-zinc-100">{c.computedValue}</td>
                      <td className="px-5 py-4 font-mono tabular-nums text-zinc-400">{c.absError}</td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span className={c.reconciliationBlockedDrift ? "text-emerald-400 font-medium" : "text-amber-400 font-medium"}>
                          {c.reconciliationBlockedDrift
                            ? `Caught (${c.driftDetectedCount} discrepancy)`
                            : "Passed without flag"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {jwks && (
            <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-zinc-300" />
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Public Ed25519 Verification Key (RFC 7517 JWKS)
                  </h3>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-mono text-zinc-400">kid: {jwks.activeKeyId}</span>
                  <button
                    type="button"
                    onClick={handleCopyJwks}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 hover:bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    {copiedJwks ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedJwks ? "Copied" : "Copy JWKS"}</span>
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-zinc-400 mb-3">
                This public key only lets you re-check the signature on self-signed report receipts via{" "}
                <span className="font-mono text-zinc-200">GET /api/v1/audit/certificates/.well-known/jwks.json</span>{" "}
                — it is not a third-party certification.
              </p>
              <pre className="rounded-lg bg-[#09090b] border border-zinc-800/80 p-3 text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
                {JSON.stringify(jwks, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
