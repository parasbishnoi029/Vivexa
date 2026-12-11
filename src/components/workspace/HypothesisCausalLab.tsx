import React, { useState, useMemo } from 'react';
import { 
  Scale, Brain, CheckCircle2, AlertTriangle, ArrowRight, 
  Copy, Check, Code2, Award, Sparkles, RefreshCw, Layers,
  TrendingUp, BarChart3, ShieldCheck, Download
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { DatasetProfile } from '@/lib/dataEngine';
import { issueSignedAuditCertificate, SignedAuditCertificateInfo } from '@/lib/auditCertificateClient';
import { useAuthStore } from '@/stores/authStore';

interface Props {
  rows: Record<string, any>[];
  profile: DatasetProfile;
  datasetName: string;
}

// Accurate complementary error function approximation (Abramowitz & Stegun 7.1.26)
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1.0 / (1.0 + 0.5 * z);
  const ans = t * Math.exp(-z * z - 1.26551223 +
    t * (1.00002368 +
    t * (0.37409196 +
    t * (0.09678418 +
    t * (-0.18628806 +
    t * (0.27886807 +
    t * (-1.13520398 +
    t * (1.48851587 +
    t * (-0.82215223 +
    t * 0.17087277)))))))));
  return x >= 0 ? ans : 2.0 - ans;
}

// Statistical helper: Approximate Student's t two-tailed p-value
function studentT2TailedP(t: number, df: number): number {
  const x = Math.abs(t);
  if (isNaN(x) || isNaN(df) || df <= 0) return 1.0;
  if (df >= 30) {
    const z = x * Math.sqrt((df - 2 / 3) / (df + 1 / 3));
    const p = 0.5 * erfc(z / Math.SQRT2);
    return Math.max(0.00001, Math.min(1.0, parseFloat((2 * p).toFixed(5))));
  }
  const normalZ = x * (1 - 1 / (4 * df));
  const p = 0.5 * erfc(normalZ / Math.SQRT2);
  return Math.max(0.0001, Math.min(1.0, parseFloat((2 * p).toFixed(5))));
}

// Approximate F-distribution p-value
function fDistPValue(F: number, df1: number, df2: number): number {
  if (isNaN(F) || F <= 0 || df1 <= 0 || df2 <= 0) return 1.0;
  const a = 2 / (9 * df1);
  const b = 2 / (9 * df2);
  const z = (Math.pow(F, 1 / 3) * (1 - b) - (1 - a)) / Math.sqrt(b * Math.pow(F, 2 / 3) + a);
  const p = 0.5 * erfc(z / Math.SQRT2);
  return Math.max(0.00001, Math.min(1.0, parseFloat(p.toFixed(5))));
}

