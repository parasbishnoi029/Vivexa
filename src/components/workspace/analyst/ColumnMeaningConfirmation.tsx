import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react";

export interface ColumnMeaningsConfig {
  currency: "USD" | "EUR" | "GBP" | "INR" | "NONE";
  dateFormat: "auto" | "YYYY-MM-DD" | "MM/DD/YYYY" | "DD/MM/YYYY";
  aggregations: Record<string, "SUM" | "AVG" | "IGNORE">;
  confirmed: boolean;
}

export function formatColumnMeaningsContext(config: ColumnMeaningsConfig): string {
  const aggEntries = Object.entries(config.aggregations);
  const aggLines =
    aggEntries.length > 0
      ? aggEntries.map(([col, fn]) => `- ${col}: ${fn}`).join("\n")
      : "- (auto-detected)";
  return [
    `Confirmed Column Meanings (user-verified before analysis):`,
    `- Currency: ${config.currency}`,
    `- Date format: ${config.dateFormat}`,
    `- Column aggregations:\n${aggLines}`,
  ].join("\n");
}

interface ColumnMeaningConfirmationProps {
  numericColumns: string[];
  value: ColumnMeaningsConfig;
  onChange: (next: ColumnMeaningsConfig) => void;
}

export function ColumnMeaningConfirmation({
  numericColumns,
  value,
  onChange,
}: ColumnMeaningConfirmationProps) {
  const [expanded, setExpanded] = useState(false);

  const handleAggChange = (col: string, fn: "SUM" | "AVG" | "IGNORE") => {
    onChange({
      ...value,
      confirmed: true,
      aggregations: {
        ...value.aggregations,
        [col]: fn,
      },
    });
  };

  return (
    <div className="rounded-2xl bg-[#111114] border border-zinc-800/80 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 text-left text-xs font-semibold text-zinc-100 hover:text-white cursor-pointer"
        >
          <SlidersHorizontal className="h-4 w-4 text-zinc-300" />
          <span>Confirm column meanings before analysis</span>
          {value.confirmed && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded">
              <CheckCircle2 className="h-3 w-3" /> Confirmed
            </span>
          )}
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          )}
        </button>

        <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
          <span>{value.currency}</span>
          <span>&middot;</span>
          <span>{value.dateFormat}</span>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 pt-2 border-t border-zinc-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Reporting Currency
              </span>
              <select
                value={value.currency}
                onChange={(e) =>
                  onChange({
                    ...value,
                    confirmed: true,
                    currency: e.target.value as ColumnMeaningsConfig["currency"],
                  })
                }
                className="w-full rounded-lg bg-[#09090b] border border-zinc-800 px-3 py-2 text-xs text-zinc-100"
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
                <option value="INR">INR (₹)</option>
                <option value="NONE">No currency (counts / units)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Date Format
              </span>
              <select
                value={value.dateFormat}
                onChange={(e) =>
                  onChange({
                    ...value,
                    confirmed: true,
                    dateFormat: e.target.value as ColumnMeaningsConfig["dateFormat"],
                  })
                }
                className="w-full rounded-lg bg-[#09090b] border border-zinc-800 px-3 py-2 text-xs text-zinc-100"
              >
                <option value="auto">Auto-detect (warn if mixed)</option>
                <option value="YYYY-MM-DD">ISO (YYYY-MM-DD)</option>
                <option value="MM/DD/YYYY">US (MM/DD/YYYY)</option>
                <option value="DD/MM/YYYY">EU/UK (DD/MM/YYYY)</option>
              </select>
            </label>
          </div>

          {numericColumns.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Should each numeric column be summed or averaged?
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {numericColumns.slice(0, 9).map((col) => {
                  const defaultFn = /rate|pct|percent|margin|ratio|price|avg|score/i.test(col)
                    ? "AVG"
                    : "SUM";
                  const current = value.aggregations[col] || defaultFn;
                  return (
                    <div
                      key={col}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#09090b] border border-zinc-800 px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-mono text-zinc-200" title={col}>
                        {col}
                      </span>
                      <select
                        value={current}
                        onChange={(e) =>
                          handleAggChange(col, e.target.value as "SUM" | "AVG" | "IGNORE")
                        }
                        className="rounded bg-zinc-900 border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-200"
                      >
                        <option value="SUM">SUM</option>
                        <option value="AVG">AVG</option>
                        <option value="IGNORE">Ignore</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!value.confirmed && (
            <button
              type="button"
              onClick={() => onChange({ ...value, confirmed: true })}
              className="rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-950 font-semibold text-xs px-3 py-1.5 cursor-pointer"
            >
              Confirm settings
            </button>
          )}
        </div>
      )}
    </div>
  );
}
