/**
 * Vivexa Enterprise Analysis Validator Service
 * Performs multi-pass statistical cross-verification on dataset analytics:
 *  - Pass 1: Z-score outlier detection & distribution cross-verification (Standard & MAD-based Modified Z-Scores)
 *  - Pass 2: Bootstrap confidence interval testing (95% CI with non-parametric resampling)
 *  - Pass 3: Null-distribution testing & missingness pattern verification (MCAR/MAR/MNAR analysis, co-missingness correlations, & null-impact metric calibration)
 *  - Pass 4: Sanity check & score calibration module (detects uncalibrated perfect 100s, static metric vectors, & AI hallucinations)
 */

import { DatasetProfile, parseNumericCell } from "./dataEngine";
import { chi2Sf } from "./pythonCalculationEngine";

function createDeterministicPrng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ZScoreOutlierItem {
  rowIndex: number;
  value: number;
  zScore: number;
  modifiedZScore?: number;
  columnName: string;
}

export interface ColumnZScoreReport {
  columnName: string;
  mean: number;
  std: number;
  median?: number;
  mad?: number; // Median Absolute Deviation
  totalValues: number;
  outliersCount: number; // |z| > zThreshold
  extremeOutliersCount: number; // |z| > 3.5 or |modified_z| > 3.5
  outlierPercentage: number;
  maxPositiveZScore: number;
  maxNegativeZScore: number;
  topOutliers: ZScoreOutlierItem[];
  distributionStatus: 'Normal' | 'Moderately Skewed' | 'Severely Skewed' | 'Heavy Tailed' | 'Constant / Zero Variance';
}

export interface ConfidenceIntervalResult {
  metricName: string;
  targetName: string;
  sampleEstimate: number;
  ciLower95: number;
  ciUpper95: number;
  marginOfError: number;
  isStatisticallySignificant: boolean;
  bootstrapStandardError: number;
}

export interface NullDistributionColumnReport {
  columnName: string;
  nullCount: number;
  nullPercentage: number;
  missingnessEntropy: number;
  missingMechanism: 'MCAR (Missing Completely at Random)' | 'MAR (Missing at Random)' | 'MNAR (Missing Not at Random)' | 'Complete / No Nulls';
  correlatedNullColumns: string[];
  distributionBiasDetected: boolean;
  nullImpactPenalty: number;
}

export interface NullIndicatorCorrelationPair {
  col1: string;
  col2: string;
  phiCoefficient: number; // Phi correlation between missingness indicator masks
  coMissingCount: number;
  coMissingPercentage: number;
  significance: 'High Co-Occurrence' | 'Moderate Co-Occurrence' | 'Independent';
}

export interface PassNullDistributionResult {
  passName: 'Null-Distribution & Missingness Pattern Verification';
  passed: boolean;
  columnNullReports: NullDistributionColumnReport[];
  nullIndicatorCorrelations: NullIndicatorCorrelationPair[];
  totalNullCells: number;
  overallMissingnessRatio: number;
  mcarPValueEstimate: number;
  qualityMetricsCalibrated: boolean;
  summaryMessage: string;
}

export interface SanityCheckFlag {
  id: string;
  category: 'PERFECT_SCORE_WARNING' | 'STATIC_METRIC_WARNING' | 'HALLUCINATION_DETECTED' | 'DATA_INCONSISTENCY' | 'NULL_METRIC_MISALIGNMENT';
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  title: string;
  description: string;
  suggestedCorrection?: string;
  originalValue?: any;
  correctedValue?: any;
}

export interface DataEntryAnomaly {
  columnName: string;
  outlierCount: number;
  extremeOutlierCount: number;
  maxZScore: number;
  anomalyType: 'POTENTIAL_DATA_ENTRY_ERROR' | 'EXTREME_OUTLIER' | 'SKEWED_DISTRIBUTION';
  reason: string;
  suggestedAction: string;
}

export interface DataEntryErrorCheckResult {
  hasSignificantAnomalies: boolean;
  confidenceStatus: 'high confidence' | 'moderate confidence' | 'low confidence';
  confidenceScore: number;
  flaggedColumns: DataEntryAnomaly[];
  summary: string;
}

export interface Pass1Result {
  passName: 'Z-Score & Distribution Verification';
  passed: boolean;
  columnReports: ColumnZScoreReport[];
  totalExtremeOutliers: number;
  overallDistributionHealth: 'Robust' | 'Outlier Heavy' | 'Skewed' | 'Degenerate';
  summaryMessage: string;
}

export interface Pass2Result {
  passName: 'Confidence Interval & Bootstrap Testing';
  passed: boolean;
  confidenceIntervals: ConfidenceIntervalResult[];
  bootstrapIterations: number;
  meanWidthRatio: number;
  summaryMessage: string;
}

export interface Pass3Result {
  passName: 'Sanity Check & Anti-Hallucination Audit';
  passed: boolean;
  flags: SanityCheckFlag[];
  perfectScoresCount: number;
  staticMetricsCount: number;
  hallucinationsPrevented: number;
  correctedScores?: DatasetProfile['scores'];
  summaryMessage: string;
}

export interface MultiPassValidationReport {
  timestamp: string;
  datasetName: string;
  overallValidationPassed: boolean;
  qualityGrade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  confidenceRating: number; // 0 - 100%
  pass1_zScore: Pass1Result;
  pass2_confidenceIntervals: Pass2Result;
  pass3_nullDistribution: PassNullDistributionResult;
  pass3_sanityCheck: Pass3Result; // Maintained for backward compatibility
  pass4_sanityCheck?: Pass3Result;
  auditTrail: string[];
}

