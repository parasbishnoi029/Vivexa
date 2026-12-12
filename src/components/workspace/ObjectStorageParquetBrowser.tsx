import { useState } from "react";
import { FolderOpen, Loader2, HardDrive, FileText, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export interface ObjectStorageBrowserProps {
  authHeaders: () => Record<string, string>;
}

interface ListedObject {
  key: string;
  uri: string;
  sizeBytes: number;
  lastModified: string | null;
  format: "parquet" | "csv" | "json" | "other";
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ObjectStorageParquetBrowser({ authHeaders }: ObjectStorageBrowserProps) {
  const [provider, setProvider] = useState<"s3" | "gcs">("s3");
  const [bucket, setBucket] = useState("");
  const [prefix, setPrefix] = useState("lake/");
  const [region, setRegion] = useState("us-east-1");
  const [endpoint, setEndpoint] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [gcsAccessToken, setGcsAccessToken] = useState("");
  const [isListing, setIsListing] = useState(false);
  const [objects, setObjects] = useState<ListedObject[] | null>(null);
  const [meta, setMeta] = useState<{ totalObjects: number; parquetCount: number; executionMs: number } | null>(null);

  const handleBrowse = async () => {
    if (!bucket.trim()) {
      toast.error("Enter a bucket name to inspect.");
      return;
    }
    setIsListing(true);
    try {
      const resp = await fetch("/api/v1/connectors/object-storage/list", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          provider,
          bucket: bucket.trim(),
          prefix: prefix.trim(),
          region: region.trim(),
          endpoint: endpoint.trim() || undefined,
          accessKeyId: accessKeyId.trim() || undefined,
          secretAccessKey: secretAccessKey.trim() || undefined,
          gcsAccessToken: gcsAccessToken.trim() || undefined,
          maxKeys: 100,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Failed to list bucket objects.");
      }
      setObjects(json.data.objects || []);
      setMeta({
        totalObjects: json.data.totalObjects ?? 0,
        parquetCount: json.data.parquetCount ?? 0,
        executionMs: json.data.executionMs ?? 0,
      });
      toast.success(
        `Listed ${json.data.totalObjects} objects (${json.data.parquetCount} Parquet) in ${json.data.executionMs}ms.`
      );
    } catch (err: any) {
      toast.error(err?.message || "Could not list object storage folder.");
    } finally {
      setIsListing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {(["s3", "gcs"] as const).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setProvider(p)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              provider === p
                ? "bg-zinc-100 text-zinc-950 border-zinc-200"
                : "bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-zinc-200"
            }`}
          >
            {p === "s3" ? "AWS S3 / Cloudflare R2" : "Google Cloud Storage (GCS)"}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-zinc-300">Bucket Name</label>
          <input
            type="text"
            placeholder="finance-lakehouse-prod"
            value={bucket}
            onChange={(e) => setBucket(e.target.value)}
            className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-zinc-300">Folder Prefix</label>
          <input
            type="text"
            placeholder="warehouse/revenue/2025/"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
          />
        </div>
        {provider === "s3" ? (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300">Region</label>
            <input
              type="text"
              placeholder="us-east-1 or auto"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
            />
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300">GCS OAuth Token (optional for public buckets)</label>
            <input
              type="password"
              placeholder="ya29.a0..."
              value={gcsAccessToken}
              onChange={(e) => setGcsAccessToken(e.target.value)}
              className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
            />
          </div>
        )}

        {provider === "s3" && (
          <>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">Custom S3 / R2 HTTPS Endpoint (optional)</label>
              <input
                type="url"
                placeholder="https://<account>.r2.cloudflarestorage.com"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">Read-Only Access Key ID (optional)</label>
              <input
                type="text"
                placeholder="AKIA..."
                value={accessKeyId}
                onChange={(e) => setAccessKeyId(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">Read-Only Secret Access Key</label>
              <input
                type="password"
                placeholder="••••••••"
                value={secretAccessKey}
                onChange={(e) => setSecretAccessKey(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none focus:border-zinc-600"
              />
            </div>
          </>
        )}
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-zinc-800/70">
        <span className="text-xs text-zinc-400 flex items-center gap-1.5">
          <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
          Read-only SigV4 / GCS listing &middot; SSRF-protected endpoint validation
        </span>
        <Button
          type="button"
          onClick={handleBrowse}
          disabled={isListing}
          className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl h-9 px-4 text-xs font-bold gap-2 cursor-pointer"
        >
          {isListing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
          {isListing ? "Listing Bucket..." : "Browse Parquet Folder"}
        </Button>
      </div>

      {objects !== null && (
        <div className="rounded-xl border border-zinc-800 bg-[#09090b] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-400 tabular-nums">
            <span>
              {meta?.totalObjects ?? objects.length} files &middot; {meta?.parquetCount ?? 0} Parquet
            </span>
            <span className="font-mono">{meta?.executionMs ?? 0}ms</span>
          </div>
          {objects.length === 0 ? (
            <p className="p-6 text-center text-xs text-zinc-500">No objects found under this bucket prefix.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-zinc-800/60">
              {objects.map((obj) => (
                <div key={obj.uri} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-zinc-900/50">
                  <div className="min-w-0 flex items-center gap-2">
                    <FileText className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                    <span className="font-mono text-zinc-200 truncate">{obj.key}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">
                    <span className={obj.format === "parquet" ? "text-emerald-400" : "text-zinc-500"}>
                      {obj.format.toUpperCase()}
                    </span>
                    <span>{formatBytes(obj.sizeBytes)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(obj.uri);
                        toast.success(`Copied ${obj.uri}`);
                      }}
                      className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      title="Copy URI"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
