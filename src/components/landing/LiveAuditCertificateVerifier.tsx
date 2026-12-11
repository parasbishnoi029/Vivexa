import { useEffect, useState } from "react";
import { CheckCircle2, ShieldCheck, AlertTriangle, Loader2, RefreshCw } from "lucide-react";

interface SampleCertInfo {
  certificateId: string;
  datasetName: string;
  datasetHash: string;
  pythonVersion: string;
  sha256Hash: string;
  createdAt: string;
  verifyPath: string;
}

interface VerificationResponse {
  valid: boolean;
  certificateId?: string;
  reason?: string;
  signatureValid?: boolean;
  digestValid?: boolean;
  certificate?: {
    id: string;
    datasetName: string;
    datasetHash: string;
    pythonVersion: string;
    sha256Hash: string;
    createdAt: string;
    payload?: {
      reportTitle?: string;
      rowCount?: number;
      columnCount?: number;
      verifiedMetrics?: Array<{ label: string; value: string | number; unit?: string }>;
    };
  };
}

export function LiveAuditCertificateVerifier() {
  const [certId, setCertId] = useState("");
  const [sampleInfo, setSampleInfo] = useState<SampleCertInfo | null>(null);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [result, setResult] = useState<VerificationResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSampleCertificate = async () => {
    setIsLoadingSample(true);
    setErrorMsg(null);
    try {
      const resp = await fetch("/api/v1/audit/certificates/sample");
      const json = await resp.json();
      if (resp.ok && json?.data?.certificateId) {
        setSampleInfo(json.data);
        setCertId(json.data.certificateId);
      }
    } catch {
      // Leave input editable if server is offline
    } finally {
      setIsLoadingSample(false);
    }
  };

  useEffect(() => {
    loadSampleCertificate();
  }, []);

  const handleVerify = async (overrideId?: string) => {
    const idToCheck = (overrideId ?? certId).trim();
    if (!idToCheck) {
      setErrorMsg("Enter a Certificate ID or click Load Sample Certificate.");
      return;
    }
    setIsVerifying(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const resp = await fetch(`/api/v1/audit/certificates/${encodeURIComponent(idToCheck)}/verify`);
      const json = await resp.json();
      if (json?.data) {
        setResult(json.data);
      } else {
        setResult({
          valid: false,
          certificateId: idToCheck,
          reason: json?.error || "Certificate ID was not found in the ledger.",
        });
      }
    } catch {
      setErrorMsg("Unable to reach the certificate verification endpoint.");
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      id="verify-certificate"
      className="mt-10 rounded-xl border border-zinc-800 bg-[#111114] p-6 sm:p-7 space-y-5"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
            <ShieldCheck className="h-4 w-4" />
            <span>Live Public Audit Certificate Verifier</span>
          </div>
          <h3 className="text-lg font-semibold text-zinc-50">
            Verify a server-signed SHA-256 &amp; HMAC certificate right now.
          </h3>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Every exported executive PDF, PowerPoint deck, and scheduled board briefing embeds a tamper-evident
            Certificate ID. Test live cryptographic verification against this server&apos;s audit ledger below.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (sampleInfo?.certificateId) {
              setCertId(sampleInfo.certificateId);
              handleVerify(sampleInfo.certificateId);
            } else {
              loadSampleCertificate();
            }
          }}
          disabled={isLoadingSample || isVerifying}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 hover:border-zinc-600 bg-[#09090b] px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoadingSample ? "animate-spin" : ""}`} />
          <span>Verify Sample Certificate</span>
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleVerify();
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          aria-label="Audit Certificate ID"
          placeholder="cert_..."
          value={certId}
          onChange={(e) => setCertId(e.target.value)}
          className="flex-1 h-10 px-3.5 rounded-lg bg-[#09090b] border border-zinc-800 text-zinc-100 text-xs font-mono focus:outline-none focus:border-zinc-600"
        />
        <button
          type="submit"
          disabled={isVerifying}
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
        >
          {isVerifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          <span>Verify Cryptographic Seal</span>
        </button>
      </form>

      {errorMsg && (
        <div className="rounded-lg border border-rose-900/60 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {result && (
        <div
          data-testid="certificate-verify-result"
          className={`rounded-lg border p-4 text-xs space-y-3 ${
            result.valid
              ? "border-emerald-800/60 bg-emerald-950/20 text-emerald-100"
              : "border-rose-800/60 bg-rose-950/20 text-rose-100"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono font-semibold">
              {result.valid ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              )}
              <span>
                {result.valid
                  ? `VERIFIED AUTHENTIC · ${result.certificate?.id || result.certificateId}`
                  : `VERIFICATION FAILED · ${result.certificateId || certId}`}
              </span>
            </div>
            {result.certificate?.createdAt && (
              <span className="text-[11px] font-mono text-zinc-400">
                Issued {new Date(result.certificate.createdAt).toLocaleString()}
              </span>
            )}
          </div>

          {result.valid && result.certificate ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-emerald-900/40 font-mono text-[11px] text-zinc-300">
              <div className="space-y-1">
                <div>
                  <span className="text-zinc-500">Dataset:</span> {result.certificate.datasetName}
                </div>
                <div>
                  <span className="text-zinc-500">Runtime:</span> {result.certificate.pythonVersion}
                </div>
                <div className="break-all">
                  <span className="text-zinc-500">SHA-256:</span> {result.certificate.sha256Hash}
                </div>
              </div>
              {Array.isArray(result.certificate.payload?.verifiedMetrics) &&
                result.certificate.payload.verifiedMetrics.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-zinc-500">Signed Metrics Snapshot:</div>
                    {result.certificate.payload.verifiedMetrics.slice(0, 4).map((m) => (
                      <div key={m.label} className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400 truncate">{m.label}</span>
                        <span className="text-zinc-100 tabular-nums">
                          {m.value}
                          {m.unit ? ` ${m.unit}` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          ) : (
            <p className="text-xs text-rose-200">{result.reason || "Signature or digest mismatch."}</p>
          )}
        </div>
      )}
    </div>
  );
}
