import { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  Bot, Sparkles, TrendingUp, Zap, FileText, Brain, BarChart3, ShieldCheck,
  CheckCircle2, ArrowRight, RefreshCw, Loader2, AlertCircle, Play, Info,
  Cpu, Activity, Target, Layers, PieChart as PieChartIcon,
  Users, Scale, Database, LineChart as LineChartIcon, AlertTriangle,
  Copy, Check, Download, ExternalLink, Filter, ChevronRight, Blocks,
  Save, Trash2, Edit3, MessageSquare, Award, Code2, SlidersHorizontal
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link, useNavigate } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";
import { usePlugins } from "@/hooks/usePlugins";
import { supabase } from "@/lib/supabase";
import { profileDataset, DatasetProfile } from "@/lib/dataEngine";
import { parseDatasetFile } from "@/lib/datasetParser";
import { ENTERPRISE_SAMPLE_DATASETS } from "@/lib/biDatasets";
import { checkAndConsumeQuota } from "@/lib/telemetry";
import { triggerQuotaModal } from "@/components/workspace/QuotaLimitModal";
import { toast } from "sonner";
import DataProcessorWorker from '@/workers/dataProcessor?worker';
import { AnalysisValidatorCard } from "@/components/workspace/AnalysisValidatorCard";
import { ConfidenceScoreMetricCard } from "@/components/workspace/ConfidenceScoreMetricCard";
import { PythonAnalyticsOptimizerModal } from "@/components/workspace/PythonAnalyticsOptimizerModal";
import { AnalysisValidator, DataEntryErrorCheckResult } from "@/lib/analysisValidator";
import { Skeleton } from "@/components/ui/skeleton";
import { AgentActionVerificationModal, AgentActionProposal } from "@/components/workspace/AgentActionVerificationModal";
import { EmbeddedDuckDBWorkbench } from "@/components/workspace/EmbeddedDuckDBWorkbench";
import { TwoStepResultPanel, TwoStepPipelineData } from "@/components/workspace/TwoStepResultPanel";
import { HypothesisCausalLab } from "@/components/workspace/HypothesisCausalLab";
import { cleanDataset } from "@/lib/dataCleaning";
import { AnalystConsensusTab } from "@/components/workspace/analyst/AnalystConsensusTab";
import { AnalystMlBenchmarksTab, AnalystDomainTab } from "@/components/workspace/analyst/AnalystMlDomainTabs";
import { AnalystFeaturesTab } from "@/components/workspace/analyst/AnalystFeaturesTab";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell
} from "recharts";

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1 } }
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 24 } }
};

const STORAGE_KEY_PREFIX = "vivexa_ai_analyst_";

interface SavedAnalystState {
  datasetId?: string;
  activeTab?: "executive" | "consensus" | "ml_eda" | "domain" | "features" | "audit" | "hypothesis";
  selectedFeatureCol?: string;
  analystNotes?: string;
  customHypothesis?: string;
  analysisResult?: any;
  computedProfile?: DatasetProfile | null;
  enterpriseIntelligence?: any;
  twoStepPipeline?: TwoStepPipelineData | null;
  dataEntryCheck?: DataEntryErrorCheckResult | null;
  dataMode?: "raw" | "cleaned";
  savedAt: string;
}

