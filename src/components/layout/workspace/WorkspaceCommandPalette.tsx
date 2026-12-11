import React from "react";
import { Search } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useNavigate } from "react-router-dom";
import type { UnifiedCommandItem } from "@/config/workspaceNavigation";

interface WorkspaceCommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  search: string;
  setSearch: (val: string) => void;
  category: string;
  setCategory: (val: string) => void;
  items: UnifiedCommandItem[];
  selectedIndex: number;
  setSelectedIndex: (index: number) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}

export function WorkspaceCommandPalette({
  isOpen,
  onClose,
  search,
  setSearch,
  category,
  setCategory,
  items,
  selectedIndex,
  setSelectedIndex,
  onKeyDown,
}: WorkspaceCommandPaletteProps) {
  const navigate = useNavigate();

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-start justify-center pt-20 px-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.14 }}
            className="w-full max-w-xl rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
          >
            <div className="flex items-center px-4 py-3 border-b border-zinc-800 gap-3">
              <Search className="h-4 w-4 text-zinc-500 shrink-0" />
              <input
                type="text"
                placeholder="Search pages, datasets, projects, or actions..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={onKeyDown}
                className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
                autoFocus
              />
              <button
                type="button"
                onClick={onClose}
                className="text-[10px] font-mono text-zinc-500 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800 hover:text-zinc-300 cursor-pointer"
              >
                ESC
              </button>
            </div>

            <div className="flex items-center gap-1 px-3 py-2 border-b border-zinc-800 bg-[#0d0d10] overflow-x-auto scrollbar-hide text-xs">
              {[
                { id: "all", label: "All" },
                { id: "pages", label: "Pages" },
                { id: "actions", label: "Actions" },
                { id: "projects", label: "Projects" },
                { id: "datasets", label: "Datasets" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    category === tab.id
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-0.5 max-h-[380px]">
              {items.length === 0 ? (
                <div className="text-center py-10">
                  <p className="text-sm font-medium text-zinc-300">No results found</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Try searching for &apos;AI Analyst&apos;, &apos;Forecasting&apos;, or &apos;Datasets&apos;.
                  </p>
                </div>
              ) : (
                items.map((cmdItem, index) => {
                  const Icon = cmdItem.icon;
                  const isSelected = index === selectedIndex;
                  return (
                    <div
                      key={cmdItem.id}
                      onClick={() => {
                        if (cmdItem.onExecute) {
                          cmdItem.onExecute();
                        } else if (cmdItem.to) {
                          navigate(cmdItem.to);
                        }
                        onClose();
                        setSearch("");
                      }}
                      onMouseEnter={() => setSelectedIndex(index)}
                      className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                        isSelected ? "bg-zinc-800 text-zinc-50" : "text-zinc-300 hover:bg-zinc-900"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isSelected ? "text-zinc-100" : "text-zinc-500"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{cmdItem.label}</div>
                          {cmdItem.description && (
                            <p className="text-xs text-zinc-500 truncate">{cmdItem.description}</p>
                          )}
                        </div>
                      </div>
                      <span className="text-[11px] text-zinc-500 shrink-0 ml-3">
                        {cmdItem.categoryLabel}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-zinc-800 bg-[#0d0d10] flex items-center justify-between text-[11px] font-mono text-zinc-500">
              <span>↑↓ navigate &middot; enter select</span>
              <span className="tabular-nums">{items.length} items</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
