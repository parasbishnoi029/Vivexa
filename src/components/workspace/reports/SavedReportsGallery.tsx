import { motion, AnimatePresence } from "motion/react";
import {
  ArrowLeftRight,
  Bookmark,
  BookmarkCheck,
  Copy,
  Eye,
  FileBarChart,
  FileDown,
  FileText,
  Plus,
  Presentation,
  Search,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { safeParseReportContent } from "@/hooks/useExecutiveReports";

export interface SavedReportsGalleryProps {
  archetypes: string[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  selectedArchetypeFilter: string;
  onSelectArchetypeFilter: (arch: string) => void;
  isLoading: boolean;
  reports: any[];
  filteredReports: any[];
  pinnedReportIds: string[];
  compareReportIds: string[];
  onTogglePin: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onClearCompare: () => void;
  onOpenCompareModal: (ids?: string[]) => void;
  onOpenCreateModal: () => void;
  onShareReport: (title: string) => void;
  onViewReport: (report: any) => void;
  onExportPDF: (report: any) => void;
  onExportPPT: (report: any) => void;
  onDownloadHTML: (report: any) => void;
}

export function SavedReportsGallery({
  archetypes,
  searchQuery,
  onSearchQueryChange,
  selectedArchetypeFilter,
  onSelectArchetypeFilter,
  isLoading,
  reports,
  filteredReports,
  pinnedReportIds,
  compareReportIds,
  onTogglePin,
  onToggleCompare,
  onClearCompare,
  onOpenCompareModal,
  onOpenCreateModal,
  onShareReport,
  onViewReport,
  onExportPDF,
  onExportPPT,
  onDownloadHTML,
}: SavedReportsGalleryProps) {
  return (
    <>
      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#111114] p-3 rounded-xl border border-zinc-800">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search report titles or formats..."
            className="w-full pl-9 pr-3 py-1.5 bg-[#09090b] border border-zinc-800 rounded-lg text-xs text-zinc-200 focus:outline-none focus:border-zinc-700"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto no-scrollbar">
          <button
            onClick={() => onSelectArchetypeFilter("All")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              selectedArchetypeFilter === "All"
                ? "bg-zinc-100 text-zinc-950"
                : "bg-[#09090b] text-zinc-400 hover:text-zinc-50 border border-zinc-800"
            }`}
          >
            All Reports
          </button>
          {archetypes.map((arch) => (
            <button
              key={arch}
              onClick={() => onSelectArchetypeFilter(arch)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                selectedArchetypeFilter === arch
                  ? "bg-zinc-100 text-zinc-950"
                  : "bg-[#09090b] text-zinc-400 hover:text-zinc-50 border border-zinc-800"
              }`}
            >
              {arch.replace("Senior Data Scientist ", "").replace(" & Deck", "")}
            </button>
          ))}
        </div>
      </div>

      {/* Reports List */}
      {isLoading ? (
        <div className="grid gap-4">
          {[1, 2, 3].map((i) => (
            <Card
              key={i}
              className="bg-[#111114] border-zinc-800/80 backdrop-blur-xl p-5 flex flex-col lg:flex-row items-center justify-between gap-4"
            >
              <div className="flex items-start gap-4 w-full">
                <Skeleton className="h-12 w-12 rounded-xl" />
                <div className="space-y-2 flex-1">
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <Skeleton className="h-9 w-20 rounded-xl" />
                <Skeleton className="h-9 w-32 rounded-xl" />
              </div>
            </Card>
          ))}
        </div>
      ) : filteredReports.length === 0 ? (
        <Card className="bg-[#111114] border border-zinc-800/60 backdrop-blur-xl">
          <CardContent className="flex flex-col items-center justify-center p-12 text-zinc-500">
            <FileText className="h-12 w-12 mb-4 opacity-50 text-zinc-200" />
            <p className="text-base font-bold text-zinc-200">No reports found</p>
            <p className="text-xs text-zinc-400 mb-4">
              Synthesize executive reports with deterministic Python statistical rigor based on active datasets.
            </p>
            <Button
              onClick={onOpenCreateModal}
              className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl text-xs font-bold"
            >
              <Plus className="h-4 w-4 mr-2" /> Generate First Briefing
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filteredReports.map((report) => {
            const parsed = safeParseReportContent(report.content) || {};
            const accuracy = parsed.accuracy_rating || "Python-Verified 2-Step";
            const isPinned = pinnedReportIds.includes(report.id);
            const isSelectedForCompare = compareReportIds.includes(report.id);

            return (
              <Card
                key={report.id}
                className={`bg-[#111114] border-zinc-800/80 backdrop-blur-xl group overflow-hidden relative shadow-md hover:shadow-2xl transition-all duration-300 ${
                  isSelectedForCompare
                    ? "border-zinc-700 ring-1 ring-zinc-700"
                    : "hover:border-zinc-700"
                }`}
              >
                <CardContent className="p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 relative z-10">
                  <div className="flex items-start gap-4">
                    <div className="h-12 w-12 shrink-0 rounded-xl bg-[#09090b] border border-zinc-800 flex items-center justify-center shadow-inner mt-1 lg:mt-0">
                      {report.format?.includes("Presentation") ? (
                        <Presentation className="h-6 w-6 text-amber-400" />
                      ) : (
                        <FileBarChart className="h-6 w-6 text-zinc-200" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-zinc-50 group-hover:text-zinc-200 transition-colors">
                          {report.title}
                        </h3>
                        <span className="text-[11px] font-mono text-emerald-400">· {accuracy}</span>
                        {isPinned && (
                          <span className="text-[11px] font-mono text-amber-300 inline-flex items-center gap-1">
                            <BookmarkCheck className="h-3 w-3" /> Pinned
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 text-xs text-zinc-400 flex-wrap">
                        <span className="text-zinc-300 font-medium">
                          {report.format || "Executive Briefing"}
                        </span>
                        <span className="h-1 w-1 rounded-full bg-slate-600" />
                        <span>
                          Dataset:{" "}
                          <strong className="text-zinc-300">{parsed.dataset_name || "Dataset"}</strong>
                        </span>
                        <span className="h-1 w-1 rounded-full bg-slate-600" />
                        <span className="tabular-nums">
                          {new Date(report.created_at).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full lg:w-auto mt-2 lg:mt-0 flex-wrap shrink-0">
                    <button
                      onClick={() => onTogglePin(report.id)}
                      className={`p-2 rounded-xl border text-xs transition-colors ${
                        isPinned
                          ? "bg-amber-500/20 border-amber-500/40 text-amber-400"
                          : "bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-zinc-50"
                      }`}
                      title={isPinned ? "Unpin Version" : "Pin Version"}
                    >
                      <Bookmark className="h-4 w-4" />
                    </button>

                    <button
                      onClick={() => onToggleCompare(report.id)}
                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        isSelectedForCompare
                          ? "bg-zinc-100 text-zinc-950 border-zinc-700"
                          : "bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-zinc-50"
                      }`}
                      title="Select for Side-by-Side Version Comparison"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      <span>{isSelectedForCompare ? "Selected" : "Compare"}</span>
                    </button>

                    <Button
                      onClick={(e) => {
                        e.stopPropagation();
                        onShareReport(report.title || "Executive Briefing");
                      }}
                      variant="outline"
                      size="sm"
                      className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs rounded-xl"
                      title="Share Report"
                    >
                      <Copy className="h-3.5 w-3.5 text-blue-400" /> Share
                    </Button>

                    <Button
                      onClick={() => onViewReport(report)}
                      className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 text-xs font-bold rounded-xl shadow-md"
                    >
                      <Eye className="h-3.5 w-3.5 mr-1.5" /> View Interactive Report
                    </Button>

                    <Button
                      onClick={() => onExportPDF(report)}
                      variant="outline"
                      size="sm"
                      className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs rounded-xl"
                      title="Export Signed PDF Document"
                    >
                      <FileDown className="h-3.5 w-3.5 text-zinc-200" /> PDF
                    </Button>

                    <Button
                      onClick={() => onExportPPT(report)}
                      variant="outline"
                      size="sm"
                      className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs rounded-xl"
                      title="Export PowerPoint Presentation (.pptx)"
                    >
                      <Presentation className="h-3.5 w-3.5 text-amber-400" />
                    </Button>

                    <Button
                      onClick={() => onDownloadHTML(report)}
                      variant="outline"
                      size="sm"
                      className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs rounded-xl"
                      title="Download Signed HTML Report"
                    >
                      <FileText className="h-3.5 w-3.5 text-blue-400" /> HTML
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Floating Comparison Bar when items are selected */}
      <AnimatePresence>
        {compareReportIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 30 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] bg-[#111114] border border-zinc-700 shadow-2xl backdrop-blur-xl px-5 py-3 rounded-2xl flex items-center gap-4 text-zinc-50"
          >
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-zinc-800/80 border border-zinc-700 flex items-center justify-center text-zinc-200">
                <ArrowLeftRight className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-zinc-50 leading-tight">
                  {compareReportIds.length} of 2 Reports Selected
                </p>
                <p className="text-[10px] text-zinc-400">
                  {compareReportIds.length === 1
                    ? "Select 1 more report or click Compare"
                    : "Ready for side-by-side comparison"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                onClick={() => {
                  if (compareReportIds.length === 1 && reports.length > 1) {
                    const otherReport = reports.find((r) => r.id !== compareReportIds[0]);
                    if (otherReport) {
                      onOpenCompareModal([compareReportIds[0], otherReport.id]);
                      return;
                    }
                  }
                  onOpenCompareModal();
                }}
                className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 text-xs font-bold rounded-xl px-3.5 shadow-lg"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 mr-1.5" /> Compare Now
              </Button>
              <button
                onClick={onClearCompare}
                className="text-xs text-zinc-400 hover:text-zinc-50 px-2 py-1 rounded-lg"
              >
                Clear
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
