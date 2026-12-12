import React, { useState, useMemo, useCallback } from "react";
import {
  Play,
  Trash2,
  Copy,
  CopyPlus,
  Bot,
  Sparkles,
  Clock,
  Ban,
  Lock,
  Code,
  RefreshCw,
  Wand2,
  AlignLeft,
  ChevronRight,
  FileText,
  MoreHorizontal,
  Terminal,
  ArrowUp,
  ArrowDown,
  CheckCheck,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Cell } from "@/stores/workspaceStore";
import Markdown from "react-markdown";
import CodeMirror from "@uiw/react-codemirror";
import { sql } from "@codemirror/lang-sql";
import { python } from "@codemirror/lang-python";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  createLSPLinter,
  createLSPHoverTooltip,
  createLSPAutocomplete,
} from "./codemirrorLspExtension";

interface NotebookCellEditorProps {
  cell: Cell;
  index: number;
  isActive: boolean;
  notebookMode?: "command" | "edit";
  isLockedByPeer?: { name: string; role: string; color: string; isTyping: boolean } | null;
  executionMeta?: { durationMs: number; timestamp: string };
  runtime: "wasm" | "microvm";
  onRuntimeChange: (runtime: "wasm" | "microvm") => void;
  onExecute: () => void;
  onRunAndAdvance?: () => void;
  onRunInPlace?: () => void;
  onRunAndInsertBelow?: () => void;
  onEnterCommandMode?: () => void;
  onCancel: () => void;
  onRunAbove: () => void;
  onRunBelow: () => void;
  onUpdateCode: (code: string) => void;
  onUpdateType: (type: "python" | "sql" | "markdown") => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onTriggerCopilot: () => void;
  onQuickAiAction: (action: "explain" | "optimize" | "visualize" | "fix" | "docstring") => void;
  onFocus: () => void;
  onBlur: () => void;
  children?: React.ReactNode;
}

