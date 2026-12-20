import React, { useState, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Database,
  Upload,
  ShieldCheck,
  Settings2,
  Activity,
  X,
  AlertCircle,
  RotateCcw,
  FileSpreadsheet,
} from "lucide-react";
import { Button } from "@/components/ui/button";

export type DatasetUploadPhase =
  | "idle"
  | "uploading"
  | "validating"
  | "cleaning"
  | "profiling"
  | "complete"
  | "error";

interface DatasetUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  uploadState: DatasetUploadPhase;
  progress: number;
  uploadError?: string | null;
  selectedFile?: { name: string; size: number } | null;
  selectedProjectId: string;
  onSelectProjectId: (id: string) => void;
  projectsData?: any[];
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onFileDrop?: (file: File) => void;
  onCancelUpload?: () => void;
  onRetryUpload?: () => void;
  onResetUpload?: () => void;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function DatasetUploadModal({
  isOpen,
  onClose,
  uploadState,
  progress,
  uploadError,
  selectedFile,
  selectedProjectId,
  onSelectProjectId,
  projectsData,
  onFileUpload,
  onFileDrop,
  onCancelUpload,
  onRetryUpload,
  onResetUpload,
}: DatasetUploadModalProps) {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isActiveUpload =
    uploadState === "uploading" ||
    uploadState === "validating" ||
    uploadState === "cleaning" ||
    uploadState === "profiling";

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (onFileDrop) {
      onFileDrop(file);
    }
  };

  const handleModalClose = () => {
    if (isActiveUpload && onCancelUpload) {
      onCancelUpload();
    }
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#09090b]/60 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isActiveUpload) {
              handleModalClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: "spring", stiffness: 300, damping: 25 }}
            className="w-full max-w-lg bg-[#111114] border border-zinc-700/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col relative"
          >
            <div className="absolute inset-0 bg-[#111114] pointer-events-none" />

            <div className="flex items-center justify-between p-6 border-b border-zinc-800/60 relative z-10">
              <div>
                <h2 className="text-xl font-bold text-zinc-50 tracking-tight">Upload Dataset</h2>
                <p className="text-sm text-zinc-400 mt-1">
                  Import tabular data into your workspace warehouse.
                </p>
              </div>
              <button
                type="button"
                onClick={handleModalClose}
                aria-label="Close upload dialog"
                className="p-2 text-zinc-400 hover:text-zinc-50 rounded-xl hover:bg-zinc-800 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-8 relative z-10">
              {uploadState === "idle" ? (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-zinc-300">Link to Project (Optional)</label>
                    <select
                      value={selectedProjectId}
                      onChange={(e) => onSelectProjectId(e.target.value)}
                      className="w-full h-10 rounded-xl border border-zinc-700/50 bg-[#111114] px-3 py-2 text-sm text-zinc-50 focus:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-zinc-500/20"
                    >
                      <option value="">No Project</option>
                      {projectsData?.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div
                    onDragEnter={handleDragOver}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-2xl p-10 text-center transition-colors relative group ${
                      isDragging
                        ? "border-emerald-500 bg-emerald-500/10"
                        : "border-zinc-700/60 hover:border-zinc-500 bg-[#09090b]/50"
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                      accept=".csv,.tsv,.txt,.xlsx,.xls,.ods,.json,.jsonl,.ndjson,.parquet,.zip"
                      onChange={onFileUpload}
                    />
                    <div className="h-16 w-16 mx-auto bg-zinc-900 rounded-2xl flex items-center justify-center mb-4 group-hover:scale-105 transition-transform duration-200">
                      <Upload className={`h-8 w-8 ${isDragging ? "text-emerald-400" : "text-zinc-200"}`} />
                    </div>
                    <h3 className="text-lg font-bold text-zinc-200 mb-2">
                      {isDragging ? "Drop file to upload" : "Drag & Drop Dataset"}
                    </h3>
                    <p className="text-xs text-zinc-400 mb-6 leading-relaxed">
                      CSV, TSV, XLSX, JSON, JSONL, Parquet, or ZIP up to 100 MB per file (plan tier limits apply).
                    </p>
                    <Button
                      type="button"
                      className="bg-zinc-800 hover:bg-zinc-700 text-zinc-50 rounded-xl relative z-20 pointer-events-none"
                    >
                      Browse Files
                    </Button>
                  </div>
                </div>
              ) : uploadState === "error" ? (
                <div className="space-y-6 py-2">
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-start gap-3">
                    <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-semibold text-rose-200">Upload Failed</h3>
                      {selectedFile && (
                        <p className="text-xs text-zinc-400 font-mono truncate">
                          {selectedFile.name} ({formatFileSize(selectedFile.size)})
                        </p>
                      )}
                      <p className="text-xs text-rose-100/90 leading-relaxed break-words">
                        {uploadError || "The dataset could not be uploaded. Please check the file and try again."}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {onResetUpload && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={onResetUpload}
                        className="border-zinc-700 text-zinc-300 hover:bg-zinc-800 rounded-xl text-xs"
                      >
                        Choose Different File
                      </Button>
                    )}
                    {onRetryUpload && selectedFile && (
                      <Button
                        type="button"
                        onClick={onRetryUpload}
                        className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs font-semibold"
                      >
                        <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                        Retry Upload
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-6 py-2">
                  {selectedFile && (
                    <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-[#09090b]/60 px-3.5 py-2.5">
                      <FileSpreadsheet className="h-4 w-4 text-zinc-300 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-zinc-200 truncate">{selectedFile.name}</div>
                        <div className="text-[11px] text-zinc-500 font-mono">
                          {formatFileSize(selectedFile.size)}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <div className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-2">
                        {uploadState === "uploading" && (
                          <>
                            <Upload className="h-4 w-4 text-zinc-200" /> Uploading File...
                          </>
                        )}
                        {uploadState === "validating" && (
                          <>
                            <ShieldCheck className="h-4 w-4 text-amber-400 animate-pulse" /> Validating &amp; Parsing...
                          </>
                        )}
                        {uploadState === "cleaning" && (
                          <>
                            <Settings2 className="h-4 w-4 text-zinc-200 animate-spin" /> Processing Rows...
                          </>
                        )}
                        {uploadState === "profiling" && (
                          <>
                            <Activity className="h-4 w-4 text-emerald-400 animate-pulse" /> Indexing Dataset...
                          </>
                        )}
                        {uploadState === "complete" && (
                          <>
                            <Database className="h-4 w-4 text-emerald-400" /> Upload Complete
                          </>
                        )}
                      </div>
                      <div className="text-xs font-bold text-zinc-200 font-mono tabular-nums">{progress}%</div>
                    </div>
                    <div className="h-2.5 bg-zinc-800 rounded-full overflow-hidden border border-zinc-700/50">
                      <motion.div
                        className={`h-full rounded-full ${
                          uploadState === "complete" ? "bg-emerald-500" : "bg-zinc-100"
                        }`}
                        initial={{ width: 0 }}
                        animate={{ width: `${progress}%` }}
                        transition={{ duration: 0.15 }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className={`flex items-center gap-3 text-xs ${progress >= 10 ? "text-emerald-400" : "text-zinc-500"}`}>
                      <Upload className="h-3.5 w-3.5" /> <span>Transferring file to server</span>
                    </div>
                    <div className={`flex items-center gap-3 text-xs ${progress >= 85 ? "text-emerald-400" : "text-zinc-500"}`}>
                      <ShieldCheck className="h-3.5 w-3.5" /> <span>Schema validation &amp; row parsing</span>
                    </div>
                    <div className={`flex items-center gap-3 text-xs ${progress >= 95 ? "text-emerald-400" : "text-zinc-500"}`}>
                      <Activity className="h-3.5 w-3.5" /> <span>Saving metadata &amp; query snapshot</span>
                    </div>
                  </div>

                  {isActiveUpload && onCancelUpload && (
                    <div className="flex justify-end pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onCancelUpload}
                        className="border-zinc-700 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 rounded-xl text-xs"
                      >
                        Cancel Upload
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

interface DatasetSpecsModalProps {
  dataset: any | null;
  metadata: any | null;
  onClose: () => void;
  onOpenDetail: (id: string) => void;
}

export function DatasetSpecsModal({ dataset, metadata: m, onClose, onOpenDetail }: DatasetSpecsModalProps) {
  return (
    <AnimatePresence>
      {dataset && m && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#09090b]/80 backdrop-blur-md overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="w-full max-w-4xl bg-[#111114] border border-zinc-700/50 rounded-2xl shadow-2xl overflow-hidden my-8"
          >
            <div className="p-6 border-b border-zinc-800/80 flex items-center justify-between bg-[#09090b]/40">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200">
                  <Database className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-zinc-50 truncate max-w-lg">{dataset.name}</h2>
                  <p className="text-xs text-zinc-400 mt-1">Full Enterprise Specification Profile &amp; Data Audit</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-2 text-zinc-400 hover:text-zinc-50 rounded-xl hover:bg-zinc-800 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 max-h-[70vh] overflow-y-auto space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-[#09090b]/40 p-4 rounded-xl border border-zinc-800/60 text-center">
                  <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Data Quality</div>
                  <div className="text-2xl font-extrabold text-emerald-400">{m.data_quality_score}%</div>
                  <div className="text-[9px] text-zinc-400 mt-1">Accuracy / Integrity</div>
                </div>
                <div className="bg-[#09090b]/40 p-4 rounded-xl border border-zinc-800/60 text-center">
                  <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Health Score</div>
                  <div className="text-2xl font-extrabold text-zinc-200">{m.health_score}/100</div>
                  <div className="text-[9px] text-zinc-400 mt-1">Overall Schema Integrity</div>
                </div>
                <div className="bg-[#09090b]/40 p-4 rounded-xl border border-zinc-800/60 text-center">
                  <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">ML Readiness</div>
                  <div className="text-2xl font-extrabold text-zinc-200">{m.ml_readiness}%</div>
                  <div className="text-[9px] text-zinc-400 mt-1">Model Compatibility</div>
                </div>
                <div className="bg-[#09090b]/40 p-4 rounded-xl border border-zinc-800/60 text-center">
                  <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Business Readiness</div>
                  <div className="text-2xl font-extrabold text-amber-400">{m.business_readiness}%</div>
                  <div className="text-[9px] text-zinc-400 mt-1">Decision Intelligence Fit</div>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider pb-1 border-b border-zinc-800">
                    Structural Statistics
                  </h3>
                  <div className="bg-[#09090b]/20 rounded-xl border border-zinc-800/50 divide-y divide-zinc-800/60 overflow-hidden text-sm">
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Total Row Count</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.row_count.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Total Column Count</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.column_count}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Numeric Columns</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.numeric_columns}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Categorical Columns</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.categorical_columns}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Datetime Columns</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.datetime_columns}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Boolean Columns</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.boolean_columns}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Text Columns</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.text_columns}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Primary Key Candidates</span>
                      <span className="font-mono text-zinc-200 font-semibold truncate max-w-[200px]">
                        {m.primary_key_candidates.length > 0 ? m.primary_key_candidates.join(", ") : "None detected"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider pb-1 border-b border-zinc-800">
                    Data Integrity &amp; Quality
                  </h3>
                  <div className="bg-[#09090b]/20 rounded-xl border border-zinc-800/50 divide-y divide-zinc-800/60 overflow-hidden text-sm">
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">File Size</span>
                      <span className="font-mono text-zinc-50 font-semibold">
                        {m.file_size >= 1024 * 1024 * 1024
                          ? `${(m.file_size / (1024 * 1024 * 1024)).toFixed(2)} GB`
                          : `${(m.file_size / (1024 * 1024)).toFixed(2)} MB`}
                      </span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Memory Usage</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.memory_usage_mb} MB</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Missing Null Values</span>
                      <span className="font-mono text-amber-400 font-semibold">{m.missing_values.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Duplicate Rows</span>
                      <span className="font-mono text-amber-400 font-semibold">{m.duplicate_rows.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Duplicate Primary IDs</span>
                      <span className="font-mono text-emerald-400 font-semibold">{m.duplicate_ids}</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Forecast Readiness</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.forecast_readiness}%</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Visualization Readiness</span>
                      <span className="font-mono text-zinc-50 font-semibold">{m.visualization_readiness}%</span>
                    </div>
                    <div className="flex justify-between p-3">
                      <span className="text-zinc-400">Processing Status</span>
                      <span className="font-semibold text-emerald-400 capitalize">{m.processing_status}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider pb-1 border-b border-zinc-800">
                  Enterprise Governance &amp; Audit Trail
                </h3>
                <div className="bg-[#09090b]/40 rounded-xl p-4 border border-zinc-800/60 text-xs grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Owner</div>
                    <div className="text-zinc-200 font-semibold">{m.owner}</div>
                    <div className="text-[10px] text-zinc-400 truncate max-w-[200px]">{m.owner_email}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Workspace Allocation</div>
                    <div className="text-zinc-200 font-semibold">{m.workspace}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Parent Organization</div>
                    <div className="text-zinc-200 font-semibold">{m.organization}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Assigned Project</div>
                    <div className="text-zinc-200 font-semibold">{m.project}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Dataset Version</div>
                    <div className="text-zinc-200 font-semibold">v{m.dataset_version}.0 (Production)</div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Storage Bucket</div>
                    <div className="text-zinc-200 font-semibold font-mono">{m.storage_bucket}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-zinc-500 font-medium mb-1">Dataset UUID Token</div>
                    <div className="text-zinc-200 font-mono select-all truncate">{m.dataset_id}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Audit Tags</div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {m.tags.map((tag: string) => (
                        <span
                          key={tag}
                          className="text-[9px] font-semibold bg-zinc-800 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700/50"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Upload Date &amp; Time</div>
                    <div className="text-zinc-300 font-semibold font-mono">
                      {new Date(m.upload_time).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 font-medium mb-1">Last Analysis Cycle</div>
                    <div className="text-zinc-300 font-semibold font-mono">
                      {new Date(m.last_analyzed).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-[#09090b]/60 border-t border-zinc-800/80 flex justify-end gap-3">
              <Button
                variant="outline"
                className="rounded-xl border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                onClick={onClose}
              >
                Close Profile
              </Button>
              <Button
                className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl"
                onClick={() => onOpenDetail(dataset.id)}
              >
                Open Detail Analytics
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
