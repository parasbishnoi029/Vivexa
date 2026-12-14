import React from "react";
import { WifiOff, X } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface WorkspaceModalsProps {
  isOnline: boolean;
  showNewWorkspaceModal: boolean;
  setShowNewWorkspaceModal: (open: boolean) => void;
  newWorkspaceName: string;
  setNewWorkspaceName: (name: string) => void;
  newWorkspaceIndustry: string;
  setNewWorkspaceIndustry: (industry: string) => void;
  isCreatingWorkspace: boolean;
  handleCreateWorkspace: (e: React.FormEvent) => void;
}

const TEAM_INDUSTRY_OPTIONS = [
  "Enterprise Analytics",
  "Finance & FP&A",
  "Product & Growth",
  "Operations & Supply Chain",
  "Sales & Revenue Ops",
  "Research & Data Science",
];

export function WorkspaceModals({
  isOnline,
  showNewWorkspaceModal,
  setShowNewWorkspaceModal,
  newWorkspaceName,
  setNewWorkspaceName,
  newWorkspaceIndustry,
  setNewWorkspaceIndustry,
  isCreatingWorkspace,
  handleCreateWorkspace,
}: WorkspaceModalsProps) {
  return (
    <>
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm px-4"
          >
            <div className="bg-[#111114] border border-red-900/60 rounded-xl shadow-2xl p-3.5 flex items-center gap-3">
              <WifiOff className="h-4 w-4 text-red-400 shrink-0" />
              <div className="min-w-0">
                <h4 className="text-xs font-medium text-zinc-100">Connection offline</h4>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Live syncing is paused until network access returns.
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showNewWorkspaceModal && (
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.14 }}
              className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-50">Create team organization</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Share datasets, projects, and signed briefings with role-based access
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewWorkspaceModal(false)}
                  className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateWorkspace} className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="workspace-name" className="block text-xs font-medium text-zinc-300">
                    Organization name
                  </label>
                  <input
                    id="workspace-name"
                    type="text"
                    placeholder="e.g. Acme Finance Team"
                    value={newWorkspaceName}
                    onChange={(e) => setNewWorkspaceName(e.target.value)}
                    required
                    minLength={2}
                    disabled={isCreatingWorkspace}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500 transition-colors"
                    autoFocus
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="workspace-industry" className="block text-xs font-medium text-zinc-300">
                    Team focus
                  </label>
                  <select
                    id="workspace-industry"
                    value={newWorkspaceIndustry}
                    onChange={(e) => setNewWorkspaceIndustry(e.target.value)}
                    disabled={isCreatingWorkspace}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500 transition-colors"
                  >
                    {TEAM_INDUSTRY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowNewWorkspaceModal(false)}
                    disabled={isCreatingWorkspace}
                    className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingWorkspace || newWorkspaceName.trim().length < 2}
                    className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-medium text-zinc-950 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isCreatingWorkspace ? "Creating..." : "Create organization"}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