const NotebookCellEditorComponent: React.FC<NotebookCellEditorProps> = ({
  cell,
  index,
  isActive,
  notebookMode = "edit",
  isLockedByPeer,
  executionMeta,
  onExecute,
  onRunAndAdvance,
  onRunInPlace,
  onRunAndInsertBelow,
  onEnterCommandMode,
  onCancel,
  onRunAbove,
  onRunBelow,
  onUpdateCode,
  onUpdateType,
  onDuplicate,
  onDelete,
  onMoveUp,
  onMoveDown,
  onTriggerCopilot,
  onQuickAiAction,
  onFocus,
  onBlur,
  children,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMdEditing, setIsMdEditing] = useState(cell.type === "markdown" && !cell.output);
  const [showAiQuickMenu, setShowAiQuickMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const extensions = useMemo(
    () => [
      cell.type === "sql" ? sql() : cell.type === "python" ? python() : markdown(),
      createLSPLinter(cell.type),
      createLSPHoverTooltip(cell.type),
      createLSPAutocomplete(cell.type),
    ],
    [cell.type]
  );

  const formatCellCode = useCallback(() => {
    if (cell.type === "sql") {
      const sqlKeywords = [
        "SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT",
        "JOIN", "LEFT JOIN", "RIGHT JOIN", "INNER JOIN", "ON", "AND", "OR",
        "AS", "COUNT", "SUM", "AVG", "MIN", "MAX", "DISTINCT", "CASE", "WHEN",
        "THEN", "ELSE", "END", "OVER", "PARTITION BY", "WITH",
      ];
      let formatted = cell.code;
      sqlKeywords.forEach((kw) => {
        const regex = new RegExp(`\\b${kw}\\b`, "gi");
        formatted = formatted.replace(regex, kw);
      });
      onUpdateCode(formatted);
      toast.success("Formatted SQL keywords.");
    } else if (cell.type === "python") {
      const cleanLines = cell.code.split("\n").map((l) => l.trimEnd());
      onUpdateCode(cleanLines.join("\n"));
      toast.success("Cleaned Python trailing whitespace.");
    }
  }, [cell.code, cell.type, onUpdateCode]);

  const handleCopyCode = useCallback(() => {
    navigator.clipboard.writeText(cell.code);
    setCopiedCode(true);
    toast.success("Copied cell code.");
    setTimeout(() => setCopiedCode(false), 1500);
  }, [cell.code]);

  // Capture run/exit shortcuts before CodeMirror handles Enter
  const handleEditorKeyDownCapture = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        if (onRunAndAdvance) onRunAndAdvance();
        else onExecute();
        return;
      }

      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        if (onRunInPlace) onRunInPlace();
        else onExecute();
        return;
      }

      if (e.key === "Enter" && e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        if (onRunAndInsertBelow) onRunAndInsertBelow();
        else onExecute();
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        onEnterCommandMode?.();
        return;
      }
    },
    [onRunAndAdvance, onExecute, onRunInPlace, onRunAndInsertBelow, onEnterCommandMode]
  );

  const badgeStyles = useMemo(() => {
    switch (cell.type) {
      case "python":
        return "bg-blue-500/10 text-blue-300 border-blue-500/25";
      case "sql":
        return "bg-amber-500/10 text-amber-300 border-amber-500/25";
      case "markdown":
        return "bg-emerald-500/10 text-emerald-300 border-emerald-500/25";
      default:
        return "bg-zinc-800 text-zinc-300 border-zinc-700";
    }
  }, [cell.type]);

  return (
    <Card
      id={cell.id}
      onClick={onFocus}
      className={`group relative bg-[#111114] border transition-colors duration-150 rounded-2xl overflow-visible ${
        isActive
          ? notebookMode === "edit"
            ? "border-emerald-500/50 ring-1 ring-emerald-500/20"
            : "border-zinc-600 ring-1 ring-zinc-700/60"
          : "border-zinc-800/80 hover:border-zinc-700/80"
      }`}
    >
      {/* Lateral Focus Indicator */}
      <div
        className={`absolute -left-[1px] top-3 bottom-3 w-1 rounded-r-full transition-opacity duration-150 ${
          isActive
            ? notebookMode === "edit"
              ? "bg-emerald-500 opacity-100"
              : "bg-zinc-200 opacity-100"
            : "opacity-0 group-hover:opacity-40 bg-zinc-600"
        }`}
      />

      {/* Cell Header Bar */}
      <div className="px-3.5 py-2 flex items-center justify-between border-b border-zinc-800/70 bg-[#09090b]/50 rounded-t-2xl select-none">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsCollapsed(!isCollapsed);
            }}
            className="text-zinc-500 hover:text-zinc-300 p-1 rounded-md hover:bg-zinc-800/50 transition-colors"
            title={isCollapsed ? "Expand cell" : "Collapse cell"}
          >
            <ChevronRight
              className={`h-3.5 w-3.5 transition-transform duration-150 ${isCollapsed ? "" : "rotate-90"}`}
            />
          </button>

          {/* Cell Type & Execution Counter */}
          <div className="flex items-center gap-1.5 font-mono">
            <span
              className={`px-2 py-0.5 rounded-md font-bold uppercase text-[10px] tracking-wide border flex items-center gap-1.5 tabular-nums ${badgeStyles}`}
            >
              {cell.isExecuting ? (
                <span className="text-amber-300 font-bold flex items-center gap-1">
                  <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                  <span>[*] {cell.type}</span>
                </span>
              ) : (
                <span>
                  [{index + 1}] {cell.type}
                </span>
              )}
            </span>
          </div>

          {/* Engine label */}
          {cell.type !== "markdown" && (
            <span className="hidden sm:inline-block text-[10px] font-mono text-zinc-500 px-1.5 py-0.5 rounded bg-[#09090b] border border-zinc-800/80">
              {cell.type === "python" ? "Pyodide WASM" : "DuckDB SQL"}
            </span>
          )}

          {/* Execution Duration */}
          {executionMeta && (
            <span className="text-[10px] text-zinc-400 hidden sm:flex items-center gap-1 font-mono tabular-nums pl-1">
              <Clock className="h-3 w-3 text-emerald-400" />
              <span>{executionMeta.durationMs}ms</span>
            </span>
          )}
        </div>

        {/* Cell Action Controls */}
        <div
          className={`flex items-center gap-1 transition-opacity duration-150 ${
            isActive || showAiQuickMenu || showMoreMenu ? "opacity-100" : "opacity-60 group-hover:opacity-100"
          }`}
        >
          {cell.isExecuting ? (
            <Button
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              size="sm"
              variant="outline"
              className="h-6 px-2 text-[11px] bg-rose-500/15 border-rose-500/30 text-rose-300 hover:bg-rose-500/25 rounded-lg flex items-center gap-1 font-semibold"
            >
              <Ban className="h-3 w-3" />
              <span>Cancel</span>
            </Button>
          ) : (
            <Button
              onClick={(e) => {
                e.stopPropagation();
                if (cell.type === "markdown") {
                  setIsMdEditing((prev) => !prev);
                }
                onExecute();
              }}
              size="sm"
              className="h-6 px-2.5 text-[11px] bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-600 hover:text-zinc-50 rounded-lg flex items-center gap-1 font-semibold"
              title="Run cell (Shift+Enter)"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              <span>{cell.type === "markdown" ? (isMdEditing ? "Render" : "Edit") : "Run"}</span>
            </Button>
          )}

          {cell.type !== "markdown" && (
            <div className="hidden md:flex items-center gap-0.5 pl-1">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRunAbove();
                }}
                className="h-6 px-1.5 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 rounded-md transition-colors"
                title="Run all cells above"
              >
                ↑ Above
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRunBelow();
                }}
                className="h-6 px-1.5 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 rounded-md transition-colors"
                title="Run all cells below"
              >
                ↓ Below
              </button>
            </div>
          )}

          <div className="h-3.5 w-[1px] bg-zinc-800 mx-0.5 hidden sm:block" />

          {/* AI Quick Actions */}
          <div className="relative">
            <Button
              onClick={(e) => {
                e.stopPropagation();
                setShowAiQuickMenu(!showAiQuickMenu);
                setShowMoreMenu(false);
              }}
              size="sm"
              variant="ghost"
              className={`h-6 px-2 text-[11px] rounded-lg font-semibold flex items-center gap-1 ${
                showAiQuickMenu ? "bg-zinc-100 text-zinc-950" : "text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80"
              }`}
              title="AI Cell Actions"
            >
              <Sparkles className="h-3 w-3" />
              <span className="hidden sm:inline">AI</span>
            </Button>

            {showAiQuickMenu && (
              <div className="absolute right-0 top-7 z-40 w-52 bg-[#111114] border border-zinc-800 rounded-xl shadow-2xl p-1.5 space-y-0.5 text-xs">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickAiAction("explain");
                    setShowAiQuickMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80 flex items-center gap-2"
                >
                  <FileText className="h-3.5 w-3.5 text-blue-400" />
                  <span>Explain Cell Logic</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickAiAction("optimize");
                    setShowAiQuickMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80 flex items-center gap-2"
                >
                  <Wand2 className="h-3.5 w-3.5 text-amber-400" />
                  <span>Optimize & Vectorize</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickAiAction("visualize");
                    setShowAiQuickMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80 flex items-center gap-2"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Generate Plot Cell</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickAiAction("docstring");
                    setShowAiQuickMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80 flex items-center gap-2"
                >
                  <AlignLeft className="h-3.5 w-3.5 text-zinc-300" />
                  <span>Add Markdown Summary</span>
                </button>
              </div>
            )}
          </div>

          <Button
            onClick={(e) => {
              e.stopPropagation();
              onTriggerCopilot();
            }}
            size="icon"
            variant="ghost"
            className="h-6 w-6 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 rounded-lg"
            title="Open AI Copilot for this cell"
          >
            <Bot className="h-3.5 w-3.5" />
          </Button>

          {cell.type !== "markdown" && (
            <Button
              onClick={(e) => {
                e.stopPropagation();
                formatCellCode();
              }}
              size="icon"
              variant="ghost"
              className="h-6 w-6 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 rounded-lg hidden sm:inline-flex"
              title="Format Code"
            >
              <Code className="h-3.5 w-3.5" />
            </Button>
          )}

          <Button
            onClick={(e) => {
              e.stopPropagation();
              handleCopyCode();
            }}
            size="icon"
            variant="ghost"
            className="h-6 w-6 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 rounded-lg"
            title="Copy Code"
          >
            {copiedCode ? <CheckCheck className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>

          <Button
            onClick={(e) => {
              e.stopPropagation();
              onMoveUp();
            }}
            size="icon"
            variant="ghost"
            className="h-6 w-6 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 rounded-lg hidden sm:inline-flex"
            title="Move Up"
          >
            <ArrowUp className="h-3 w-3" />
          </Button>
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onMoveDown();
            }}
            size="icon"
            variant="ghost"
            className="h-6 w-6 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 rounded-lg hidden sm:inline-flex"
            title="Move Down"
          >
            <ArrowDown className="h-3 w-3" />
          </Button>

          {/* More Cell Operations */}
          <div className="relative">
            <Button
              onClick={(e) => {
                e.stopPropagation();
                setShowMoreMenu(!showMoreMenu);
                setShowAiQuickMenu(false);
              }}
              size="icon"
              variant="ghost"
              className={`h-6 w-6 rounded-lg ${
                showMoreMenu ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60"
              }`}
              title="More Cell Operations"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </Button>

            {showMoreMenu && (
              <div className="absolute right-0 top-7 z-40 w-44 bg-[#111114] border border-zinc-800 rounded-xl shadow-2xl p-1.5 space-y-0.5 text-xs font-sans">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDuplicate();
                    setShowMoreMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80 flex items-center gap-2"
                >
                  <CopyPlus className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Duplicate Cell</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateType(cell.type === "python" ? "sql" : cell.type === "sql" ? "markdown" : "python");
                    setShowMoreMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/80 flex items-center gap-2"
                >
                  <Terminal className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Switch Cell Type</span>
                </button>
                <div className="h-[1px] bg-zinc-800 my-1" />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete();
                    setShowMoreMenu(false);
                  }}
                  className="w-full text-left p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center gap-2"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Cell</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Cell Body */}
      {!isCollapsed && (
        <CardContent className="p-3 sm:p-4 space-y-3">
          {isLockedByPeer && (
            <div
              className="flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-semibold border"
              style={{
                backgroundColor: `${isLockedByPeer.color}15`,
                borderColor: `${isLockedByPeer.color}40`,
                color: isLockedByPeer.color,
              }}
            >
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Editing: {isLockedByPeer.name} ({isLockedByPeer.role})
                </span>
              </div>
              <span className="text-[10px] opacity-80 font-mono">
                {isLockedByPeer.isTyping ? "Typing..." : "Active"}
              </span>
            </div>
          )}

          {cell.type === "markdown" && !isMdEditing && cell.output?.type === "markdown" ? (
            <div
              onClick={() => setIsMdEditing(true)}
              className="prose prose-invert prose-sm text-zinc-200 bg-[#09090b]/50 p-4 rounded-xl border border-zinc-800/80 cursor-pointer hover:border-emerald-500/40 transition-colors max-w-none leading-relaxed"
              title="Click to edit Markdown"
            >
              <Markdown>{cell.code}</Markdown>
            </div>
          ) : (
            <div
              data-cell-editor={cell.id}
              onKeyDownCapture={handleEditorKeyDownCapture}
              onBlur={onBlur}
              className="relative rounded-xl border border-zinc-800/90 bg-[#09090b] overflow-hidden focus-within:border-zinc-600 transition-colors w-full min-h-[76px]"
            >
              <CodeMirror
                value={cell.code}
                theme={oneDark}
                extensions={extensions}
                onChange={(val) => onUpdateCode(val)}
                basicSetup={{
                  lineNumbers: true,
                  foldGutter: true,
                  dropCursor: true,
                  allowMultipleSelections: true,
                  indentOnInput: true,
                  highlightActiveLine: true,
                }}
                className="text-[13px] font-mono w-full h-full"
                placeholder={
                  cell.type === "markdown"
                    ? "## Section Header\nExplain findings and insights..."
                    : cell.type === "sql"
                      ? "SELECT * FROM dataset LIMIT 15;"
                      : "# Write Python analysis using df or sql_df..."
                }
              />
            </div>
          )}

          {children}
        </CardContent>
      )}
    </Card>
  );
};

export const NotebookCellEditor = React.memo(NotebookCellEditorComponent);
export default NotebookCellEditor;
