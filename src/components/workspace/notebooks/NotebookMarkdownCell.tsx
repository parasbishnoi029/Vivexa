import React, { useState } from "react";
import Markdown from "react-markdown";
import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  Trash2,
  CopyPlus,
  ChevronUp,
  ChevronDown,
  Edit2,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Cell } from "@/stores/workspaceStore";

export interface NotebookMarkdownCellProps {
  cell: Cell;
  index: number;
  isActive: boolean;
  notebookMode: "command" | "edit";
  onUpdateCode: (code: string) => void;
  onUpdateType: (type: "python" | "sql" | "markdown") => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

export const NotebookMarkdownCell: React.FC<NotebookMarkdownCellProps> = ({
  cell,
  index,
  isActive,
  onUpdateCode,
  onUpdateType,
  onDelete,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onFocus,
  onBlur,
}) => {
  const [isEditing, setIsEditing] = useState(!cell.code.trim());

  const handleRender = () => {
    setIsEditing(false);
  };

  return (
    <div
      id={cell.id}
      className={`group relative rounded-xl border transition-colors duration-150 bg-[#111114] ${
        isActive
          ? "border-emerald-500/45 ring-1 ring-emerald-500/15"
          : "border-zinc-800/90 hover:border-zinc-700"
      }`}
      onClick={() => {
        if (!isActive) onFocus();
      }}
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800/80 bg-[#0d0d10] rounded-t-xl text-xs">
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-mono text-zinc-400 tabular-nums">[{index + 1}]</span>

          <div
            className="inline-flex items-center bg-[#09090b] p-0.5 rounded-lg border border-zinc-800/90"
            onClick={(e) => e.stopPropagation()}
          >
            {(["python", "sql", "markdown"] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => onUpdateType(lang)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  cell.type === lang
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {lang === "sql" ? "SQL" : lang === "python" ? "Python" : "MD"}
              </button>
            ))}
          </div>

          <span className="text-zinc-500 text-[11px] hidden sm:inline">
            {isEditing ? "Press Shift+Enter to render" : "Double-click to edit"}
          </span>
        </div>

        <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
          {isEditing ? (
            <Button
              onClick={(e) => {
                e.stopPropagation();
                handleRender();
              }}
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 rounded-lg"
            >
              <Check className="h-3 w-3 mr-1" /> Render
            </Button>
          ) : (
            <Button
              onClick={(e) => {
                e.stopPropagation();
                setIsEditing(true);
              }}
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-zinc-400 hover:text-zinc-100 rounded-lg"
            >
              <Edit2 className="h-3 w-3 mr-1" /> Edit
            </Button>
          )}

          <Button onClick={onMoveUp} variant="ghost" size="icon" className="h-7 w-7 text-zinc-400 hover:text-zinc-100" title="Move Up">
            <ChevronUp className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={onMoveDown} variant="ghost" size="icon" className="h-7 w-7 text-zinc-400 hover:text-zinc-100" title="Move Down">
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={onDuplicate} variant="ghost" size="icon" className="h-7 w-7 text-zinc-400 hover:text-zinc-100" title="Duplicate">
            <CopyPlus className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={onDelete} variant="ghost" size="icon" className="h-7 w-7 text-zinc-400 hover:text-rose-400" title="Delete Cell">
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Content — single elevation, zero double-card nesting */}
      <div className="p-3 sm:p-4">
        {isEditing ? (
          <div
            data-cell-editor={cell.id}
            onKeyDownCapture={(e) => {
              if (e.shiftKey && e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                handleRender();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                handleRender();
              }
            }}
            onBlur={onBlur}
            className="rounded-lg border border-zinc-800 bg-[#09090b] overflow-hidden focus-within:border-emerald-500/40"
          >
            <CodeMirror
              value={cell.code}
              theme={oneDark}
              extensions={[markdown()]}
              onChange={(val) => onUpdateCode(val)}
              basicSetup={{
                lineNumbers: false,
                foldGutter: false,
                highlightActiveLine: true,
              }}
              className="text-[13px] font-mono w-full"
              placeholder="## Section Heading\nWrite notes, methodology, or executive takeaways..."
            />
          </div>
        ) : (
          <div
            onDoubleClick={() => setIsEditing(true)}
            className="prose prose-invert prose-sm max-w-none text-zinc-200 cursor-pointer min-h-[36px] leading-relaxed"
          >
            {cell.code.trim() ? (
              <Markdown>{cell.code}</Markdown>
            ) : (
              <p className="text-zinc-500 italic text-xs">
                Empty Markdown cell. Double-click to add notes or headings.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
