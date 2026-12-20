import DataProcessorWorker from "@/workers/dataProcessor?worker";
import { DatasetProfile, isNullLike, parseNumericCell, profileDataset } from "@/lib/dataEngine";
import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Settings2, ShieldCheck, Activity, RefreshCw, Download, 
  Trash2, Sparkles, AlertTriangle, CheckCircle2, FileSpreadsheet,
  Layers, ArrowRight, Check, Sliders, Database, Save,
  TrendingUp, BarChart3, HelpCircle, Table, ArrowUpRight, Zap, Filter
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { exportRowsToCsv } from '@/lib/excelExport';
import { createNotification } from '@/lib/notifications';
import { 
  detectCleaningIssues, 
  cleanDataset, 
  CleaningOptions, 
  CleaningIssue, 
  CleanedDatasetResult,
  ColumnCleaningOverride,
  exportCleanedDatasetPack
} from '@/lib/dataCleaning';
import { executeDataStudioProcedure } from '@/lib/dataStudioStoredProcedures';

interface Props {
  datasetId?: string;
  rows: Record<string, any>[];
  datasetName?: string;
  profile?: DatasetProfile | null;
  onDatasetCleaned?: (result: CleanedDatasetResult, profile: DatasetProfile) => void;
  datasetSize?: number;
}

