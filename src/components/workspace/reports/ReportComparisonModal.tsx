import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeftRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ReportComparisonModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportA: any;
  reportB: any;
  parsedA: any;
  parsedB: any;
}

export function ReportComparisonModal({
  isOpen,
  onClose,
  reportA,
  reportB,
  parsedA,
  parsedB,
}: ReportComparisonModalProps) {
  return (
    <AnimatePresence>
      {isOpen &&
        reportA &&
        reportB &&
        typeof document !== "undefined" &&
        document.body &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-[#09090b]/90 backdrop-blur-xl overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-5xl bg-[#111114] border border-zinc-800 rounded-2xl shadow-2xl p-6 relative my-8 text-zinc-100 space-y-6"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="h-6 w-6 text-zinc-200" />
                  <div>
                    <h2 className="text-lg font-extrabold text-zinc-50">Side-by-Side Report Version Comparison</h2>
                    <p className="text-xs text-zinc-400">
                      Comparing statistical findings, precision metrics, and strategic actions
                    </p>
                  </div>
                </div>

                <button onClick={onClose} className="text-zinc-400 hover:text-zinc-50 p-2">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-700 space-y-1">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800/80 text-zinc-200">
                    Version A (Base)
                  </span>
                  <h3 className="text-sm font-bold text-zinc-50 mt-1">{reportA.title}</h3>
                  <p className="text-[11px] text-zinc-400">
                    Created: {new Date(reportA.created_at).toLocaleString()} | Format: {reportA.format}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-700 space-y-1">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800/80 text-zinc-200">
                    Version B (Comparison)
                  </span>
                  <h3 className="text-sm font-bold text-zinc-50 mt-1">{reportB.title}</h3>
                  <p className="text-[11px] text-zinc-400">
                    Created: {new Date(reportB.created_at).toLocaleString()} | Format: {reportB.format}
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-[#09090b]/60 border border-zinc-800 space-y-2">
                  <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider block">
                    Executive Summary (A)
                  </span>
                  <p className="text-xs text-zinc-300 leading-relaxed">{parsedA?.executive_summary || "N/A"}</p>
                </div>

                <div className="p-4 rounded-xl bg-[#09090b]/60 border border-zinc-800 space-y-2">
                  <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider block">
                    Executive Summary (B)
                  </span>
                  <p className="text-xs text-zinc-300 leading-relaxed">{parsedB?.executive_summary || "N/A"}</p>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase text-zinc-300 tracking-wider">Key Findings Comparison</h4>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-800 space-y-2">
                    <span className="text-xs font-bold text-zinc-200">Version A Findings</span>
                    <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
                      {(parsedA?.key_findings || []).map((f: string, i: number) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-xl bg-[#09090b] border border-zinc-800 space-y-2">
                    <span className="text-xs font-bold text-zinc-200">Version B Findings</span>
                    <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
                      {(parsedB?.key_findings || []).map((f: string, i: number) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t border-zinc-800">
                <Button onClick={onClose} className="bg-zinc-800 hover:bg-zinc-700 text-zinc-50 rounded-xl text-xs font-bold">
                  Close Comparison
                </Button>
              </div>
            </motion.div>
          </div>,
          document.body
        )}
    </AnimatePresence>
  );
}
