import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Database, Upload, ShieldCheck, Settings2, Activity, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export type DatasetUploadPhase = "idle" | "uploading" | "validating" | "cleaning" | "profiling" | "complete";

interface DatasetUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  uploadState: DatasetUploadPhase;
  progress: number;
  selectedProjectId: string;
  onSelectProjectId: (id: string) => void;
  projectsData?: any[];
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export function DatasetUploadModal({
  isOpen,
  onClose,
  uploadState,
  progress,
  selectedProjectId,
  onSelectProjectId,
  projectsData,
  onFileUpload,
}: DatasetUploadModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#09090b]/60 backdrop-blur-md">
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
                <p className="text-sm text-zinc-400 mt-1">Initialize Data Intelligence Pipeline.</p>
              </div>
              {uploadState === "idle" && (
                <button
                  onClick={onClose}
                  className="p-2 text-zinc-400 hover:text-zinc-50 rounded-xl hover:bg-zinc-800 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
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
                  <div className="border-2 border-dashed border-zinc-700/60 hover:border-zinc-700 bg-[#09090b]/50 rounded-2xl p-12 text-center transition-colors relative group">
                    <input
                      type="file"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                      accept=".csv,.xlsx,.json,.parquet"
                      onChange={onFileUpload}
                    />
                    <div className="h-16 w-16 mx-auto bg-zinc-900 rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300">
                      <Upload className="h-8 w-8 text-zinc-200" />
                    </div>
                    <h3 className="text-lg font-bold text-zinc-200 mb-2">Drag &amp; Drop Dataset</h3>
                    <p className="text-sm text-zinc-400 mb-6">Supports CSV, Excel, JSON, Parquet up to 2GB.</p>
                    <Button className="bg-zinc-800 hover:bg-zinc-700 text-zinc-50 rounded-xl relative z-20 pointer-events-none">
                      Browse Files
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-8 py-4">
                  <div className="flex justify-between items-center mb-2">
                    <div className="text-sm font-bold text-zinc-200 uppercase tracking-widest flex items-center gap-2">
                      {uploadState === "uploading" && (
                        <>
                          <Upload className="h-4 w-4 text-zinc-200 animate-bounce" /> Uploading...
                        </>
                      )}
                      {uploadState === "validating" && (
                        <>
                          <ShieldCheck className="h-4 w-4 text-amber-400 animate-pulse" /> Validating Schema...
                        </>
                      )}
                      {uploadState === "cleaning" && (
                        <>
                          <Settings2 className="h-4 w-4 text-zinc-200 animate-spin" /> Cleaning Data...
                        </>
                      )}
                      {uploadState === "profiling" && (
                        <>
                          <Activity className="h-4 w-4 text-emerald-400 animate-pulse" /> Profiling &amp; Analytics...
                        </>
                      )}
                      {uploadState === "complete" && (
                        <>
                          <Database className="h-4 w-4 text-zinc-200" /> Complete!
                        </>
                      )}
                    </div>
                    <div className="text-sm font-bold text-zinc-200">{progress}%</div>
                  </div>
                  <div className="h-3 bg-zinc-800 rounded-full overflow-hidden border border-zinc-700/50">
                    <motion.div
                      className="h-full bg-zinc-100 text-zinc-950 rounded-full"
                      initial={{ width: 0 }}
                      animate={{ width: `${progress}%` }}
                      transition={{ duration: 0.2 }}
                    />
                  </div>

                  <div className="space-y-3">
                    <div className={`flex items-center gap-3 text-sm ${progress >= 20 ? "text-emerald-400" : "text-zinc-500"}`}>
                      <ShieldCheck className="h-4 w-4" /> <span>Schema Validation &amp; Type Detection</span>
                    </div>
                    <div className={`flex items-center gap-3 text-sm ${progress >= 50 ? "text-emerald-400" : "text-zinc-500"}`}>
                      <Settings2 className="h-4 w-4" /> <span>Null Handling &amp; Outlier Detection</span>
                    </div>
                    <div className={`flex items-center gap-3 text-sm ${progress >= 80 ? "text-emerald-400" : "text-zinc-500"}`}>
                      <Activity className="h-4 w-4" /> <span>Statistical Profiling &amp; EDA</span>
                    </div>
                  </div>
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