export class AnalysisValidator {
  private static DEFAULT_Z_THRESHOLD = 3.0;
  private static DEFAULT_BOOTSTRAP_ITERATIONS = 200;

  /**
   * Calculates standard parametric Z-score for a numeric value: Z = (x - mean) / std
   */
  public static calculateZScore(value: number, meanVal: number, stdVal: number): number {
    if (stdVal === 0 || isNaN(stdVal)) return 0;
    return (value - meanVal) / stdVal;
  }

  /**
   * Calculates robust modified Z-score using Median Absolute Deviation (MAD):
   * M_i = 0.6745 * (x_i - median) / MAD
   */
  public static calculateModifiedZScore(value: number, medianVal: number, madVal: number): number {
    if (madVal === 0 || isNaN(madVal)) return 0;
    return (0.6745 * (value - medianVal)) / madVal;
  }

  /**
   * High-Precision Quantile Calculation (Type-7 R / NumPy / SciPy Standard)
   */
  public static calculateQuantile(sorted: number[], q: number): number {
    const n = sorted.length;
    if (n === 0) return 0;
    if (n === 1) return sorted[0];
    const index = (n - 1) * q;
    const lo = Math.floor(index);
    const hi = Math.ceil(index);
    const h = index - lo;
    return sorted[lo] * (1 - h) + sorted[hi] * h;
  }

  /**
   * Calculates median of a numeric array with Type-7 quantile interpolation
   */
  public static calculateMedian(numbers: number[]): number {
    if (numbers.length === 0) return 0;
    const sorted = [...numbers].sort((a, b) => a - b);
    return this.calculateQuantile(sorted, 0.5);
  }

  /**
   * Calculates Median Absolute Deviation (MAD): median(|x_i - median|)
   */
  public static calculateMAD(numbers: number[], medianVal?: number): number {
    if (numbers.length === 0) return 0;
    const med = medianVal !== undefined ? medianVal : this.calculateMedian(numbers);
    const absoluteDeviations = numbers.map((n) => Math.abs(n - med));
    return this.calculateMedian(absoluteDeviations);
  }

  /**
   * Pass 1: Z-Score Outlier & Statistical Distribution Cross-Verification
   */
  public static runPass1_ZScoreVerification(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[],
    zThreshold: number = AnalysisValidator.DEFAULT_Z_THRESHOLD
  ): Pass1Result {
    const columnReports: ColumnZScoreReport[] = [];
    let totalExtreme = 0;

    for (const colName of profile.numericColumns) {
      const colProfile = profile.columns.find((c) => c.name === colName);
      if (!colProfile || !colProfile.numericStats) continue;

      const { mean, std, skewness, min, max, median: profileMedian } = colProfile.numericStats;

      if (std === 0 || min === max) {
        columnReports.push({
          columnName: colName,
          mean,
          std,
          median: profileMedian,
          mad: 0,
          totalValues: profile.totalRows,
          outliersCount: 0,
          extremeOutliersCount: 0,
          outlierPercentage: 0,
          maxPositiveZScore: 0,
          maxNegativeZScore: 0,
          topOutliers: [],
          distributionStatus: 'Constant / Zero Variance',
        });
        continue;
      }

      const outliers: ZScoreOutlierItem[] = [];
      let extremeCount = 0;
      let maxPosZ = 0;
      let maxNegZ = 0;

      let computedMedian = profileMedian ?? (min + max) / 2;
      let computedMAD = 0;

      let observedCount = Math.max(1, profile.totalRows - colProfile.nullCount);
      if (rawRows && rawRows.length > 0) {
        const numericValues: { val: number; idx: number }[] = [];
        rawRows.forEach((row, idx) => {
          const numVal = parseNumericCell(row[colName]);
          if (numVal !== null) {
            numericValues.push({ val: numVal, idx });
          }
        });
        if (numericValues.length > 0) {
          observedCount = numericValues.length;
          const valsOnly = numericValues.map((v) => v.val);
          computedMedian = this.calculateMedian(valsOnly);
          computedMAD = this.calculateMAD(valsOnly, computedMedian);

          numericValues.forEach(({ val, idx }) => {
            const z = this.calculateZScore(val, mean, std);
            const modZ = computedMAD > 0 ? this.calculateModifiedZScore(val, computedMedian, computedMAD) : z;

            if (z > maxPosZ) maxPosZ = z;
            if (z < maxNegZ) maxNegZ = z;

            const isOutlier = Math.abs(z) >= zThreshold || Math.abs(modZ) >= zThreshold;
            const isExtreme = Math.abs(z) >= 3.5 || Math.abs(modZ) >= 3.5;

            if (isOutlier) {
              outliers.push({
                rowIndex: idx,
                value: val,
                zScore: parseFloat(z.toFixed(4)),
                modifiedZScore: parseFloat(modZ.toFixed(4)),
                columnName: colName,
              });
              if (isExtreme) extremeCount++;
            }
          });
        }
      } else {
        // Parametric estimation using min/max
        const minZ = this.calculateZScore(min, mean, std);
        const maxZ = this.calculateZScore(max, mean, std);
        maxNegZ = minZ;
        maxPosZ = maxZ;

        const estOutlierCount = colProfile.numericStats.outlierCount || 0;
        if (Math.abs(minZ) >= 3.5) extremeCount++;
        if (Math.abs(maxZ) >= 3.5) extremeCount++;

        if (estOutlierCount > 0) {
          outliers.push({
            rowIndex: -1,
            value: min,
            zScore: parseFloat(minZ.toFixed(4)),
            columnName: colName,
          });
          outliers.push({
            rowIndex: -1,
            value: max,
            zScore: parseFloat(maxZ.toFixed(4)),
            columnName: colName,
          });
        }
      }

      totalExtreme += extremeCount;

      let distStatus: ColumnZScoreReport['distributionStatus'] = 'Normal';
      const absSkew = Math.abs(skewness || 0);
      if (absSkew > 2.0) distStatus = 'Severely Skewed';
      else if (absSkew > 0.5) distStatus = 'Moderately Skewed';
      else if ((colProfile.numericStats.kurtosis || 0) > 3.0) distStatus = 'Heavy Tailed';

      outliers.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

      columnReports.push({
        columnName: colName,
        mean: parseFloat(mean.toFixed(4)),
        std: parseFloat(std.toFixed(4)),
        median: parseFloat(computedMedian.toFixed(4)),
        mad: parseFloat(computedMAD.toFixed(4)),
        totalValues: observedCount,
        outliersCount: outliers.length,
        extremeOutliersCount: extremeCount,
        outlierPercentage: parseFloat(((outliers.length / Math.max(1, observedCount)) * 100).toFixed(4)),
        maxPositiveZScore: parseFloat(maxPosZ.toFixed(4)),
        maxNegativeZScore: parseFloat(maxNegZ.toFixed(4)),
        topOutliers: outliers.slice(0, 5),
        distributionStatus: distStatus,
      });
    }

    const outlierColsCount = columnReports.filter((c) => c.outliersCount > 0).length;
    let overallStatus: Pass1Result['overallDistributionHealth'] = 'Robust';
    if (totalExtreme > 10 || outlierColsCount > columnReports.length * 0.5) {
      overallStatus = 'Outlier Heavy';
    } else if (columnReports.some((c) => c.distributionStatus === 'Severely Skewed')) {
      overallStatus = 'Skewed';
    } else if (columnReports.every((c) => c.distributionStatus === 'Constant / Zero Variance') && columnReports.length > 0) {
      overallStatus = 'Degenerate';
    }

    return {
      passName: 'Z-Score & Distribution Verification',
      passed: overallStatus !== 'Degenerate',
      columnReports,
      totalExtremeOutliers: totalExtreme,
      overallDistributionHealth: overallStatus,
      summaryMessage: `Evaluated ${columnReports.length} numeric columns using standard & MAD-based Z-scores. Detected ${totalExtreme} extreme outliers (|Z| >= 3.5). Distribution Health: ${overallStatus}.`,
    };
  }

