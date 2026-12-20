import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AdminConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
  isProcessing?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function AdminConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  isProcessing = false,
  onConfirm,
  onCancel,
}: AdminConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isProcessing) onCancel();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, isProcessing, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => !isProcessing && onCancel()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-confirm-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.14 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    variant === "danger"
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                      : "border-zinc-700 bg-zinc-800 text-zinc-200"
                  }`}
                >
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2 id="admin-confirm-title" className="text-sm font-semibold text-zinc-50">
                    {title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{description}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isProcessing}
                onClick={onCancel}
                aria-label="Close dialog"
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProcessing}
                onClick={onCancel}
                className="border-zinc-800 bg-[#09090b] text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
              >
                {cancelLabel}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isProcessing}
                onClick={onConfirm}
                className={
                  variant === "danger"
                    ? "bg-rose-600 text-xs font-medium text-white hover:bg-rose-500"
                    : "bg-zinc-100 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
                }
              >
                {isProcessing && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {confirmLabel}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