export default function DataCleaningStudio({
  datasetId,
  rows,
  datasetName = "Dataset",
  profile = null,
  onDatasetCleaned,
  datasetSize = 0
}: Props) {
  const navigate = useNavigate();

  // Mode: 'recommended' (1-click auto) vs 'advanced'
  const [studioMode, setStudioMode] = useState<'recommended' | 'advanced'>('recommended');

  // Global Cleaning Options
  const [missingStrategy, setMissingStrategy] = useState<CleaningOptions['missingValueStrategy']>('knn_median');
  const [outlierMethod, setOutlierMethod] = useState<CleaningOptions['outlierMethod']>('mad_zscore');
  const [outlierTreatment, setOutlierTreatment] = useState<CleaningOptions['outlierTreatment']>('winsorize_99');
  const [scalingStrategy, setScalingStrategy] = useState<CleaningOptions['scalingStrategy']>('none');
  const [encodingStrategy, setEncodingStrategy] = useState<NonNullable<CleaningOptions['encodingStrategy']>>('none');
  const [removeDuplicates, setRemoveDuplicates] = useState(true);
  const [fuzzyDeduplicate, setFuzzyDeduplicate] = useState(false);
  const [cleanColNames, setCleanColNames] = useState(true);
  const [trimWhitespace, setTrimWhitespace] = useState(true);
  const [standardizeDates, setStandardizeDates] = useState(true);
  const [parseCurrencies, setParseCurrencies] = useState(true);
  const [removeConstantCols, setRemoveConstantCols] = useState(true);
  const [removeLowVarianceCols, setRemoveLowVarianceCols] = useState(false);

  // Per-column Overrides: column name -> override
  const [columnOverrides, setColumnOverrides] = useState<Record<string, ColumnCleaningOverride>>({});

  // Active view tab when cleaned & diff filter
  const [activeTab, setActiveTab] = useState<'overview' | 'column_matrix' | 'statistical_deltas' | 'diff_preview'>('overview');
  const [showChangedOnly, setShowChangedOnly] = useState(false);

  const [cleanedResult, setCleanedResult] = useState<CleanedDatasetResult | null>(null);
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleaningStep, setCleaningStep] = useState<string>("");
  const [cleaningProgress, setCleaningProgress] = useState(0);
  const [isSavingToDb, setIsSavingToDb] = useState(false);

  // Initial column metadata (union of keys across all rows)
  const columnsList = useMemo(() => {
    if (!rows || rows.length === 0) return [];
    const keySet = new Set<string>();
    for (const r of rows) {
      if (r && typeof r === 'object') Object.keys(r).forEach((k) => keySet.add(k));
    }
    return Array.from(keySet);
  }, [rows]);

  // Initial issues scan
  const initialIssues = useMemo(() => {
    return detectCleaningIssues(rows);
  }, [rows]);

  // Baseline quality score unified with Automated Profiling & Quality tab
  const baselineQualityScore = useMemo(() => {
    if (profile && typeof profile.scores?.dataQualityScore === 'number') {
      return profile.scores.dataQualityScore;
    }
    if (!rows || rows.length === 0) return 0;
    return profileDataset(rows, datasetName, { fileSize: datasetSize }).scores.dataQualityScore;
  }, [profile, rows, datasetName, datasetSize]);

  // Column health stats
  const columnHealthMap = useMemo(() => {
    const health: Record<string, { nullCount: number; nullPct: number; isNumeric: boolean; detectedType: string; outlierCount: number }> = {};
    if (!rows || rows.length === 0) return health;
    const total = rows.length;

    for (const c of columnsList) {
      const vals = rows.map(r => r[c]);
      const nulls = vals.filter(v => isNullLike(v)).length;
      const nonNullNums = vals.map(v => parseNumericCell(v)).filter((n): n is number => n !== null);
      const nonNullCount = vals.length - nulls;
      const profCol = profile?.columns?.find((pc) => pc.name === c);
      const isNumeric = profCol ? profCol.type === 'numeric' : (nonNullCount > 0 && nonNullNums.length >= nonNullCount * 0.7);
      const detectedType = profCol?.type || (isNumeric ? 'numeric' : 'categorical');

      const issueForCol = initialIssues.filter(i => i.column === c);
      const outlierIssue = issueForCol.find(i => i.type === 'outlier');

      health[c] = {
        nullCount: nulls,
        nullPct: parseFloat(((nulls / total) * 100).toFixed(1)),
        isNumeric,
        detectedType,
        outlierCount: outlierIssue ? outlierIssue.count : 0
      };
    }
    return health;
  }, [rows, columnsList, initialIssues, profile]);

  const handleApplyPreset = (preset: 'institutional' | 'conservative' | 'aggressive_ml') => {
    if (preset === 'institutional') {
      setMissingStrategy('knn_median');
      setOutlierMethod('mad_zscore');
      setOutlierTreatment('winsorize_99');
      setScalingStrategy('none');
      setEncodingStrategy('none');
      setRemoveDuplicates(true);
      setCleanColNames(true);
      setTrimWhitespace(true);
      setStandardizeDates(true);
      setParseCurrencies(true);
      setRemoveConstantCols(true);
      setRemoveLowVarianceCols(false);
      setFuzzyDeduplicate(false);
      toast.info("Applied Institutional Auto-Clean preset (KNN median imputation + MAD robust outlier winsorization).");
    } else if (preset === 'conservative') {
      setMissingStrategy('median');
      setOutlierMethod('iqr');
      setOutlierTreatment('cap');
      setScalingStrategy('none');
      setEncodingStrategy('none');
      setRemoveDuplicates(true);
      setCleanColNames(false);
      setTrimWhitespace(true);
      setStandardizeDates(true);
      setParseCurrencies(false);
      setRemoveConstantCols(false);
      setRemoveLowVarianceCols(false);
      toast.info("Applied Conservative Data Hygiene preset (minimal transformation, bounds capping).");
    } else if (preset === 'aggressive_ml') {
      setMissingStrategy('knn_median');
      setOutlierMethod('mad_zscore');
      setOutlierTreatment('winsorize');
      setScalingStrategy('robust');
      setEncodingStrategy('label');
      setRemoveDuplicates(true);
      setCleanColNames(true);
      setTrimWhitespace(true);
      setStandardizeDates(true);
      setParseCurrencies(true);
      setRemoveConstantCols(true);
      setRemoveLowVarianceCols(true);
      setFuzzyDeduplicate(true);
      toast.info("Applied Aggressive ML Prep preset (KNN imputation + Robust scaling + Label encoding + Low-variance purge).");
    }
  };

  const handleSetColumnOverride = (col: string, patch: Partial<ColumnCleaningOverride>) => {
    setColumnOverrides(prev => ({
      ...prev,
      [col]: {
        ...(prev[col] || {}),
        ...patch
      }
    }));
  };

  const handleRunCleaning = () => {
    setIsCleaning(true);
    setCleaningStep("Initializing data processor worker...");
    setCleaningProgress(10);

    const steps = [
      { msg: "Profiling column distributions & missingness...", delay: 200, progress: 30 },
      { msg: "Applying non-parametric KNN median imputation & overrides...", delay: 550, progress: 60 },
      { msg: "Running MAD Z-score outlier winsorization...", delay: 850, progress: 85 },
      { msg: "Standardizing schemas & compiling audit log...", delay: 1150, progress: 100 },
    ];

    steps.forEach((step) => {
      setTimeout(() => {
        setCleaningStep(step.msg);
        setCleaningProgress(step.progress);
      }, step.delay);
    });

    const worker = new DataProcessorWorker();
    
    worker.onmessage = (e) => {
      const { type, payload, error } = e.data;
      if (type === 'PROCESS_SUCCESS') {
        const { cleanResult, profileResult } = payload;
        
        setCleanedResult(cleanResult);
        try {
          sessionStorage.setItem(
            'vivexa_last_cleaned_audit',
            JSON.stringify({
              datasetId: datasetId || null,
              datasetName,
              auditLog: cleanResult.auditLog,
              cleanedAt: new Date().toISOString(),
            })
          );
        } catch {
          // ignore storage quota errors
        }
        if (onDatasetCleaned) onDatasetCleaned(cleanResult, profileResult);
        
        const gainSign = cleanResult.auditLog.qualityScoreGain >= 0 ? '+' : '';
        toast.success(`Data cleaning complete! Quality score moved from ${cleanResult.auditLog.qualityScoreBefore}/100 to ${cleanResult.auditLog.qualityScoreAfter}/100 (${gainSign}${cleanResult.auditLog.qualityScoreGain}).`);
        createNotification({
          title: "Dataset Cleaned & Certified",
          message: `Cleaned pipeline executed for "${datasetName}". DQI updated to ${cleanResult.auditLog.qualityScoreAfter}/100.`,
          type: "dataset_cleaned",
          priority: "medium"
        });
        
        setTimeout(() => {
          setIsCleaning(false);
          setCleaningStep("");
          setCleaningProgress(0);
          worker.terminate();
        }, 300);
      } else if (type === 'PROCESS_ERROR') {
        // Fallback: run directly in thread if worker encountered an issue
        try {
          const directResult = cleanDataset(rows, {
            missingValueStrategy: missingStrategy,
            outlierMethod,
            outlierTreatment,
            scalingStrategy,
            encodingStrategy,
            removeDuplicates,
            fuzzyDeduplicate,
            cleanColumnNames: cleanColNames,
            trimWhitespace,
            standardizeDates,
            parseCurrencies,
            removeConstantCols,
            removeLowVarianceCols,
            columnOverrides
          });
          setCleanedResult(directResult);
          toast.success("Data cleaning engine executed successfully!");
        } catch (innerErr: any) {
          toast.error(error || innerErr.message || "Failed to execute cleaning");
        } finally {
          setIsCleaning(false);
          setCleaningStep("");
          setCleaningProgress(0);
          worker.terminate();
        }
      }
    };

    worker.postMessage({
      type: 'PROCESS_DATASET',
      jobId: Date.now(),
      payload: {
        rows,
        datasetName,
        fileSize: datasetSize,
        options: {
          missingValueStrategy: missingStrategy,
          outlierMethod,
          outlierTreatment,
          scalingStrategy,
          encodingStrategy,
          removeDuplicates,
          fuzzyDeduplicate,
          cleanColumnNames: cleanColNames,
          trimWhitespace,
          standardizeDates,
          parseCurrencies,
          removeConstantCols,
          removeLowVarianceCols,
          columnOverrides
        }
      }
    });
  };

  const handleDownloadExcelPack = async () => {
    if (!cleanedResult) return;
    try {
      await exportCleanedDatasetPack(cleanedResult, datasetName);
      toast.success("Exported institutional 3-sheet Cleaned Dataset Pack (.xlsx)!");
    } catch (err: any) {
      toast.error(`Excel export failed: ${err.message}`);
    }
  };

  const handleDownloadCleanedCSV = () => {
    if (!cleanedResult) return;
    exportRowsToCsv(cleanedResult.cleanedRows, `${datasetName}_cleaned.csv`);
    toast.success("Downloaded RFC-4180 compliant cleaned CSV");
  };

  const handleSaveToDatabase = async () => {
    if (!cleanedResult) return;
    if (!datasetId) {
      toast.info("Cleaned dataset updated in current active session. (Persisting to database requires dataset ID)");
      return;
    }

    setIsSavingToDb(true);
    const toastId = toast.loading("Invoking stored procedure & committing cleaned dataset to PostgreSQL...");

    try {
      const spResult = await executeDataStudioProcedure({
        datasetId,
        strategy: 'data_studio_cleaning',
        cleanedRows: cleanedResult.cleanedRows,
        columns: cleanedResult.columns,
        qualityScore: cleanedResult.auditLog.qualityScoreAfter,
        transformationsApplied: cleanedResult.auditLog.transformationsApplied,
        options: {
          missingStrategy,
          outlierMethod,
          outlierTreatment,
          scalingStrategy,
          encodingStrategy,
          removeDuplicates,
          fuzzyDeduplicate,
          cleanColNames,
          trimWhitespace,
          standardizeDates,
          parseCurrencies,
          removeConstantCols,
          removeLowVarianceCols,
          columnOverrides
        }
      });

      if (spResult.success) {
        toast.success(`Cleaned dataset committed via ${spResult.method === 'supabase_rpc_stored_procedure' ? 'Supabase Stored Procedure' : 'Postgres Lakehouse Pipeline'}!`, { id: toastId });
        createNotification({
          title: "Cleaned Dataset Saved",
          message: `Cleaned version of "${datasetName}" saved (${cleanedResult.cleanedRows.length} rows, ${cleanedResult.columns.length} cols). Quality score: ${cleanedResult.auditLog.qualityScoreAfter}%.`,
          type: "dataset_cleaned",
          priority: "high"
        });

        if (onDatasetCleaned) {
          const freshProfile = profileDataset(cleanedResult.cleanedRows, datasetName, { fileSize: datasetSize });
          onDatasetCleaned(cleanedResult, freshProfile);
        }
      } else {
        toast.error("Failed to commit cleaned dataset via stored procedure", { id: toastId });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save cleaned dataset to database", { id: toastId });
    } finally {
      setIsSavingToDb(false);
    }
  };

  return (
    <div className="space-y-6 relative text-zinc-100">
      {/* Cleaning Progress Modal */}
      <AnimatePresence>
        {isCleaning && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: -10 }}
              className="bg-[#111114] border border-zinc-800 p-8 rounded-xl shadow-2xl max-w-sm w-full flex flex-col items-center text-center"
            >
              <RefreshCw className="h-9 w-9 text-indigo-400 animate-spin mb-4" />
              <h3 className="text-base font-semibold text-zinc-100 mb-1">Executing Data Cleaning Pipeline</h3>
              <p className="text-xs text-zinc-400 mb-5 min-h-[36px] flex items-center justify-center">{cleaningStep}</p>
              <div className="w-full bg-zinc-800 rounded-full h-1.5 mb-2 overflow-hidden">
                <motion.div
                  className="bg-indigo-500 h-1.5 rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${cleaningProgress}%` }}
                  transition={{ ease: "easeInOut", duration: 0.3 }}
                />
              </div>
              <div className="w-full text-right">
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">{Math.round(cleaningProgress)}%</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header Banner & Mode Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 bg-[#111114] border border-zinc-800 rounded-xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <h2 className="text-base font-semibold text-zinc-100">Data Cleaning & Quality Studio</h2>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-zinc-400">{rows.length.toLocaleString()} rows × {columnsList.length} cols</span>
          </div>
          <p className="text-xs text-zinc-400">
            Automated non-parametric imputation, MAD Z-score outlier treatment, and schema standardization.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-1 bg-zinc-900 border border-zinc-800 rounded-lg text-xs">
            <button
              onClick={() => setStudioMode('recommended')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                studioMode === 'recommended'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Recommended (1-Click)
            </button>
            <button
              onClick={() => setStudioMode('advanced')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                studioMode === 'advanced'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Advanced Customizer
            </button>
          </div>

          <Button
            onClick={handleRunCleaning}
            disabled={isCleaning}
            className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs h-9 px-4 rounded-lg shadow-sm whitespace-nowrap shrink-0"
          >
            {isCleaning ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1.5" />}
            Run Cleaning
          </Button>
        </div>
      </div>

      {/* Preset Bar (when in recommended mode) */}
      {studioMode === 'recommended' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            onClick={() => handleApplyPreset('institutional')}
            className="text-left p-4 rounded-xl border border-indigo-500/40 bg-indigo-950/20 hover:bg-indigo-950/30 transition-colors group"
          >
            <div className="flex items-center justify-between mb-1 text-xs">
              <span className="font-semibold text-indigo-300">Institutional Auto-Clean</span>
              <span className="text-[11px] font-mono text-indigo-400">Default</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              KNN median imputation + MAD robust outlier winsorization (99th pct) + snake_case standardization.
            </p>
          </button>

          <button
            onClick={() => handleApplyPreset('conservative')}
            className="text-left p-4 rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 transition-colors group"
          >
            <div className="flex items-center justify-between mb-1 text-xs">
              <span className="font-semibold text-zinc-200">Conservative Hygiene</span>
              <span className="text-[11px] font-mono text-zinc-400">Minimal</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Standard median imputation and IQR fence capping without modifying original column casings.
            </p>
          </button>

          <button
            onClick={() => handleApplyPreset('aggressive_ml')}
            className="text-left p-4 rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 transition-colors group"
          >
            <div className="flex items-center justify-between mb-1 text-xs">
              <span className="font-semibold text-zinc-200">Aggressive ML Preparation</span>
              <span className="text-[11px] font-mono text-zinc-400">Ensemble</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              KNN median imputation + Robust scaling + Label encoding + Low-variance purge + Fuzzy deduplication.
            </p>
          </button>
        </div>
      )}

      {/* KPI Uplift Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 bg-[#111114] border border-zinc-800 rounded-xl space-y-1">
          <span className="text-xs text-zinc-400 font-medium">
            {cleanedResult ? 'Cells Modified & Outliers' : 'Data Health Alerts'}
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-amber-400 tabular-nums">
              {cleanedResult ? cleanedResult.auditLog.cellsModified.toLocaleString() : initialIssues.length}
            </span>
            <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
              {cleanedResult
                ? `· ${cleanedResult.auditLog.initialOutlierCount}→${cleanedResult.auditLog.finalOutlierCount} outliers`
                : 'observed'}
            </span>
          </div>
        </div>

        <div className="p-4 bg-[#111114] border border-zinc-800 rounded-xl space-y-1">
          <span className="text-xs text-zinc-400 font-medium">Row Population</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-zinc-100 tabular-nums">
              {cleanedResult ? cleanedResult.cleanedRows.length.toLocaleString() : rows.length.toLocaleString()}
            </span>
            {cleanedResult && cleanedResult.auditLog.duplicateRowsRemoved > 0 && (
              <span className="text-[11px] text-emerald-400 font-mono tabular-nums">(-{cleanedResult.auditLog.duplicateRowsRemoved} dupes)</span>
            )}
          </div>
        </div>

        <div className="p-4 bg-[#111114] border border-zinc-800 rounded-xl space-y-1">
          <span className="text-xs text-zinc-400 font-medium">Quality Score Pre</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-zinc-200 tabular-nums">
              {cleanedResult ? `${cleanedResult.auditLog.qualityScoreBefore}` : `${baselineQualityScore}`}
              <span className="text-xs font-normal text-zinc-500">/100</span>
            </span>
            <span className="text-[11px] text-zinc-500">profiled</span>
          </div>
        </div>

        <div className="p-4 bg-[#111114] border border-zinc-800 rounded-xl space-y-1">
          <span className="text-xs text-zinc-400 font-medium">Quality Score Post</span>
          <div className="flex items-baseline gap-2">
            <span className={`text-2xl font-bold font-mono tabular-nums ${
              !cleanedResult ? 'text-zinc-400' :
              cleanedResult.auditLog.qualityScoreAfter >= 85 ? 'text-emerald-400' :
              cleanedResult.auditLog.qualityScoreAfter >= 70 ? 'text-sky-400' :
              cleanedResult.auditLog.qualityScoreAfter >= 50 ? 'text-amber-400' : 'text-rose-400'
            }`}>
              {cleanedResult ? `${cleanedResult.auditLog.qualityScoreAfter}` : 'Pending'}
              {cleanedResult && <span className="text-xs font-normal text-zinc-500">/100</span>}
            </span>
            {cleanedResult && (
              <span className={`text-xs font-mono tabular-nums ${
                cleanedResult.auditLog.qualityScoreGain > 0 ? 'text-emerald-400' :
                cleanedResult.auditLog.qualityScoreGain < 0 ? 'text-rose-400' : 'text-zinc-400'
              }`}>
                {cleanedResult.auditLog.qualityScoreGain > 0 ? `+${cleanedResult.auditLog.qualityScoreGain}` : cleanedResult.auditLog.qualityScoreGain} pts
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Advanced Configuration Panel */}
      {studioMode === 'advanced' && (
        <Card className="bg-[#111114] border-zinc-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-zinc-400" /> Advanced Pipeline Calibration
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Customize algorithmic imputation models, robust statistics, and transformations.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="text-[11px] font-medium text-zinc-300 block mb-1">Missing Value Imputation</label>
                <select
                  value={missingStrategy}
                  onChange={e => setMissingStrategy(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                >
                  <option value="knn_median">KNN Median Imputation (k=3 non-parametric)</option>
                  <option value="auto">Auto (Mean numeric, Mode categorical)</option>
                  <option value="mean">Mean Imputation</option>
                  <option value="median">Median Imputation</option>
                  <option value="mode">Mode (Most frequent value)</option>
                  <option value="interpolate">Linear Interpolation</option>
                  <option value="ffill">Forward Fill (ffill)</option>
                  <option value="bfill">Backward Fill (bfill)</option>
                  <option value="drop_rows">Drop Rows with Missing Values</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-medium text-zinc-300 block mb-1">Outlier Detection Method</label>
                <select
                  value={outlierMethod}
                  onChange={e => setOutlierMethod(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                >
                  <option value="mad_zscore">Median Absolute Deviation (MAD Robust Z &gt; 3.5)</option>
                  <option value="iqr">Tukey IQR (1.5x Interquartile Fences)</option>
                  <option value="zscore">Standard Z-Score (|z| &gt; 3.0)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-medium text-zinc-300 block mb-1">Outlier Treatment Protocol</label>
                <select
                  value={outlierTreatment}
                  onChange={e => setOutlierTreatment(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                >
                  <option value="winsorize_99">Winsorize 99th Percentile [p01, p99]</option>
                  <option value="winsorize">Winsorize 95th Percentile [p05, p95]</option>
                  <option value="cap">Cap to IQR Fences</option>
                  <option value="remove">Remove Outlier Rows</option>
                  <option value="flag">Flag as Binary Indicator Column</option>
                  <option value="none">No Treatment (Preserve)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-medium text-zinc-300 block mb-1">Feature Scaling</label>
                <select
                  value={scalingStrategy}
                  onChange={e => setScalingStrategy(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                >
                  <option value="none">None (Raw values)</option>
                  <option value="standard">Standardization (Z-score mean=0, std=1)</option>
                  <option value="minmax">MinMax Normalization ([0, 1])</option>
                  <option value="robust">Robust Scaling (Median & IQR)</option>
                  <option value="log">Log Transformation (log1p)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-medium text-zinc-300 block mb-1">Categorical Encoding</label>
                <select
                  value={encodingStrategy}
                  onChange={e => setEncodingStrategy(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                >
                  <option value="none">None (Preserve Labels)</option>
                  <option value="onehot">One-Hot Binary Columns</option>
                  <option value="label">Label Encoding (0..K-1)</option>
                  <option value="ordinal">Ordinal Integer Mapping</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2 pt-3 border-t border-zinc-800 text-xs">
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={removeDuplicates} onChange={e => setRemoveDuplicates(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Exact Dupes</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={fuzzyDeduplicate} onChange={e => setFuzzyDeduplicate(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Fuzzy Dupes</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={cleanColNames} onChange={e => setCleanColNames(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>snake_case</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={trimWhitespace} onChange={e => setTrimWhitespace(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Trim Spaces</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={standardizeDates} onChange={e => setStandardizeDates(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Standardize Dates</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={parseCurrencies} onChange={e => setParseCurrencies(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Currencies</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={removeConstantCols} onChange={e => setRemoveConstantCols(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Drop Constant</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={removeLowVarianceCols} onChange={e => setRemoveLowVarianceCols(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700 accent-indigo-500" />
                <span>Low Variance</span>
              </label>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs navigation for Output & Column Matrix */}
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
              activeTab === 'overview'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Audit Overview ({cleanedResult ? cleanedResult.auditLog.transformationsApplied.length : initialIssues.length})
          </button>
          <button
            onClick={() => setActiveTab('column_matrix')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
              activeTab === 'column_matrix'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Column Overrides Matrix ({columnsList.length})
          </button>
          {cleanedResult && (
            <>
              <button
                onClick={() => setActiveTab('statistical_deltas')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  activeTab === 'statistical_deltas'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Distribution Deltas
              </button>
              <button
                onClick={() => setActiveTab('diff_preview')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'diff_preview'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Before → After Diff ({cleanedResult.auditLog.cellsModified.toLocaleString()} cells)
              </button>
            </>
          )}
        </div>

        {cleanedResult && (
          <div className="flex items-center gap-2">
            <Button
              onClick={handleDownloadExcelPack}
              size="sm"
              variant="outline"
              className="border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 text-xs h-8"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-emerald-400" />
              Excel Pack (.xlsx)
            </Button>
            <Button
              onClick={handleDownloadCleanedCSV}
              size="sm"
              variant="outline"
              className="border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 text-xs h-8"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              CSV
            </Button>
            {datasetId && (
              <Button
                onClick={handleSaveToDatabase}
                disabled={isSavingToDb}
                size="sm"
                className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs h-8"
              >
                {isSavingToDb ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                Persist to Database
              </Button>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: Audit Overview & Detected Issues */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {cleanedResult ? (
            <Card className="bg-[#111114] border-zinc-800">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Executed Transformation Pipeline
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Applied {cleanedResult.auditLog.transformationsApplied.length} deterministic data preparation steps.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {cleanedResult.auditLog.transformationsApplied.map((trans, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-zinc-900/60 border border-zinc-800 text-xs">
                      <span className="font-mono text-zinc-500 text-[11px] mt-0.5">#{idx + 1}</span>
                      <span className="text-zinc-200">{trans}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-4 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-zinc-400">
                    Next step: Run an autonomous statistical audit or generate an executive briefing from this cleaned dataset.
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      onClick={() => {
                        const params = new URLSearchParams();
                        if (datasetId) params.set('datasetId', datasetId);
                        params.set('cleaned', '1');
                        navigate(`/workspace/ai-analyst?${params.toString()}`);
                      }}
                      variant="outline"
                      size="sm"
                      className="border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 text-xs h-8 whitespace-nowrap shrink-0"
                    >
                      <Zap className="h-3.5 w-3.5 mr-1.5 text-amber-400" />
                      Analyze in AI Analyst
                    </Button>
                    <Button
                      onClick={() => {
                        const params = new URLSearchParams();
                        if (datasetId) params.set('datasetId', datasetId);
                        params.set('cleaned', '1');
                        navigate(`/workspace/reports?${params.toString()}`);
                      }}
                      size="sm"
                      className="bg-zinc-100 hover:bg-zinc-200 text-zinc-950 font-medium text-xs h-8 whitespace-nowrap shrink-0"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                      Synthesize C-Suite Briefing
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-[#111114] border-zinc-800">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-400" /> Algorithmic Quality Scan Results ({initialIssues.length})
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Pre-cleaning findings observed directly across row records.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {initialIssues.length === 0 ? (
                  <div className="p-6 text-center text-xs text-zinc-400 border border-dashed border-zinc-800 rounded-lg">
                    Zero data hygiene anomalies detected! Dataset exhibits exceptional schema compliance.
                  </div>
                ) : (
                  initialIssues.map((issue, idx) => (
                    <div key={idx} className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-zinc-100 uppercase text-[11px]">{issue.type.replace(/_/g, ' ')}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase ${
                            issue.severity === 'high' || issue.severity === 'critical' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                            issue.severity === 'medium' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                            'bg-sky-500/10 text-sky-400 border border-sky-500/20'
                          }`}>
                            {issue.severity}
                          </span>
                          {issue.column && (
                            <span className="text-zinc-500 text-[11px]">Column: <code className="text-zinc-300 font-mono">{issue.column}</code></span>
                          )}
                        </div>
                        <p className="text-zinc-400 text-[11px]">{issue.description}</p>
                        <p className="text-emerald-400/90 font-mono text-[10px]">Action: {issue.suggestedAction}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="text-[10px] text-zinc-500 block">Affected Rows</span>
                        <span className="font-mono text-zinc-200 tabular-nums">{issue.count.toLocaleString()} ({issue.percentage}%)</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: Column Overrides Matrix */}
      {activeTab === 'column_matrix' && (
        <Card className="bg-[#111114] border-zinc-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Sliders className="h-4 w-4 text-zinc-400" /> Per-Column Cleaning Configuration Matrix
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Override imputation strategy, outlier treatment, or drop specific columns before pipeline execution.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-900 border-y border-zinc-800 text-zinc-400 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Column</th>
                    <th className="px-4 py-2.5 font-medium">Detected Type</th>
                    <th className="px-4 py-2.5 font-medium">Coerce Schema</th>
                    <th className="px-4 py-2.5 font-medium">Missingness</th>
                    <th className="px-4 py-2.5 font-medium">Outliers</th>
                    <th className="px-4 py-2.5 font-medium">Missing Strategy Override</th>
                    <th className="px-4 py-2.5 font-medium">Outlier Treatment Override</th>
                    <th className="px-4 py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {columnsList.map((col) => {
                    const health = columnHealthMap[col] || { nullCount: 0, nullPct: 0, isNumeric: false, detectedType: 'categorical', outlierCount: 0 };
                    const override = columnOverrides[col] || {};
                    const isDropped = override.drop;

                    return (
                      <tr key={col} className={`hover:bg-zinc-900/40 ${isDropped ? 'opacity-40 bg-rose-950/10' : ''}`}>
                        <td className="px-4 py-2.5 font-mono text-zinc-200 font-medium">
                          {col}
                          {isDropped && <span className="ml-2 text-[10px] text-rose-400 font-sans">(marked for drop)</span>}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-400 font-mono text-[11px]">
                          {health.detectedType}
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            disabled={isDropped}
                            value={override.targetType || 'auto'}
                            onChange={e =>
                              handleSetColumnOverride(col, {
                                targetType: e.target.value === 'auto' ? undefined : (e.target.value as any)
                              })
                            }
                            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-[11px] text-zinc-200 outline-none focus:border-zinc-500"
                          >
                            <option value="auto">Auto-detect</option>
                            <option value="numeric">Numeric</option>
                            <option value="string">Text / String</option>
                            <option value="date">ISO Date</option>
                            <option value="boolean">Boolean (Yes/No)</option>
                          </select>
                        </td>
                        <td className="px-4 py-2.5">
                          {health.nullCount > 0 ? (
                            <span className="text-amber-400 font-mono tabular-nums">
                              {health.nullCount} ({health.nullPct}%)
                            </span>
                          ) : (
                            <span className="text-zinc-500 font-mono tabular-nums">0 (0%)</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {health.outlierCount > 0 ? (
                            <span className="text-rose-400 font-mono tabular-nums">{health.outlierCount}</span>
                          ) : (
                            <span className="text-zinc-500 font-mono tabular-nums">0</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            disabled={isDropped}
                            value={override.missingStrategy || 'auto'}
                            onChange={e => handleSetColumnOverride(col, { missingStrategy: e.target.value as any })}
                            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-[11px] text-zinc-200 outline-none focus:border-zinc-500"
                          >
                            <option value="auto">Default (Global Strategy)</option>
                            <option value="knn_median">KNN Median (k=3)</option>
                            <option value="mean">Mean</option>
                            <option value="median">Median</option>
                            <option value="mode">Mode</option>
                            <option value="ffill">Forward Fill</option>
                            <option value="interpolate">Interpolate</option>
                            <option value="drop_rows">Drop Missing Rows</option>
                            <option value="constant">Custom Constant</option>
                          </select>
                          {override.missingStrategy === 'constant' && (
                            <input
                              type="text"
                              placeholder="Value..."
                              value={override.constantFillValue ?? ""}
                              onChange={e => handleSetColumnOverride(col, { constantFillValue: e.target.value })}
                              className="mt-1 w-24 bg-zinc-900 border border-zinc-700 rounded px-2 py-0.5 text-[11px] text-zinc-200"
                            />
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {health.isNumeric || override.targetType === 'numeric' ? (
                            <select
                              disabled={isDropped}
                              value={override.outlierTreatment || 'cap'}
                              onChange={e => handleSetColumnOverride(col, { outlierTreatment: e.target.value as any })}
                              className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-[11px] text-zinc-200 outline-none focus:border-zinc-500"
                            >
                              <option value="winsorize_99">Winsorize 99th pct</option>
                              <option value="winsorize">Winsorize 95th pct</option>
                              <option value="cap">Cap to IQR bounds</option>
                              <option value="remove">Remove Outliers</option>
                              <option value="flag">Flag Indicator Col</option>
                              <option value="none">No Treatment</option>
                            </select>
                          ) : (
                            <span className="text-zinc-600 text-[10px]">N/A</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            onClick={() => handleSetColumnOverride(col, { drop: !isDropped })}
                            className={`px-2 py-1 rounded text-[10px] font-medium transition-colors whitespace-nowrap ${
                              isDropped
                                ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                                : 'text-rose-400 hover:bg-rose-500/10'
                            }`}
                          >
                            {isDropped ? 'Restore' : 'Drop Column'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: Statistical Distribution Deltas */}
      {activeTab === 'statistical_deltas' && cleanedResult && (
        <Card className="bg-[#111114] border-zinc-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" /> Statistical Distribution Deltas (Pre vs Post)
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Audit log of parametric shifts, variance compression, and resolved null values per feature.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-900 border-y border-zinc-800 text-zinc-400 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Feature</th>
                    <th className="px-4 py-2.5 font-medium">Type</th>
                    <th className="px-4 py-2.5 font-medium">Mean (Pre → Post)</th>
                    <th className="px-4 py-2.5 font-medium">Std Dev (Pre → Post)</th>
                    <th className="px-4 py-2.5 font-medium">Variance Delta</th>
                    <th className="px-4 py-2.5 font-medium">Nulls Resolved</th>
                    <th className="px-4 py-2.5 font-medium text-right">Outliers Treated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 font-mono text-[11px]">
                  {cleanedResult.auditLog.statisticalDeltas.map((delta, i) => (
                    <tr key={i} className="hover:bg-zinc-900/40">
                      <td className="px-4 py-2 font-medium text-zinc-200">{delta.column}</td>
                      <td className="px-4 py-2 text-zinc-400 font-sans text-[10px]">{delta.dataType}</td>
                      <td className="px-4 py-2 text-zinc-300">
                        {delta.meanBefore !== undefined ? (
                          <span>{delta.meanBefore} → <strong className="text-zinc-100">{delta.meanAfter}</strong></span>
                        ) : (
                          <span className="text-zinc-600 font-sans">N/A</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-zinc-300">
                        {delta.stdBefore !== undefined ? (
                          <span>{delta.stdBefore} → <strong className="text-zinc-100">{delta.stdAfter}</strong></span>
                        ) : (
                          <span className="text-zinc-600 font-sans">N/A</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {delta.varianceDeltaPct !== undefined ? (
                          <span className={delta.varianceDeltaPct < 0 ? 'text-emerald-400' : 'text-zinc-300'}>
                            {delta.varianceDeltaPct > 0 ? '+' : ''}{delta.varianceDeltaPct}%
                          </span>
                        ) : (
                          <span className="text-zinc-600 font-sans">0%</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {delta.nullsBefore > delta.nullsAfter ? (
                          <span className="text-emerald-400 font-medium">
                            {delta.nullsBefore - delta.nullsAfter} resolved ({delta.nullsBefore} → {delta.nullsAfter})
                          </span>
                        ) : (
                          <span className="text-zinc-500">0 nulls</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {delta.outliersTreated > 0 ? (
                          <span className="text-indigo-400 font-medium">{delta.outliersTreated} treated</span>
                        ) : (
                          <span className="text-zinc-500">0</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 4: Before -> After Cell Diff Viewer */}
      {activeTab === 'diff_preview' && cleanedResult && (() => {
        const colNameMap = cleanedResult.auditLog.colNameMap || {};
        const reverseColMap: Record<string, string> = {};
        Object.entries(colNameMap).forEach(([orig, mapped]) => {
          reverseColMap[mapped] = orig;
        });

        const diffRows = cleanedResult.cleanedRows
          .map((cleanedRow, idx) => {
            const origRow = rows[idx] || {};
            const changedCols = cleanedResult.columns.filter((col) => {
              const origKey = reverseColMap[col] || col;
              if (!(origKey in origRow)) return false;
              return String(origRow[origKey] ?? "") !== String(cleanedRow[col] ?? "");
            });
            return { idx, cleanedRow, origRow, changedCols };
          })
          .filter(item => (!showChangedOnly ? true : item.changedCols.length > 0))
          .slice(0, 25);

        return (
          <Card className="bg-[#111114] border-zinc-800">
            <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <Table className="h-4 w-4 text-zinc-400" /> Before → After Cell Diff Viewer
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Showing {diffRows.length} rows of {cleanedResult.cleanedRows.length.toLocaleString()} records · {cleanedResult.auditLog.cellsModified.toLocaleString()} cell values modified.
                </CardDescription>
              </div>
              <button
                onClick={() => setShowChangedOnly(!showChangedOnly)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  showChangedOnly
                    ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                {showChangedOnly ? 'Showing Changed Rows Only' : 'Filter Changed Rows'}
              </button>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-900 border-y border-zinc-800 text-zinc-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="px-3 py-2 font-mono text-zinc-500 w-12 text-center">#</th>
                      {cleanedResult.columns.map((c, i) => (
                        <th key={i} className="px-3 py-2 font-mono whitespace-nowrap">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50">
                    {diffRows.length === 0 ? (
                      <tr>
                        <td colSpan={cleanedResult.columns.length + 1} className="px-4 py-8 text-center text-xs text-zinc-400">
                          No modified cells found in overlapping row indices. Toggle filter off to inspect all cleaned rows.
                        </td>
                      </tr>
                    ) : (
                      diffRows.map(({ idx, cleanedRow, origRow, changedCols }) => (
                        <tr key={idx} className="hover:bg-zinc-900/40 font-mono text-[11px] tabular-nums">
                          <td className="px-3 py-2 text-zinc-500 text-center">{idx + 1}</td>
                          {cleanedResult.columns.map((c, j) => {
                            const origKey = reverseColMap[c] || c;
                            const isChanged = changedCols.includes(c);
                            const oldVal = origRow[origKey];
                            const newVal = cleanedRow[c];
                            return (
                              <td
                                key={j}
                                className={`px-3 py-2 max-w-[220px] truncate ${
                                  isChanged ? 'bg-indigo-500/10 text-zinc-100' : 'text-zinc-200'
                                }`}
                                title={isChanged ? `${String(oldVal ?? 'null')} → ${String(newVal ?? 'null')}` : String(newVal ?? 'null')}
                              >
                                {isChanged ? (
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <span className="line-through text-zinc-500">{oldVal === null || oldVal === undefined || oldVal === '' ? 'null' : String(oldVal)}</span>
                                    <span className="text-indigo-400">→</span>
                                    <span className="text-emerald-400 font-semibold">{newVal === null || newVal === undefined ? 'null' : String(newVal)}</span>
                                  </span>
                                ) : newVal === null || newVal === undefined ? (
                                  <span className="text-rose-400 italic font-sans text-[10px]">null</span>
                                ) : (
                                  String(newVal)
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        );
      })()}
    </div>
  );
}
