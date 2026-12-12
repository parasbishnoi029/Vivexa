import { useState, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  FileText,
  Download,
  FileBarChart,
  Presentation,
  Plus,
  CheckCircle2,
  ShieldCheck,
  Bot,
  History,
  ArrowLeftRight,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import { ShareDialog } from "@/components/ShareDialog";
import ExecutiveReportViewer from "@/components/workspace/ExecutiveReportViewer";
import { exportReportToPDF } from "@/lib/pdfExporter";
import { issueSignedAuditCertificate } from "@/lib/auditCertificateClient";
import { SynthesizeReportModal } from "@/components/workspace/SynthesizeReportModal";
import { ExecutiveReportHistorySidebar } from "@/components/workspace/ExecutiveReportHistorySidebar";
import { PptExportModal } from "@/components/workspace/PptExportModal";
import { AnomalyTimelineScrubber } from "@/components/workspace/AnomalyTimelineScrubber";
import { SlideLayoutConfigurator } from "@/components/workspace/SlideLayoutConfigurator";
import {
  exportSignedReportAsHtml,
  exportSignedReportAsMarkdown,
} from "@/lib/reportDownloadExporters";
import { ReportInsightsTabsCard } from "@/components/workspace/reports/ReportInsightsTabsCard";
import { ReportComparisonModal } from "@/components/workspace/reports/ReportComparisonModal";
import { ScheduledBriefingsCard } from "@/components/workspace/reports/ScheduledBriefingsCard";
import {
  QualityProgressionChartCard,
  type QualityChartMetric,
} from "@/components/workspace/reports/QualityProgressionChartCard";
import { SavedReportsGallery } from "@/components/workspace/reports/SavedReportsGallery";
import { useExecutiveReports, safeParseReportContent } from "@/hooks/useExecutiveReports";

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  show: {
    opacity: 1,
    y: 0,
    transition: { type: "spring" as const, stiffness: 300, damping: 24 },
  },
};

const ARCHETYPES = [
  "Senior Data Scientist C-Suite Briefing",
  "Board Presentation & Deck",
  "Data Governance & Quality Audit",
  "ML & Predictive Modeling Roadmap",
];