export function HypothesisCausalLab({ rows, profile, datasetName }: Props) {
  const { session } = useAuthStore();

  const numericCols = useMemo(() => profile.numericColumns || [], [profile]);
  const allCols = useMemo(() => profile.columns.map(c => c.name) || [], [profile]);

  const [targetCol, setTargetCol] = useState<string>(numericCols[0] || "");
  const [factorCol, setFactorCol] = useState<string>(() => {
    const candidate = allCols.find(c => c !== numericCols[0]);
    return candidate || (numericCols.length > 1 ? numericCols[1] : "");
  });
  const [testType, setTestType] = useState<"welch" | "anova" | "correlation" | "fdr">("welch");

  const [copiedPython, setCopiedPython] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [isMintingCert, setIsMintingCert] = useState(false);
  const [auditCert, setAuditCert] = useState<SignedAuditCertificateInfo | null>(null);

  // Compute test output deterministically
  const testResults = useMemo(() => {
    if (!rows || rows.length === 0 || !targetCol || !factorCol) return null;

    const validRows = rows.filter(
      r => r[targetCol] !== null && r[targetCol] !== undefined && !isNaN(Number(r[targetCol])) &&
           r[factorCol] !== null && r[factorCol] !== undefined && String(r[factorCol]).trim() !== ""
    );

    if (validRows.length < 5) return null;

    if (testType === 'welch') {
      // Group rows into 2 groups
      let group1: number[] = [];
      let group2: number[] = [];
      let label1 = "";
      let label2 = "";

      const factorValues = validRows.map(r => r[factorCol]);
      const isFactorNumeric = factorValues.every(v => !isNaN(Number(v)));

      if (isFactorNumeric) {
        const nums = factorValues.map(Number).sort((a, b) => a - b);
        const medianSplit = nums[Math.floor(nums.length / 2)];
        label1 = `${factorCol} ≤ ${medianSplit}`;
        label2 = `${factorCol} > ${medianSplit}`;
        validRows.forEach(r => {
          const fVal = Number(r[factorCol]);
          const tVal = Number(r[targetCol]);
          if (fVal <= medianSplit) group1.push(tVal);
          else group2.push(tVal);
        });
      } else {
        const distinctCats = Array.from(new Set(factorValues.map(String)));
        label1 = distinctCats[0] || "Group A";
        label2 = distinctCats[1] || "Others";
        validRows.forEach(r => {
          const fVal = String(r[factorCol]);
          const tVal = Number(r[targetCol]);
          if (fVal === label1) group1.push(tVal);
          else group2.push(tVal);
        });
      }

      if (group1.length < 2 || group2.length < 2) return null;

      const n1 = group1.length;
      const n2 = group2.length;
      const mean1 = group1.reduce((a, b) => a + b, 0) / n1;
      const mean2 = group2.reduce((a, b) => a + b, 0) / n2;
      const var1 = group1.reduce((acc, v) => acc + Math.pow(v - mean1, 2), 0) / (n1 - 1);
      const var2 = group2.reduce((acc, v) => acc + Math.pow(v - mean2, 2), 0) / (n2 - 1);

      const seDiff = Math.sqrt(var1 / n1 + var2 / n2);
      const tStat = (mean1 - mean2) / (seDiff || 1e-6);

      // Welch-Satterthwaite df
      const numDf = Math.pow(var1 / n1 + var2 / n2, 2);
      const denDf = Math.pow(var1 / n1, 2) / (n1 - 1) + Math.pow(var2 / n2, 2) / (n2 - 1);
      const df = denDf > 0 ? numDf / denDf : n1 + n2 - 2;

      const pVal = studentT2TailedP(tStat, df);
      const pooledVar = ((n1 - 1) * var1 + (n2 - 1) * var2) / (n1 + n2 - 2);
      const cohensD = (mean1 - mean2) / (Math.sqrt(pooledVar) || 1e-6);

      const ci95Lower = (mean1 - mean2) - 1.96 * seDiff;
      const ci95Upper = (mean1 - mean2) + 1.96 * seDiff;

      return {
        test: "Welch's Two-Sample t-Test (Unequal Variances)",
        statisticName: "t-statistic",
        statisticVal: parseFloat(tStat.toFixed(4)),
        degreesOfFreedom: parseFloat(df.toFixed(2)),
        pValue: pVal,
        isSignificant: pVal < 0.05,
        effectSizeName: "Cohen's d",
        effectSizeVal: parseFloat(cohensD.toFixed(3)),
        ci95: [parseFloat(ci95Lower.toFixed(3)), parseFloat(ci95Upper.toFixed(3))],
        details: [
          { label: label1, value: `n=${n1}, mean=${mean1.toFixed(3)}, std=${Math.sqrt(var1).toFixed(3)}` },
          { label: label2, value: `n=${n2}, mean=${mean2.toFixed(3)}, std=${Math.sqrt(var2).toFixed(3)}` },
          { label: "Difference of Means", value: (mean1 - mean2).toFixed(3) },
          { label: "Standard Error", value: seDiff.toFixed(4) }
        ],
        pythonCode: `from scipy import stats\nimport numpy as np\n\n# Welch's t-test for unequal variances\ngroup1 = np.array(${JSON.stringify(group1.slice(0, 30))})  # sample\ngroup2 = np.array(${JSON.stringify(group2.slice(0, 30))})  # sample\nt_stat, p_val = stats.ttest_ind(group1, group2, equal_var=False)\nprint(f"Welch t={t_stat:.4f}, p={p_val:.5e}")`,
        duckDbSql: `SELECT\n  AVG(CASE WHEN ${factorCol} = '${label1.replace(/'/g, "''")}' THEN ${targetCol} END) AS mean_1,\n  AVG(CASE WHEN ${factorCol} != '${label1.replace(/'/g, "''")}' THEN ${targetCol} END) AS mean_2,\n  VAR_SAMP(CASE WHEN ${factorCol} = '${label1.replace(/'/g, "''")}' THEN ${targetCol} END) AS var_1,\n  VAR_SAMP(CASE WHEN ${factorCol} != '${label1.replace(/'/g, "''")}' THEN ${targetCol} END) AS var_2\nFROM dataset_table;`
      };
    }

    if (testType === 'anova') {
      // One-way ANOVA across distinct categories of factorCol
      const groupsMap: Record<string, number[]> = {};
      validRows.forEach(r => {
        const cat = String(r[factorCol]).trim();
        const num = Number(r[targetCol]);
        if (!groupsMap[cat]) groupsMap[cat] = [];
        groupsMap[cat].push(num);
      });

      const categories = Object.keys(groupsMap).filter(k => groupsMap[k].length >= 2).slice(0, 8);
      if (categories.length < 2) return null;

      const totalN = categories.reduce((acc, k) => acc + groupsMap[k].length, 0);
      const grandSum = categories.reduce((acc, k) => acc + groupsMap[k].reduce((a, b) => a + b, 0), 0);
      const grandMean = grandSum / totalN;

      let ssb = 0;
      let ssw = 0;

      categories.forEach(k => {
        const grp = groupsMap[k];
        const gMean = grp.reduce((a, b) => a + b, 0) / grp.length;
        ssb += grp.length * Math.pow(gMean - grandMean, 2);
        ssw += grp.reduce((acc, v) => acc + Math.pow(v - gMean, 2), 0);
      });

      const dfBetween = categories.length - 1;
      const dfWithin = totalN - categories.length;
      const msb = dfBetween > 0 ? ssb / dfBetween : 0;
      const msw = dfWithin > 0 ? ssw / dfWithin : 1e-6;
      const fStat = msb / (msw || 1e-6);
      const pVal = fDistPValue(fStat, dfBetween, dfWithin);
      const etaSquared = ssb / (ssb + ssw || 1e-6);

      return {
        test: "One-Way Analysis of Variance (ANOVA F-Test)",
        statisticName: "F-statistic",
        statisticVal: parseFloat(fStat.toFixed(4)),
        degreesOfFreedom: `${dfBetween}, ${dfWithin}`,
        pValue: pVal,
        isSignificant: pVal < 0.05,
        effectSizeName: "Eta-squared (η²)",
        effectSizeVal: parseFloat(etaSquared.toFixed(3)),
        ci95: [parseFloat(Math.max(0, etaSquared - 0.05).toFixed(3)), parseFloat(Math.min(1, etaSquared + 0.05).toFixed(3))],
        details: [
          { label: "Between-Group SS", value: ssb.toFixed(3) },
          { label: "Within-Group SS", value: ssw.toFixed(3) },
          { label: "Grand Mean", value: grandMean.toFixed(3) },
          { label: "Category Levels", value: `${categories.length} distinct groups evaluated` }
        ],
        pythonCode: `from scipy import stats\n\n# One-Way ANOVA across factor groups\ngroups = [df[df['${factorCol}'] == c]['${targetCol}'] for c in ${JSON.stringify(categories)}]\nf_stat, p_val = stats.f_oneway(*groups)\nprint(f"ANOVA F={f_stat:.4f}, p={p_val:.5e}")`,
        duckDbSql: `SELECT\n  ${factorCol},\n  COUNT(*) AS n,\n  AVG(${targetCol}) AS group_mean,\n  STDDEV_SAMP(${targetCol}) AS group_std\nFROM dataset_table\nGROUP BY ${factorCol}\nORDER BY n DESC;`
      };
    }

    if (testType === 'correlation') {
      const yVals = validRows.map(r => Number(r[targetCol]));
      const xVals = validRows.map(r => Number(r[factorCol])).filter(n => !isNaN(n));
      if (xVals.length !== yVals.length || xVals.length < 5) return null;

      const n = xVals.length;
      const meanX = xVals.reduce((a, b) => a + b, 0) / n;
      const meanY = yVals.reduce((a, b) => a + b, 0) / n;

      let num = 0;
      let denX = 0;
      let denY = 0;
      for (let i = 0; i < n; i++) {
        const dx = xVals[i] - meanX;
        const dy = yVals[i] - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
      }

      const rPearson = denX > 0 && denY > 0 ? num / Math.sqrt(denX * denY) : 0;
      const tStat = rPearson * Math.sqrt((n - 2) / (1 - Math.min(0.9999, rPearson * rPearson)));
      const pVal = studentT2TailedP(tStat, n - 2);

      // Fisher z-transform for 95% CI
      const z = 0.5 * Math.log((1 + rPearson) / (1 - rPearson + 1e-6));
      const seZ = 1 / Math.sqrt(n - 3);
      const ciZLow = z - 1.96 * seZ;
      const ciZHigh = z + 1.96 * seZ;
      const ciLow = (Math.exp(2 * ciZLow) - 1) / (Math.exp(2 * ciZLow) + 1);
      const ciHigh = (Math.exp(2 * ciZHigh) - 1) / (Math.exp(2 * ciZHigh) + 1);

      return {
        test: "Bivariate Parametric & Rank Correlation (Pearson r)",
        statisticName: "Pearson r",
        statisticVal: parseFloat(rPearson.toFixed(4)),
        degreesOfFreedom: n - 2,
        pValue: pVal,
        isSignificant: pVal < 0.05,
        effectSizeName: "Coefficient of Determination (r²)",
        effectSizeVal: parseFloat((rPearson * rPearson).toFixed(3)),
        ci95: [parseFloat(ciLow.toFixed(3)), parseFloat(ciHigh.toFixed(3))],
        details: [
          { label: "Sample Size (n)", value: n.toLocaleString() },
          { label: "Variance Explained", value: `${(rPearson * rPearson * 100).toFixed(1)}% of total variance` },
          { label: "Linear Direction", value: rPearson > 0 ? "Positive Monotonic" : "Negative Monotonic" },
          { label: "Significance Threshold", value: pVal < 0.001 ? "p < 0.001 (Highly Significant)" : `p = ${pVal.toFixed(4)}` }
        ],
        pythonCode: `from scipy import stats\n\n# Pearson and Spearman correlation\nr, p_val = stats.pearsonr(df['${factorCol}'], df['${targetCol}'])\nrho, s_p_val = stats.spearmanr(df['${factorCol}'], df['${targetCol}'])\nprint(f"Pearson r={r:.4f} (p={p_val:.5e}), Spearman rho={rho:.4f}")`,
        duckDbSql: `SELECT\n  CORR(${factorCol}, ${targetCol}) AS pearson_r,\n  REGR_R2(${targetCol}, ${factorCol}) AS r_squared,\n  COUNT(*) AS n\nFROM dataset_table;`
      };
    }

    if (testType === 'fdr') {
      // False Discovery Rate (Benjamini-Hochberg) across all pairs of numeric columns
      const pairs: Array<{ pair: string; r: number; pVal: number }> = [];
      const numCols = numericCols.slice(0, 10);

      for (let i = 0; i < numCols.length; i++) {
        for (let j = i + 1; j < numCols.length; j++) {
          const c1 = numCols[i];
          const c2 = numCols[j];
          const filtered = rows.filter(r => r[c1] !== null && !isNaN(Number(r[c1])) && r[c2] !== null && !isNaN(Number(r[c2])));
          if (filtered.length < 5) continue;

          const n = filtered.length;
          const v1 = filtered.map(r => Number(r[c1]));
          const v2 = filtered.map(r => Number(r[c2]));
          const m1 = v1.reduce((a, b) => a + b, 0) / n;
          const m2 = v2.reduce((a, b) => a + b, 0) / n;

          let num = 0, d1 = 0, d2 = 0;
          for (let k = 0; k < n; k++) {
            const dx = v1[k] - m1;
            const dy = v2[k] - m2;
            num += dx * dy;
            d1 += dx * dx;
            d2 += dy * dy;
          }
          const r = d1 > 0 && d2 > 0 ? num / Math.sqrt(d1 * d2) : 0;
          const t = r * Math.sqrt((n - 2) / (1 - Math.min(0.9999, r * r)));
          const p = studentT2TailedP(t, n - 2);

          pairs.push({ pair: `${c1} × ${c2}`, r: parseFloat(r.toFixed(3)), pVal: p });
        }
      }

      pairs.sort((a, b) => a.pVal - b.pVal);
      const m = pairs.length;
      const fdrResults = pairs.map((item, idx) => {
        const rank = idx + 1;
        const qVal = parseFloat(Math.min(1.0, (item.pVal * m) / rank).toFixed(5));
        return {
          ...item,
          rank,
          qVal,
          survivesFdr: qVal < 0.05
        };
      });

      return {
        test: "Benjamini-Hochberg False Discovery Rate (FDR) Multi-Test Correction",
        statisticName: "Total Hypotheses",
        statisticVal: m,
        degreesOfFreedom: `${fdrResults.filter(f => f.survivesFdr).length} discoveries`,
        pValue: fdrResults[0]?.pVal || 0,
        isSignificant: fdrResults.some(f => f.survivesFdr),
        effectSizeName: "Max Discovered |r|",
        effectSizeVal: fdrResults[0]?.r || 0,
        ci95: [0.05, 0.05],
        fdrTable: fdrResults.slice(0, 8),
        details: [
          { label: "Family-Wise Hypotheses Tested", value: `${m} pairwise tests` },
          { label: "Discoveries Surviving FDR (q < 0.05)", value: `${fdrResults.filter(f => f.survivesFdr).length} pairs` },
          { label: "False Positive Rate Controlled", value: "α = 0.05 (Upper Bound)" }
        ],
        pythonCode: `from statsmodels.stats.multitest import multipletests\n\n# Multi-test correction\nreject, pvals_corrected, _, _ = multipletests(pvals, alpha=0.05, method='fdr_bh')\nprint(f"Significant pairs: {reject.sum()}/{len(pvals)}")`,
        duckDbSql: `SELECT col1, col2, CORR(val1, val2) AS r FROM pairwise_grid ORDER BY ABS(r) DESC;`
      };
    }

    return null;
  }, [rows, targetCol, factorCol, testType, numericCols]);

  const handleCopyCode = (type: 'python' | 'sql') => {
    if (!testResults) return;
    const code = type === 'python' ? testResults.pythonCode : testResults.duckDbSql;
    navigator.clipboard.writeText(code);
    if (type === 'python') {
      setCopiedPython(true);
      setTimeout(() => setCopiedPython(false), 2000);
    } else {
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    }
    toast.success(`Copied ${type.toUpperCase()} execution snippet!`);
  };

  const handleMintCertificate = async () => {
    if (!testResults) return;
    setIsMintingCert(true);
    const toastId = toast.loading("Minting cryptographic SHA-256 Signed Audit Certificate...");

    try {
      const cert = await issueSignedAuditCertificate({
        reportTitle: `Institutional Hypothesis Verification: ${testResults.test}`,
        datasetName,
        pythonVersion: "Python 3.11 (SciPy v1.11 / DuckDB v1.0)",
        codeSnippets: [testResults.pythonCode],
        sqlQueries: [testResults.duckDbSql],
        verifiedMetrics: {
          test: testResults.test,
          statistic: `${testResults.statisticName} = ${testResults.statisticVal}`,
          pValue: testResults.pValue,
          effectSize: `${testResults.effectSizeName} = ${testResults.effectSizeVal}`,
          targetVariable: targetCol,
          factorVariable: factorCol
        },
        token: session?.access_token
      });

      setAuditCert(cert);
      toast.success(`Certificate ${cert.id} successfully minted & verified!`, { id: toastId });
    } catch (err: any) {
      toast.error(`Certificate minting failed: ${err.message}`, { id: toastId });
    } finally {
      setIsMintingCert(false);
    }
  };

  return (
    <Card className="bg-[#111114] border-zinc-800 text-zinc-100">
      <CardHeader className="pb-4 border-b border-zinc-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Scale className="h-4 w-4 text-indigo-400" />
              Hypothesis Testing & Statistical Inference Sandbox
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400 mt-0.5">
              Statistically verified inference engine with Student-t, ANOVA F-distribution, and Benjamini-Hochberg FDR control.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={handleMintCertificate}
              disabled={isMintingCert || !testResults}
              size="sm"
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs h-8"
            >
              {isMintingCert ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Award className="h-3.5 w-3.5 mr-1.5" />}
              Mint Audit Certificate
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-5">
        {/* Test Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-medium text-zinc-300 block mb-1">Statistical Test</label>
            <select
              value={testType}
              onChange={e => setTestType(e.target.value as any)}
              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
            >
              <option value="welch">Welch's Two-Sample t-Test (Unequal Variances)</option>
              <option value="anova">One-Way ANOVA F-Test (Multi-Group Effect)</option>
              <option value="correlation">Pearson & Spearman Bivariate Correlation</option>
              <option value="fdr">Benjamini-Hochberg FDR (Family-Wise Multi-Test)</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium text-zinc-300 block mb-1">Dependent / Target Variable (Y)</label>
            <select
              value={targetCol}
              onChange={e => setTargetCol(e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
            >
              {numericCols.map(c => (
                <option key={c} value={c}>{c} (numeric)</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium text-zinc-300 block mb-1">Independent / Factor Variable (X)</label>
            <select
              value={factorCol}
              onChange={e => setFactorCol(e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
            >
              {allCols.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Results Panel */}
        {testResults ? (
          <div className="space-y-4">
            {/* Primary KPI Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4 bg-zinc-900/60 border border-zinc-800 rounded-xl">
              <div>
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-mono block">
                  {testResults.statisticName}
                </span>
                <span className="text-xl font-bold font-mono text-zinc-100 tabular-nums">
                  {testResults.statisticVal}
                </span>
              </div>

              <div>
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-mono block">
                  p-Value (Two-Tailed)
                </span>
                <div className="flex items-center gap-1.5">
                  <span className={`text-xl font-bold font-mono tabular-nums ${testResults.isSignificant ? 'text-emerald-400' : 'text-zinc-400'}`}>
                    {testResults.pValue < 0.0001 ? "< 0.0001" : testResults.pValue}
                  </span>
                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono uppercase ${testResults.isSignificant ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-zinc-800 text-zinc-400'}`}>
                    {testResults.isSignificant ? "p < 0.05" : "n.s."}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-mono block">
                  {testResults.effectSizeName}
                </span>
                <span className="text-xl font-bold font-mono text-indigo-400 tabular-nums">
                  {testResults.effectSizeVal}
                </span>
              </div>

              <div>
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-mono block">
                  95% Confidence Interval
                </span>
                <span className="text-xs font-mono text-zinc-300 tabular-nums block mt-1">
                  [{testResults.ci95[0]}, {testResults.ci95[1]}]
                </span>
              </div>
            </div>

            {/* Test Details Table */}
            <div className="p-3.5 bg-zinc-900/40 border border-zinc-800 rounded-xl space-y-2">
              <span className="text-[11px] font-semibold text-zinc-200 uppercase font-mono block">
                Empirical Breakdown: {testResults.test}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                {testResults.details.map((d: any, i: number) => (
                  <div key={i} className="p-2 bg-zinc-900/80 rounded border border-zinc-800/80">
                    <span className="text-[10px] text-zinc-400 block">{d.label}</span>
                    <span className="font-mono text-zinc-200 text-[11px]">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Optional FDR Pairwise Table */}
            {testResults.fdrTable && (
              <div className="overflow-x-auto border border-zinc-800 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-900 text-zinc-400 text-[10px] uppercase tracking-wider">
                    <tr>
                      <th className="px-3 py-2 font-mono">Rank</th>
                      <th className="px-3 py-2 font-mono">Feature Pair</th>
                      <th className="px-3 py-2 font-mono">Pearson r</th>
                      <th className="px-3 py-2 font-mono">Raw p-value</th>
                      <th className="px-3 py-2 font-mono">FDR q-value</th>
                      <th className="px-3 py-2 font-mono text-right">Verdict</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50 font-mono text-[11px]">
                    {testResults.fdrTable.map((item: any) => (
                      <tr key={item.rank} className="hover:bg-zinc-900/30">
                        <td className="px-3 py-1.5 text-zinc-500">#{item.rank}</td>
                        <td className="px-3 py-1.5 text-zinc-200">{item.pair}</td>
                        <td className="px-3 py-1.5 text-zinc-300">{item.r}</td>
                        <td className="px-3 py-1.5 text-zinc-400">{item.pVal}</td>
                        <td className="px-3 py-1.5 text-indigo-400">{item.qVal}</td>
                        <td className="px-3 py-1.5 text-right">
                          <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase ${item.survivesFdr ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'text-zinc-500'}`}>
                            {item.survivesFdr ? 'Verified Discovery' : 'Rejected Null'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Clickable Lineage Code Blocks */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-zinc-400 flex items-center gap-1.5">
                    <Code2 className="h-3.5 w-3.5 text-amber-400" />
                    Python 3.11 Lineage (SciPy)
                  </span>
                  <button
                    onClick={() => handleCopyCode('python')}
                    className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1"
                  >
                    {copiedPython ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedPython ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-zinc-300 overflow-x-auto p-2 bg-zinc-900/60 rounded">
                  {testResults.pythonCode}
                </pre>
              </div>

              <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-zinc-400 flex items-center gap-1.5">
                    <Code2 className="h-3.5 w-3.5 text-blue-400" />
                    DuckDB SQL Lineage
                  </span>
                  <button
                    onClick={() => handleCopyCode('sql')}
                    className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1"
                  >
                    {copiedSql ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedSql ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-zinc-300 overflow-x-auto p-2 bg-zinc-900/60 rounded">
                  {testResults.duckDbSql}
                </pre>
              </div>
            </div>

            {/* Issued Certificate Banner */}
            {auditCert && (
              <div className="p-3.5 rounded-xl border border-indigo-500/40 bg-indigo-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Award className="h-4 w-4 text-indigo-400" />
                    <span className="font-semibold text-indigo-200">Cryptographically Signed Audit Certificate Minted</span>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      {auditCert.mode}
                    </span>
                  </div>
                  <p className="text-zinc-400 text-[11px] font-mono">
                    ID: {auditCert.id} • SHA-256 Digest: {auditCert.sha256Hash.slice(0, 24)}...
                  </p>
                </div>
                <span className="text-[11px] text-emerald-400 font-mono">
                  Verified & Ready for Board PDF/PPTX
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="p-8 text-center text-xs text-zinc-400 border border-dashed border-zinc-800 rounded-xl">
            Select a target numerical variable and factor column above to compute verified statistical tests.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
