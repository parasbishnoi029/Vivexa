import React from "react";
import { AnimatePresence } from "motion/react";
import { X, Plus, Sparkles, Database, Shield, CheckCircle2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PYODIDE_SANDBOX_POLICY } from "@/lib/pyodideSandbox";
import type { Cell } from "@/stores/workspaceStore";
import { STARTER_TEMPLATES } from "./notebookConstants";

interface NotebookInlineModalsProps {
  newNotebookModal: boolean;
  setNewNotebookModal: (open: boolean) => void;
  newNbTitle: string;
  setNewNbTitle: (val: string) => void;
  handleCreateNotebook: (templateCells?: Cell[], title?: string) => void;
  aiModalOpen: boolean;
  setAiModalOpen: (open: boolean) => void;
  aiPrompt: string;
  setAiPrompt: (val: string) => void;
  selectedDatasetName?: string;
  handleAiGenerate: () => void;
  showSandboxPolicyModal: boolean;
  setShowSandboxPolicyModal: (open: boolean) => void;
}

export function NotebookInlineModals({
  newNotebookModal,
  setNewNotebookModal,
  newNbTitle,
  setNewNbTitle,
  handleCreateNotebook,
  aiModalOpen,
  setAiModalOpen,
  aiPrompt,
  setAiPrompt,
  selectedDatasetName,
  handleAiGenerate,
  showSandboxPolicyModal,
  setShowSandboxPolicyModal,
}: NotebookInlineModalsProps) {
  return (
    <>
      {/* NEW NOTEBOOK CREATION MODAL */}
      <AnimatePresence>
        {newNotebookModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <div className="bg-[#111114] border border-zinc-800 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
              <button
                onClick={() => setNewNotebookModal(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-50"
              >
                <X className="h-5 w-5" />
              </button>

              <h3 className="text-lg font-bold text-zinc-50 mb-1 flex items-center gap-2">
                <Plus className="h-5 w-5 text-zinc-200" /> Create New Notebook
              </h3>
              <p className="text-xs text-zinc-400 mb-4">
                Initialize a clean workspace file or select a starter template.
              </p>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">Notebook Title</label>
                  <Input
                    placeholder="e.g. Q3 Growth Modeling"
                    value={newNbTitle}
                    onChange={(e) => setNewNbTitle(e.target.value)}
                    className="bg-[#09090b] border-zinc-800 rounded-xl"
                  />
                </div>

                <div className="space-y-2 pt-2">
                  <span className="text-xs font-semibold text-zinc-400">Quick Starter Presets</span>
                  <div className="grid grid-cols-1 gap-2">
                    {STARTER_TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => handleCreateNotebook(t.cells, t.name.replace(/[^a-zA-Z0-9 ]/g, ""))}
                        className="text-left p-3 rounded-xl bg-[#09090b] border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/40 transition-all text-xs"
                      >
                        <div className="font-bold text-zinc-200">{t.name}</div>
                        <div className="text-[10px] text-zinc-400 mt-0.5">{t.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    onClick={() => setNewNotebookModal(false)}
                    variant="ghost"
                    className="text-zinc-400 text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => handleCreateNotebook()}
                    className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold text-xs rounded-xl"
                  >
                    Create Blank Notebook
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* AI INJECTION ASSISTANT MODAL */}
      <AnimatePresence>
        {aiModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <div className="bg-[#111114] border border-zinc-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl relative">
              <button
                onClick={() => setAiModalOpen(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-50"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-2.5 bg-zinc-900 border border-zinc-700 rounded-xl text-zinc-200">
                  <Sparkles className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-zinc-50">AI Copilot Notebook Integration</h3>
                  <p className="text-xs text-zinc-400">
                    Compose cells, correct structures, and clean datasets instantly.
                  </p>
                </div>
              </div>

              <textarea
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Describe your data science task (e.g. 'Generate a matplotlib line chart tracking month vs sales')..."
                className="w-full h-32 bg-[#09090b] border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200 focus:outline-none focus:border-zinc-700 mb-4 font-sans leading-relaxed"
              />

              <div className="flex items-center justify-between text-xs text-zinc-500">
                <div className="flex items-center gap-1">
                  <Database className="h-3 w-3 text-amber-500" />
                  Grounded: {selectedDatasetName || "Active Context"}
                </div>
                <div className="flex items-center gap-2">
                  <Button onClick={() => setAiModalOpen(false)} variant="ghost" className="text-zinc-400 h-9">
                    Cancel
                  </Button>
                  <Button
                    onClick={handleAiGenerate}
                    className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold h-9 px-4 rounded-xl"
                  >
                    Generate &amp; Inject Code
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* PYODIDE WASM ZERO-TRUST SANDBOX POLICY MODAL */}
      <AnimatePresence>
        {showSandboxPolicyModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/80 backdrop-blur-md p-4 animate-in fade-in">
            <div className="bg-[#111114] border border-zinc-800 rounded-3xl p-6 max-w-xl w-full shadow-2xl relative space-y-5 text-left">
              <button
                onClick={() => setShowSandboxPolicyModal(false)}
                className="absolute top-4 right-4 p-1.5 text-zinc-400 hover:text-zinc-50 rounded-lg hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-3 border-b border-zinc-800/80 pb-4">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Shield className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-50 flex items-center gap-2">
                    {PYODIDE_SANDBOX_POLICY.name}
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      {PYODIDE_SANDBOX_POLICY.version}
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Isolated in-browser WebAssembly worker environment with defense-in-depth isolation.
                  </p>
                </div>
              </div>

              <div className="space-y-4 text-xs">
                <div>
                  <h4 className="font-bold text-zinc-300 uppercase tracking-wider text-[10px] mb-2 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Permitted Analytical Libraries
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {PYODIDE_SANDBOX_POLICY.allowedPackages.map((pkg) => (
                      <span
                        key={pkg}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 font-mono text-[11px]"
                      >
                        {pkg}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="font-bold text-zinc-300 uppercase tracking-wider text-[10px] mb-2 flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-rose-400" /> Blocked System Calls &amp; Modules
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {PYODIDE_SANDBOX_POLICY.blockedSyscalls.map((call) => (
                      <span
                        key={call}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 font-mono text-[11px]"
                      >
                        ⛔ {call}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1">
                    <span className="text-[10px] text-zinc-500 font-mono block uppercase">Max Compute Timeout</span>
                    <span className="text-sm font-bold text-zinc-50">
                      {PYODIDE_SANDBOX_POLICY.maxExecutionTimeoutMs / 1000} Seconds
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 space-y-1">
                    <span className="text-[10px] text-zinc-500 font-mono block uppercase">Process Memory Boundary</span>
                    <span className="text-sm font-bold text-zinc-50">
                      {PYODIDE_SANDBOX_POLICY.memoryBoundaryMB} MB Local RAM
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
                <span className="text-[11px] text-zinc-400">
                  Runs 100% locally in browser WASM. Zero remote compute egress.
                </span>
                <Button
                  onClick={() => setShowSandboxPolicyModal(false)}
                  className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs font-bold"
                >
                  Got It
                </Button>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