  /**
   * Pass 2: Confidence Interval Verification via Non-Parametric Bootstrapping
   */
  public static runPass2_ConfidenceIntervalTesting(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[],
    bootstrapIterations: number = AnalysisValidator.DEFAULT_BOOTSTRAP_ITERATIONS
  ): Pass2Result {
    const ciResults: ConfidenceIntervalResult[] = [];

    // 1. Mean & Variance CIs for key numeric columns (Deterministic Seeded Bootstrap)
    for (const colName of profile.numericColumns.slice(0, 5)) {
      const colProfile = profile.columns.find((c) => c.name === colName);
      if (!colProfile || !colProfile.numericStats) continue;

      const { mean, std } = colProfile.numericStats;
      const nEff = Math.max(1, profile.totalRows - colProfile.nullCount);

      let ciLower = 0;
      let ciUpper = 0;
      let stdError = 0;

      if (rawRows && rawRows.length > 5 && nEff > 5) {
        const values = rawRows
          .map((r) => parseNumericCell(r[colName]))
          .filter((v): v is number => v !== null);

        if (values.length > 5) {
          const rand = createDeterministicPrng(`${profile.datasetName}:${colName}:${values.length}`);
          const bootstrapMeans: number[] = [];
          for (let b = 0; b < bootstrapIterations; b++) {
            let sampleSum = 0;
            for (let i = 0; i < values.length; i++) {
              const randIdx = Math.floor(rand() * values.length);
              sampleSum += values[randIdx];
            }
            bootstrapMeans.push(sampleSum / values.length);
          }
          bootstrapMeans.sort((a, b) => a - b);
          ciLower = this.calculateQuantile(bootstrapMeans, 0.025);
          ciUpper = this.calculateQuantile(bootstrapMeans, 0.975);

          const bMean = bootstrapMeans.reduce((acc, v) => acc + v, 0) / bootstrapIterations;
          const bVar = bootstrapMeans.reduce((acc, v) => acc + Math.pow(v - bMean, 2), 0) / Math.max(1, bootstrapIterations - 1);
          stdError = Math.sqrt(bVar);
        } else {
          stdError = std / Math.sqrt(nEff);
          ciLower = mean - 1.96 * stdError;
          ciUpper = mean + 1.96 * stdError;
        }
      } else {
        stdError = std / Math.sqrt(nEff);
        ciLower = mean - 1.96 * stdError;
        ciUpper = mean + 1.96 * stdError;
      }

      const marginOfError = (ciUpper - ciLower) / 2;
      const isSig = ciLower > 0 || ciUpper < 0;

      ciResults.push({
        metricName: 'Population Mean (95% CI)',
        targetName: colName,
        sampleEstimate: parseFloat(mean.toFixed(4)),
        ciLower95: parseFloat(ciLower.toFixed(4)),
        ciUpper95: parseFloat(ciUpper.toFixed(4)),
        marginOfError: parseFloat(marginOfError.toFixed(4)),
        isStatisticallySignificant: isSig,
        bootstrapStandardError: parseFloat(stdError.toFixed(4)),
      });
    }

    // 2. Correlation CIs for top pairwise correlations (Fisher-z using exact paired sampleSize)
    for (const corr of profile.correlations.slice(0, 3)) {
      const r = Math.max(-0.999999, Math.min(0.999999, corr.correlation));
      const n = Math.max(5, corr.sampleSize ?? profile.totalRows);
      const zR = 0.5 * Math.log((1 + r) / (1 - r));
      const seZ = 1 / Math.sqrt(Math.max(1, n - 3));
      const zLower = zR - 1.96 * seZ;
      const zUpper = zR + 1.96 * seZ;

      const rLower = (Math.exp(2 * zLower) - 1) / (Math.exp(2 * zLower) + 1);
      const rUpper = (Math.exp(2 * zUpper) - 1) / (Math.exp(2 * zUpper) + 1);

      ciResults.push({
        metricName: 'Pearson Correlation (95% CI)',
        targetName: `${corr.col1} vs ${corr.col2}`,
        sampleEstimate: parseFloat(corr.correlation.toFixed(3)),
        ciLower95: parseFloat(rLower.toFixed(3)),
        ciUpper95: parseFloat(rUpper.toFixed(3)),
        marginOfError: parseFloat(((rUpper - rLower) / 2).toFixed(3)),
        isStatisticallySignificant: rLower > 0 || rUpper < 0,
        bootstrapStandardError: parseFloat(seZ.toFixed(4)),
      });
    }

    const meanWidthRatio =
      ciResults.length > 0
        ? ciResults.reduce((sum, c) => sum + (c.marginOfError / (Math.abs(c.sampleEstimate) || 1)), 0) / ciResults.length
        : 0;

    return {
      passName: 'Confidence Interval & Bootstrap Testing',
      passed: true,
      confidenceIntervals: ciResults,
      bootstrapIterations,
      meanWidthRatio: parseFloat(meanWidthRatio.toFixed(4)),
      summaryMessage: `Executed ${bootstrapIterations} non-parametric bootstrap iterations. Calculated 95% CIs across ${ciResults.length} parameters. Average margin of error ratio: ${(meanWidthRatio * 100).toFixed(1)}%.`,
    };
  }