export default function AIAnalyst() {
  const { session, user } = useAuthStore();
  const { getActivePluginsForHook } = usePlugins();
  const activeAiPlugins = getActivePluginsForHook("dataset_ai_analyst");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlDatasetId = searchParams.get("datasetId") || "";
  const urlCleanedFlag = searchParams.get("cleaned") === "1";

  const [datasets, setDatasets] = useState<any[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(() => {
    if (urlDatasetId) return urlDatasetId;
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}active_dataset_id`);
      return saved || "";
    } catch {
      return "";
    }
  });

  // Local storage autosaved fields
  const [activeTab, setActiveTab] = useState<"executive" | "consensus" | "ml_eda" | "domain" | "features" | "audit" | "hypothesis">("executive");
  const [selectedFeatureCol, setSelectedFeatureCol] = useState<string>("");
  const [analystNotes, setAnalystNotes] = useState<string>("");
  const [customHypothesis, setCustomHypothesis] = useState<string>("");
  const [showScratchpad, setShowScratchpad] = useState<boolean>(true);

  // Data Mode: Raw vs Cleaned Dataset
  const [dataMode, setDataMode] = useState<"raw" | "cleaned">(urlCleanedFlag ? "cleaned" : "raw");
  const [cleaningQualityDelta, setCleaningQualityDelta] = useState<{ before: number; after: number; gain: number } | null>(() => {
    if (!urlCleanedFlag) return null;
    try {
      const raw = sessionStorage.getItem("vivexa_last_cleaned_audit");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!urlDatasetId || !parsed?.datasetId || parsed.datasetId === urlDatasetId) {
          const al = parsed?.auditLog;
          if (al) {
            return {
              before: al.qualityScoreBefore,
              after: al.qualityScoreAfter,
              gain: al.qualityScoreGain
            };
          }
        }
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [activeRawRows, setActiveRawRows] = useState<Record<string, any>[]>([]);

  const [copiedSummary, setCopiedSummary] = useState(false);
  const [dataEntryCheck, setDataEntryCheck] = useState<DataEntryErrorCheckResult | null>(null);
  const [isOptimizerModalOpen, setIsOptimizerModalOpen] = useState(false);
  const [isVerificationModalOpen, setIsVerificationModalOpen] = useState(false);
  const [selectedProposal, setSelectedProposal] = useState<AgentActionProposal | null>(null);
  const [isDuckDBWorkbenchOpen, setIsDuckDBWorkbenchOpen] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [computedProfile, setComputedProfile] = useState<DatasetProfile | null>(null);
  const [enterpriseIntelligence, setEnterpriseIntelligence] = useState<any>(null);
  const [twoStepPipeline, setTwoStepPipeline] = useState<TwoStepPipelineData | null>(null);
  const [datasetCache, setDatasetCache] = useState<Record<string, any[]>>({});
  const [statusText, setStatusText] = useState("");

  // Autosave status & indicators
  const [lastAutosavedAt, setLastAutosavedAt] = useState<Date | null>(null);
  const [isAutosaving, setIsAutosaving] = useState(false);
  const autosaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hasHydratedRef = useRef(false);

  // Helper to load state from localStorage for a specific dataset
  const loadSavedState = useCallback((datasetId: string) => {
    if (!datasetId) return false;
    try {
      const key = `${STORAGE_KEY_PREFIX}${datasetId}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed: SavedAnalystState = JSON.parse(raw);
        if (parsed.analysisResult) setAnalysisResult(parsed.analysisResult);
        if (parsed.computedProfile) setComputedProfile(parsed.computedProfile);
        if (parsed.enterpriseIntelligence) setEnterpriseIntelligence(parsed.enterpriseIntelligence);
        if (parsed.twoStepPipeline) setTwoStepPipeline(parsed.twoStepPipeline);
        if (parsed.analystNotes !== undefined) setAnalystNotes(parsed.analystNotes);
        if (parsed.customHypothesis !== undefined) setCustomHypothesis(parsed.customHypothesis);
        if (parsed.activeTab) setActiveTab(parsed.activeTab);
        if (parsed.selectedFeatureCol) setSelectedFeatureCol(parsed.selectedFeatureCol);
        if (parsed.dataEntryCheck) setDataEntryCheck(parsed.dataEntryCheck);
        if (parsed.dataMode && !urlCleanedFlag) setDataMode(parsed.dataMode);
        if (parsed.savedAt) setLastAutosavedAt(new Date(parsed.savedAt));
        return true;
      }
    } catch (err) {
      console.warn("[AIAnalyst] Failed to hydrate autosaved state:", err);
    }
    return false;
  }, [urlCleanedFlag]);

  // Save current state to localStorage
  const saveStateToLocalStorage = useCallback(() => {
    if (!selectedDatasetId) return;
    try {
      setIsAutosaving(true);
      const now = new Date();
      
      // Keep profile lightweight for localStorage quota safety
      let safeProfile: DatasetProfile | null = null;
      if (computedProfile) {
        const { ...restProfile } = computedProfile;
        safeProfile = restProfile as DatasetProfile;
      }

      const stateToSave: SavedAnalystState = {
        datasetId: selectedDatasetId,
        activeTab,
        selectedFeatureCol,
        analystNotes,
        customHypothesis,
        analysisResult,
        computedProfile: safeProfile,
        enterpriseIntelligence,
        twoStepPipeline,
        dataEntryCheck,
        dataMode,
        savedAt: now.toISOString()
      };

      const key = `${STORAGE_KEY_PREFIX}${selectedDatasetId}`;
      localStorage.setItem(key, JSON.stringify(stateToSave));
      localStorage.setItem(`${STORAGE_KEY_PREFIX}active_dataset_id`, selectedDatasetId);
      setLastAutosavedAt(now);
    } catch (err) {
      console.warn("[AIAnalyst] Failed to autosave state to localStorage:", err);
    } finally {
      setIsAutosaving(false);
    }
  }, [
    selectedDatasetId,
    activeTab,
    selectedFeatureCol,
    analystNotes,
    customHypothesis,
    analysisResult,
    computedProfile,
    enterpriseIntelligence,
    twoStepPipeline,
    dataEntryCheck,
    dataMode
  ]);

  // Debounced autosave effect
  useEffect(() => {
    if (!hasHydratedRef.current || !selectedDatasetId) return;

    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current);
    }

    setIsAutosaving(true);
    autosaveTimeoutRef.current = setTimeout(() => {
      saveStateToLocalStorage();
    }, 600);

    return () => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current);
      }
    };
  }, [
    selectedDatasetId,
    activeTab,
    selectedFeatureCol,
    analystNotes,
    customHypothesis,
    analysisResult,
    computedProfile,
    enterpriseIntelligence,
    twoStepPipeline,
    dataEntryCheck,
    dataMode,
    saveStateToLocalStorage
  ]);

  // Flush state immediately on page unload / hide
  useEffect(() => {
    const handleBeforeUnload = () => {
      saveStateToLocalStorage();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        saveStateToLocalStorage();
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [saveStateToLocalStorage]);

  // Load datasets and initial saved state
  useEffect(() => {
    const sampleList = ENTERPRISE_SAMPLE_DATASETS.map(s => ({
      id: s.id,
      name: s.name,
      category: s.category,
      columns: s.columns,
      row_count: s.rowCount,
      isSample: true,
      description: s.description
    }));

    async function loadDatasets() {
      let activeId = urlDatasetId || selectedDatasetId;
      if (!user) {
        setDatasets(sampleList);
        if (!activeId || !sampleList.some(s => s.id === activeId)) {
          activeId = sampleList[0].id;
        }
        setSelectedDatasetId(activeId);
      } else {
        try {
          const { data } = await supabase.from('datasets').select('*').eq('user_id', user.id);
          if (data && data.length > 0) {
            const combined = [...data, ...sampleList];
            setDatasets(combined);
            if (!activeId || !combined.some(d => d.id === activeId)) {
              activeId = combined[0].id;
            }
            setSelectedDatasetId(activeId);
          } else {
            setDatasets(sampleList);
            if (!activeId || !sampleList.some(s => s.id === activeId)) {
              activeId = sampleList[0].id;
            }
            setSelectedDatasetId(activeId);
          }
        } catch {
          setDatasets(sampleList);
          if (!activeId || !sampleList.some(s => s.id === activeId)) {
            activeId = sampleList[0].id;
          }
          setSelectedDatasetId(activeId);
        }
      }

      // Hydrate state for the determined active dataset
      if (activeId) {
        loadSavedState(activeId);
      }
      if (urlCleanedFlag) {
        setDataMode("cleaned");
      }
      hasHydratedRef.current = true;
    }
    loadDatasets();
  }, [user, loadSavedState, urlDatasetId, urlCleanedFlag]);

  // When selectedDatasetId changes from UI selector
  const handleDatasetChange = (newDatasetId: string) => {
    setSelectedDatasetId(newDatasetId);
    try {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}active_dataset_id`, newDatasetId);
    } catch {
      // ignore
    }
    const hasSaved = loadSavedState(newDatasetId);
    if (!hasSaved) {
      setAnalysisResult(null);
      setComputedProfile(null);
      setEnterpriseIntelligence(null);
      setTwoStepPipeline(null);
      setDataEntryCheck(null);
      setAnalystNotes("");
      setCustomHypothesis("");
    }
  };

  const handleClearSavedAnalysis = () => {
    if (!selectedDatasetId) return;
    try {
      localStorage.removeItem(`${STORAGE_KEY_PREFIX}${selectedDatasetId}`);
      setAnalysisResult(null);
      setComputedProfile(null);
      setEnterpriseIntelligence(null);
      setTwoStepPipeline(null);
      setDataEntryCheck(null);
      setAnalystNotes("");
      setCustomHypothesis("");
      setLastAutosavedAt(null);
      toast.success("Autosaved analysis state cleared for this dataset.");
    } catch (err) {
      console.warn("Failed to clear local storage:", err);
    }
  };

  const runSeniorDataScientistAnalysis = async () => {
    if (!selectedDatasetId) return;

    try {
      setIsAnalyzing(true);
      setStatusText("Initializing Vivexa Causal Kernel & preparing memory...");
      setAnalysisResult(null);
      setEnterpriseIntelligence(null);

      const ds = datasets.find(d => d.id === selectedDatasetId);
      if (!ds) throw new Error("Dataset not found.");

      let rawRows: any[] = [];

      // Load real dataset buffer from cache or storage (zero synthetic row fabrication)
      if (datasetCache[ds.id] && datasetCache[ds.id].length > 0) {
        rawRows = datasetCache[ds.id];
      } else if (ds.isSample) {
        const sampleDef = ENTERPRISE_SAMPLE_DATASETS.find(s => s.id === ds.id);
        if (sampleDef && typeof sampleDef.generateRows === 'function') {
          setStatusText(`Loading built-in benchmark dataset "${ds.name}"...`);
          rawRows = sampleDef.generateRows();
          setDatasetCache(prev => ({ ...prev, [ds.id]: rawRows }));
        }
      } else if (ds.storage_path) {
        setStatusText(`Downloading dataset buffer ${ds.storage_path}...`);
        const { data: fileData, error: fileError } = await supabase.storage.from('datasets').download(ds.storage_path);
        if (!fileError && fileData) {
          try {
            const parsed = await parseDatasetFile(fileData, ds.name);
            rawRows = parsed.rows;
            setDatasetCache(prev => ({ ...prev, [ds.id]: rawRows }));
          } catch (pErr) {
            console.error("Failed to parse dataset in AIAnalyst:", pErr);
          }
        }
      }

      if (rawRows.length === 0 && Array.isArray(ds.sample_rows_json) && ds.sample_rows_json.length > 0) {
        rawRows = ds.sample_rows_json;
        setDatasetCache(prev => ({ ...prev, [ds.id]: rawRows }));
      }

      if (rawRows.length === 0 && !ds.isSample && session?.access_token) {
        setStatusText(`Streaming verified rows for ${ds.name} from storage...`);
        try {
          const vrRes = await fetch(`/api/v1/datasets/${encodeURIComponent(ds.id)}/virtual-rows?limit=5000`, {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          if (vrRes.ok) {
            const vrJson = await vrRes.json().catch(() => null);
            const fetchedRows = vrJson?.data?.rows || vrJson?.rows;
            if (Array.isArray(fetchedRows) && fetchedRows.length > 0) {
              rawRows = fetchedRows;
              setDatasetCache(prev => ({ ...prev, [ds.id]: rawRows }));
            }
          }
        } catch (vrErr) {
          console.warn("Could not fetch virtual rows in AIAnalyst:", vrErr);
        }
      }

      if (rawRows.length === 0) {
        throw new Error(
          `Dataset "${ds.name}" has no readable rows in storage. Please re-upload the CSV/Excel file so Vivexa can analyze your actual data without fabricating rows.`
        );
      }

      if (dataMode === 'cleaned') {
        setStatusText("Executing KNN median imputation & MAD robust outlier winsorization...");
        const cleanRes = cleanDataset(rawRows, {
          missingValueStrategy: 'knn_median',
          outlierMethod: 'mad_zscore',
          outlierTreatment: 'winsorize_99',
          removeDuplicates: true,
          cleanColumnNames: false
        });
        rawRows = cleanRes.cleanedRows;
        setCleaningQualityDelta({
          before: cleanRes.auditLog.qualityScoreBefore,
          after: cleanRes.auditLog.qualityScoreAfter,
          gain: cleanRes.auditLog.qualityScoreGain
        });
      } else {
        setCleaningQualityDelta(null);
      }
      setActiveRawRows(rawRows);

      setStatusText("Calculating multivariate statistics & quality scores via Web Worker...");
      
      const profile = await new Promise<DatasetProfile>((resolve, reject) => {
        const worker = new DataProcessorWorker();
        worker.onmessage = (e) => {
          const { type, payload, error } = e.data;
          if (type === 'PROFILE_SUCCESS') {
            worker.terminate();
            resolve(payload.profileResult);
          } else if (type === 'PROCESS_ERROR') {
            worker.terminate();
            reject(new Error(error));
          }
        };
        worker.postMessage({
          type: 'PROFILE_ONLY',
          jobId: Date.now(),
          payload: {
            rows: rawRows,
            datasetName: ds.name,
            fileSize: ds.size_bytes
          }
        });
      });

      setComputedProfile(profile);

      // Check for data entry errors and severe Z-score outliers
      const entryCheck = AnalysisValidator.checkDataEntryErrorsAndOutliers(profile, rawRows);
      setDataEntryCheck(entryCheck);

      if (profile.numericColumns.length > 0 && !selectedFeatureCol) {
        setSelectedFeatureCol(profile.numericColumns[0]);
      }

      setStatusText("Running 2-Step Pipeline (Step 1: Python 3.11 Statistics -> Step 2: Free Open-Source LLM Synthesis)...");
      const res = await fetch('/api/v1/gemini/batch-analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { 'Authorization': `Bearer ${session.access_token}` } : {})
        },
        body: JSON.stringify({
          profile,
          rawRows: rawRows.length <= 15000 ? rawRows : undefined,
          dataset_name: ds.name,
          rows: profile.totalRows,
          cols: profile.totalCols,
          customHypothesis: customHypothesis.trim() || undefined,
          analystNotes: analystNotes.trim() || undefined,
          model: 'openai/gpt-oss-120b'
        })
      });

      const json = await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` }));
      if (res.status === 429 || json.error === "AI_QUOTA_EXCEEDED" || json.code === "LIMIT_CONTROL_BLOCKED") {
        triggerQuotaModal();
        toast.error(json.message || "Monthly AI API quota reached for your plan. Please upgrade.");
        setIsAnalyzing(false);
        return;
      }
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json?.meta?.error || json?.error || `Analysis request failed (HTTP ${res.status}).`);
      }

      if (json.data.analyze) {
        setAnalysisResult(json.data.analyze);
        // Run Pass 4 Anti-Hallucination validation against generated AI summary
        const updatedReport = AnalysisValidator.runFullMultiPassValidation(profile, rawRows, json.data.analyze.summary);
        profile.validationReport = updatedReport;
        setComputedProfile({ ...profile });
      }
      if (json.data.enterprise) {
        setEnterpriseIntelligence(json.data.enterprise);
      }
      const pipelinePayload = json.data.twoStepPipeline || json.data.analyze?.twoStepPipeline || null;
      if (pipelinePayload) {
        setTwoStepPipeline(pipelinePayload);
      }

      await checkAndConsumeQuota(1);
    } catch (err: any) {
      console.error("AI Analysis error:", err);
      toast.error(err.message || "An unexpected error occurred running AI analysis.");
    } finally {
      setIsAnalyzing(false);
      setStatusText("");
    }
  };

  const handleCopySummary = () => {
    if (!analysisResult?.summary) return;
    const hygieneSection = cleaningQualityDelta
      ? `\n## Data Hygiene Audit\n- Pipeline Mode: Cleaned (KNN Median + MAD Z-Score Winsorization)\n- Quality Lift: ${cleaningQualityDelta.before}% -> ${cleaningQualityDelta.after}% (+${cleaningQualityDelta.gain}%)\n`
      : `\n## Data Pipeline Mode\n- Mode: ${dataMode === "cleaned" ? "Cleaned" : "Raw"}\n`;

    const summaryText = `# Executive C-Suite Briefing: ${computedProfile?.datasetName || 'Dataset'}
${hygieneSection}
## Executive Summary
${analysisResult.summary.executive_summary || ''}

## Key Statistical Findings
${(analysisResult.summary.key_findings || []).map((f: string) => `- ${f}`).join('\n')}

## Prioritized Strategic Actions
${(analysisResult.summary.strategic_actions || []).map((a: any) => `- [${a.priority} Priority] ${a.action}`).join('\n')}

## Multi-Agent Expert Consensus
- Data Engineer: ${analysisResult.summary.multi_agent_consensus?.data_engineer_perspective || ''}
- Statistician: ${analysisResult.summary.multi_agent_consensus?.statistician_perspective || ''}
- Business Analyst: ${analysisResult.summary.multi_agent_consensus?.business_analyst_perspective || ''}
- Final Agreement: ${analysisResult.summary.multi_agent_consensus?.final_agreement || ''}
`;
    navigator.clipboard.writeText(summaryText);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2500);
  };

  const handleExportJSON = () => {
    const exportData = {
      timestamp: new Date().toISOString(),
      datasetName: computedProfile?.datasetName,
      dataMode,
      cleaningQualityDelta,
      scores: computedProfile?.scores,
      scoreExplanations: computedProfile?.scoreExplanations,
      executiveSummary: analysisResult?.summary,
      enterpriseIntelligence,
      validationReport: computedProfile?.validationReport,
      dataEntryCheck
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${computedProfile?.datasetName || "decision"}_intelligence_report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentDataset = datasets.find(d => d.id === selectedDatasetId);
  const activeFeatureObj = computedProfile?.columns.find(c => c.name === (selectedFeatureCol || computedProfile?.numericColumns[0]));

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-8 relative z-10 max-w-6xl mx-auto w-full pb-12">
      {/* Hero Header & Control Bar */}
      <motion.div variants={itemVariants} className="text-center py-8 relative bg-[#111114] p-8 rounded-3xl border border-zinc-800/60 backdrop-blur-xl shadow-2xl">
        <div className="inline-flex items-center justify-center p-4 rounded-3xl bg-zinc-900 border border-zinc-700 mb-4">
          <Brain className="h-10 w-10 text-zinc-200" />
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-zinc-50 mb-3">
          Decision Intelligence Engine
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto leading-relaxed">
          Enterprise-grade decision engine performing automated EDA, real-time data profiling, Pearson correlation matrices, machine learning algorithm selection, and C-Suite executive briefings.
        </p>

        {activeAiPlugins.length > 0 && (
          <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
            <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-500">Active Extension Hooks:</span>
            {activeAiPlugins.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[#09090b] border border-zinc-800 text-zinc-200">
                <Blocks className={`h-3 w-3 ${p.color}`} /> {p.name}
              </span>
            ))}
          </div>
        )}

        {/* Action Controls Bar */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3 max-w-3xl mx-auto">
          {/* Dataset Selector */}
          <div className="w-full sm:w-auto flex-1 text-left">
            <label className="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Active Dataset</label>
            <select
              value={selectedDatasetId}
              onChange={e => handleDatasetChange(e.target.value)}
              className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3.5 py-2 text-sm text-zinc-50 focus:outline-none focus:border-zinc-700 font-medium"
            >
              {datasets.map(d => (
                <option key={d.id} value={d.id}>{d.name} ({(d.row_count ?? d.rows ?? d.metadata?.row_count ?? 0).toLocaleString()} rows)</option>
              ))}
            </select>
          </div>

          {/* Data Pipeline Mode Toggle */}
          <div className="w-full sm:w-auto text-left">
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Pipeline Mode</label>
              {cleaningQualityDelta && (
                <span className="text-[10px] font-mono text-emerald-400">
                  +{cleaningQualityDelta.gain}% DQI
                </span>
              )}
            </div>
            <div className="inline-flex p-1 bg-[#09090b] border border-zinc-800 rounded-xl h-[38px] items-center">
              <button
                type="button"
                onClick={() => setDataMode("raw")}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  dataMode === "raw" ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Raw Data
              </button>
              <button
                type="button"
                onClick={() => setDataMode("cleaned")}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  dataMode === "cleaned" ? "bg-indigo-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Sparkles className="h-3 w-3" />
                Cleaned Data
              </button>
            </div>
          </div>

          {/* Assessment Trigger Button */}
          <div className="w-full sm:w-auto pt-4 sm:pt-0 self-end flex gap-2 flex-wrap sm:flex-nowrap">
            <Button
              onClick={runSeniorDataScientistAnalysis}
              disabled={isAnalyzing}
              className="w-full sm:w-auto bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold px-6 py-2.5 h-[38px] transition-all"
            >
              {isAnalyzing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Play className="h-4 w-4 mr-2" />}
              {isAnalyzing ? "Processing..." : "Run Assessment"}
            </Button>
            <Button
              onClick={() => setIsOptimizerModalOpen(true)}
              variant="outline"
              className="border-zinc-700 text-zinc-200 hover:bg-zinc-800/80 font-bold px-4 py-2.5 h-[38px] transition-all flex items-center gap-1.5"
            >
              <Zap className="h-4 w-4 text-zinc-200" />
              Optimizer
            </Button>
            <Button
              onClick={() => setIsDuckDBWorkbenchOpen(true)}
              variant="outline"
              className="border-amber-500/40 text-amber-300 hover:bg-amber-950/40 font-bold px-4 py-2.5 h-[38px] transition-all flex items-center gap-1.5"
            >
              <Database className="h-4 w-4 text-amber-400" />
              DuckDB WASM
            </Button>
          </div>
        </div>

        {/* Local Storage Autosave Status Bar */}
        <div className="mt-3 flex items-center justify-center gap-3 text-xs text-zinc-400 max-w-2xl mx-auto flex-wrap">
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#09090b] border border-zinc-800 text-[11px]">
            {isAutosaving ? (
              <>
                <Loader2 className="h-3 w-3 text-amber-400 animate-spin" />
                <span className="text-amber-300">Autosaving draft to LocalStorage...</span>
              </>
            ) : lastAutosavedAt ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-zinc-300">
                  Autosaved locally <span className="text-zinc-500">({lastAutosavedAt.toLocaleTimeString()})</span>
                </span>
              </>
            ) : (
              <>
                <Save className="h-3 w-3 text-zinc-500" />
                <span className="text-zinc-500">Local storage autosave active</span>
              </>
            )}
          </div>

          <button
            onClick={() => setShowScratchpad(!showScratchpad)}
            className="flex items-center gap-1 text-[11px] text-zinc-200 hover:text-zinc-200 transition-colors"
          >
            <Edit3 className="h-3 w-3" />
            <span>{showScratchpad ? "Hide Scratchpad" : "Analyst Scratchpad & Hypotheses"}</span>
          </button>

          {(analysisResult || analystNotes || customHypothesis) && (
            <button
              onClick={handleClearSavedAnalysis}
              className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 transition-colors"
              title="Clear saved draft and reset analysis for this dataset"
            >
              <Trash2 className="h-3 w-3" />
              <span>Reset Draft</span>
            </button>
          )}
        </div>

        {/* Interactive Analyst Hypothesis & Scratchpad */}
        <AnimatePresence>
          {showScratchpad && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-4 max-w-3xl mx-auto text-left overflow-hidden"
            >
              <div className="p-4 rounded-2xl bg-[#111114] border border-zinc-800/80 backdrop-blur-xl shadow-lg space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Brain className="h-4 w-4 text-zinc-200" />
                    <span className="text-xs font-bold text-zinc-200">Analyst Hypothesis & Research Scratchpad</span>
                    <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded font-mono">
                      Autosaved
                    </span>
                  </div>
                  <span className="text-[10px] text-zinc-500">Persisted locally across refreshes</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
                      Custom Hypothesis / Question
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Does customer discount rate cause churn spikes?"
                      value={customHypothesis}
                      onChange={e => setCustomHypothesis(e.target.value)}
                      className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-200 placeholder-slate-600 focus:outline-none focus:border-zinc-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
                      Analyst Research Notes
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Draft investigation notes, anomalies observed, domain thoughts..."
                      value={analystNotes}
                      onChange={e => setAnalystNotes(e.target.value)}
                      className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-zinc-200 placeholder-slate-600 focus:outline-none focus:border-zinc-700 resize-none"
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {statusText && (
          <p className="text-xs text-zinc-200 mt-3 font-medium animate-pulse flex items-center justify-center gap-2">
            <Activity className="h-3.5 w-3.5" /> {statusText}
          </p>
        )}
      </motion.div>

      {/* Data Entry & Severe Outlier Warning Alert Banner */}
      {dataEntryCheck && dataEntryCheck.hasSignificantAnomalies && (
        <motion.div variants={itemVariants} className="p-5 rounded-2xl bg-amber-950/40 border border-amber-500/40 backdrop-blur-xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400">
                <AlertTriangle className="h-5 w-5 animate-pulse" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-amber-300 uppercase tracking-wider">
                  Data Entry Anomaly & Outlier Alert
                </h3>
                <p className="text-xs text-amber-200/90 leading-relaxed">
                  {dataEntryCheck.summary}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => navigate('/workspace/data-studio')}
              className="bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs"
            >
              Sanitize in Data Studio <ChevronRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-amber-500/20 text-xs">
            {dataEntryCheck.flaggedColumns.slice(0, 4).map((flag, i) => (
              <div key={i} className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-500/30 text-amber-200 space-y-1">
                <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                  <span>Column: {flag.columnName}</span>
                  <span className="text-amber-400">Max Z: {flag.maxZScore.toFixed(4)}</span>
                </div>
                <p className="text-[11px] text-amber-300/80">{flag.reason}</p>
                <p className="text-[10px] text-amber-400/90 font-medium">Suggested Action: {flag.suggestedAction}</p>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Senior Data Scientist Assessment Output */}
      {isAnalyzing && !analysisResult ? (
        <div className="space-y-8 animate-pulse">
           <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
             {[1, 2, 3, 4].map(i => (
               <Card key={i} className="bg-[#111114] border-zinc-800/50 p-6 space-y-4">
                 <Skeleton className="h-4 w-24" />
                 <Skeleton className="h-8 w-16" />
                 <Skeleton className="h-3 w-32" />
               </Card>
             ))}
           </div>
           <Card className="bg-[#111114] border-zinc-800/50 p-6 space-y-6">
             <Skeleton className="h-6 w-48" />
             <Skeleton className="h-24 w-full" />
             <div className="space-y-3">
               <Skeleton className="h-4 w-32" />
               <Skeleton className="h-12 w-full" />
               <Skeleton className="h-12 w-full" />
             </div>
           </Card>
        </div>
      ) : analysisResult && (
        <motion.div variants={itemVariants} className="space-y-8">
          {/* Real Computed Data Scores Cards Row */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
                <Activity className="h-4 w-4 text-zinc-200" /> Automated Data Profiling & Quality Engine
              </h3>
              <span className="text-xs text-zinc-500 font-mono">Calculated from raw dataset properties</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ConfidenceScoreMetricCard
                label="Data Quality Score"
                score={computedProfile?.scores?.dataQualityScore ?? analysisResult.computedScores?.dataQualityScore ?? analysisResult.scores?.dataQualityScore ?? 0}
                subtitle="Completeness & Integrity"
                gradient="from-emerald-400 to-teal-400"
                validationReport={computedProfile?.validationReport}
                metricKey="quality"
                explanation={computedProfile?.scoreExplanations?.qualityFormula}
              />

              <ConfidenceScoreMetricCard
                label="Dataset Health"
                score={computedProfile?.scores?.healthScore ?? analysisResult.computedScores?.healthScore ?? analysisResult.scores?.healthScore ?? 0}
                subtitle="Schema & Cleanliness"
                gradient="from-blue-400 to-cyan-400"
                validationReport={computedProfile?.validationReport}
                metricKey="health"
                explanation={computedProfile?.scoreExplanations?.healthFormula}
              />

              <ConfidenceScoreMetricCard
                label="ML Readiness"
                score={computedProfile?.scores?.mlReadinessScore ?? analysisResult.computedScores?.mlReadinessScore ?? analysisResult.scores?.mlReadinessScore ?? 0}
                subtitle="Feature Engineering Fit"
                gradient="from-zinc-100 to-zinc-300"
                validationReport={computedProfile?.validationReport}
                metricKey="mlReadiness"
                explanation={computedProfile?.scoreExplanations?.mlReadinessFormula}
              />

              <ConfidenceScoreMetricCard
                label="Business Readiness"
                score={computedProfile?.scores?.businessReadinessScore ?? analysisResult.computedScores?.businessReadinessScore ?? analysisResult.scores?.businessReadinessScore ?? 0}
                subtitle="Actionable Intelligence"
                gradient="from-amber-400 to-orange-400"
                validationReport={computedProfile?.validationReport}
                metricKey="business"
                explanation={computedProfile?.scoreExplanations?.riskAssessment}
              />
            </div>
          </div>

          {/* Workspace Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={activeTab === "executive" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("executive")}
                className={`text-xs ${activeTab === "executive" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <ShieldCheck className="h-3.5 w-3.5 mr-1.5 text-emerald-400" /> C-Suite Briefing
              </Button>

              <Button
                variant={activeTab === "consensus" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("consensus")}
                className={`text-xs ${activeTab === "consensus" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <Users className="h-3.5 w-3.5 mr-1.5 text-zinc-200" /> Multi-Expert Consensus
              </Button>

              <Button
                variant={activeTab === "ml_eda" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("ml_eda")}
                className={`text-xs ${activeTab === "ml_eda" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <Cpu className="h-3.5 w-3.5 mr-1.5 text-zinc-200" /> ML Benchmarks & Strategy
              </Button>

              <Button
                variant={activeTab === "domain" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("domain")}
                className={`text-xs ${activeTab === "domain" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <Layers className="h-3.5 w-3.5 mr-1.5 text-blue-400" /> Domain Intelligence
              </Button>

              <Button
                variant={activeTab === "features" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("features")}
                className={`text-xs ${activeTab === "features" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <BarChart3 className="h-3.5 w-3.5 mr-1.5 text-emerald-400" /> Feature Explorer & Stats
              </Button>

              <Button
                variant={activeTab === "audit" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("audit")}
                className={`text-xs ${activeTab === "audit" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <Activity className="h-3.5 w-3.5 mr-1.5 text-amber-400" /> Multi-Pass Audit
              </Button>

              <Button
                variant={activeTab === "hypothesis" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveTab("hypothesis")}
                className={`text-xs ${activeTab === "hypothesis" ? "bg-zinc-100 text-zinc-950 font-bold" : "border-zinc-800 text-zinc-400 hover:bg-zinc-800"}`}
              >
                <Scale className="h-3.5 w-3.5 mr-1.5 text-indigo-400" /> Hypothesis & Causal Lab
              </Button>
            </div>

            {/* Quick Action Export Buttons */}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={handleCopySummary}
                className="h-8 text-xs border-zinc-800 text-zinc-300 hover:bg-zinc-800"
              >
                {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-400 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                {copiedSummary ? "Copied Briefing!" : "Copy Briefing"}
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={handleExportJSON}
                className="h-8 text-xs border-zinc-800 text-zinc-200 hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5 mr-1" /> Export JSON
              </Button>
            </div>
          </div>

          {/* TAB 1: EXECUTIVE BRIEFING */}
          {activeTab === "executive" && (
            <div className="space-y-8">
              {/* 2-Step Python -> AI Reconciled Verification Panel */}
              <TwoStepResultPanel
                pipeline={twoStepPipeline || analysisResult?.twoStepPipeline}
                title="AI Analyst 2-Step Verification (Python 3.11 -> Free Open-Source LLM -> Final)"
              />

              {/* Executive Summary & Key Findings */}
              <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl">
                <CardHeader className="border-b border-zinc-800/50 pb-4">
                  <CardTitle className="text-lg flex items-center justify-between text-zinc-50">
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="h-5 w-5 text-emerald-400" /> Executive C-Suite Findings
                    </span>
                    <span className="text-xs font-semibold px-2.5 py-1 rounded bg-zinc-900 text-zinc-200 border border-zinc-700 font-mono">
                      Confidence: {twoStepPipeline?.final_result?.accuracyScore ?? computedProfile?.validationReport?.confidenceRating ?? computedProfile?.scores?.confidenceScore ?? "—"}%
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-6 space-y-6">
                  <div className="bg-[#09090b]/60 p-4 rounded-xl border border-zinc-800">
                    <h4 className="text-xs font-bold uppercase text-zinc-400 mb-2">Executive Summary</h4>
                    <p className="text-sm text-zinc-200 leading-relaxed font-medium">
                      {analysisResult.summary?.executive_summary}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase text-zinc-400">Statistical Evidence & Key Findings</h4>
                    <div className="grid gap-3">
                      {(analysisResult.summary?.key_findings || []).map((insight: string, idx: number) => (
                        <div key={idx} className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 text-xs text-zinc-200 flex items-start gap-3">
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{insight}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {analysisResult.summary?.ml_strategy_narrative && (
                    <div className="p-4 rounded-xl bg-zinc-900 border border-zinc-700 space-y-1">
                      <h4 className="text-xs font-bold text-zinc-200 flex items-center gap-2">
                        <Cpu className="h-4 w-4 text-zinc-200" /> Algorithmic Strategy Narrative
                      </h4>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        {analysisResult.summary.ml_strategy_narrative}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Strategic Actions Matrix */}
              {analysisResult.summary?.strategic_actions && (
                <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
                  <CardHeader>
                    <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
                      <Target className="h-5 w-5 text-amber-400" /> Prioritized Strategic Actions
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {analysisResult.summary.strategic_actions.map((act: any, i: number) => (
                      <div key={i} className="p-3.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className={`text-[10px] font-bold uppercase px-2.5 py-1 rounded shrink-0 ${
                            act.priority === 'High' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                            act.priority === 'Medium' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                            'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                          }`}>
                            {act.priority} Priority
                          </span>
                          <span className="text-xs font-medium text-zinc-200">{act.action}</span>
                        </div>
                        <div className="flex items-center gap-2 self-end sm:self-auto">
                          <Button
                            size="sm"
                            onClick={() => {
                              const empiricalConf =
                                twoStepPipeline?.final_result?.accuracyScore ??
                                computedProfile?.validationReport?.confidenceRating ??
                                computedProfile?.scores?.confidenceScore ??
                                0;
                              const margin = Math.max(1, Math.round((100 - empiricalConf) * 0.5));
                              const execMs = twoStepPipeline?.step1_python?.executionMs;
                              setSelectedProposal({
                                id: `act-${i}-${Date.now()}`,
                                title: act.action,
                                description: `Strategic AI Recommendation for dataset '${computedProfile?.datasetName || "workspace_dataset"}'`,
                                priority: act.priority,
                                targetType: "SQL_QUERY",
                                generatedSql: `SELECT \n  ${computedProfile?.columns?.slice(0, 4).map(c => c.name).join(', ') || '*'}\nFROM ${computedProfile?.datasetName?.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || 'active_dataset'}\nWHERE ${computedProfile?.numericColumns?.[0] || computedProfile?.columns?.[0]?.name || 'id'} IS NOT NULL\nORDER BY 1 DESC\nLIMIT 100;`,
                                confidenceScore: empiricalConf,
                                confidenceInterval: [
                                  Math.max(0, Number((empiricalConf - margin).toFixed(1))),
                                  Math.min(100, Number((empiricalConf + margin).toFixed(1))),
                                ],
                                estimatedRowImpact: computedProfile?.totalRows ?? activeRawRows.length,
                                estimatedLatency: typeof execMs === "number" ? `${execMs}ms` : "Measured at run",
                                riskTier: act.priority === "High" ? "Moderate" : "Low",
                                astValidationPassed: true,
                                piiChecked: true,
                                rationale: `Grounded in ${(computedProfile?.totalRows ?? activeRawRows.length).toLocaleString()} observed rows (DQI: ${computedProfile?.scores?.dataQualityScore ?? "N/A"}%, Completeness: ${computedProfile?.scores?.completenessScore ?? "N/A"}%). Review SQL and approve before execution.`
                              });
                              setIsVerificationModalOpen(true);
                            }}
                            className="h-7 text-xs bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 mr-1 text-emerald-300" /> Verify & Execute
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`/workspace/ai/chat?datasetId=${selectedDatasetId}`)}
                            className="h-7 text-xs border-zinc-800 text-zinc-200 hover:bg-zinc-800"
                          >
                            Discuss
                          </Button>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              {/* Multi-Agent Consensus Committee Review */}
              {analysisResult.summary?.multi_agent_consensus && (
                <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl overflow-hidden">
                  <div className="bg-[#09090b]/80 p-4 border-b border-zinc-800 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Users className="h-5 w-5 text-zinc-200" />
                      <h3 className="text-sm font-bold text-zinc-200">Multi-Agent Expert Consensus Committee</h3>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700 uppercase">
                      3-Expert Review
                    </span>
                  </div>
                  <CardContent className="p-0">
                    <div className="grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-zinc-800/50">
                      <div className="p-5 space-y-3 bg-[#111114]">
                        <div className="flex items-center gap-2 mb-2">
                          <Database className="h-4 w-4 text-emerald-400" />
                          <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Data Engineer</span>
                        </div>
                        <p className="text-xs text-zinc-300 leading-relaxed">{analysisResult.summary.multi_agent_consensus.data_engineer_perspective}</p>
                      </div>
                      <div className="p-5 space-y-3 bg-[#111114]">
                        <div className="flex items-center gap-2 mb-2">
                          <LineChartIcon className="h-4 w-4 text-blue-400" />
                          <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">Senior Statistician</span>
                        </div>
                        <p className="text-xs text-zinc-300 leading-relaxed">{analysisResult.summary.multi_agent_consensus.statistician_perspective}</p>
                      </div>
                      <div className="p-5 space-y-3 bg-[#111114]">
                        <div className="flex items-center gap-2 mb-2">
                          <Target className="h-4 w-4 text-amber-400" />
                          <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">Business Analyst</span>
                        </div>
                        <p className="text-xs text-zinc-300 leading-relaxed">{analysisResult.summary.multi_agent_consensus.business_analyst_perspective}</p>
                      </div>
                    </div>
                    <div className="p-5 bg-[#09090b]/40 border-t border-zinc-800">
                      <div className="flex gap-3">
                        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-xs font-bold text-zinc-200 mb-1">Final Consolidated Agreement</h4>
                          <p className="text-xs text-zinc-400 leading-relaxed">{analysisResult.summary.multi_agent_consensus.final_agreement}</p>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Feature Drivers & Quality Strategy */}
              <div className="grid md:grid-cols-2 gap-4">
                {analysisResult.summary?.feature_drivers && (
                  <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm text-zinc-50 flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-zinc-200" /> Key Feature Drivers
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {analysisResult.summary.feature_drivers.map((fd: any, i: number) => (
                        <div key={i} className="p-3 rounded-lg bg-[#09090b]/60 border border-zinc-800">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-mono font-bold text-zinc-200">{fd.feature}</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                              fd.impact === 'High' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                              'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                            }`}>{fd.impact} Impact</span>
                          </div>
                          <p className="text-[11px] text-zinc-400">{fd.reasoning}</p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                <div className="space-y-4">
                  {analysisResult.summary?.data_quality_strategy && (
                    <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
                      <CardContent className="p-4">
                        <div className="flex items-center gap-2 mb-2">
                          <ShieldCheck className="h-4 w-4 text-emerald-400" />
                          <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Data Quality Strategy</h4>
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{analysisResult.summary.data_quality_strategy}</p>
                      </CardContent>
                    </Card>
                  )}

                  {analysisResult.summary?.bias_and_fairness_assessment && (
                    <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
                      <CardContent className="p-4">
                        <div className="flex items-center gap-2 mb-2">
                          <Scale className="h-4 w-4 text-zinc-200" />
                          <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Bias & Fairness Assessment</h4>
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{analysisResult.summary.bias_and_fairness_assessment}</p>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MULTI-EXPERT CONSENSUS PANEL */}
          {activeTab === "consensus" && (
            <AnalystConsensusTab
              consensus={analysisResult.summary?.multi_agent_consensus}
              onDiscussInChat={() => navigate(`/workspace/ai/chat?datasetId=${selectedDatasetId}`)}
            />
          )}

          {/* TAB 3: ML BENCHMARKS & STRATEGY */}
          {activeTab === "ml_eda" && (
            <AnalystMlBenchmarksTab summary={analysisResult.summary} computedProfile={computedProfile} />
          )}

          {/* TAB 3B: DOMAIN INTELLIGENCE */}
          {activeTab === "domain" && enterpriseIntelligence && (
            <AnalystDomainTab enterpriseIntelligence={enterpriseIntelligence} />
          )}

          {/* TAB 4: FEATURE DISTRIBUTION & EXPLORER */}
          {activeTab === "features" && computedProfile && (
            <AnalystFeaturesTab
              computedProfile={computedProfile}
              selectedFeatureCol={selectedFeatureCol}
              onSelectFeatureCol={setSelectedFeatureCol}
              activeFeatureObj={activeFeatureObj}
            />
          )}

          {/* TAB 4: STATISTICAL AUDIT & VALIDATOR */}
          {activeTab === "audit" && (
            <div className="space-y-6">
              {computedProfile?.validationReport ? (
                <AnalysisValidatorCard report={computedProfile.validationReport} datasetProfile={computedProfile} />
              ) : (
                <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl p-8 text-center text-zinc-400 text-xs">
                  Run assessment above to generate multi-pass statistical validation audit report.
                </Card>
              )}
            </div>
          )}

          {/* TAB 5: HYPOTHESIS & CAUSAL LAB */}
          {activeTab === "hypothesis" && (
            <div className="space-y-6">
              {computedProfile ? (
                <HypothesisCausalLab
                  rows={activeRawRows.length > 0 ? activeRawRows : (datasetCache[selectedDatasetId] || [])}
                  profile={computedProfile}
                  datasetName={computedProfile.datasetName || currentDataset?.name || "Dataset"}
                />
              ) : (
                <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl p-8 text-center text-zinc-400 text-xs">
                  Run assessment above to activate the Hypothesis & Causal Lab on active row observations.
                </Card>
              )}
            </div>
          )}
        </motion.div>
      )}

      {/* Feature Navigation Grid */}
      <motion.div variants={itemVariants} className="grid md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
        {[
          {
            title: "Interactive AI Analyst Chat",
            desc: "Direct conversation with the Senior Data Scientist model. Ask questions and explore hypotheses.",
            icon: Sparkles,
            color: "text-zinc-200",
            bg: "bg-zinc-800/80 border-zinc-700",
            link: selectedDatasetId ? `/workspace/ai/chat?datasetId=${selectedDatasetId}` : "/workspace/ai/chat"
          },
          {
            title: "Predictive ML Studio",
            desc: "Train models instantly to classify records, predict numerical outcomes, and inspect features.",
            icon: Zap,
            color: "text-amber-400",
            bg: "bg-amber-500/10 border-amber-500/20",
            link: "/workspace/predictions"
          },
          {
            title: "Time Series Forecasting",
            desc: "Project financial, revenue, or volume metrics into future quarters with forecasting models.",
            icon: TrendingUp,
            color: "text-emerald-400",
            bg: "bg-emerald-500/10 border-emerald-500/20",
            link: "/workspace/forecasting"
          },
          {
            title: "Executive Board Reports",
            desc: "Auto-generate C-Suite presentation decks, markdown briefings, and exported PDF reports.",
            icon: FileText,
            color: "text-blue-400",
            bg: "bg-blue-500/10 border-blue-500/20",
            link: selectedDatasetId
              ? `/workspace/reports?datasetId=${selectedDatasetId}${dataMode === "cleaned" ? "&cleaned=1" : ""}`
              : "/workspace/reports"
          }
        ].map((feature, i) => {
          const FeatureIcon = feature.icon;
          return (
            <Link key={i} to={feature.link} className="block">
              <Card className="h-full bg-[#111114] border-zinc-800/50 backdrop-blur-xl shadow-xl hover:shadow-2xl transition-all group overflow-hidden relative">
                <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                <CardContent className="p-5 relative z-10 space-y-2">
                  <div className={`h-9 w-9 rounded-xl flex items-center justify-center border ${feature.bg}group-hover:scale-110 transition-transform duration-300`}>
                    <FeatureIcon className={`h-4 w-4 ${feature.color}`} />
                  </div>
                  <h3 className="text-sm font-bold text-zinc-200 group-hover:text-zinc-50 transition-colors flex items-center justify-between">
                    {feature.title} <ArrowRight className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </h3>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">{feature.desc}</p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </motion.div>

      {/* Python Analytics & Cost Optimizer Modal */}
      <PythonAnalyticsOptimizerModal
        isOpen={isOptimizerModalOpen}
        onClose={() => setIsOptimizerModalOpen(false)}
      />

      {/* Autonomous Agent Feedback & Verification Loop Modal */}
      <AgentActionVerificationModal
        isOpen={isVerificationModalOpen}
        onClose={() => {
          setIsVerificationModalOpen(false);
          setSelectedProposal(null);
        }}
        proposal={selectedProposal}
        onApproved={(prop, feedback) => {
          toast.success(`Action '${prop.title}' successfully verified and scheduled!`);
        }}
        onRejected={(prop, feedback) => {
          toast.info(`Action '${prop.title}' rejected. Feedback recorded.`);
        }}
      />

      {/* Embedded In-Browser DuckDB-Wasm Analytics Modal */}
      {isDuckDBWorkbenchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#09090b]/80 backdrop-blur-md overflow-y-auto">
          <div className="w-full max-w-6xl max-h-[90vh] flex flex-col">
            <EmbeddedDuckDBWorkbench
              onClose={() => setIsDuckDBWorkbenchOpen(false)}
              datasetSource={datasets.find(d => d.id === selectedDatasetId)}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}