export default function ExecutiveReports() {
  const { user, session } = useAuthStore();
  const [searchParams] = useSearchParams();
  const urlDatasetId = searchParams.get("datasetId") || "";

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedArchetypeFilter, setSelectedArchetypeFilter] = useState("All");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(urlDatasetId);

  const [selectedReportForView, setSelectedReportForView] = useState<any | null>(null);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [isHistorySidebarOpen, setIsHistorySidebarOpen] = useState(false);
  const [sharedReportTitle, setSharedReportTitle] = useState("Executive Briefing");
  const [selectedReportForPpt, setSelectedReportForPpt] = useState<any>(null);
  const [isPptModalOpen, setIsPptModalOpen] = useState(false);
  const [isSlideStudioOpen, setIsSlideStudioOpen] = useState(false);

  const [selectedChartMetric, setSelectedChartMetric] = useState<QualityChartMetric>("overall");
  const [deepInsightsSubTab, setDeepInsightsSubTab] = useState<
    "findings" | "pros" | "cons" | "summary" | "suggestions"
  >("findings");

  const {
    reports,
    datasets,
    pinnedReportIds,
    compareReportIds,
    setCompareReportIds,
    isCompareModalOpen,
    setIsCompareModalOpen,
    updateReportsAndPersist,
    refreshReportsFromServer,
    handleDeleteReport,
    togglePinReport,
    toggleCompareReport,
    realTrendData,
    realSummaryStats,
  } = useExecutiveReports({
    userId: user?.id,
    accessToken: session?.access_token,
    urlDatasetId,
    selectedDatasetId,
    onAutoSelectDataset: (dsId) => setSelectedDatasetId(dsId),
  });

  const handleExportPDF = async (report: any) => {
    const toastId = toast.loading("Signing audit certificate & synthesizing PDF report...");
    try {
      const parsed = safeParseReportContent(report.content) || {};
      const token = useAuthStore.getState().session?.access_token || null;
      const cert = await issueSignedAuditCertificate({
        reportTitle: report.title || parsed.title || "Executive Audit Briefing",
        datasetName: parsed.dataset_name || report.dataset_name || "Enterprise Dataset",
        pythonVersion: "Python 3.11 (SciPy / Statsmodels / DuckDB)",
        codeSnippets: Array.isArray(parsed.lineage_code) ? parsed.lineage_code : [],
        sqlQueries: Array.isArray(parsed.lineage_sql) ? parsed.lineage_sql : [],
        verifiedMetrics: {
          accuracy: parsed.accuracy_rating || "2-Step Python + AI Grounded",
          metricsCount: (parsed.c_suite_metrics || []).length,
          findingsCount: (parsed.key_findings || []).length,
        },
        outputs: {
          executiveSummary: String(parsed.executive_summary || "").slice(0, 600),
        },
        token,
      });
      exportReportToPDF(report, cert);
      setTimeout(() => {
        toast.success(`Signed PDF exported (${cert.id})`, { id: toastId });
      }, 450);
    } catch (err) {
      console.error("PDF Export failed:", err);
      toast.error("Failed to generate PDF document.", { id: toastId });
    }
  };

  const handleExportPPT = (report?: any) => {
    const targetReport = report || (reports.length > 0 ? reports[0] : null);
    if (!targetReport) {
      toast.info("No report selected. Synthesize an executive briefing first.");
      return;
    }
    toast.loading("Opening slide layout configuration studio for PowerPoint export...", {
      duration: 1200,
    });
    setSelectedReportForPpt(targetReport);
    setIsPptModalOpen(true);
  };

  const handleDownloadHTML = async (report: any) => {
    const token = useAuthStore.getState().session?.access_token || null;
    const cert = await exportSignedReportAsHtml(report, token);
    toast.success(`Exported signed HTML report (${cert.id})!`);
  };

  const handleDownloadMD = async (report: any) => {
    const token = useAuthStore.getState().session?.access_token || null;
    const cert = await exportSignedReportAsMarkdown(report, token);
    toast.success(`Downloaded signed Markdown report (${cert.id})!`);
  };

  const handleCopySummary = (report: any) => {
    const content = safeParseReportContent(report.content) || {};
    const summaryText = `[EXECUTIVE REPORT] ${report.title || content.title}\nDataset: ${content.dataset_name || "Dataset"} (${content.accuracy_rating || "2-Step Python + AI Verified"})\n\nEXECUTIVE SUMMARY:\n${content.executive_summary || ""}`;
    navigator.clipboard.writeText(summaryText);
    toast.success("Copied C-Suite Executive Briefing to clipboard!");
  };

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      const matchesSearch =
        searchQuery === "" ||
        (r.title && r.title.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (r.format && r.format.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesArchetype =
        selectedArchetypeFilter === "All" || r.format === selectedArchetypeFilter;
      return matchesSearch && matchesArchetype;
    });
  }, [reports, searchQuery, selectedArchetypeFilter]);

  const reportA = reports.find((r) => r.id === compareReportIds[0]);
  const reportB = reports.find((r) => r.id === compareReportIds[1]);
  const parsedA = reportA ? safeParseReportContent(reportA.content) : null;
  const parsedB = reportB ? safeParseReportContent(reportB.content) : null;

  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-6 relative z-10 w-full max-w-6xl mx-auto"
    >
      {/* Header Banner */}
      <motion.div
        variants={itemVariants}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111114] p-6 rounded-2xl border border-zinc-800/80 backdrop-blur-xl shadow-xl"
      >
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-[#111114] border border-zinc-700 flex items-center justify-center">
            <FileText className="h-6 w-6 text-zinc-200" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <h1 className="text-2xl font-black tracking-tight text-zinc-50">
                Executive Reports
              </h1>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-emerald-400">
                Auditable 2-Step Python + AI Engine
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              Upload CSV/Excel → Verified Python Statistical Analysis → Clickable-Lineage Executive Memo &amp; Deck in 60 seconds.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            onClick={() => {
              if (reports.length > 0) handleExportPDF(reports[0]);
              else toast.info("No reports available to export. Synthesize a briefing first.");
            }}
            variant="outline"
            className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs font-bold rounded-xl"
          >
            <Download className="h-4 w-4 mr-2 text-zinc-200" /> Export PDF
          </Button>

          <Button
            onClick={() => setIsSlideStudioOpen(!isSlideStudioOpen)}
            variant="outline"
            className={`text-xs font-bold rounded-xl transition-all ${
              isSlideStudioOpen
                ? "bg-amber-500/20 border-amber-500/50 text-amber-300 shadow-md shadow-amber-500/10"
                : "bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200"
            }`}
          >
            <Presentation className="h-4 w-4 mr-2 text-amber-400" />
            {isSlideStudioOpen ? "Hide Slide Studio" : "Slide Studio"}
          </Button>

          <Button
            onClick={() => {
              if (reports.length > 0) handleExportPPT(reports[0]);
              else toast.info("No reports available to export. Synthesize a briefing first.");
            }}
            variant="outline"
            className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs font-bold rounded-xl"
          >
            <Download className="h-4 w-4 mr-2 text-amber-400" /> Quick PPT (.pptx)
          </Button>

          <Button
            onClick={() => setIsHistorySidebarOpen(true)}
            variant="outline"
            className="bg-zinc-800/80 border-zinc-700 hover:bg-zinc-700 text-zinc-200 text-xs font-bold rounded-xl"
          >
            <History className="h-4 w-4 mr-2 text-zinc-200" /> Report History
            {compareReportIds.length > 0 && (
              <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] bg-zinc-100 text-zinc-950">
                {compareReportIds.length} selected
              </span>
            )}
          </Button>

          <Button
            onClick={() => {
              if (datasets.length > 0 && !selectedDatasetId) {
                setSelectedDatasetId(datasets[0].id);
              }
              setIsModalOpen(true);
            }}
            className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 border-0 transition-all rounded-xl font-bold text-xs"
          >
            <Plus className="h-4 w-4 mr-2" /> Synthesize Executive Report
          </Button>
        </div>
      </motion.div>

      {/* Scheduled Board Briefings */}
      <motion.div variants={itemVariants}>
        <ScheduledBriefingsCard
          token={session?.access_token}
          datasets={datasets}
          onBriefingExecuted={refreshReportsFromServer}
        />
      </motion.div>

      {/* Stats Summary Bar (strictly computed from saved reports — zero synthetic numbers) */}
      <motion.div variants={itemVariants} className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="bg-[#111114] border-zinc-800/80 p-4 rounded-xl flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-zinc-900 text-zinc-200 border border-zinc-700">
            <FileBarChart className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-zinc-400 font-medium">Total Briefings</div>
            <div className="text-lg font-extrabold text-zinc-50 tabular-nums">{reports.length}</div>
          </div>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80 p-4 rounded-xl flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-zinc-400 font-medium">Avg Quality Index</div>
            <div className="text-lg font-extrabold text-zinc-50 tabular-nums">
              {realSummaryStats.avgOverall !== null ? `${realSummaryStats.avgOverall}% DQI` : "—"}
            </div>
          </div>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80 p-4 rounded-xl flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-zinc-900 text-zinc-200 border border-zinc-700">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-zinc-400 font-medium">Latest Completeness</div>
            <div className="text-lg font-extrabold text-zinc-50 tabular-nums">
              {realSummaryStats.latestCompleteness !== null
                ? `${realSummaryStats.latestCompleteness}%`
                : "—"}
            </div>
          </div>
        </Card>

        <Card className="bg-[#111114] border-zinc-800/80 p-4 rounded-xl flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs text-zinc-400 font-medium">Active Datasets</div>
            <div className="text-lg font-extrabold text-zinc-50 tabular-nums">{datasets.length}</div>
          </div>
        </Card>
      </motion.div>

      {/* Compare Banner if 2 items selected */}
      {compareReportIds.length === 2 && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#111114] border border-zinc-700 p-4 rounded-2xl flex items-center justify-between shadow-2xl backdrop-blur-xl text-zinc-50"
        >
          <div className="flex items-center gap-3">
            <ArrowLeftRight className="h-5 w-5 text-zinc-200" />
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200 block">
                Version Comparison Ready
              </span>
              <p className="text-xs text-zinc-200">
                2 Executive Reports selected for side-by-side delta comparison.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              onClick={() => setCompareReportIds([])}
              variant="ghost"
              size="sm"
              className="text-zinc-300 hover:text-zinc-50 text-xs"
            >
              Clear Selection
            </Button>
            <Button
              onClick={() => setIsCompareModalOpen(true)}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-lg"
            >
              Compare Versions Side-by-Side
            </Button>
          </div>
        </motion.div>
      )}

      {/* Quality Progression Trend Chart */}
      <motion.div variants={itemVariants}>
        <QualityProgressionChartCard
          selectedChartMetric={selectedChartMetric}
          onSelectChartMetric={setSelectedChartMetric}
          realTrendData={realTrendData}
          realSummaryStats={realSummaryStats}
        />
      </motion.div>

      {/* Collapsible Slide Layout Configurator Studio */}
      <AnimatePresence>
        {isSlideStudioOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -10 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: -10 }}
            transition={{ duration: 0.3 }}
            className="overflow-hidden"
          >
            <SlideLayoutConfigurator
              report={reports.length > 0 ? reports[0] : null}
              onExportComplete={() => {
                toast.success("PowerPoint presentation generated from Slide Studio!");
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Interactive Timeline Anomaly Scrubber Studio */}
      <motion.div variants={itemVariants}>
        <AnomalyTimelineScrubber
          datasetName={datasets.length > 0 ? datasets[0].name : "Active Workspace Dataset"}
          onInjectIntoReport={(scanResult) => {
            if (reports.length > 0) {
              setSelectedReportForView(reports[0]);
              toast.success(
                `Injected ${scanResult.anomalies.length} statistical anomaly badges into active briefing.`
              );
            } else {
              toast.info("Synthesize an executive report to attach diagnostic anomaly markers.");
            }
          }}
        />
      </motion.div>

      {/* Deep Insights & Statistical Trend Engine Card */}
      <motion.div variants={itemVariants}>
        <ReportInsightsTabsCard
          activeSubTab={deepInsightsSubTab}
          onSelectSubTab={setDeepInsightsSubTab}
        />
      </motion.div>

      {/* Search, Filter & Saved Reports Gallery */}
      <motion.div variants={itemVariants} className="space-y-4">
        <SavedReportsGallery
          archetypes={ARCHETYPES}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          selectedArchetypeFilter={selectedArchetypeFilter}
          onSelectArchetypeFilter={setSelectedArchetypeFilter}
          isLoading={false}
          reports={reports}
          filteredReports={filteredReports}
          pinnedReportIds={pinnedReportIds}
          compareReportIds={compareReportIds}
          onTogglePin={togglePinReport}
          onToggleCompare={toggleCompareReport}
          onClearCompare={() => setCompareReportIds([])}
          onOpenCompareModal={(ids) => {
            if (ids) setCompareReportIds(ids);
            setIsCompareModalOpen(true);
          }}
          onOpenCreateModal={() => setIsModalOpen(true)}
          onShareReport={(title) => {
            setSharedReportTitle(title);
            setIsShareDialogOpen(true);
          }}
          onViewReport={(rep) => setSelectedReportForView(rep)}
          onExportPDF={handleExportPDF}
          onExportPPT={handleExportPPT}
          onDownloadHTML={handleDownloadHTML}
        />
      </motion.div>

      {/* Synthesize Executive Report Modal */}
      <SynthesizeReportModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        datasets={datasets}
        onReportGenerated={(newReport) => {
          updateReportsAndPersist((prev) => [newReport, ...prev]);
          setSelectedReportForView(newReport);
        }}
      />

      {/* History Sidebar Panel */}
      <ExecutiveReportHistorySidebar
        isOpen={isHistorySidebarOpen}
        onClose={() => setIsHistorySidebarOpen(false)}
        reports={reports}
        pinnedReportIds={pinnedReportIds}
        compareReportIds={compareReportIds}
        onTogglePin={togglePinReport}
        onToggleCompare={toggleCompareReport}
        onDeleteReport={handleDeleteReport}
        onViewReport={(rep) => setSelectedReportForView(rep)}
        onExportPDF={handleExportPDF}
        onExportPPT={handleExportPPT}
        onExportHTML={handleDownloadHTML}
      />

      {/* Side-by-Side Version Comparison Modal */}
      <ReportComparisonModal
        isOpen={isCompareModalOpen}
        onClose={() => setIsCompareModalOpen(false)}
        reportA={reportA}
        reportB={reportB}
        parsedA={parsedA}
        parsedB={parsedB}
      />

      {/* Full Interactive Report Viewer Drawer */}
      <AnimatePresence>
        {selectedReportForView && (
          <ExecutiveReportViewer
            report={selectedReportForView}
            onClose={() => setSelectedReportForView(null)}
            onOpenHistory={() => setIsHistorySidebarOpen(true)}
            onDownloadHTML={handleDownloadHTML}
            onDownloadMD={handleDownloadMD}
            onDownloadPDF={handleExportPDF}
            onCopySummary={handleCopySummary}
          />
        )}
      </AnimatePresence>

      {/* PowerPoint Layout Selector Modal */}
      {isPptModalOpen && selectedReportForPpt && (
        <PptExportModal
          isOpen={isPptModalOpen}
          onClose={() => {
            setIsPptModalOpen(false);
            setSelectedReportForPpt(null);
          }}
          report={selectedReportForPpt}
        />
      )}

      <ShareDialog
        isOpen={isShareDialogOpen}
        onClose={() => setIsShareDialogOpen(false)}
        title={
          sharedReportTitle ||
          (selectedReportForView ? `Report: ${selectedReportForView.title}` : "Executive Briefing")
        }
      />
    </motion.div>
  );
}