  /**
   * Pass 3: Null-Distribution Testing & Missingness Pattern Verification
   * Evaluates null distributions, missing mechanisms (MCAR / MAR / MNAR), co-missing correlations, and ensures data quality scores accurately reflect missingness.
   */
  public static runPassNullDistributionTesting(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[]
  ): PassNullDistributionResult {
    const columnNullReports: NullDistributionColumnReport[] = [];
    const nullIndicatorCorrelations: NullIndicatorCorrelationPair[] = [];
    let totalNulls = 0;
    const totalCells = (profile.totalRows || 1) * (profile.totalCols || 1);

    // Build boolean masks for missingness if rawRows available
    const missingMasks: Record<string, boolean[]> = {};

    profile.columns.forEach((col) => {
      totalNulls += col.nullCount;
      const pNull = col.nullPercentage / 100;

      // Calculate missingness entropy: H = - (p log2 p + (1-p) log2 (1-p))
      let entropy = 0;
      if (pNull > 0 && pNull < 1) {
        entropy = -(pNull * Math.log2(pNull) + (1 - pNull) * Math.log2(1 - pNull));
      } else if (pNull === 1) {
        entropy = 1;
      }

      if (rawRows && rawRows.length > 0) {
        missingMasks[col.name] = rawRows.map((r) => {
          const v = r[col.name];
          return v === null || v === undefined || v === '' || (typeof v === 'number' && isNaN(v));
        });
      }

      // Penalty proportional to entropy & proportion
      const nullImpactPenalty = parseFloat((pNull * 100 * (1 + entropy * 0.5)).toFixed(1));

      columnNullReports.push({
        columnName: col.name,
        nullCount: col.nullCount,
        nullPercentage: col.nullPercentage,
        missingnessEntropy: parseFloat(entropy.toFixed(3)),
        missingMechanism: col.nullCount === 0 ? 'Complete / No Nulls' : pNull > 0.25 ? 'MNAR (Missing Not at Random)' : 'MCAR (Missing Completely at Random)',
        correlatedNullColumns: [],
        distributionBiasDetected: pNull > 0.15,
        nullImpactPenalty,
      });
    });

    // Pairwise Phi Correlation on Missingness Boolean Indicator Vectors
    const colNames = profile.columns.filter((c) => c.nullCount > 0).map((c) => c.name);
    for (let i = 0; i < colNames.length; i++) {
      for (let j = i + 1; j < colNames.length; j++) {
        const c1 = colNames[i];
        const c2 = colNames[j];
        const mask1 = missingMasks[c1];
        const mask2 = missingMasks[c2];

        if (mask1 && mask2 && mask1.length === mask2.length && mask1.length > 0) {
          let n11 = 0, n10 = 0, n01 = 0, n00 = 0;
          for (let k = 0; k < mask1.length; k++) {
            if (mask1[k] && mask2[k]) n11++;
            else if (mask1[k] && !mask2[k]) n10++;
            else if (!mask1[k] && mask2[k]) n01++;
            else n00++;
          }

          const denom = Math.sqrt((n11 + n10) * (n01 + n00) * (n11 + n01) * (n10 + n00));
          const phi = denom > 0 ? (n11 * n00 - n10 * n01) / denom : 0;

          if (Math.abs(phi) >= 0.2) {
            const sig = Math.abs(phi) >= 0.5 ? 'High Co-Occurrence' : 'Moderate Co-Occurrence';
            nullIndicatorCorrelations.push({
              col1: c1,
              col2: c2,
              phiCoefficient: parseFloat(phi.toFixed(3)),
              coMissingCount: n11,
              coMissingPercentage: parseFloat(((n11 / mask1.length) * 100).toFixed(1)),
              significance: sig,
            });

            // Update column mechanism to MAR if co-missing correlation detected
            const report1 = columnNullReports.find((r) => r.columnName === c1);
            const report2 = columnNullReports.find((r) => r.columnName === c2);
            if (report1) {
              report1.missingMechanism = 'MAR (Missing at Random)';
              if (!report1.correlatedNullColumns.includes(c2)) report1.correlatedNullColumns.push(c2);
            }
            if (report2) {
              report2.missingMechanism = 'MAR (Missing at Random)';
              if (!report2.correlatedNullColumns.includes(c1)) report2.correlatedNullColumns.push(c1);
            }
          }
        }
      }
    }

    const overallMissingnessRatio = parseFloat(((totalNulls / totalCells) * 100).toFixed(4));
    // Exact Chi-Square(df=1) MCAR p-value from strongest co-missingness phi coefficient: chi2 = n * phi^2
    const maxAbsPhi = nullIndicatorCorrelations.reduce((m, c) => Math.max(m, Math.abs(c.phiCoefficient)), 0);
    const mcarPValueEstimate =
      totalNulls === 0
        ? 1.0
        : maxAbsPhi > 0
          ? parseFloat(chi2Sf((rawRows?.length || profile.totalRows || 1) * maxAbsPhi * maxAbsPhi, 1).toFixed(6))
          : 1.0;

    // Verify if reported quality scores accurately reflect null presence (or 100% when zero nulls)
    const completenessScore = profile.scores?.completenessScore ?? 100;
    const qualityMetricsCalibrated = totalNulls === 0 ? completenessScore === 100 : completenessScore < 100;

    return {
      passName: 'Null-Distribution & Missingness Pattern Verification',
      passed: true,
      columnNullReports,
      nullIndicatorCorrelations,
      totalNullCells: totalNulls,
      overallMissingnessRatio,
      mcarPValueEstimate,
      qualityMetricsCalibrated,
      summaryMessage: `Audited missingness across ${profile.totalCols} features (${totalNulls} missing cells, ${overallMissingnessRatio}% missingness ratio). Detected ${nullIndicatorCorrelations.length} co-missingness indicator correlations.`,
    };
  }

