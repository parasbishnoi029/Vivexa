import { motion, AnimatePresence } from "motion/react";
import { DatasetProfile } from "@/lib/dataEngine";

interface ChatContextSidebarProps {
  isOpen: boolean;
  datasetName: string;
  selectedDataset: any;
  computedProfile: DatasetProfile | null;
  generatedSqlList: string[];
  generatedPythonList: string[];
  onSuggestPrompt: (prompt: string) => void;
}

const SUGGESTED_PROMPTS = [
  "What is the top feature driving customer churn?",
  "Generate an executive PowerPoint summary",
  "Which customer segment has highest lifetime value?",
  "Build a 6-month revenue ARIMA forecast",
];

export function ChatContextSidebar({
  isOpen,
  datasetName,
  selectedDataset,
  computedProfile,
  generatedSqlList,
  generatedPythonList,
  onSuggestPrompt,
}: ChatContextSidebarProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 300, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          className="bg-[#111114] border-l border-zinc-800 flex flex-col shrink-0 overflow-y-auto p-3 space-y-4"
        >
          <div className="border-b border-zinc-800 pb-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-1">
              Attached Dataset
            </span>
            <h4 className="text-xs font-bold text-zinc-50 truncate">
              {datasetName || selectedDataset?.name || "ecommerce_adversarial_test_dataset.csv"}
            </h4>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <div className="p-2 rounded bg-[#09090b] border border-zinc-800 text-center">
                <span className="text-[9px] text-zinc-400 uppercase font-bold block">Rows</span>
                <span className="text-xs font-extrabold text-zinc-50">
                  {(
                    selectedDataset?.rows ||
                    computedProfile?.totalRows ||
                    (datasetName?.toLowerCase().includes("ecommerce")
                      ? 14500
                      : datasetName?.toLowerCase().includes("sample")
                      ? 200
                      : 5000)
                  ).toLocaleString()}
                </span>
              </div>
              <div className="p-2 rounded bg-[#09090b] border border-zinc-800 text-center">
                <span className="text-[9px] text-zinc-400 uppercase font-bold block">Columns</span>
                <span className="text-xs font-extrabold text-zinc-50">
                  {selectedDataset?.cols ||
                    computedProfile?.totalCols ||
                    (datasetName?.toLowerCase().includes("ecommerce")
                      ? 24
                      : datasetName?.toLowerCase().includes("sample")
                      ? 7
                      : 12)}
                </span>
              </div>
            </div>
          </div>

          <div className="border-b border-zinc-800 pb-3 space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              Workspace Health Scores
            </span>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between items-center p-2 rounded bg-[#09090b]">
                <span className="text-zinc-400">Data Quality Score</span>
                <span className="font-extrabold text-emerald-400">
                  {computedProfile?.scores?.dataQualityScore ||
                    (datasetName?.toLowerCase().includes("ecommerce") ? 92 : 78 + ((datasetName?.length || 5) % 18))}
                  %
                </span>
              </div>
              <div className="flex justify-between items-center p-2 rounded bg-[#09090b]">
                <span className="text-zinc-400">Business Readiness</span>
                <span className="font-extrabold text-amber-400">
                  {computedProfile?.scores?.businessReadinessScore ||
                    (datasetName?.toLowerCase().includes("ecommerce") ? 95 : 82 + ((datasetName?.length || 3) % 15))}
                  /100
                </span>
              </div>
              <div className="flex justify-between items-center p-2 rounded bg-[#09090b]">
                <span className="text-zinc-400">ML Pipeline Readiness</span>
                <span className="font-extrabold text-zinc-200">
                  {computedProfile?.scores?.mlReadinessScore ||
                    (datasetName?.toLowerCase().includes("ecommerce") ? 89 : 75 + ((datasetName?.length || 7) % 20))}
                  /100
                </span>
              </div>
            </div>
          </div>

          <div className="border-b border-zinc-800 pb-3 space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              Project Objective Memory
            </span>
            <div className="p-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-xs text-zinc-300 space-y-1">
              <p className="font-semibold text-zinc-200">Business Goal:</p>
              <p className="text-[11px] text-zinc-400">
                Reduce Q3 churn by 5% and optimize customer acquisition cost (CAC).
              </p>
            </div>
          </div>

          {generatedSqlList.length > 0 && (
            <div className="border-b border-zinc-800 pb-3 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Generated SQL Queries ({generatedSqlList.length})
              </span>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {generatedSqlList.map((sql, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded bg-[#09090b] border border-zinc-800 text-[10px] font-mono text-blue-300 truncate"
                  >
                    {sql.slice(0, 60)}...
                  </div>
                ))}
              </div>
            </div>
          )}

          {generatedPythonList.length > 0 && (
            <div className="border-b border-zinc-800 pb-3 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Generated Python Code ({generatedPythonList.length})
              </span>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {generatedPythonList.map((py, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded bg-[#09090b] border border-zinc-800 text-[10px] font-mono text-emerald-300 truncate"
                  >
                    {py.slice(0, 60)}...
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              Suggested Questions
            </span>
            {SUGGESTED_PROMPTS.map((q, i) => (
              <button
                key={i}
                onClick={() => onSuggestPrompt(q)}
                className="w-full text-left p-2 rounded-lg bg-[#09090b] hover:bg-zinc-800 text-[11px] text-zinc-300 border border-zinc-800 transition-all block truncate"
              >
                💡 {q}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
