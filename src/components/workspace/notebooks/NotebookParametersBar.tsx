import React, { useState } from "react";
import { SlidersHorizontal, Plus, X, Play, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import type { NotebookParameter } from "@/stores/workspaceStore";

const VALID_PARAM_NAME = /^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/;

/**
 * Safely interpolates {{param_name}} placeholders in a SQL query.
 * - Numbers are validated with Number.isFinite and emitted as numeric literals.
 * - Text / dates are SQL-escaped (single quotes doubled). If the user already wrapped
 *   the placeholder in single quotes ('{{region}}'), avoids double-quoting.
 */
export function interpolateSqlParams(
  sql: string,
  parameters: NotebookParameter[] = []
): { sql: string; missingParams: string[]; appliedCount: number } {
  if (!parameters || parameters.length === 0 || !sql.includes("{{")) {
    const rawMissing: string[] = [];
    const regex = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(sql)) !== null) {
      if (!rawMissing.includes(m[1])) rawMissing.push(m[1]);
    }
    return { sql, missingParams: rawMissing, appliedCount: 0 };
  }

  const paramMap = new Map<string, NotebookParameter>();
  for (const p of parameters) {
    paramMap.set(p.name, p);
  }

  const missingParams: string[] = [];
  let appliedCount = 0;

  const replaced = sql.replace(
    /('?)\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}('?)/g,
    (fullMatch, leadQuote: string, name: string, trailQuote: string) => {
      const param = paramMap.get(name);
      if (!param) {
        if (!missingParams.includes(name)) missingParams.push(name);
        return fullMatch;
      }

      appliedCount++;
      const alreadyQuoted = leadQuote === "'" && trailQuote === "'";

      if (param.type === "number") {
        const parsed = Number(param.value);
        if (param.value.trim() !== "" && Number.isFinite(parsed)) {
          return alreadyQuoted ? `'${parsed}'` : String(parsed);
        }
        return alreadyQuoted ? "'0'" : "0";
      }

      const escaped = String(param.value ?? "").replace(/'/g, "''");
      if (alreadyQuoted) {
        return `'${escaped}'`;
      }
      return `${leadQuote}'${escaped}'${trailQuote}`;
    }
  );

  return { sql: replaced, missingParams, appliedCount };
}

/**
 * Converts notebook parameters into typed Python values injected as `params` dict
 * and top-level Python variables in Pyodide.
 */
export function buildPythonParamsMap(
  parameters: NotebookParameter[] = []
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const p of parameters) {
    if (!VALID_PARAM_NAME.test(p.name)) continue;
    if (p.type === "number") {
      const n = Number(p.value);
      out[p.name] = p.value.trim() !== "" && Number.isFinite(n) ? n : 0;
    } else {
      out[p.name] = p.value ?? "";
    }
  }
  return out;
}

interface NotebookParametersBarProps {
  parameters: NotebookParameter[];
  isOpen: boolean;
  onClose: () => void;
  onAddParameter: (param: Omit<NotebookParameter, "id">) => void;
  onUpdateParameter: (id: string, value: string) => void;
  onDeleteParameter: (id: string) => void;
  onApplyAndRunAll: () => void;
}

export const NotebookParametersBar: React.FC<NotebookParametersBarProps> = ({
  parameters,
  isOpen,
  onClose,
  onAddParameter,
  onUpdateParameter,
  onDeleteParameter,
  onApplyAndRunAll,
}) => {
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"number" | "text" | "date">("number");
  const [newValue, setNewValue] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  if (!isOpen && parameters.length === 0) return null;

  const handleCreate = () => {
    const cleanName = newName.trim().replace(/\s+/g, "_");
    if (!VALID_PARAM_NAME.test(cleanName)) {
      toast.error("Parameter name must start with a letter or underscore (letters, numbers, _ only).");
      return;
    }
    if (parameters.some((p) => p.name === cleanName)) {
      toast.error(`Parameter "${cleanName}" already exists.`);
      return;
    }
    const defaultVal =
      newValue.trim() !== ""
        ? newValue.trim()
        : newType === "number"
          ? "10"
          : newType === "date"
            ? new Date().toISOString().slice(0, 10)
            : "";
    onAddParameter({ name: cleanName, type: newType, value: defaultVal });
    setNewName("");
    setNewValue("");
    setShowAddForm(false);
  };

  return (
    <div className="bg-[#111114] border border-zinc-800/90 rounded-xl px-3.5 py-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="font-semibold text-zinc-200">Notebook Parameters</span>
          <span className="text-[11px] font-mono text-zinc-500 hidden md:inline">
            SQL: <code className="text-amber-300/90">{"{{name}}"}</code> · Python:{" "}
            <code className="text-blue-300/90">params["name"]</code>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="h-7 px-2 text-[11px] bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 rounded-lg gap-1"
          >
            <Plus className="h-3 w-3" /> Add Parameter
          </Button>
          {parameters.length > 0 && (
            <Button
              type="button"
              size="sm"
              onClick={onApplyAndRunAll}
              className="h-7 px-2.5 text-[11px] bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold rounded-lg gap-1"
            >
              <Play className="h-2.5 w-2.5 fill-current" /> Apply &amp; Run All
            </Button>
          )}
          {parameters.length === 0 && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-zinc-500 hover:text-zinc-200 rounded-md"
              title="Close Parameters Bar"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Parameter Inputs */}
      {parameters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {parameters.map((param) => (
            <div
              key={param.id}
              className="flex items-center gap-1.5 bg-[#09090b] border border-zinc-800 rounded-lg px-2 py-1 text-xs"
            >
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`{{${param.name}}}`).catch(() => {});
                  toast.success(`Copied {{${param.name}}}`);
                }}
                className="font-mono text-[11px] text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
                title={`Click to copy {{${param.name}}} for SQL`}
              >
                <span>{param.name}</span>
                <Copy className="h-2.5 w-2.5 opacity-60" />
              </button>
              <span className="text-zinc-600">=</span>
              <input
                type={param.type === "number" ? "number" : param.type === "date" ? "date" : "text"}
                value={param.value}
                onChange={(e) => onUpdateParameter(param.id, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onApplyAndRunAll();
                }}
                className="bg-transparent border-b border-zinc-700 focus:border-amber-400 focus:outline-none text-zinc-100 font-mono text-[11px] px-1 py-0.5 w-24 tabular-nums"
              />
              <button
                type="button"
                onClick={() => onDeleteParameter(param.id)}
                className="text-zinc-500 hover:text-rose-400 p-0.5"
                title={`Remove ${param.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Inline Create Form */}
      {(showAddForm || parameters.length === 0) && (
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-zinc-800/70">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            placeholder="name (e.g. min_amount)"
            className="h-7 text-xs font-mono bg-[#09090b] border-zinc-800 rounded-lg w-44"
          />
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as "number" | "text" | "date")}
            className="h-7 text-xs font-mono bg-[#09090b] border border-zinc-800 rounded-lg px-2 text-zinc-200"
          >
            <option value="number">number</option>
            <option value="text">text</option>
            <option value="date">date</option>
          </select>
          <Input
            type={newType === "number" ? "number" : newType === "date" ? "date" : "text"}
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            placeholder={newType === "number" ? "100" : newType === "date" ? "2025-01-01" : "North"}
            className="h-7 text-xs font-mono bg-[#09090b] border-zinc-800 rounded-lg w-36"
          />
          <Button
            type="button"
            size="sm"
            onClick={handleCreate}
            className="h-7 px-2.5 text-xs bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-medium rounded-lg"
          >
            Create
          </Button>
        </div>
      )}
    </div>
  );
};

export default NotebookParametersBar;