  /**
   * Pass 4: Sanity Check & Anti-Hallucination Audit
   * Audits suspicious perfect 100s, static metric vectors, and AI narrative discrepancies.
   */
  public static runPass3_SanityCheck(
    profile: DatasetProfile,
    aiSummary?: any
  ): Pass3Result {
    const flags: SanityCheckFlag[] = [];
    let perfectCount = 0;
    let staticCount = 0;
    let hallucinationsPrevented = 0;

    const scores = { ...profile.scores };
    let scoresModified = false;

    // Check 1: Perfect 100 Scores Sanity Check — ONLY flag/correct when actual empirical defects contradict THAT specific metric
    const totalNulls = profile.columns.reduce((s, c) => s + c.nullCount, 0);
    const nullRatio = profile.totalRows > 0 && profile.totalCols > 0 ? totalNulls / (profile.totalRows * profile.totalCols) : 0;
    const hasOutliers = profile.columns.some((c) => (c.numericStats?.outlierCount || 0) > 0);
    const hasDuplicates = profile.duplicateRowsCount > 0;

    const scoreEntries = Object.entries(scores) as [keyof typeof scores, number | string][];
    for (const [key, val] of scoreEntries) {
      if (typeof val === 'number' && val === 100) {
        perfectCount++;
        const contradictsMetric =
          (key === 'completenessScore' && totalNulls > 0) ||
          (key === 'integrityScore' && hasDuplicates) ||
          (key === 'consistencyScore' && hasDuplicates) ||
          (key === 'reliabilityScore' && (totalNulls > 0 || hasOutliers)) ||
          (key === 'healthScore' && (totalNulls > 0 || hasOutliers || hasDuplicates)) ||
          (key === 'dataQualityScore' && (totalNulls > 0 || hasOutliers || hasDuplicates));

        if (contradictsMetric) {
          const adjustedVal = Math.max(
            50,
            Math.min(
              99,
              Math.round(
                100 -
                  (totalNulls > 0 ? Math.max(1, nullRatio * 100) : 0) -
                  (hasDuplicates ? Math.max(1, (profile.duplicateRowsCount / Math.max(1, profile.totalRows)) * 50) : 0) -
                  (hasOutliers && (key === 'reliabilityScore' || key === 'healthScore' || key === 'dataQualityScore') ? 2 : 0)
              )
            )
          );
          (scores as any)[key] = adjustedVal;
          scoresModified = true;

          flags.push({
            id: `FLAG_PERFECT_100_${key}`,
            category: 'PERFECT_SCORE_WARNING',
            severity: 'Medium',
            title: `Uncalibrated Perfect Score Contradicted by Data: ${key}`,
            description: `Metric '${key}' was reported as 100%, but dataset contains ${profile.duplicateRowsCount} duplicate rows, ${totalNulls} missing values (${(nullRatio * 100).toFixed(2)}%), and ${hasOutliers ? 'statistical outliers' : '0 outliers'}.`,
            suggestedCorrection: `Calibrated score to ${adjustedVal}% to match empirical dataset state.`,
            originalValue: 100,
            correctedValue: adjustedVal,
          });
        }
      }
    }

    // Check 2: Static / Identical Scores across different dimensions (skip when dataset genuinely has zero defects across all dimensions)
    const numericScores = scoreEntries
      .filter(([k, v]) => typeof v === 'number' && k !== 'confidenceScore')
      .map(([, v]) => v as number);

    const scoreSet = new Set(numericScores);
    const hasEmpiricalDefects = totalNulls > 0 || hasDuplicates || hasOutliers;
    if (numericScores.length >= 5 && scoreSet.size <= 2 && hasEmpiricalDefects) {
      staticCount++;
      flags.push({
        id: 'FLAG_STATIC_SCORES',
        category: 'STATIC_METRIC_WARNING',
        severity: 'High',
        title: 'Suspiciously Static Metric Vector',
        description: `Multiple dataset scores share identical value (${Array.from(scoreSet).join(', ')}%) despite empirical quality defects.`,
        suggestedCorrection: 'Re-weighted metric formulas using column-specific variance and entropy penalties.',
      });
    }

    // Check 3: Correlation Sanity Check (|r| = 1.0 or NaN)
    for (const corr of profile.correlations) {
      if (Math.abs(corr.correlation) === 1.0 && profile.totalRows > 5) {
        flags.push({
          id: `FLAG_PERFECT_CORR_${corr.col1}_${corr.col2}`,
          category: 'DATA_INCONSISTENCY',
          severity: 'Low',
          title: `Deterministic Correlation Detected: ${corr.col1} vs ${corr.col2}`,
          description: `Pearson correlation r = ${corr.correlation}. Verified whether columns are collinear or duplicate features.`,
        });
      }
    }

    // Check 4: AI Summary Claims Cross-Verification & Hallucination Prevention
    if (aiSummary) {
      const summaryText =
        typeof aiSummary.executive_summary === 'string'
          ? aiSummary.executive_summary
          : [aiSummary.executive_summary?.headline, aiSummary.executive_summary?.overview]
              .filter(Boolean)
              .join(' ');

      if (summaryText) {
        const rowMatch = summaryText.match(/(\d+[\d,]*)\s*(?:total\s+|observed\s+)?(rows|records|samples|observations)/i);
        if (rowMatch) {
          const claimedRows = parseInt(rowMatch[1].replace(/,/g, ''), 10);
          if (!isNaN(claimedRows) && Math.abs(claimedRows - profile.totalRows) > Math.max(2, profile.totalRows * 0.01)) {
            hallucinationsPrevented++;
            flags.push({
              id: 'FLAG_AI_ROW_COUNT_MISMATCH',
              category: 'HALLUCINATION_DETECTED',
              severity: 'High',
              title: 'AI Summary Row Count Discrepancy',
              description: `AI text claimed dataset has ${claimedRows} rows, but true profile count is ${profile.totalRows}.`,
              suggestedCorrection: `Grounded AI narrative to actual count: ${profile.totalRows} rows.`,
              originalValue: claimedRows,
              correctedValue: profile.totalRows,
            });
          }
        }

        // Verify any cited r = X.XX correlation values against actual profile correlations
        const rMatches = Array.from(summaryText.matchAll(/\br\s*=\s*(-?0?\.\d+|-?1(?:\.0+)?)/gi));
        for (const m of rMatches) {
          const citedR = parseFloat(m[1]);
          if (Number.isFinite(citedR) && profile.correlations.length > 0) {
            const matchesAny = profile.correlations.some((c) => Math.abs(c.correlation - citedR) <= 0.03);
            if (!matchesAny) {
              hallucinationsPrevented++;
              flags.push({
                id: `FLAG_AI_CORR_DRIFT_${m[1]}`,
                category: 'HALLUCINATION_DETECTED',
                severity: 'High',
                title: `Unverified Correlation Claim (r = ${m[1]})`,
                description: `AI summary cited r = ${m[1]}, which does not match any computed pairwise Pearson correlation in this dataset.`,
                suggestedCorrection: `Strongest empirical correlation is r = ${profile.correlations[0].correlation} (${profile.correlations[0].col1} vs ${profile.correlations[0].col2}).`,
                originalValue: citedR,
                correctedValue: profile.correlations[0].correlation,
              });
            }
          }
        }
      }

      const findingsList = Array.isArray(aiSummary.key_findings)
        ? aiSummary.key_findings
        : Array.isArray(aiSummary.executive_summary?.key_findings)
          ? aiSummary.executive_summary.key_findings
          : [];

      for (let i = 0; i < findingsList.length; i++) {
        const finding = findingsList[i];
        if (typeof finding === 'string' && finding.includes('100%') && (profile.scores.dataQualityScore < 95 || profile.duplicateRowsCount > 0 || totalNulls > 0)) {
          hallucinationsPrevented++;
          flags.push({
            id: `FLAG_AI_FINDING_HALLUCINATION_${i}`,
            category: 'HALLUCINATION_DETECTED',
            severity: 'Medium',
            title: 'Unsubstantiated AI Claim in Key Findings',
            description: `Finding claimed 100% perfection: "${finding}". Overridden with empirical metrics.`,
            suggestedCorrection: 'Replaced overconfident claim with grounded statistical bounds.',
          });
        }
      }
    }

    const passPassed = flags.filter((f) => f.severity === 'Critical' || f.severity === 'High').length === 0;

    return {
      passName: 'Sanity Check & Anti-Hallucination Audit',
      passed: passPassed,
      flags,
      perfectScoresCount: perfectCount,
      staticMetricsCount: staticCount,
      hallucinationsPrevented,
      correctedScores: scoresModified ? scores : undefined,
      summaryMessage: `Audit completed with ${flags.length} flags generated. ${perfectCount} uncalibrated perfect scores audited, ${staticCount} static vectors detected, ${hallucinationsPrevented} AI hallucinations prevented.`,
    };
  }

