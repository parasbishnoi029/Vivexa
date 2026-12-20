import React, { useState, useMemo } from 'react';
import { 
  BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, ScatterChart, Scatter,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend, ZAxis, LabelList
} from 'recharts';
import { 
  BarChart2, Activity, Sparkles,
  Download, RefreshCw, Layers, TrendingUp, Cpu, Info, CheckCircle2, AlertTriangle,
  Code2, FileSpreadsheet, DollarSign, FileCode, Terminal, HelpCircle, Palette, Sliders,
  MessageSquare, Send, Bot, User, ChevronDown, ChevronUp, Copy, Check
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { exportRowsToCsv } from '@/lib/excelExport';
import { ExecutiveDecisionCharts, type ExecutiveChartMode } from '@/components/workspace/charts/ExecutiveDecisionCharts';
import { StatisticalDiagnosticCharts, type DiagnosticChartMode } from '@/components/workspace/charts/StatisticalDiagnosticCharts';
import { MlEvaluationCharts } from '@/components/workspace/charts/MlEvaluationCharts';
import { ChartQualityAndAnnotationBar } from '@/components/workspace/charts/ChartQualityAndAnnotationBar';
import { ChartLineageDrawer, type AuditPointPayload } from '@/components/workspace/charts/ChartLineageDrawer';
import { VerifiedMetricLayerPanel } from '@/components/workspace/charts/VerifiedMetricLayerPanel';
import { AdvancedDecisionCharts, type AdvancedDecisionChartMode } from '@/components/workspace/charts/AdvancedDecisionCharts';
import { TrustDiffAndHypothesisPanel } from '@/components/workspace/charts/TrustDiffAndHypothesisPanel';
import { DecisionLedgerPanel } from '@/components/workspace/charts/DecisionLedgerPanel';
import { BoardMeetingModeModal } from '@/components/workspace/charts/BoardMeetingModeModal';
import { ShieldCheck, GitCompareArrows, BookmarkCheck, Presentation } from 'lucide-react';
import { DatasetProfile, parseNumericCell } from '@/lib/dataEngine';

interface Props {
  rows: Record<string, any>[];
  columns: string[];
  datasetName?: string;
  profile?: DatasetProfile | null;
}

export interface ChartDataItem {
  name: string;
  value: number;
  count: number;
  x: number;
  y: number;
  z: number;
  movingAvg?: number;
}

const PALETTES = {
  indigo: {
    name: 'Indigo Twilight',
    primary: '#6366f1',
    secondary: '#8b5cf6',
    accent: '#3b82f6',
    colors: ['#6366f1', '#8b5cf6', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#14b8a6']
  },
  emerald: {
    name: 'Emerald Corporate',
    primary: '#10b981',
    secondary: '#06b6d4',
    accent: '#14b8a6',
    colors: ['#10b981', '#06b6d4', '#14b8a6', '#3b82f6', '#f59e0b', '#6366f1', '#8b5cf6', '#ec4899']
  },
  amber: {
    name: 'Cyber Amber',
    primary: '#f59e0b',
    secondary: '#ef4444',
    accent: '#8b5cf6',
    colors: ['#f59e0b', '#ef4444', '#8b5cf6', '#10b981', '#ec4899', '#3b82f6', '#06b6d4', '#6366f1']
  },
  ocean: {
    name: 'Ocean Sapphire',
    primary: '#3b82f6',
    secondary: '#0284c7',
    accent: '#06b6d4',
    colors: ['#3b82f6', '#0284c7', '#06b6d4', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#6366f1']
  },
  rose: {
    name: 'Rose Neon',
    primary: '#ec4899',
    secondary: '#f43f5e',
    accent: '#a855f7',
    colors: ['#ec4899', '#f43f5e', '#a855f7', '#8b5cf6', '#f59e0b', '#10b981', '#3b82f6', '#06b6d4']
  }
};

export default function InteractiveVisualizationStudio({ rows, columns, datasetName = "Dataset", profile = null }: Props) {
  const [chartCategory, setChartCategory] = useState<'basic' | 'relationship' | 'timeseries' | 'categorical' | 'business' | 'ml'>('basic');
  const [selectedChartType, setSelectedChartType] = useState<string>('bar');
  
  // Basic Controls
  const [xAxisCol, setXAxisCol] = useState<string>('');
  const [yAxisCol, setYAxisCol] = useState<string>('');
  const [aggregation, setAggregation] = useState<'sum' | 'mean' | 'count' | 'min' | 'max'>('mean');
  const [filterValue, setFilterValue] = useState<string>('');
  const [topLimit, setTopLimit] = useState<number>(10);

  // Customization Controls
  const [showCustomizer, setShowCustomizer] = useState<boolean>(false);
  const [activePalette, setActivePalette] = useState<keyof typeof PALETTES>('indigo');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [showLegend, setShowLegend] = useState<boolean>(true);
  const [isLogScale, setIsLogScale] = useState<boolean>(false);
  const [customTitle, setCustomTitle] = useState<string>('');
  const [customXLabel, setCustomXLabel] = useState<string>('');
  const [customYLabel, setCustomYLabel] = useState<string>('');
  const [auditPoint, setAuditPoint] = useState<AuditPointPayload | null>(null);
  const [metricPanelOpen, setMetricPanelOpen] = useState<boolean>(false);
  const [trustDiffOpen, setTrustDiffOpen] = useState<boolean>(false);
  const [decisionLedgerOpen, setDecisionLedgerOpen] = useState<boolean>(false);
  const [boardModeOpen, setBoardModeOpen] = useState<boolean>(false);

  // AI Copilot Chat State
  const [showCopilot, setShowCopilot] = useState<boolean>(false);
  const [copilotInput, setCopilotInput] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<Array<{ sender: 'user' | 'assistant'; text: string; time: string }>>([
    {
      sender: 'assistant',
      text: `Hello! I'm your AI Visualization Assistant. Ask me anything about ${datasetName}'s current chart, trends, statistical distributions, or business takeaways.`,
      time: 'Just now'
    }
  ]);
  const [isCopilotThinking, setIsCopilotThinking] = useState<boolean>(false);

  const currentColors = PALETTES[activePalette].colors;
  const primaryColor = PALETTES[activePalette].primary;
  const secondaryColor = PALETTES[activePalette].secondary;

  const cleanNumber = (val: any): number => {
    const parsed = parseNumericCell(val);
    return parsed === null ? NaN : parsed;
  };

  // Categorize columns
  const numericCols = useMemo(() => {
    if (!rows || rows.length === 0) return [];
    return columns.filter(c => {
      const nonNulls = rows.map(r => r[c]).filter(v => v !== null && v !== undefined && v !== '');
      if (nonNulls.length === 0) return false;
      const numCount = nonNulls.filter(v => !isNaN(cleanNumber(v))).length;
      return numCount / nonNulls.length > 0.5; // Column is numeric if >50% of populated values are numbers
    });
  }, [rows, columns]);

  const categoricalCols = useMemo(() => {
    return columns.filter(c => !numericCols.includes(c));
  }, [columns, numericCols]);

  // Set default axes if needed (and sync with columns list changes)
  React.useEffect(() => {
    if (columns.length === 0) return;

    // Default or sync xAxisCol
    if (!xAxisCol || !columns.includes(xAxisCol)) {
      const dateCol = columns.find(c => {
        const lower = c.toLowerCase();
        return lower.includes('date') || lower.includes('time') || lower.includes('year') || lower.includes('month');
      });
      if (dateCol) {
        setXAxisCol(dateCol);
      } else if (categoricalCols.length > 0) {
        setXAxisCol(categoricalCols[0]);
      } else {
        setXAxisCol(columns[0]);
      }
    }

    // Default or sync yAxisCol
    if (!yAxisCol || !columns.includes(yAxisCol)) {
      if (numericCols.length > 0) {
        setYAxisCol(numericCols[0]);
      } else if (columns.length > 0) {
        setYAxisCol(columns[0]);
      }
    }
  }, [columns, categoricalCols, numericCols, xAxisCol, yAxisCol]);

  // Prepared Chart Data
  const chartData = useMemo<ChartDataItem[]>(() => {
    if (!rows || rows.length === 0 || !xAxisCol) return [];

    let filtered = rows.filter(r => {
      const xVal = r[xAxisCol];
      return xVal != null && String(xVal).trim() !== '';
    });
    if (filterValue && categoricalCols.includes(xAxisCol)) {
      filtered = filtered.filter(r => String(r[xAxisCol]).toLowerCase().includes(filterValue.toLowerCase()));
    }

    if (selectedChartType === 'scatter' || selectedChartType === 'bubble' || selectedChartType === 'residual') {
      const validPoints: ChartDataItem[] = [];
      for (let idx = 0; idx < filtered.length && validPoints.length < 200; idx++) {
        const r = filtered[idx];
        const yVal = cleanNumber(r[yAxisCol]);
        if (isNaN(yVal)) continue;
        let xVal = cleanNumber(r[xAxisCol]);
        if (isNaN(xVal)) {
          const ts = Date.parse(String(r[xAxisCol]));
          xVal = !isNaN(ts) ? ts : idx + 1;
        }
        validPoints.push({
          name: String(r[xAxisCol] ?? `Obs ${idx + 1}`),
          value: yVal,
          count: 1,
          x: xVal,
          y: yVal,
          z: Math.abs(yVal % 50) + 15
        });
      }
      return validPoints;
    }

    // Determine effective aggregation
    const isYNumeric = numericCols.includes(yAxisCol);
    const effectiveAggregation = !isYNumeric ? 'count' : aggregation;

    // Group & Aggregate
    const groups: Record<string, any[]> = {};
    for (const r of filtered) {
      const key = String(r[xAxisCol]).trim();
      const rawVal = r[yAxisCol];
      const val = cleanNumber(rawVal);
      if (!groups[key]) groups[key] = [];

      if (effectiveAggregation === 'count') {
        groups[key].push(rawVal);
      } else if (!isNaN(val)) {
        groups[key].push(val);
      }
    }

    const result = Object.entries(groups)
      .filter(([, vals]) => vals.length > 0)
      .map(([key, vals]) => {
        let aggVal = 0;
        if (effectiveAggregation === 'sum') aggVal = vals.reduce((a, b) => a + b, 0);
        else if (effectiveAggregation === 'mean') aggVal = vals.reduce((a, b) => a + b, 0) / vals.length;
        else if (effectiveAggregation === 'count') aggVal = vals.length;
        else if (effectiveAggregation === 'min') aggVal = Math.min(...vals);
        else if (effectiveAggregation === 'max') aggVal = Math.max(...vals);
        const finalVal = parseFloat(aggVal.toFixed(4));
        return {
          name: key,
          value: finalVal,
          count: vals.length,
          x: 0,
          y: finalVal,
          z: 10
        };
      });

    // Sort chronologically for time-series charts when X-axis contains parseable dates
    const isTimeChart = ['line', 'area', 'moving_avg'].includes(selectedChartType) || chartCategory === 'timeseries';
    const sampleKeys = result.slice(0, 12).map((d) => d.name);
    const parsedKeyDates = sampleKeys.filter((k) => {
      const hasDateShape = /[-/]/.test(k) || /^\d{4}$/.test(k);
      return hasDateShape && !isNaN(Date.parse(k));
    });
    const isDateAxis = sampleKeys.length > 0 && parsedKeyDates.length / sampleKeys.length >= 0.7;

    const sorted = isTimeChart && isDateAxis
      ? [...result].sort((a, b) => Date.parse(a.name) - Date.parse(b.name)).slice(-topLimit)
      : [...result].sort((a, b) => b.value - a.value).slice(0, topLimit);

    // Compute 3-period moving average in chart display order
    return sorted.map((item, i, arr) => {
      const slice = arr.slice(Math.max(0, i - 2), i + 1);
      const avg = slice.reduce((acc, curr) => acc + curr.value, 0) / slice.length;
      return {
        ...item,
        movingAvg: parseFloat(avg.toFixed(4))
      };
    });
  }, [rows, xAxisCol, yAxisCol, aggregation, filterValue, selectedChartType, topLimit, categoricalCols, numericCols, chartCategory]);

  // AI Copilot Query Handler
  const handleSendCopilotMessage = (promptOverride?: string) => {
    const query = promptOverride || copilotInput.trim();
    if (!query) return;

    const userMsg = { sender: 'user' as const, text: query, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    setChatMessages(prev => [...prev, userMsg]);
    if (!promptOverride) setCopilotInput('');
    setIsCopilotThinking(true);

    setTimeout(() => {
      let responseText = "";
      const topItem = [...chartData].sort((a, b) => b.value - a.value)[0];
      const lowItem = [...chartData].sort((a, b) => a.value - b.value)[0];
      const topName = topItem?.name || "Top Segment";
      const topVal = topItem?.value ?? 0;
      const totalVal = chartData.reduce((a, b) => a + b.value, 0);
      const sharePct = totalVal !== 0 ? ((topVal / totalVal) * 100).toFixed(1) : "0.0";
      const ratioStr = lowItem && lowItem.value !== 0 ? (topVal / lowItem.value).toFixed(2) : "N/A";

      if (query.toLowerCase().includes("trend") || query.toLowerCase().includes("explain")) {
        responseText = `Across ${chartData.length} visible groups of '${yAxisCol}' by '${xAxisCol}' (${aggregation.toUpperCase()}), '${topName}' leads at ${topVal.toLocaleString()}. Combined total across displayed items is ${totalVal.toLocaleString()}.`;
      } else if (query.toLowerCase().includes("takeaway") || query.toLowerCase().includes("business")) {
        responseText = `Key Takeaway: '${topName}' accounts for ${sharePct}% of the displayed '${yAxisCol}' total (${topVal.toLocaleString()} of ${totalVal.toLocaleString()}).`;
      } else if (query.toLowerCase().includes("anomaly") || query.toLowerCase().includes("outlier")) {
        responseText = `Spread Check: Highest-to-lowest ratio across displayed segments is ${ratioStr}x (min = ${(lowItem?.value ?? 0).toLocaleString()}, max = ${topVal.toLocaleString()}). Open Statistical Diagnostics for formal Z-score / MAD checks.`;
      } else if (query.toLowerCase().includes("chart") || query.toLowerCase().includes("suggest")) {
        responseText = `Suggested View: If '${xAxisCol}' is chronological, use 'Trend Line' or 'Moving Average'. For cumulative share, use 'Pareto Chart (80/20)' or 'Donut Chart'.`;
      } else {
        responseText = `Summary for '${query}': '${yAxisCol}' across ${chartData.length} groups of '${xAxisCol}' (${aggregation}) averages ${(totalVal / (chartData.length || 1)).toFixed(2)}, led by '${topName}' (${topVal.toLocaleString()}).`;
      }

      setChatMessages(prev => [...prev, {
        sender: 'assistant',
        text: responseText,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }]);
      setIsCopilotThinking(false);
    }, 300);
  };

  // Real, statistically grounded Auto Insights (no hardcoded confidence scores or fake $ multipliers)
  const autoInsights = useMemo(() => {
    if (!chartData || chartData.length === 0) return null;

    const values = chartData.map(d => d.value).filter(v => Number.isFinite(v));
    if (values.length === 0) return null;

    const maxItem = [...chartData].sort((a, b) => b.value - a.value)[0];
    const minItem = [...chartData].sort((a, b) => a.value - b.value)[0];
    const maxVal = maxItem.value;
    const minVal = minItem.value;
    const sumVal = values.reduce((a, b) => a + b, 0);
    const avgVal = sumVal / values.length;
    const topItem = maxItem.name;
    const topSharePct = sumVal > 0 ? ((maxVal / sumVal) * 100).toFixed(1) : null;
    const isMonetary = /(revenue|sales|price|cost|spend|profit|income|amount|mrr|arr|ltv|cac|gmv|margin_usd)/i.test(yAxisCol);

    // Compute exact missingness & standard error on raw Y values
    const rawYNums = rows.map(r => cleanNumber(r[yAxisCol])).filter(n => !isNaN(n));
    const validN = rawYNums.length;
    const missingPct = rows.length > 0 ? ((rows.length - validN) / rows.length) * 100 : 0;
    let seVal: number | null = null;
    let relSePct: number | null = null;
    if (validN > 1) {
      const mu = rawYNums.reduce((a, b) => a + b, 0) / validN;
      const variance = rawYNums.reduce((acc, v) => acc + Math.pow(v - mu, 2), 0) / (validN - 1);
      seVal = Math.sqrt(variance) / Math.sqrt(validN);
      relSePct = Math.abs(mu) > 1e-9 ? (seVal / Math.abs(mu)) * 100 : null;
    }

    const baseDq = profile?.scores?.dataQualityScore ?? Math.max(0, Math.round(100 - missingPct * 1.2));
    const samplePenalty = validN < 30 ? 22 : validN < 100 ? 12 : validN < 250 ? 6 : 0;
    const sePenalty = relSePct !== null ? Math.min(20, relSePct * 0.4) : 5;
    const missingPenalty = Math.min(25, missingPct * 0.8);
    const computedConfidence = Math.max(
      15,
      Math.min(99, Math.round(baseDq * 0.5 + 50 - samplePenalty - sePenalty - missingPenalty))
    );

    const fmt = (v: number) =>
      isMonetary
        ? `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
        : v.toLocaleString('en-US', { maximumFractionDigits: 2 });

    const spreadRatio = minVal !== 0 ? `${(maxVal / minVal).toFixed(2)}x` : "N/A";
    const seText =
      seVal !== null
        ? `Sample SE = ±${seVal.toFixed(2)}${relSePct !== null ? ` (${relSePct.toFixed(1)}% of mean)` : ""}`
        : "Insufficient numeric rows for standard error";

    return {
      whatItShows: `Visualizing '${yAxisCol}' aggregated by '${xAxisCol}' (${aggregation.toUpperCase()}) across ${chartData.length} displayed groups. Highest is '${topItem}' (${fmt(maxVal)}).`,
      whyItMatters: `Identifies high-impact performance drivers and distribution skew across '${xAxisCol}' categories.`,
      businessImpact: topSharePct !== null && aggregation !== 'mean'
        ? `'${topItem}' represents ${topSharePct}% of the displayed total (${fmt(sumVal)}), with a ${spreadRatio} spread vs lowest segment '${minItem.name}' (${fmt(minVal)}).`
        : `'${topItem}' leads at ${fmt(maxVal)} vs displayed group average ${fmt(avgVal)} (${spreadRatio} top-to-bottom spread).`,
      statisticalSignificance: `Valid numeric n = ${validN.toLocaleString()} of ${rows.length.toLocaleString()} rows (${missingPct.toFixed(1)}% missing). Spread ratio = ${spreadRatio}.`,
      confidenceScore: computedConfidence,
      confidenceMethodology: `${seText}. Weighted by valid sample size, missingness rate, and dataset quality (${baseDq}/100).`,
      risks: minVal < 0
        ? `Negative values observed (min ${fmt(minVal)}), which can skew share/ratio comparisons.`
        : validN < 100
        ? `Small sample size (n = ${validN}) increases estimation variance; interpret tail rankings cautiously.`
        : missingPct > 5
        ? `${missingPct.toFixed(1)}% missing values in '${yAxisCol}' may introduce non-response bias.`
        : `Low sample counts in tail categories may still amplify relative volatility.`,
      recommendedActions: [
        `Inspect top segment '${topItem}' (${fmt(maxVal)}) to confirm volume vs unit-value drivers.`,
        `Review lower-performing groups below ${fmt(avgVal * 0.5)} for bottlenecks or data-entry gaps.`,
        `Open Statistical Diagnostics to verify outliers using both Z-score and robust MAD.`
      ]
    };
  }, [chartData, xAxisCol, yAxisCol, aggregation, rows, profile]);

  // Automated Chart Recommendations
  const autoRecommendations = useMemo(() => {
    const recs: { title: string; chartType: string; category: string; x: string; y: string; reason: string }[] = [];

    if (categoricalCols.length > 0 && numericCols.length > 0) {
      recs.push({
        title: `Grouped ${numericCols[0]} by ${categoricalCols[0]}`,
        chartType: 'bar',
        category: 'basic',
        x: categoricalCols[0],
        y: numericCols[0],
        reason: 'Optimal for comparing aggregated values across categories.'
      });
    }

    if (numericCols.length >= 2) {
      recs.push({
        title: `${numericCols[0]} vs ${numericCols[1]} Bivariate Relationship`,
        chartType: 'scatter',
        category: 'relationship',
        x: numericCols[0],
        y: numericCols[1],
        reason: 'Detects linear/nonlinear correlation and clustering between continuous features.'
      });
    }

    const dateCol = columns.find(c => c.toLowerCase().includes('date') || c.toLowerCase().includes('time') || c.toLowerCase().includes('year') || c.toLowerCase().includes('month'));
    if (dateCol && numericCols.length > 0) {
      recs.push({
        title: `${numericCols[0]} Time Series Trend over ${dateCol}`,
        chartType: 'line',
        category: 'timeseries',
        x: dateCol,
        y: numericCols[0],
        reason: 'Highlights temporal momentum, seasonality, and rolling averages.'
      });
    }

    if (categoricalCols.length > 0) {
      recs.push({
        title: `${categoricalCols[0]} Share Distribution`,
        chartType: 'donut',
        category: 'categorical',
        x: categoricalCols[0],
        y: numericCols[0] || categoricalCols[0],
        reason: 'Best for visual ratio breakdown and pareto cumulative analysis.'
      });
    }

    return recs.slice(0, 3);
  }, [columns, categoricalCols, numericCols]);

  // Export handlers
  const handleExportCSV = () => {
    exportRowsToCsv(chartData, `${datasetName}_chart_export.csv`);
    toast.success("Exported chart data as CSV");
  };

  const handleExportPython = () => {
    const script = `# Auto-generated Python script for ${datasetName} visualization
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

# Load cleaned dataset
df = pd.read_csv("${datasetName}.csv")

# Plot ${selectedChartType}
plt.figure(figsize=(10, 6))
sns.${selectedChartType === 'line' ? 'lineplot' : selectedChartType === 'scatter' ? 'scatterplot' : 'barplot'}(
    data=df,
    x="${xAxisCol}",
    y="${yAxisCol}"
)
plt.title("${customTitle || `${datasetName} - ${yAxisCol} by ${xAxisCol}`}")
plt.tight_layout()
plt.show()
`;
    const blob = new Blob([script], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plot_${datasetName.toLowerCase().replace(/\s+/g, '_')}.py`;
    a.click();
    toast.success("Python script generated and downloaded");
  };

  const handleExportSQL = () => {
    const aggFunc = aggregation.toUpperCase();
    const sql = `-- ANSI SQL query reproducing ${datasetName} chart aggregation
SELECT 
    "${xAxisCol}" AS x_axis,
    ${aggFunc}("${yAxisCol}") AS y_measure,
    COUNT(*) AS record_count
FROM 
    public."${datasetName.toLowerCase().replace(/\s+/g, '_')}"
WHERE 
    "${xAxisCol}" IS NOT NULL
GROUP BY 
    1
ORDER BY 
    2 DESC
LIMIT ${topLimit};
`;
    const blob = new Blob([sql], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query_${datasetName.toLowerCase().replace(/\s+/g, '_')}.sql`;
    a.click();
    toast.success("Read-Only PostgreSQL Query generated and downloaded");
  };

  return (
    <div className="space-y-6">
      {/* Category selector & Header Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-2 bg-[#111114] rounded-xl border border-zinc-800 backdrop-blur-md">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'basic', label: 'Basic Charts', icon: BarChart2 },
            { id: 'relationship', label: 'Relationships', icon: Activity },
            { id: 'timeseries', label: 'Time Series', icon: TrendingUp },
            { id: 'categorical', label: 'Categorical', icon: Layers },
            { id: 'business', label: 'Business KPIs', icon: DollarSign },
            { id: 'ml', label: 'ML Insights', icon: Cpu }
          ].map(cat => {
            const CatIcon = cat.icon;
            return (
              <Button
                key={cat.id}
                variant={chartCategory === cat.id ? 'default' : 'ghost'}
                onClick={() => {
                  setChartCategory(cat.id as any);
                  if (cat.id === 'basic') setSelectedChartType('bar');
                  if (cat.id === 'relationship') setSelectedChartType('corr_heatmap');
                  if (cat.id === 'timeseries') setSelectedChartType('spc_control');
                  if (cat.id === 'categorical') setSelectedChartType('pareto');
                  if (cat.id === 'business') setSelectedChartType('waterfall');
                  if (cat.id === 'ml') setSelectedChartType('ml_suite');
                }}
                className={`rounded-lg transition-all text-xs ${
                  chartCategory === cat.id ? 'bg-zinc-100 text-zinc-950 shadow-md' : 'text-zinc-400 hover:text-zinc-50'
                }`}
              >
                <CatIcon className="h-3.5 w-3.5 mr-1.5" />
                {cat.label}
              </Button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setMetricPanelOpen(true)}
            className="border-zinc-700 bg-zinc-800 text-xs text-emerald-300 hover:bg-zinc-700"
          >
            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
            Verified Metrics
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTrustDiffOpen(true)}
            className="border-zinc-700 bg-zinc-800 text-xs text-sky-300 hover:bg-zinc-700"
          >
            <GitCompareArrows className="h-3.5 w-3.5 mr-1.5" />
            Trust Diff
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDecisionLedgerOpen(true)}
            className="border-zinc-700 bg-zinc-800 text-xs text-amber-300 hover:bg-zinc-700"
          >
            <BookmarkCheck className="h-3.5 w-3.5 mr-1.5" />
            Decisions
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setBoardModeOpen(true)}
            className="border-zinc-700 bg-zinc-800 text-xs text-zinc-200 hover:bg-zinc-700"
          >
            <Presentation className="h-3.5 w-3.5 mr-1.5" />
            Board Mode
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowCustomizer(!showCustomizer)}
            className={`border-zinc-700 text-xs ${showCustomizer ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`}
          >
            <Sliders className="h-3.5 w-3.5 mr-1.5 text-zinc-200" />
            Customizer
          </Button>
          <Button
            size="sm"
            onClick={() => setShowCopilot(!showCopilot)}
            className={`text-xs ${showCopilot ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-800/80 text-zinc-200 border border-zinc-700 hover:bg-zinc-800/80'}`}
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5 text-zinc-200" />
            AI Visual Copilot
          </Button>
        </div>
      </div>

      {/* Customizer Drawer */}
      {showCustomizer && (
        <Card className="bg-[#09090b]/90 border-zinc-800 p-4 rounded-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h4 className="text-xs font-bold text-zinc-50 uppercase tracking-wider flex items-center gap-2">
              <Palette className="h-4 w-4 text-zinc-200" /> Chart Styling & Layout Customization
            </h4>
            <span className="text-[10px] text-zinc-400">Personalize themes, scales, and labels</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            {/* Palette Selection */}
            <div>
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">Color Palette</label>
              <select
                value={activePalette}
                onChange={e => setActivePalette(e.target.value as any)}
                className="w-full bg-[#111114] border border-zinc-700 rounded-lg p-2 text-zinc-50 outline-none focus:border-zinc-700"
              >
                {Object.entries(PALETTES).map(([k, p]) => (
                  <option key={k} value={k}>{p.name}</option>
                ))}
              </select>
            </div>

            {/* Custom Chart Title */}
            <div>
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">Chart Title</label>
              <input
                type="text"
                placeholder={`${datasetName} — ${yAxisCol} by ${xAxisCol}`}
                value={customTitle}
                onChange={e => setCustomTitle(e.target.value)}
                className="w-full bg-[#111114] border border-zinc-700 rounded-lg p-2 text-zinc-50 outline-none focus:border-zinc-700 placeholder-slate-600"
              />
            </div>

            {/* Custom X Label */}
            <div>
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">X-Axis Label Override</label>
              <input
                type="text"
                placeholder={xAxisCol}
                value={customXLabel}
                onChange={e => setCustomXLabel(e.target.value)}
                className="w-full bg-[#111114] border border-zinc-700 rounded-lg p-2 text-zinc-50 outline-none focus:border-zinc-700 placeholder-slate-600"
              />
            </div>

            {/* Custom Y Label */}
            <div>
              <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">Y-Axis Label Override</label>
              <input
                type="text"
                placeholder={yAxisCol}
                value={customYLabel}
                onChange={e => setCustomYLabel(e.target.value)}
                className="w-full bg-[#111114] border border-zinc-700 rounded-lg p-2 text-zinc-50 outline-none focus:border-zinc-700 placeholder-slate-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-zinc-800/60 text-xs text-zinc-300">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} className="rounded border-zinc-700 bg-[#111114] accent-zinc-200 focus:ring-0" />
              <span>Show Gridlines</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} className="rounded border-zinc-700 bg-[#111114] accent-zinc-200 focus:ring-0" />
              <span>Show Data Values/Labels</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" checked={showLegend} onChange={e => setShowLegend(e.target.checked)} className="rounded border-zinc-700 bg-[#111114] accent-zinc-200 focus:ring-0" />
              <span>Show Chart Legend</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" checked={isLogScale} onChange={e => setIsLogScale(e.target.checked)} className="rounded border-zinc-700 bg-[#111114] accent-zinc-200 focus:ring-0" />
              <span>Scale Domain</span>
            </label>
          </div>
        </Card>
      )}

      {/* Automated Chart Recommendations */}
      {autoRecommendations.length > 0 && (
        <div className="bg-[#111114] p-4 rounded-2xl border border-zinc-800 space-y-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" /> Recommended Visualizations
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {autoRecommendations.map((rec, i) => (
              <button
                key={i}
                onClick={() => {
                  setChartCategory(rec.category as any);
                  setSelectedChartType(rec.chartType);
                  setXAxisCol(rec.x);
                  setYAxisCol(rec.y);
                  toast.info(`Applied chart recommendation: ${rec.title}`);
                }}
                className="text-left bg-[#09090b]/80 hover:bg-zinc-800/80 p-3 rounded-xl border border-zinc-800/80 hover:border-zinc-700 transition-all group"
              >
                <div className="font-bold text-xs text-zinc-50 group-hover:text-zinc-200 transition-colors">{rec.title}</div>
                <div className="text-[10px] text-zinc-400 mt-1">{rec.reason}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Chart controls bar */}
      <Card className="bg-[#111114] border-zinc-800/60 backdrop-blur-xl">
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1 block">Chart Type</label>
            <select
              value={selectedChartType}
              onChange={e => setSelectedChartType(e.target.value)}
              className="w-full bg-zinc-800/80 border border-zinc-700/60 rounded-lg px-3 py-1.5 text-xs text-zinc-50 outline-none focus:border-zinc-700"
            >
              {chartCategory === 'basic' && (
                <>
                  <option value="bar">Bar Chart</option>
                  <option value="line">Line Chart</option>
                  <option value="area">Area Chart</option>
                  <option value="donut">Donut Chart</option>
                </>
              )}
              {chartCategory === 'relationship' && (
                <>
                  <option value="corr_heatmap">Correlation Matrix (FDR q-value)</option>
                  <option value="boxplot_hist">Box / Violin Plot & Histogram</option>
                  <option value="scatter">Scatter Plot</option>
                  <option value="bubble">Bubble Chart</option>
                  <option value="ml_suite">Residual & Q-Q Diagnostics</option>
                </>
              )}
              {chartCategory === 'timeseries' && (
                <>
                  <option value="spc_control">SPC Control Chart (±2σ / ±3σ)</option>
                  <option value="bump">Bump / Slope Ranking Chart</option>
                  <option value="calendar_heatmap">Calendar (Day × Hour) Heatmap</option>
                  <option value="line">Trend Line</option>
                  <option value="moving_avg">Moving Average</option>
                  <option value="area">Cumulative Area</option>
                </>
              )}
              {chartCategory === 'categorical' && (
                <>
                  <option value="pareto">Pareto Chart (80/20)</option>
                  <option value="sankey">Sankey Flow Attribution</option>
                  <option value="treemap">Treemap & Small Multiples</option>
                  <option value="geo_map">Geographic Bubble Map</option>
                  <option value="radar">Multi-KPI Radar Profile</option>
                  <option value="parallel_coords">Parallel Coordinates</option>
                  <option value="bar">Count Plot</option>
                  <option value="donut">Category Distribution</option>
                </>
              )}
              {chartCategory === 'business' && (
                <>
                  <option value="waterfall">Waterfall / Variance Bridge</option>
                  <option value="dumbbell">Lollipop / Dumbbell Variance</option>
                  <option value="marimekko">Marimekko (Variable-Width Mix)</option>
                  <option value="ltv_cac">LTV:CAC & Payback Curve</option>
                  <option value="gantt">Gantt / Initiative Timeline</option>
                  <option value="cohort">Cohort Retention Heatmap</option>
                  <option value="funnel">Funnel & Conversion Drop-off (z-test)</option>
                  <option value="pareto">Pareto Revenue Chart (80/20)</option>
                  <option value="treemap">Treemap & Small Multiples</option>
                  <option value="bullet">Bullet / Actual-vs-Target Gauge</option>
                  <option value="kpi">KPI Summary Cards</option>
                </>
              )}
              {chartCategory === 'ml' && (
                <>
                  <option value="ml_suite">ML Evaluation Suite (ROC / PR / Calibration / Confusion)</option>
                  <option value="kaplan_meier">Kaplan–Meier Survival Curve (95% CI)</option>
                  <option value="radar">Multi-KPI Radar Comparison</option>
                  <option value="boxplot_hist">Distribution & Tukey Outliers</option>
                  <option value="corr_heatmap">Correlation Matrix Heatmap</option>
                  <option value="spc_control">SPC Anomaly Control Chart</option>
                </>
              )}
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1 block">X-Axis / Category</label>
            <select
              value={xAxisCol}
              onChange={e => setXAxisCol(e.target.value)}
              className="w-full bg-zinc-800/80 border border-zinc-700/60 rounded-lg px-3 py-1.5 text-xs text-zinc-50 outline-none focus:border-zinc-700"
            >
              {columns.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1 block">Y-Axis / Measure</label>
            <select
              value={yAxisCol}
              onChange={e => setYAxisCol(e.target.value)}
              className="w-full bg-zinc-800/80 border border-zinc-700/60 rounded-lg px-3 py-1.5 text-xs text-zinc-50 outline-none focus:border-zinc-700"
            >
              {columns.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1 block">Aggregation</label>
            <select
              value={aggregation}
              onChange={e => setAggregation(e.target.value as any)}
              className="w-full bg-zinc-800/80 border border-zinc-700/60 rounded-lg px-3 py-1.5 text-xs text-zinc-50 outline-none focus:border-zinc-700"
            >
              <option value="mean">Mean (Average)</option>
              <option value="sum">Sum (Total)</option>
              <option value="count">Count (Frequency)</option>
              <option value="min">Min Value</option>
              <option value="max">Max Value</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1 block">Limit Items</label>
            <select
              value={topLimit}
              onChange={e => setTopLimit(Number(e.target.value))}
              className="w-full bg-zinc-800/80 border border-zinc-700/60 rounded-lg px-3 py-1.5 text-xs text-zinc-50 outline-none focus:border-zinc-700"
            >
              <option value={5}>Top 5</option>
              <option value={10}>Top 10</option>
              <option value={20}>Top 20</option>
              <option value={50}>Top 50</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Main Grid: Chart + AI Copilot Panel */}
      <div className={`grid gap-6 ${showCopilot ? 'lg:grid-cols-3' : 'grid-cols-1'}`}>
        <Card className={`bg-[#111114] border-zinc-800/60 backdrop-blur-xl ${showCopilot ? 'lg:col-span-2' : ''}`}>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between pb-2">
            <div>
              <CardTitle className="text-xl font-bold text-zinc-50 flex flex-wrap items-center gap-2">
                <Sparkles className="h-5 w-5 text-zinc-200" />
                <span>{customTitle || `${datasetName} — ${yAxisCol} by ${xAxisCol}`}</span>
                {!numericCols.includes(yAxisCol) && yAxisCol && (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium whitespace-nowrap">
                    Frequency Count (Categorical Measure)
                  </span>
                )}
              </CardTitle>
              <CardDescription className="text-zinc-400 text-xs mt-1">
                Interactive visualization computed directly from {rows.length.toLocaleString()} uploaded rows.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-3 sm:mt-0">
              <Button size="sm" variant="outline" onClick={handleExportCSV} className="bg-zinc-800 border-zinc-700 hover:bg-zinc-700 text-xs">
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1" /> CSV
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportPython} className="bg-zinc-800 border-zinc-700 hover:bg-zinc-700 text-xs">
                <Code2 className="h-3.5 w-3.5 mr-1" /> Python Code
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportSQL} className="bg-zinc-800 border-zinc-700 hover:bg-zinc-700 text-xs">
                <FileCode className="h-3.5 w-3.5 mr-1" /> SQL Query
              </Button>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            <ChartQualityAndAnnotationBar
              title={customTitle || `${datasetName} — ${yAxisCol} by ${xAxisCol}`}
              rows={rows}
              dimensionCol={xAxisCol}
              measureCol={yAxisCol}
              datasetName={datasetName}
              onOpenAudit={() =>
                setAuditPoint({
                  label: `${xAxisCol} → ${yAxisCol}`,
                  metric: `${aggregation.toUpperCase()} (${selectedChartType})`,
                  value: `${rows.length.toLocaleString()} rows`,
                  rowCount: rows.length,
                  datasetName,
                  dimensionCol: xAxisCol,
                  measureCol: yAxisCol,
                  dateCol: columns.find((c) => /date|time|month|year/i.test(c)) || null,
                  sqlQuery: `SELECT "${xAxisCol}", ${aggregation.toUpperCase()}("${yAxisCol}") AS value, COUNT(*) AS n FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" GROUP BY 1 ORDER BY 2 DESC LIMIT ${topLimit};`,
                  pythonFormula: `df.groupby("${xAxisCol}")["${yAxisCol}"].agg("${aggregation}").nlargest(${topLimit})`,
                })
              }
            />
            {(['waterfall', 'cohort', 'funnel', 'pareto', 'treemap', 'bullet'] as string[]).includes(selectedChartType) ? (
              <ExecutiveDecisionCharts
                mode={selectedChartType as ExecutiveChartMode}
                rows={rows}
                dimensionCol={xAxisCol}
                measureCol={yAxisCol}
                dateCol={columns.find((c) => /date|time|month|year/i.test(c)) || null}
                datasetName={datasetName}
                onAuditPoint={setAuditPoint}
              />
            ) : (['boxplot_hist', 'corr_heatmap', 'spc_control'] as string[]).includes(selectedChartType) ? (
              <StatisticalDiagnosticCharts
                mode={selectedChartType as DiagnosticChartMode}
                rows={rows}
                measureCol={yAxisCol}
                dimensionCol={xAxisCol}
                numericCols={numericCols}
                datasetName={datasetName}
                onAuditPoint={setAuditPoint}
              />
            ) : selectedChartType === 'ml_suite' || selectedChartType === 'feature_importance' ? (
              <MlEvaluationCharts
                rows={rows}
                targetCol={yAxisCol}
                numericCols={numericCols}
                datasetName={datasetName}
                onAuditPoint={setAuditPoint}
              />
            ) : (['dumbbell', 'marimekko', 'ltv_cac', 'sankey', 'bump', 'calendar_heatmap', 'gantt', 'kaplan_meier', 'geo_map', 'radar', 'parallel_coords'] as string[]).includes(selectedChartType) ? (
              <AdvancedDecisionCharts
                mode={selectedChartType as AdvancedDecisionChartMode}
                rows={rows}
                dimensionCol={xAxisCol}
                secondaryDimCol={categoricalCols.find((c) => c !== xAxisCol) || xAxisCol}
                tertiaryDimCol={categoricalCols.filter((c) => c !== xAxisCol)[1] || categoricalCols.find((c) => c !== xAxisCol) || xAxisCol}
                measureCol={yAxisCol}
                numericCols={numericCols}
                dateCol={columns.find((c) => /date|time|month|year/i.test(c)) || null}
                datasetName={datasetName}
                onAuditPoint={setAuditPoint}
              />
            ) : (
            <div className="h-[380px] w-full">
              {chartData.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-zinc-500 space-y-2 border border-dashed border-zinc-800 rounded-xl bg-[#09090b]/40">
                  <HelpCircle className="h-10 w-10 text-amber-500/50" />
                  <p className="text-sm text-zinc-300 font-medium">Not enough observations to generate this visualization.</p>
                  <p className="text-xs text-zinc-500">Select valid numeric or categorical columns for X and Y axes.</p>
                </div>
              ) : selectedChartType === 'kpi' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 h-full items-center">
                  <Card className="bg-[#09090b]/60 border-zinc-800 p-6 text-center">
                    <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Total {customYLabel || yAxisCol}</span>
                    <div className="text-3xl font-extrabold text-zinc-200 mt-2">
                      {rows.map(r => cleanNumber(r[yAxisCol])).filter(n => !isNaN(n)).reduce((a, b) => a + b, 0).toLocaleString()}
                    </div>
                  </Card>
                  <Card className="bg-[#09090b]/60 border-zinc-800 p-6 text-center">
                    <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Mean {customYLabel || yAxisCol} (per row)</span>
                    <div className="text-3xl font-extrabold text-emerald-400 mt-2 tabular-nums">
                      {(() => {
                        const vals = rows.map(r => cleanNumber(r[yAxisCol])).filter(n => !isNaN(n));
                        return vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length).toLocaleString('en-US', { maximumFractionDigits: 2 }) : 'N/A';
                      })()}
                    </div>
                  </Card>
                  <Card className="bg-[#09090b]/60 border-zinc-800 p-6 text-center">
                    <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Top Segment ({[...chartData].sort((a, b) => b.value - a.value)[0]?.name})</span>
                    <div className="text-3xl font-extrabold text-amber-400 mt-2 tabular-nums">
                      {(() => {
                        const top = [...chartData].sort((a, b) => b.value - a.value)[0];
                        return top?.value != null ? top.value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : 'N/A';
                      })()}
                    </div>
                  </Card>
                </div>
              ) : selectedChartType === 'donut' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={70}
                      outerRadius={120}
                      paddingAngle={3}
                      label={showLabels ? ({ name, percent }) => `${name} (${((percent || 0) * 100).toFixed(0)}%)` : false}
                      onClick={(d: any) =>
                        d?.name &&
                        setAuditPoint({
                          label: String(d.name),
                          metric: `${aggregation.toUpperCase()}(${yAxisCol})`,
                          value: Number(d.value || 0),
                          rowCount: Number(d.count || rows.length),
                          datasetName,
                          dimensionCol: xAxisCol,
                          measureCol: yAxisCol,
                          sqlQuery: `SELECT "${xAxisCol}", ${aggregation.toUpperCase()}("${yAxisCol}") FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" WHERE "${xAxisCol}" = '${String(d.name).replace(/'/g, "''")}' GROUP BY 1;`,
                          pythonFormula: `df[df["${xAxisCol}"] == "${String(d.name)}"]["${yAxisCol}"].${aggregation}()`,
                        })
                      }
                    >
                      {chartData.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={currentColors[index % currentColors.length]} cursor="pointer" />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', fontSize: '12px', borderRadius: '12px' }} />
                    {showLegend && <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />}
                  </PieChart>
                </ResponsiveContainer>
              ) : selectedChartType === 'moving_avg' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />}
                    <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} label={customXLabel ? { value: customXLabel, position: 'bottom', fill: '#94a3b8', fontSize: 11 } : undefined} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} domain={isLogScale ? ['auto', 'auto'] : undefined} label={customYLabel ? { value: customYLabel, angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 11 } : undefined} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', fontSize: '12px', borderRadius: '12px' }} />
                    {showLegend && <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />}
                    <Line
                      type="monotone"
                      dataKey="value"
                      name="Actual Measure"
                      stroke={primaryColor}
                      strokeWidth={2}
                      dot={{ fill: primaryColor, r: 4, cursor: 'pointer' }}
                      activeDot={{
                        r: 6,
                        cursor: 'pointer',
                        onClick: (_e: unknown, payload: any) => {
                          const d = payload?.payload;
                          if (!d?.name) return;
                          setAuditPoint({
                            label: String(d.name),
                            metric: `${aggregation.toUpperCase()}(${yAxisCol})`,
                            value: Number(d.value || 0),
                            rowCount: Number(d.count || rows.length),
                            datasetName,
                            dimensionCol: xAxisCol,
                            measureCol: yAxisCol,
                            sqlQuery: `SELECT "${xAxisCol}", ${aggregation.toUpperCase()}("${yAxisCol}") FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" WHERE "${xAxisCol}" = '${String(d.name).replace(/'/g, "''")}' GROUP BY 1;`,
                            pythonFormula: `df[df["${xAxisCol}"] == "${String(d.name)}"]["${yAxisCol}"].${aggregation}()`,
                          });
                        },
                      }}
                    />
                    <Line type="monotone" dataKey="movingAvg" name="3-Period Moving Avg" stroke={secondaryColor} strokeWidth={3} strokeDasharray="5 5" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              ) : selectedChartType === 'line' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />}
                    <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} label={customXLabel ? { value: customXLabel, position: 'bottom', fill: '#94a3b8', fontSize: 11 } : undefined} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} domain={isLogScale ? ['auto', 'auto'] : undefined} label={customYLabel ? { value: customYLabel, angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 11 } : undefined} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', fontSize: '12px', borderRadius: '12px' }} />
                    {showLegend && <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />}
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke={primaryColor}
                      strokeWidth={3}
                      dot={{ fill: primaryColor, r: 5, cursor: 'pointer' }}
                      activeDot={{
                        r: 7,
                        cursor: 'pointer',
                        onClick: (_e: unknown, payload: any) => {
                          const d = payload?.payload;
                          if (!d?.name) return;
                          setAuditPoint({
                            label: String(d.name),
                            metric: `${aggregation.toUpperCase()}(${yAxisCol})`,
                            value: Number(d.value || 0),
                            rowCount: Number(d.count || rows.length),
                            datasetName,
                            dimensionCol: xAxisCol,
                            measureCol: yAxisCol,
                            sqlQuery: `SELECT "${xAxisCol}", ${aggregation.toUpperCase()}("${yAxisCol}") FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" WHERE "${xAxisCol}" = '${String(d.name).replace(/'/g, "''")}' GROUP BY 1;`,
                            pythonFormula: `df[df["${xAxisCol}"] == "${String(d.name)}"]["${yAxisCol}"].${aggregation}()`,
                          });
                        },
                      }}
                    >
                      {showLabels && <LabelList dataKey="value" position="top" fill="#cbd5e1" fontSize={10} />}
                    </Line>
                  </LineChart>
                </ResponsiveContainer>
              ) : selectedChartType === 'area' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />}
                    <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} domain={isLogScale ? ['auto', 'auto'] : undefined} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', fontSize: '12px', borderRadius: '12px' }} />
                    {showLegend && <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />}
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={primaryColor}
                      fill={`${primaryColor}33`}
                      strokeWidth={3}
                      activeDot={{
                        r: 6,
                        cursor: 'pointer',
                        onClick: (_e: unknown, payload: any) => {
                          const d = payload?.payload;
                          if (!d?.name) return;
                          setAuditPoint({
                            label: String(d.name),
                            metric: `${aggregation.toUpperCase()}(${yAxisCol})`,
                            value: Number(d.value || 0),
                            rowCount: Number(d.count || rows.length),
                            datasetName,
                            dimensionCol: xAxisCol,
                            measureCol: yAxisCol,
                            sqlQuery: `SELECT "${xAxisCol}", ${aggregation.toUpperCase()}("${yAxisCol}") FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" WHERE "${xAxisCol}" = '${String(d.name).replace(/'/g, "''")}' GROUP BY 1;`,
                            pythonFormula: `df[df["${xAxisCol}"] == "${String(d.name)}"]["${yAxisCol}"].${aggregation}()`,
                          });
                        },
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : selectedChartType === 'scatter' || selectedChartType === 'bubble' || selectedChartType === 'residual' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />}
                    <XAxis type="number" dataKey="x" name={customXLabel || xAxisCol} stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="y" name={customYLabel || yAxisCol} stroke="#64748b" tick={{ fontSize: 11 }} domain={isLogScale ? ['auto', 'auto'] : undefined} />
                    <ZAxis type="number" dataKey="z" range={[50, 400]} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', fontSize: '12px', borderRadius: '12px' }} />
                    {showLegend && <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />}
                    <Scatter
                      name="Observations"
                      data={chartData}
                      fill={primaryColor}
                      cursor="pointer"
                      onClick={(d: any) =>
                        d?.name &&
                        setAuditPoint({
                          label: String(d.name),
                          metric: `Scatter Point (${yAxisCol} vs ${xAxisCol})`,
                          value: `x=${d.x}, y=${d.y}`,
                          rowCount: rows.length,
                          datasetName,
                          dimensionCol: xAxisCol,
                          measureCol: yAxisCol,
                          sqlQuery: `SELECT "${xAxisCol}", "${yAxisCol}" FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" LIMIT 100;`,
                          pythonFormula: `sns.scatterplot(data=df, x="${xAxisCol}", y="${yAxisCol}")`,
                        })
                      }
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />}
                    <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} label={customXLabel ? { value: customXLabel, position: 'bottom', fill: '#94a3b8', fontSize: 11 } : undefined} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} domain={isLogScale ? ['auto', 'auto'] : undefined} label={customYLabel ? { value: customYLabel, angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 11 } : undefined} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', fontSize: '12px', borderRadius: '12px' }} />
                    {showLegend && <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />}
                    <Bar
                      dataKey="value"
                      fill={primaryColor}
                      radius={[6, 6, 0, 0]}
                      cursor="pointer"
                      onClick={(d: any) =>
                        d?.name &&
                        setAuditPoint({
                          label: String(d.name),
                          metric: `${aggregation.toUpperCase()}(${yAxisCol})`,
                          value: Number(d.value || 0),
                          rowCount: Number(d.count || rows.length),
                          datasetName,
                          dimensionCol: xAxisCol,
                          measureCol: yAxisCol,
                          sqlQuery: `SELECT "${xAxisCol}", ${aggregation.toUpperCase()}("${yAxisCol}") FROM public."${datasetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}" WHERE "${xAxisCol}" = '${String(d.name).replace(/'/g, "''")}' GROUP BY 1;`,
                          pythonFormula: `df[df["${xAxisCol}"] == "${String(d.name)}"]["${yAxisCol}"].${aggregation}()`,
                        })
                      }
                    >
                      {showLabels && <LabelList dataKey="value" position="top" fill="#cbd5e1" fontSize={10} />}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            )}
          </CardContent>
        </Card>

        {/* AI Visual Copilot Chat Sidebar */}
        {showCopilot && (
          <Card className="bg-[#09090b]/80 border-zinc-800 flex flex-col h-[480px] rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-3 bg-[#111114] border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-zinc-200" />
                <span className="text-xs font-bold text-zinc-50">AI Visualization Copilot</span>
              </div>
              <button onClick={() => setShowCopilot(false)} className="text-zinc-400 hover:text-zinc-50 text-xs">✕</button>
            </div>

            {/* Quick Prompts */}
            <div className="p-2 bg-[#111114] border-b border-zinc-800 flex flex-wrap gap-1">
              {[
                "Explain trend",
                "Key takeaway",
                "Anomaly check",
                "Suggest chart"
              ].map((p, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSendCopilotMessage(p)}
                  className="text-[10px] bg-zinc-800 hover:bg-zinc-800/80 text-zinc-300 hover:text-zinc-200 px-2 py-1 rounded-md border border-zinc-700/60 transition-colors"
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                  <div className={`max-w-[88%] rounded-xl p-2.5 text-xs leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-zinc-100 text-zinc-950 rounded-br-none'
                      : 'bg-[#111114] border border-zinc-800 text-zinc-200 rounded-bl-none'
                  }`}>
                    {msg.text}
                  </div>
                  <span className="text-[9px] text-zinc-500 mt-1 px-1">{msg.time}</span>
                </div>
              ))}
              {isCopilotThinking && (
                <div className="flex items-center gap-2 text-xs text-zinc-200 bg-[#111114] p-2 rounded-xl border border-zinc-800 w-fit">
                  <Sparkles className="h-3.5 w-3.5 animate-spin" /> Analyzing chart data...
                </div>
              )}
            </div>

            {/* Input */}
            <div className="p-2 border-t border-zinc-800 bg-[#111114] flex items-center gap-2">
              <input
                type="text"
                placeholder="Ask AI about this visualization..."
                value={copilotInput}
                onChange={e => setCopilotInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendCopilotMessage()}
                className="flex-1 bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-zinc-50 outline-none focus:border-zinc-700"
              />
              <Button size="sm" onClick={() => handleSendCopilotMessage()} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 h-8 w-8 p-0 rounded-xl">
                <Send className="h-3.5 w-3.5" />
              </Button>
            </div>
          </Card>
        )}
      </div>

      {/* Auto Insights Box */}
      {autoInsights && (
        <Card className="bg-zinc-800/80 border-zinc-700 backdrop-blur-xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg font-bold text-zinc-50 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-zinc-200" /> Auto-Generated Executive Insights
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs text-zinc-300">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#111114] p-3 rounded-xl border border-zinc-800">
                <span className="font-bold text-zinc-200 uppercase tracking-wider block mb-1">What the Chart Shows</span>
                <p>{autoInsights.whatItShows}</p>
              </div>
              <div className="bg-[#111114] p-3 rounded-xl border border-zinc-800">
                <span className="font-bold text-emerald-400 uppercase tracking-wider block mb-1">Business Impact</span>
                <p>{autoInsights.businessImpact}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-[#111114] p-3 rounded-xl border border-zinc-800">
                <span className="font-bold text-amber-400 uppercase tracking-wider block mb-1">Statistical Significance</span>
                <p>{autoInsights.statisticalSignificance}</p>
              </div>
              <div className="bg-[#111114] p-3 rounded-xl border border-zinc-800">
                <span className="font-bold text-sky-400 uppercase tracking-wider block mb-1">Confidence Score ({autoInsights.confidenceScore}%)</span>
                <p>{autoInsights.confidenceMethodology}</p>
              </div>
              <div className="bg-[#111114] p-3 rounded-xl border border-zinc-800">
                <span className="font-bold text-rose-400 uppercase tracking-wider block mb-1">Risk Assessment</span>
                <p>{autoInsights.risks}</p>
              </div>
            </div>

            <div className="bg-[#111114] p-4 rounded-xl border border-zinc-800">
              <span className="font-bold text-zinc-200 uppercase tracking-wider block mb-2">Recommended Actions</span>
              <ul className="space-y-1.5 list-disc list-inside">
                {autoInsights.recommendedActions.map((action, idx) => (
                  <li key={idx} className="text-zinc-200">{action}</li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      )}

      <ChartLineageDrawer
        point={auditPoint}
        rows={rows}
        availableDimensions={categoricalCols}
        onClose={() => setAuditPoint(null)}
      />

      <VerifiedMetricLayerPanel
        open={metricPanelOpen}
        onClose={() => setMetricPanelOpen(false)}
        rows={rows}
        numericCols={numericCols}
        onApplyMetric={(m) => {
          setCustomTitle(m.label);
          toast.success(`Applied verified metric definition: ${m.label}`);
          setMetricPanelOpen(false);
        }}
      />

      <TrustDiffAndHypothesisPanel
        open={trustDiffOpen}
        onClose={() => setTrustDiffOpen(false)}
        rows={rows}
        numericCols={numericCols}
        allCols={columns}
        dimCol={xAxisCol}
        measureCol={yAxisCol}
        datasetName={datasetName}
        onAuditPoint={setAuditPoint}
        onSelectChartMode={(mode) => setSelectedChartType(mode)}
      />

      <DecisionLedgerPanel
        open={decisionLedgerOpen}
        onClose={() => setDecisionLedgerOpen(false)}
        rows={rows}
        measureCol={yAxisCol}
        dimCol={xAxisCol}
        datasetName={datasetName}
      />

      <BoardMeetingModeModal
        open={boardModeOpen}
        onClose={() => setBoardModeOpen(false)}
        rows={rows}
        dimCol={xAxisCol}
        secondaryDimCol={categoricalCols.find((c) => c !== xAxisCol) || xAxisCol}
        tertiaryDimCol={categoricalCols.filter((c) => c !== xAxisCol)[1] || categoricalCols.find((c) => c !== xAxisCol) || xAxisCol}
        measureCol={yAxisCol}
        numericCols={numericCols}
        dateCol={columns.find((c) => /date|time|month|year/i.test(c)) || null}
        datasetName={datasetName}
        onAuditPoint={setAuditPoint}
      />
    </div>
  );
}

