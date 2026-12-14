import React, { useMemo, useCallback, useState } from "react";
import {
  Presentation,
  EyeOff,
  Printer,
  Share2,
  CheckCircle2,
  Code2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Notebook } from "@/stores/workspaceStore";
import Markdown from "react-markdown";
import { NotebookTableOutput } from "./NotebookTableOutput";

interface NotebookPresentationViewProps {
  notebook: Notebook;
  datasetName?: string;
  onExit: () => void;
}

const NotebookPresentationViewComponent: React.FC<NotebookPresentationViewProps> = ({
  notebook,
  datasetName,
  onExit,
}) => {
  const [showCode, setShowCode] = useState(false);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  const shareReportLink = useCallback(() => {
    navigator.clipboard.writeText(window.location.href);
    toast.success("Report link copied to clipboard.");
  }, []);

  const reportCells = useMemo(() => {
    return notebook.cells.filter(
      (c) => c.type === "markdown" || (c.output && c.output.type !== "error")
    );
  }, [notebook.cells]);

  const activeParams = notebook.parameters || [];

  return (
    <div className="w-full max-w-5xl mx-auto space-y-6 pb-16">
      {/* Controls Bar */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden sticky top-4 z-40">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Presentation className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-50 truncate">{notebook.name}</h2>
            <p className="text-xs text-zinc-400">
              Presentation view — {showCode ? "showing code and outputs" : "hiding code cells"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            onClick={() => setShowCode((prev) => !prev)}
            variant="outline"
            size="sm"
            className={`h-8 text-xs rounded-lg border ${
              showCode
                ? "bg-zinc-800 border-zinc-600 text-zinc-100"
                : "bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50"
            }`}
          >
            <Code2 className="h-3.5 w-3.5 mr-1.5" /> {showCode ? "Hide Code" : "Show Code"}
          </Button>
          <Button
            onClick={shareReportLink}
            variant="outline"
            size="sm"
            className="h-8 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 rounded-lg"
          >
            <Share2 className="h-3.5 w-3.5 mr-1.5" /> Copy Link
          </Button>
          <Button
            onClick={handlePrint}
            variant="outline"
            size="sm"
            className="h-8 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 rounded-lg"
          >
            <Printer className="h-3.5 w-3.5 mr-1.5" /> Print / PDF
          </Button>
          <Button
            onClick={onExit}
            size="sm"
            className="h-8 text-xs bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold rounded-lg"
          >
            <EyeOff className="h-3.5 w-3.5 mr-1.5" /> Exit
          </Button>
        </div>
      </div>

      {/* Report Cover */}
      <div className="bg-[#111114] p-7 rounded-2xl border border-zinc-800/90 space-y-4">
        <div className="text-[11px] font-mono text-amber-300 uppercase tracking-wider">
          Python &amp; SQL Studio Report
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-zinc-50 tracking-tight">{notebook.name}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 pt-3 border-t border-zinc-800 tabular-nums">
          <span>
            Dataset: <span className="font-medium text-zinc-200">{datasetName || "Attached Workspace Table"}</span>
          </span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span>
            Generated: <span className="font-medium text-zinc-200">{new Date().toLocaleDateString()}</span>
          </span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5" /> {reportCells.length} section{reportCells.length === 1 ? "" : "s"}
          </span>
        </div>

        {activeParams.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-mono text-zinc-300">
            <span className="text-zinc-500">Parameters:</span>
            {activeParams.map((p) => (
              <span key={p.id} className="px-2 py-0.5 rounded-md bg-[#09090b] border border-zinc-800 text-[11px]">
                <span className="text-amber-300">{p.name}</span>={p.value}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Report Flow */}
      <div className="space-y-6">
        {reportCells.length === 0 ? (
          <div className="p-10 text-center bg-[#111114] border border-zinc-800 rounded-2xl text-zinc-400 text-sm">
            No executed outputs or Markdown notes yet. Run cells in the notebook to populate this report.
          </div>
        ) : (
          reportCells.map((cell) => {
            const tableRows: Record<string, any>[] =
              Array.isArray(cell.output?.data)
                ? cell.output.data
                : Array.isArray(cell.output?.rows)
                  ? cell.output.rows
                  : [];

            return (
              <div
                key={cell.id}
                className="bg-[#111114] border border-zinc-800/90 rounded-2xl p-6 space-y-4"
              >
                {cell.type === "markdown" ? (
                  <div className="prose prose-invert prose-slate max-w-none text-zinc-200">
                    <Markdown>{cell.code}</Markdown>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {showCode && (
                      <div className="bg-[#09090b] border border-zinc-800 rounded-xl overflow-hidden">
                        <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-mono text-zinc-400 flex items-center justify-between">
                          <span className={cell.type === "sql" ? "text-amber-300" : "text-blue-300"}>
                            {cell.type.toUpperCase()}
                          </span>
                          {cell.output?.engine && <span>{cell.output.engine}</span>}
                        </div>
                        <pre className="p-3 text-xs font-mono text-zinc-300 overflow-x-auto leading-relaxed">
                          {cell.code}
                        </pre>
                      </div>
                    )}

                    {cell.output?.type === "table" && tableRows.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[11px] font-mono text-zinc-400 tabular-nums">
                          {cell.output.engine || "Query Output"} · {(cell.output.rowCount ?? tableRows.length).toLocaleString()} rows
                        </div>
                        <NotebookTableOutput data={tableRows} />
                      </div>
                    )}

                    {cell.output?.type === "chart" && cell.output.images && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-4">
                          {cell.output.images.map((imgB64, i) => (
                            <div
                              key={i}
                              className="bg-[#09090b] p-4 rounded-xl border border-zinc-800 flex items-center justify-center max-w-3xl mx-auto w-full"
                            >
                              <img
                                src={`data:image/png;base64,${imgB64}`}
                                referrerPolicy="no-referrer"
                                alt={`Chart ${i + 1}`}
                                className="w-full h-auto object-contain rounded"
                              />
                            </div>
                          ))}
                        </div>
                        {tableRows.length > 0 && <NotebookTableOutput data={tableRows} />}
                        {cell.output.text && (
                          <pre className="bg-[#09090b] p-3.5 rounded-xl border border-zinc-800 font-mono text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed">
                            {cell.output.text}
                          </pre>
                        )}
                      </div>
                    )}

                    {cell.output?.type === "text" && (
                      <pre className="bg-[#09090b] p-4 rounded-xl border border-zinc-800 font-mono text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed">
                        {cell.output.text}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const NotebookPresentationView = React.memo(NotebookPresentationViewComponent);
export default NotebookPresentationView;