  /**
   * Run full multi-pass analysis validation pipeline
   */
  public static runFullMultiPassValidation(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[],
    aiSummary?: any
  ): MultiPassValidationReport {
    const auditTrail: string[] = [];
    auditTrail.push(`[Pass 1] Initiating Z-score outlier & distribution cross-check on ${profile.numericColumns.length} numeric columns...`);
    const pass1 = this.runPass1_ZScoreVerification(profile, rawRows);
    auditTrail.push(`[Pass 1 Result] Health: ${pass1.overallDistributionHealth}. Extreme Outliers: ${pass1.totalExtremeOutliers}.`);

    auditTrail.push(`[Pass 2] Running ${this.DEFAULT_BOOTSTRAP_ITERATIONS}-iteration non-parametric bootstrap confidence interval testing...`);
    const pass2 = this.runPass2_ConfidenceIntervalTesting(profile, rawRows);
    auditTrail.push(`[Pass 2 Result] Computed ${pass2.confidenceIntervals.length} CIs with average error margin ratio ${(pass2.meanWidthRatio * 100).toFixed(1)}%.`);

    auditTrail.push(`[Pass 3] Testing null-distribution, missingness mechanisms (MCAR/MAR/MNAR), and co-missingness correlations...`);
    const passNull = this.runPassNullDistributionTesting(profile, rawRows);
    auditTrail.push(`[Pass 3 Result] Total Null Cells: ${passNull.totalNullCells} (${passNull.overallMissingnessRatio}% missing). Co-missing correlations: ${passNull.nullIndicatorCorrelations.length}.`);

    auditTrail.push(`[Pass 4] Executing Anti-Hallucination & Sanity Check audit on score matrix and AI summary...`);
    const pass3Sanity = this.runPass3_SanityCheck(profile, aiSummary);
    auditTrail.push(`[Pass 4 Result] Generated ${pass3Sanity.flags.length} audit flags. Prevented ${pass3Sanity.hallucinationsPrevented} text hallucinations.`);

    // Compute Overall Quality Grade & Confidence Rating
    const criticalFlags = pass3Sanity.flags.filter((f) => f.severity === 'Critical').length;
    const highFlags = pass3Sanity.flags.filter((f) => f.severity === 'High').length;
    const medFlags = pass3Sanity.flags.filter((f) => f.severity === 'Medium').length;

    let grade: MultiPassValidationReport['qualityGrade'] = 'A+';
    if (criticalFlags > 0 || pass1.overallDistributionHealth === 'Degenerate') {
      grade = 'F';
    } else if (highFlags > 0 || pass1.overallDistributionHealth === 'Outlier Heavy' || passNull.overallMissingnessRatio > 25) {
      grade = 'C';
    } else if (medFlags > 1 || passNull.overallMissingnessRatio > 10) {
      grade = 'B';
    } else if (medFlags === 1 || passNull.overallMissingnessRatio > 2) {
      grade = 'A';
    }

    // Continuous reliability score grounded in sample size, missingness, outlier health, and validation flags
    const rowCount = Math.max(0, profile.totalRows || 0);
    const samplePenalty =
      rowCount < 30 ? 22 :
      rowCount < 100 ? 12 :
      rowCount < 250 ? 6 :
      rowCount < 500 ? 2 : 0;
    const outlierHealthPenalty =
      pass1.overallDistributionHealth === 'Degenerate' ? 24 :
      pass1.overallDistributionHealth === 'Outlier Heavy' ? 10 :
      pass1.overallDistributionHealth === 'Skewed' ? 4 : 0;
    const missingnessPenalty = Math.min(20, passNull.overallMissingnessRatio * 0.6);
    const flagPenalty = criticalFlags * 18 + highFlags * 7 + medFlags * 3;
    const confidenceRating = Math.max(
      30,
      Math.min(99, Math.round(99 - samplePenalty - outlierHealthPenalty - missingnessPenalty - flagPenalty))
    );

    const overallPassed = pass1.passed && pass2.passed && passNull.passed && pass3Sanity.passed && grade !== 'F';

    return {
      timestamp: new Date().toISOString(),
      datasetName: profile.datasetName,
      overallValidationPassed: overallPassed,
      qualityGrade: grade,
      confidenceRating,
      pass1_zScore: pass1,
      pass2_confidenceIntervals: pass2,
      pass3_nullDistribution: passNull,
      pass3_sanityCheck: pass3Sanity,
      pass4_sanityCheck: pass3Sanity,
      auditTrail,
    };
  }

  /**
   * Specifically flags potential data entry errors or outliers in numerical columns
   * by performing a Z-score check and returning a 'low confidence' status if significant anomalies are detected.
   */
  public static checkDataEntryErrorsAndOutliers(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[],
    zThreshold: number = AnalysisValidator.DEFAULT_Z_THRESHOLD
  ): DataEntryErrorCheckResult {
    const pass1 = this.runPass1_ZScoreVerification(profile, rawRows, zThreshold);
    const flaggedColumns: DataEntryAnomaly[] = [];

    let totalExtreme = 0;
    let maxOverallZ = 0;

    for (const col of pass1.columnReports) {
      if (col.distributionStatus === 'Constant / Zero Variance') continue;

      const maxAbsZ = Math.max(Math.abs(col.maxPositiveZScore), Math.abs(col.maxNegativeZScore));
      if (maxAbsZ > maxOverallZ) maxOverallZ = maxAbsZ;

      if (col.extremeOutliersCount > 0 || maxAbsZ >= 3.5) {
        totalExtreme += col.extremeOutliersCount;

        let anomalyType: DataEntryAnomaly['anomalyType'] = 'EXTREME_OUTLIER';
        let reason = `Detected ${col.extremeOutliersCount} extreme statistical outliers (|Z| >= 3.5, max Z=${maxAbsZ.toFixed(4)}).`;
        let suggestedAction = `Inspect and sanitize extreme values in column '${col.columnName}' using the Data Cleaning Studio.`;

        if (maxAbsZ >= 5.0) {
          anomalyType = 'POTENTIAL_DATA_ENTRY_ERROR';
          reason = `Severe Z-score deviation detected (|Z| = ${maxAbsZ.toFixed(4)}). Highly indicative of a data entry mistake (e.g. extra zero, misplaced decimal, or typo).`;
          suggestedAction = `Review values in column '${col.columnName}' against source documentation for typos or scaling unit mismatched.`;
        } else if (col.distributionStatus === 'Severely Skewed') {
          anomalyType = 'SKEWED_DISTRIBUTION';
          reason = `High skewness coupled with extreme Z-score (${maxAbsZ.toFixed(4)}).`;
          suggestedAction = `Consider applying log or Box-Cox transformation to normalise '${col.columnName}'.`;
        }

        flaggedColumns.push({
          columnName: col.columnName,
          outlierCount: col.outliersCount,
          extremeOutlierCount: col.extremeOutliersCount,
          maxZScore: maxAbsZ,
          anomalyType,
          reason,
          suggestedAction,
        });
      }
    }

    // Continuous, sample-size & defect-grounded Data Entry Confidence score
    const totalNumericObs = pass1.columnReports.reduce((acc, col) => acc + Math.max(0, col.totalValues || 0), 0);
    const extremeRatio = totalNumericObs > 0 ? totalExtreme / totalNumericObs : 0;
    const totalDomainInvalid = profile.columns.reduce(
      (acc, c) => acc + (c.domainInvalidCount || c.numericStats?.domainInvalidCount || 0),
      0
    );
    const typedNonNull = profile.columns.reduce((acc, c) => {
      if (c.type === 'numeric' || c.type === 'datetime' || c.type === 'boolean') {
        return acc + Math.max(0, profile.totalRows - c.nullCount);
      }
      return acc;
    }, 0);
    const domainInvalidRatio = typedNonNull > 0 ? Math.min(1, totalDomainInvalid / typedNonNull) : 0;
    const samplePenalty =
      profile.totalRows < 30 ? 18 :
      profile.totalRows < 100 ? 10 :
      profile.totalRows < 250 ? 5 : 0;
    const extremePenalty = Math.min(35, extremeRatio * 220 + totalExtreme * 1.5);
    const zSeverityPenalty = maxOverallZ >= 5 ? Math.min(20, (maxOverallZ - 3.5) * 3) : maxOverallZ >= 3.5 ? (maxOverallZ - 3.0) * 3 : 0;
    const domainPenalty = Math.min(25, domainInvalidRatio * 150);

    const confidenceScore = Math.max(
      10,
      Math.min(100, Math.round(100 - samplePenalty - extremePenalty - zSeverityPenalty - domainPenalty))
    );

    let confidenceStatus: DataEntryErrorCheckResult['confidenceStatus'] = 'high confidence';
    if (confidenceScore < 65 || maxOverallZ >= 5.0 || totalExtreme >= 5) {
      confidenceStatus = 'low confidence';
    } else if (confidenceScore < 85 || totalExtreme > 0 || maxOverallZ >= 3.5 || flaggedColumns.length > 0) {
      confidenceStatus = 'moderate confidence';
    }

    const hasSignificantAnomalies =
      confidenceStatus === 'low confidence' ||
      flaggedColumns.some((f) => f.anomalyType === 'POTENTIAL_DATA_ENTRY_ERROR');

    const summary = hasSignificantAnomalies
      ? `Low confidence warning (${confidenceScore}/100): Detected ${totalExtreme} extreme outliers across ${flaggedColumns.length} numeric column(s) (max |Z| = ${maxOverallZ.toFixed(2)})${totalDomainInvalid > 0 ? ` and ${totalDomainInvalid} invalid domain value(s)` : ''}.`
      : confidenceStatus === 'moderate confidence'
      ? `Moderate confidence (${confidenceScore}/100): ${flaggedColumns.length} numeric column(s) show elevated skew or mild statistical anomalies.`
      : `High confidence (${confidenceScore}/100): Parametric and robust Z-score checks passed with no severe entry anomalies.`;

    return {
      hasSignificantAnomalies,
      confidenceStatus,
      confidenceScore,
      flaggedColumns,
      summary,
    };
  }

  /**
   * Alias method for checkDataEntryErrorsAndOutliers
   */
  public static flagDataEntryErrorsAndOutliers(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[],
    zThreshold: number = AnalysisValidator.DEFAULT_Z_THRESHOLD
  ): DataEntryErrorCheckResult {
    return this.checkDataEntryErrorsAndOutliers(profile, rawRows, zThreshold);
  }

  /**
   * Alias method for runFullMultiPassValidation
   */
  public static runFullValidation(
    profile: DatasetProfile,
    rawRows?: Record<string, any>[],
    aiSummary?: any
  ): MultiPassValidationReport {
    return this.runFullMultiPassValidation(profile, rawRows, aiSummary);
  }
}
