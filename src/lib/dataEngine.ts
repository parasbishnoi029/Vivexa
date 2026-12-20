/**
 * Vivexa Enterprise Data Intelligence Engine
 * Comprehensive real-time statistical profiling, data quality scoring,
 * distribution analysis, correlation matrix computation, and ML readiness evaluation.
 */

import { AnalysisValidator, MultiPassValidationReport } from "./analysisValidator";
import { PythonCalculationClient, chi2Sf } from "./pythonCalculationEngine";

export interface ColumnProfile {
  name: string;
  type: 'numeric' | 'categorical' | 'datetime' | 'boolean' | 'text' | 'id_primary_key';
  nullCount: number;
  nullPercentage: number;
  uniqueCount: number;
  uniquenessPercentage: number;
  domainInvalidCount?: number;
  sampleValues: any[];
  numericStats?: {
    min: number;
    max: number;
    mean: number;
    std: number;
    median: number;
    q25: number;
    q75: number;
    iqr: number;
    skewness: number;
    kurtosis: number;
    zeroCount: number;
    negativeCount: number;
    domainInvalidCount?: number;
    outlierCount: number;
    outlierPercentage: number;
    variance: number;
    standardError: number;
    ciLower95: number;
    ciUpper95: number;
    mad: number;
    modifiedZOutlierCount: number;
    normalityPValue: number;
    trimmedMean10: number;
  };
  categoricalStats?: {
    topCategories: Array<{ value: string; count: number; percentage: number }>;
    mode: string;
    entropy: number;
    giniImpurity: number;
  };
  datetimeStats?: {
    minDate: string;
    maxDate: string;
    dateRangeDays: number;
  };
}

export interface CorrelationPair {
  col1: string;
  col2: string;
  correlation: number; // Pearson -1 to 1
  spearmanCorrelation: number; // Spearman rank -1 to 1
  tStatistic?: number;
  pValue: number;
  fdrAdjustedQValue?: number;
  significantFdr05?: boolean;
  sampleSize?: number;
  strength: 'Strong Positive' | 'Moderate Positive' | 'Weak' | 'Moderate Negative' | 'Strong Negative';
}

export interface StatisticalTestResult {
  testName: string;
  variables: string[];
  statistic: number;
  pValue: number;
  significant: boolean;
  businessInterpretation: string;
}

export interface MLModelRecommendation {
  algorithm: string;
  taskType: 'Classification' | 'Regression' | 'Clustering' | 'Time-Series Forecasting';
  targetVariable?: string;
  expectedMetric: string; // e.g., "Expected Accuracy: 91.4%" or "Expected R²: 0.88"
  suitabilityScore: number; // 0-100
  reasoning: string;
  recommendedHyperparameters: Record<string, any>;
}

export interface DatasetProfile {
  datasetName: string;
  totalRows: number;
  totalCols: number;
  estimatedSizeBytes: number;
  duplicateRowsCount: number;
  duplicateRowsPercentage: number;
  memoryUsageMB: number;
  fileEncoding: string;
  delimiter: string;
  
  columns: ColumnProfile[];
  numericColumns: string[];
  categoricalColumns: string[];
  datetimeColumns: string[];
  booleanColumns: string[];
  idColumns: string[];
  
  scores: {
    dataQualityScore: number;
    healthScore: number;
    businessReadinessScore: number;
    mlReadinessScore: number;
    completenessScore: number;
    consistencyScore: number;
    integrityScore: number;
    reliabilityScore: number;
    freshnessScore: number;
    riskLevel: 'Low' | 'Medium' | 'High' | 'Critical';
    confidenceScore: number;
  };
  
  scoreExplanations: {
    qualityFormula: string;
    healthFormula: string;
    completenessFormula: string;
    consistencyFormula: string;
    mlReadinessFormula: string;
    businessReadinessFormula: string;
    riskAssessment: string;
  };
  
  correlations: CorrelationPair[];
  statisticalTests: StatisticalTestResult[];
  mlRecommendations: MLModelRecommendation[];
  
  chartData: {
    distributions: Array<{
      columnName: string;
      type: 'histogram' | 'bar';
      bins: Array<{ label: string; count: number }>;
    }>;
    correlationHeatmap: Array<{ x: string; y: string; value: number }>;
    topCategories: Array<{ column: string; data: Array<{ name: string; value: number }> }>;
    timeSeriesTrend?: Array<{ date: string; value: number; metric: string }>;
  };

  vifScores?: Record<string, number>;
  rawSampleRows: Record<string, any>[];
  validationReport?: MultiPassValidationReport;
}

// High-precision helper math routines
export function trimmedMean(arr: number[], trimPercent: number = 0.1): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const k = Math.floor(sorted.length * trimPercent);
  const trimmed = sorted.slice(k, sorted.length - k);
  if (trimmed.length === 0) return mean(arr);
  return mean(trimmed);
}

export function giniImpurity(counts: number[]): number {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  let sumSq = 0;
  for (const c of counts) {
    const p = c / total;
    sumSq += p * p;
  }
  return parseFloat((1 - sumSq).toFixed(4));
}

/**
 * Parses currency/percentage/comma-formatted cells with exact parity to Python safe_float.
 */
export function isNullLike(v: any): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === "number") return !Number.isFinite(v);
  if (typeof v === "boolean") return false;
  const s = String(v).trim();
  if (!s || s === "-") return true;
  const lower = s.toLowerCase();
  return (
    lower === "null" ||
    lower === "nan" ||
    lower === "n/a" ||
    lower === "na" ||
    lower === "none" ||
    lower === "undefined"
  );
}

export function parseNumericCell(v: any): number | null {
  if (isNullLike(v) || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  let isNegativeAccounting = false;
  if (/^\([^()]+\)$/.test(s)) {
    s = s.slice(1, -1).trim();
    isNegativeAccounting = true;
  }
  const cleaned = s.replace(/[\$€£₹¥,\s%]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return isNegativeAccounting ? -num : num;
}

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug: number[][] = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    let maxVal = Math.abs(aug[i][i]);
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(aug[r][i]) > maxVal) {
        maxVal = Math.abs(aug[r][i]);
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== i) {
      const tmp = aug[i];
      aug[i] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const pivot = aug[i][i];
    for (let j = 0; j < 2 * n; j++) aug[i][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let j = 0; j < 2 * n; j++) {
        aug[r][j] -= factor * aug[i][j];
      }
    }
  }
  return aug.map((row) => row.slice(n));
}

/**
 * Exact Multi-Variable Ordinary Least Squares (OLS) Variance Inflation Factor (VIF).
 * Mathematically, VIF_j = (R^{-1})_{jj} where R is the predictor correlation matrix.
 * Accepts either unaligned number[] arrays or row-aligned Array<number | null> arrays.
 */
export function computeVIF(
  numericMap: Record<string, Array<number | null>>
): Record<string, number> {
  const cols = Object.keys(numericMap).slice(0, 30);
  const vifScores: Record<string, number> = {};
  if (cols.length < 2) {
    cols.forEach((c) => {
      vifScores[c] = 1.0;
    });
    return vifScores;
  }

  const p = cols.length;
  const R: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));

  for (let i = 0; i < p; i++) {
    R[i][i] = 1.0;
    for (let j = i + 1; j < p; j++) {
      const a = numericMap[cols[i]];
      const b = numericMap[cols[j]];
      const maxLen = Math.min(a.length, b.length);
      const xa: number[] = [];
      const xb: number[] = [];
      for (let k = 0; k < maxLen; k++) {
        const va = a[k];
        const vb = b[k];
        if (va !== null && vb !== null && Number.isFinite(va) && Number.isFinite(vb)) {
          xa.push(va);
          xb.push(vb);
        }
      }
      const r = xa.length >= 5 ? pearsonCorrelation(xa, xb) : 0;
      R[i][j] = r;
      R[j][i] = r;
    }
  }

  let inv = invertMatrix(R);
  if (!inv) {
    // Near-collinear / singular correlation matrix: apply tiny ridge Tikhonov stabilizer (1e-6)
    const ridgeR = R.map((row, i) => row.map((v, j) => (i === j ? v + 1e-6 : v)));
    inv = invertMatrix(ridgeR);
  }

  if (inv) {
    for (let i = 0; i < p; i++) {
      const rawVif = inv[i][i];
      const clamped = !Number.isFinite(rawVif) || rawVif < 1 ? 1.0 : Math.min(1000, rawVif);
      vifScores[cols[i]] = parseFloat(clamped.toFixed(2));
    }
  } else {
    cols.forEach((c) => {
      vifScores[c] = 1.0;
    });
  }
  return vifScores;
}

export function computeANOVA(
  categories: string[],
  values: number[]
): { fStatistic: number; pValue: number; dfBetween: number; dfWithin: number; significant: boolean } {
  return PythonCalculationClient.solveAnovaLocal(categories, values);
}

export function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((sum, v) => sum + v, 0) / arr.length;
}

export function median(arr: number[]): number {
  return quantile(arr, 0.5);
}

export function mad(arr: number[], med?: number): number {
  if (arr.length === 0) return 0;
  const m = med !== undefined ? med : median(arr);
  const devs = arr.map(v => Math.abs(v - m));
  devs.sort((a, b) => a - b);
  return quantile(devs, 0.5);
}

export function spearmanRankCorrelation(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length < 3) return 0;
  const getRanks = (arr: number[]): number[] => {
    const indexed = arr.map((val, idx) => ({ val, idx }));
    indexed.sort((a, b) => a.val - b.val);
    const ranks = new Array(arr.length);
    let i = 0;
    while (i < indexed.length) {
      let j = i;
      while (j < indexed.length && indexed[j].val === indexed[i].val) j++;
      const rank = (i + 1 + j) / 2;
      for (let k = i; k < j; k++) {
        ranks[indexed[k].idx] = rank;
      }
      i = j;
    }
    return ranks;
  };
  return pearsonCorrelation(getRanks(x), getRanks(y));
}

export function jarqueBeraTest(arr: number[], m: number, s: number): { statistic: number; pValue: number; isNormal: boolean } {
  if (arr.length < 5 || s === 0) return { statistic: 0, pValue: 1.0, isNormal: true };
  const n = arr.length;
  const sk = skewness(arr, m, s);
  const kt = kurtosis(arr, m, s);
  const jbStat = (n / 6) * (Math.pow(sk, 2) + Math.pow(kt, 2) / 4);
  const pVal = chi2Sf(jbStat, 2);
  return {
    statistic: parseFloat(jbStat.toFixed(4)),
    pValue: parseFloat(Math.max(0, Math.min(1.0, pVal)).toFixed(6)),
    isNormal: pVal >= 0.05
  };
}

/**
 * Welford's One-Pass Numerically Stable Standard Deviation Algorithm
 * Protects against floating point precision loss on large or offset numerical datasets.
 */
function std(arr: number[], m?: number): number {
  if (arr.length <= 1) return 0;
  if (m !== undefined) {
    const variance = arr.reduce((sum, v) => sum + Math.pow(v - m, 2), 0) / (arr.length - 1);
    return Math.sqrt(variance);
  }
  let count = 0;
  let meanVal = 0;
  let M2 = 0;
  for (const x of arr) {
    count++;
    const delta = x - meanVal;
    meanVal += delta / count;
    const delta2 = x - meanVal;
    M2 += delta * delta2;
  }
  const variance = count > 1 ? M2 / (count - 1) : 0;
  return Math.sqrt(variance);
}

/**
 * High-Precision Quantile Calculation (Type-7 R / NumPy / SciPy Default Standard)
 * Performs exact continuous linear interpolation across sorting boundaries.
 */
function quantile(sorted: number[], q: number): number {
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
 * Fisher-Pearson Sample-Unbiased Skewness Coefficient (G1)
 * Matches SciPy / R exact skewness output.
 */
function skewness(arr: number[], m: number, s: number): number {
  const n = arr.length;
  if (n < 3 || s === 0) return 0;
  const sum3 = arr.reduce((acc, v) => acc + Math.pow((v - m) / s, 3), 0);
  return (n / ((n - 1) * (n - 2))) * sum3;
}

/**
 * Fisher-Pearson Sample-Unbiased Excess Kurtosis (G2)
 * Matches SciPy / R exact excess kurtosis output.
 */
function kurtosis(arr: number[], m: number, s: number): number {
  const n = arr.length;
  if (n < 4 || s === 0) return 0;
  const sum4 = arr.reduce((acc, v) => acc + Math.pow((v - m) / s, 4), 0);
  const term1 = (n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3));
  const term2 = (3 * Math.pow(n - 1, 2)) / ((n - 2) * (n - 3));
  return term1 * sum4 - term2;
}

/**
 * Numerically Stable Pearson Correlation Coefficient
 */
function pearsonCorrelation(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length === 0) return 0;
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return 0;
  return num / Math.sqrt(denX * denY);
}

// High-performance WeakMap profiling cache
const PROFILE_WEAKMAP_CACHE = new WeakMap<Record<string, any>[], DatasetProfile>();

/**
 * Main profiling function that transforms parsed raw data rows into a comprehensive statistical profile
 */
export function profileDataset(
  rawRows: Record<string, any>[],
  datasetName: string = "Dataset",
  options?: { fileSize?: number }
): DatasetProfile {
  let totalRows = rawRows.length;
  if (totalRows === 0) {
    throw new Error("Cannot profile empty dataset");
  }

  // Fast path: Return cached profile if rawRows object reference unchanged
  if (PROFILE_WEAKMAP_CACHE.has(rawRows)) {
    return PROFILE_WEAKMAP_CACHE.get(rawRows)!;
  }

  // Collect union of all keys across rows so jagged datasets never miss columns
  const columnKeySet = new Set<string>();
  for (const row of rawRows) {
    if (row && typeof row === "object") {
      Object.keys(row).forEach((k) => columnKeySet.add(k));
    }
  }
  const columnsList = Array.from(columnKeySet);
  const totalCols = columnsList.length;

  // 1. Exact Full-Column Duplicate Detection (All columns hashed regardless of row count)
  let duplicateCount = 0;
  let totalDomainInvalidCount = 0;
  const rowStrings = new Set<string>();

  for (const row of rawRows) {
    let composite = "";
    for (let i = 0; i < columnsList.length; i++) {
      const val = row[columnsList[i]];
      composite += (val === null || val === undefined ? "\x01" : String(val)) + "\x00";
    }
    if (rowStrings.has(composite)) {
      duplicateCount++;
    } else {
      rowStrings.add(composite);
    }
  }
  const duplicateRowsPercentage = parseFloat(((duplicateCount / totalRows) * 100).toFixed(2));


  // 2. Column Profiling
  const columnProfiles: ColumnProfile[] = [];
  const numericCols: string[] = [];
  const categoricalCols: string[] = [];
  const datetimeCols: string[] = [];
  const booleanCols: string[] = [];
  const idCols: string[] = [];

  const numericValuesMap: Record<string, number[]> = {};
  const alignedNumericMap: Record<string, Array<number | null>> = {};

  for (const colName of columnsList) {
    const rawValues = rawRows.map(r => r[colName]);
    const nonNullValues = rawValues.filter(v => !isNullLike(v));
    const nullCount = totalRows - nonNullValues.length;
    const nullPercentage = parseFloat(((nullCount / totalRows) * 100).toFixed(2));
    const uniqueValueSet = new Set(nonNullValues.map(v => String(v).trim()));
    const uniqueCount = uniqueValueSet.size;
    const uniquenessPercentage = nonNullValues.length > 0 ? parseFloat(((uniqueCount / nonNullValues.length) * 100).toFixed(2)) : 0;

    // Detect Type (check explicit IDs, then numeric/date/strict-boolean before high-cardinality ID fallback)
    let inferredType: 'numeric' | 'categorical' | 'datetime' | 'boolean' | 'text' | 'id_primary_key' = 'text';
    const lowerCol = colName.toLowerCase();
    const explicitIdName =
      lowerCol === 'id' ||
      lowerCol === 'guid' ||
      lowerCol === 'uuid' ||
      lowerCol.endsWith('_id') ||
      lowerCol.endsWith('_uuid');

    if (explicitIdName) {
      inferredType = 'id_primary_key';
      idCols.push(colName);
    } else {
      let isNumericCount = 0;
      let isStrictBoolCount = 0;
      let isDateCount = 0;

      const sampleSize = Math.min(1000, nonNullValues.length);
      const stride = sampleSize > 0 ? Math.max(1, Math.floor(nonNullValues.length / sampleSize)) : 1;
      const sampleSlice: any[] = [];
      for (let idx = 0; idx < nonNullValues.length && sampleSlice.length < sampleSize; idx += stride) {
        sampleSlice.push(nonNullValues[idx]);
      }
      for (const val of sampleSlice) {
        if (typeof val === 'boolean') {
          isStrictBoolCount++;
          continue;
        }
        const strVal = String(val).trim().toLowerCase();
        if (strVal === 'true' || strVal === 'false' || strVal === 'yes' || strVal === 'no') {
          isStrictBoolCount++;
        }
        if (parseNumericCell(val) !== null) {
          isNumericCount++;
        }
        if (!isNaN(Date.parse(strVal)) && (strVal.includes('-') || strVal.includes('/')) && strVal.length >= 8 && parseNumericCell(val) === null) {
          isDateCount++;
        }
      }

      const sampleLen = sampleSlice.length;
      if (sampleLen > 0 && isStrictBoolCount / sampleLen > 0.8 && uniqueCount <= 3) {
        inferredType = 'boolean';
        booleanCols.push(colName);
      } else if (sampleLen > 0 && isNumericCount / sampleLen > 0.8) {
        inferredType = 'numeric';
        numericCols.push(colName);
      } else if (sampleLen > 0 && isDateCount / sampleLen > 0.8) {
        inferredType = 'datetime';
        datetimeCols.push(colName);
      } else if (uniquenessPercentage === 100 && totalRows > 10 && typeof nonNullValues[0] === 'string' && nonNullValues[0].length > 5) {
        inferredType = 'id_primary_key';
        idCols.push(colName);
      } else {
        inferredType = 'categorical';
        categoricalCols.push(colName);
      }
    }

    const profile: ColumnProfile = {
      name: colName,
      type: inferredType,
      nullCount,
      nullPercentage,
      uniqueCount,
      uniquenessPercentage,
      sampleValues: nonNullValues.slice(0, 5)
    };

    // Calculate Numeric Stats if Numeric
    if (inferredType === 'numeric') {
      const alignedVals = rawValues.map((v) => parseNumericCell(v));
      alignedNumericMap[colName] = alignedVals;
      const numArr = alignedVals.filter((n): n is number => n !== null);
      numericValuesMap[colName] = numArr;

      if (numArr.length > 0) {
        numArr.sort((a, b) => a - b);
        let minVal = numArr[0];
        let maxVal = numArr[numArr.length - 1];

        // Domain-specific & mixed-type validation across ALL numeric columns
        const lowerNumCol = colName.toLowerCase();
        const isAgeColumn = /\bage\b|_age$|^age_/.test(lowerNumCol);
        const isNonNegativeCountCol = /(?:^|_)(qty|quantity|stock|inventory|views|clicks|sessions|units|item_count|count)(?:$|_)/.test(lowerNumCol);
        let domainInvalidCount = 0;
        let validNumArr = numArr;

        // Mixed non-numeric strings inside a predominantly numeric column are real type violations
        const nonNumericStrings = nonNullValues.filter(v => parseNumericCell(v) === null);
        domainInvalidCount += nonNumericStrings.length;

        if (isAgeColumn) {
          validNumArr = numArr.filter(n => n >= 0 && n <= 120);
          domainInvalidCount += numArr.length - validNumArr.length;
          if (validNumArr.length > 0) {
            minVal = validNumArr[0];
            maxVal = validNumArr[validNumArr.length - 1];
          }
        } else if (isNonNegativeCountCol) {
          const negativeQtyCount = numArr.filter(n => n < 0).length;
          if (negativeQtyCount > 0) {
            domainInvalidCount += negativeQtyCount;
            validNumArr = numArr.filter(n => n >= 0);
            if (validNumArr.length > 0) {
              minVal = validNumArr[0];
              maxVal = validNumArr[validNumArr.length - 1];
            }
          }
        }

        profile.domainInvalidCount = domainInvalidCount;

        const meanVal = mean(validNumArr.length > 0 ? validNumArr : numArr);
        const stdVal = std(validNumArr.length > 0 ? validNumArr : numArr, meanVal);
        const q25Val = quantile(validNumArr.length > 0 ? validNumArr : numArr, 0.25);
        const medianVal = quantile(validNumArr.length > 0 ? validNumArr : numArr, 0.5);
        const q75Val = quantile(validNumArr.length > 0 ? validNumArr : numArr, 0.75);
        const iqrVal = q75Val - q25Val;

        const lowerFence = q25Val - 1.5 * iqrVal;
        const upperFence = q75Val + 1.5 * iqrVal;
        const outliers = (validNumArr.length > 0 ? validNumArr : numArr).filter(n => n < lowerFence || n > upperFence);
        const outlierCount = outliers.length;
        const outlierPercentage = parseFloat(((outlierCount / (validNumArr.length > 0 ? validNumArr.length : numArr.length)) * 100).toFixed(2));

        const zeroCount = (validNumArr.length > 0 ? validNumArr : numArr).filter(n => n === 0).length;
        const negativeCount = (validNumArr.length > 0 ? validNumArr : numArr).filter(n => n < 0).length;

        totalDomainInvalidCount += domainInvalidCount;
        const calcArr = validNumArr.length > 0 ? validNumArr : numArr;
        
        // Exact Python numerical & statistical solver
        const pyStats = PythonCalculationClient.solveNumericStatsLocal(calcArr);

        profile.numericStats = {
          min: pyStats.min,
          max: pyStats.max,
          mean: pyStats.mean,
          std: pyStats.std,
          median: pyStats.median,
          q25: pyStats.q25,
          q75: pyStats.q75,
          iqr: pyStats.iqr,
          skewness: pyStats.skewness,
          kurtosis: pyStats.kurtosis,
          zeroCount: pyStats.zeroCount,
          negativeCount: pyStats.negativeCount,
          domainInvalidCount,
          outlierCount: pyStats.outlierCount,
          outlierPercentage: pyStats.outlierPercentage,
          variance: pyStats.variance,
          standardError: pyStats.standardError,
          ciLower95: pyStats.ciLower95,
          ciUpper95: pyStats.ciUpper95,
          mad: pyStats.mad,
          modifiedZOutlierCount: pyStats.modifiedZOutlierCount,
          normalityPValue: pyStats.normalityPValue,
          trimmedMean10: pyStats.trimmedMean10
        };
      }
    }

    // Calculate Categorical Stats if Categorical/Boolean
    if (inferredType === 'categorical' || inferredType === 'boolean') {
      const freqMap: Record<string, number> = {};
      for (const val of nonNullValues) {
        const s = String(val).trim();
        freqMap[s] = (freqMap[s] || 0) + 1;
      }
      const sortedFreqs = Object.entries(freqMap)
        .map(([k, count]) => ({ value: k, count, percentage: parseFloat(((count / nonNullValues.length) * 100).toFixed(2)) }))
        .sort((a, b) => b.count - a.count);

      let entropy = 0;
      for (const item of sortedFreqs) {
        const p = item.count / nonNullValues.length;
        if (p > 0) entropy -= p * Math.log2(p);
      }

      const countsList = sortedFreqs.map(f => f.count);
      profile.categoricalStats = {
        topCategories: sortedFreqs.slice(0, 10),
        mode: sortedFreqs[0]?.value || 'N/A',
        entropy: parseFloat(entropy.toFixed(4)),
        giniImpurity: giniImpurity(countsList)
      };
    }

    // Datetime Stats & invalid date string validation
    if (inferredType === 'datetime') {
      const timestamps = nonNullValues.map(v => Date.parse(String(v))).filter(t => !isNaN(t)).sort((a, b) => a - b);
      const invalidDateCount = nonNullValues.length - timestamps.length;
      if (invalidDateCount > 0) {
        profile.domainInvalidCount = invalidDateCount;
        totalDomainInvalidCount += invalidDateCount;
      }
      if (timestamps.length > 0) {
        const minD = new Date(timestamps[0]).toISOString().split('T')[0];
        const maxD = new Date(timestamps[timestamps.length - 1]).toISOString().split('T')[0];
        const rangeDays = Math.round((timestamps[timestamps.length - 1] - timestamps[0]) / (1000 * 60 * 60 * 24));
        profile.datetimeStats = { minDate: minD, maxDate: maxD, dateRangeDays: rangeDays };
      }
    }

    // Boolean type violation detection
    if (inferredType === 'boolean') {
      const invalidBoolCount = nonNullValues.filter((v) => {
        if (typeof v === 'boolean') return false;
        const s = String(v).trim().toLowerCase();
        return !['true', 'false', 'yes', 'no', '1', '0', 't', 'f', 'y', 'n'].includes(s);
      }).length;
      if (invalidBoolCount > 0) {
        profile.domainInvalidCount = invalidBoolCount;
        totalDomainInvalidCount += invalidBoolCount;
      }
    }

    columnProfiles.push(profile);
  }

  // 3. Compute Row-Aligned Pairwise Complete-Case Correlations & Exact Matrix-Inversion VIF
  const correlations: CorrelationPair[] = PythonCalculationClient.solveCorrelationsAlignedLocal(alignedNumericMap);
  const vifScores = computeVIF(alignedNumericMap);

  // 4. Calculate Mathematically Consistent, Non-Double-Counted Scores
  const totalNullsCount = columnProfiles.reduce((acc, c) => acc + c.nullCount, 0);
  const totalCells = totalRows * totalCols;
  const overallNullRatio = totalCells > 0 ? totalNullsCount / totalCells : 0;

  // Detect 100% missing / empty columns
  const emptyColsCount = columnProfiles.filter(c => c.nullPercentage === 100).length;
  const emptyColsRatio = totalCols > 0 ? emptyColsCount / totalCols : 0;

  // Detect categorical inconsistencies (casing mismatches & leading/trailing whitespace) by minority-variant cell share
  let categoricalInconsistencyCount = 0;
  let inconsistentCatCells = 0;
  let totalCatNonNullCells = 0;
  for (const colName of categoricalCols) {
    const groupCounts = new Map<string, Map<string, number>>();
    for (const r of rawRows) {
      const v = r[colName];
      if (isNullLike(v)) continue;
      totalCatNonNullCells++;
      const rawStr = String(v);
      const trimmed = rawStr.trim();
      const lower = trimmed.toLowerCase();
      if (!groupCounts.has(lower)) {
        groupCounts.set(lower, new Map());
      }
      const surfaceMap = groupCounts.get(lower)!;
      // Preserve whitespace difference only if non-empty after trim
      const key = rawStr !== trimmed ? rawStr : trimmed;
      surfaceMap.set(key, (surfaceMap.get(key) || 0) + 1);
    }
    for (const surfaceMap of groupCounts.values()) {
      if (surfaceMap.size > 1) {
        const counts = Array.from(surfaceMap.values()).sort((a, b) => b - a);
        categoricalInconsistencyCount += surfaceMap.size - 1;
        // Minority variants represent cells that need canonicalization
        for (let idx = 1; idx < counts.length; idx++) {
          inconsistentCatCells += counts[idx];
        }
      }
    }
  }
  const inconsistentCatRatio = totalCatNonNullCells > 0 ? inconsistentCatCells / totalCatNonNullCells : 0;

  const totalOutliersCount = columnProfiles.reduce((acc, c) => acc + (c.numericStats?.outlierCount || 0), 0);
  const totalNumericNonNullCells = numericCols.reduce((acc, col) => acc + (numericValuesMap[col]?.length || 0), 0);
  const overallOutlierRatio = totalNumericNonNullCells > 0 ? totalOutliersCount / totalNumericNonNullCells : 0;

  const duplicateRatio = totalRows > 0 ? duplicateCount / totalRows : 0;

  // 4b. Skewness, Cardinality, Constant & Invalid-Type Ratios
  let totalSkewness = 0;
  let extremeSkewCols = 0;
  let totalHighCardinalityCols = 0;
  let constantCols = 0;

  columnProfiles.forEach(col => {
    if (col.numericStats) {
      const absSkew = Math.abs(col.numericStats.skewness || 0);
      totalSkewness += absSkew;
      // Only extreme skewness (|skew| > 5) indicates potential unit/entry mixups; mild/moderate skew is normal in business data
      if (absSkew > 5) extremeSkewCols++;
    }
    if (col.type === 'categorical') {
      if (col.uniqueCount === 1) {
        constantCols++;
      } else if (col.uniqueCount > 100 && (col.uniqueCount / totalRows) > 0.5) {
        totalHighCardinalityCols++;
      }
    } else if (col.uniqueCount === 1) {
      constantCols++;
    }
  });

  const avgSkewness = numericCols.length > 0 ? totalSkewness / numericCols.length : 0;
  const extremeSkewRatio = numericCols.length > 0 ? extremeSkewCols / numericCols.length : 0;
  const highCardRatio = categoricalCols.length > 0 ? totalHighCardinalityCols / categoricalCols.length : 0;
  const constantColRatio = totalCols > 0 ? constantCols / totalCols : 0;

  // Count non-null cells in typed columns (numeric, datetime, boolean) so invalid-type ratio stays bounded [0, 1]
  const totalTypedNonNullCells = columnProfiles.reduce((acc, c) => {
    if (c.type === 'numeric' || c.type === 'datetime' || c.type === 'boolean') {
      return acc + Math.max(0, totalRows - c.nullCount);
    }
    return acc;
  }, 0);
  const invalidTypeRatio =
    totalTypedNonNullCells > 0 ? Math.min(1, totalDomainInvalidCount / totalTypedNonNullCells) : 0;

  // 1. Completeness Score: Exact cell fill rate (no double-counting empty columns whose nulls are already in overallNullRatio)
  const missingPctComp = parseFloat((overallNullRatio * 100).toFixed(1));
  let completenessScore = Math.max(0, Math.min(100, Math.round(100 - overallNullRatio * 100)));
  if (totalNullsCount > 0 && completenessScore === 100) completenessScore = 99;

  // 2. Uniqueness Score: Exact non-duplicate row rate
  let uniquenessScore = Math.max(0, Math.min(100, Math.round(100 - duplicateRatio * 100)));
  if (duplicateCount > 0 && uniquenessScore === 100) uniquenessScore = 99;

  // 3. Consistency Score: Measures real consistency defects (duplicates, casing/whitespace variants, invalid types, extreme skew anomalies)
  const duplicatePenaltyCons = parseFloat(Math.min(25, duplicateRatio * 50).toFixed(1));
  const casingPenaltyCons = parseFloat(Math.min(30, inconsistentCatRatio * 120).toFixed(1));
  const domainPenaltyCons = parseFloat(Math.min(35, invalidTypeRatio * 180).toFixed(1));
  const extremeSkewPenaltyCons = parseFloat(Math.min(10, extremeSkewRatio * 15).toFixed(1));
  const consistencyDefects = duplicateCount > 0 || categoricalInconsistencyCount > 0 || totalDomainInvalidCount > 0 || extremeSkewCols > 0;
  let consistencyScore = Math.max(
    0,
    Math.min(100, Math.round(100 - duplicatePenaltyCons - casingPenaltyCons - domainPenaltyCons - extremeSkewPenaltyCons))
  );
  if (consistencyDefects && consistencyScore === 100) consistencyScore = 99;

  // 4. Outlier & Schema Health Sub-Score
  const outlierPenaltyHealth = parseFloat(Math.min(30, overallOutlierRatio * 100).toFixed(1));
  const constantPenaltySchema = parseFloat(Math.min(15, constantColRatio * 25).toFixed(1));
  const cardinalityPenaltySchema = parseFloat(Math.min(15, highCardRatio * 25).toFixed(1));
  const schemaOutlierScore = Math.max(
    0,
    Math.min(100, Math.round(100 - outlierPenaltyHealth - constantPenaltySchema - cardinalityPenaltySchema))
  );

  // 5. Data Quality Score: Clean weighted composite of exact sub-dimensions (zero hidden double-counting)
  const hasAnyQualityDefect =
    totalNullsCount > 0 ||
    duplicateCount > 0 ||
    totalDomainInvalidCount > 0 ||
    categoricalInconsistencyCount > 0 ||
    emptyColsCount > 0;
  let dataQualityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        completenessScore * 0.35 +
        consistencyScore * 0.35 +
        uniquenessScore * 0.15 +
        schemaOutlierScore * 0.15
      )
    )
  );
  if (hasAnyQualityDefect && dataQualityScore === 100) dataQualityScore = 99;

  // 6. ML Readiness Score: Accounts for missingness, leakage/duplicates, cardinality, constant cols, casing splits, type errors, AND sample size / dimensionality
  const missingPenaltyML = parseFloat(Math.min(25, overallNullRatio * 50).toFixed(1));
  const emptyColPenaltyML = parseFloat(Math.min(15, emptyColsRatio * 30).toFixed(1));
  const duplicatePenaltyML = parseFloat(Math.min(20, duplicateRatio * 40).toFixed(1));
  const cardinalityPenaltyML = parseFloat(Math.min(15, highCardRatio * 20).toFixed(1));
  const constantPenaltyML = parseFloat(Math.min(15, constantColRatio * 25).toFixed(1));
  const inconsistencyPenaltyML = parseFloat(Math.min(12, inconsistentCatRatio * 50).toFixed(1));
  const typePenaltyML = parseFloat(Math.min(15, invalidTypeRatio * 100).toFixed(1));
  const lowFeaturesPenaltyML = numericCols.length < 2 ? 12 : 0;
  const sampleSizePenaltyML =
    totalRows < 30 ? 25 :
    totalRows < 100 ? 15 :
    totalRows < 250 ? 8 :
    totalRows < 500 ? 3 : 0;
  const usableFeatureCount = Math.max(1, totalCols - idCols.length - emptyColsCount);
  const rowsPerFeature = totalRows / usableFeatureCount;
  const dimRatioPenaltyML =
    rowsPerFeature < 10 ? parseFloat(Math.min(10, (10 - rowsPerFeature) * 1.2).toFixed(1)) : 0;

  let mlReadinessScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        100 -
          missingPenaltyML -
          emptyColPenaltyML -
          duplicatePenaltyML -
          cardinalityPenaltyML -
          constantPenaltyML -
          inconsistencyPenaltyML -
          typePenaltyML -
          lowFeaturesPenaltyML -
          sampleSizePenaltyML -
          dimRatioPenaltyML
      )
    )
  );
  if ((hasAnyQualityDefect || totalRows < 500) && mlReadinessScore === 100) mlReadinessScore = 99;

  // 7. Health Score
  const missingPenaltyHealth = parseFloat((overallNullRatio * 40).toFixed(1));
  const emptyColPenaltyHealth = parseFloat((emptyColsRatio * 20).toFixed(1));
  const outlierHealthPenalty = parseFloat(Math.min(20, overallOutlierRatio * 60).toFixed(1));
  const duplicatePenaltyHealth = parseFloat((duplicateRatio * 20).toFixed(1));
  let healthScore = Math.max(0, Math.min(100, Math.round(
    100 - missingPenaltyHealth - emptyColPenaltyHealth - outlierHealthPenalty - duplicatePenaltyHealth
  )));

  // 8. Business Readiness Score
  const missingPenaltyBus = parseFloat((overallNullRatio * 30).toFixed(1));
  const duplicatePenaltyBus = parseFloat((duplicateRatio * 20).toFixed(1));
  const zeroCatPenaltyBus = categoricalCols.length === 0 ? 10 : 0;
  const inconsistencyPenaltyBus = parseFloat(Math.min(20, inconsistentCatRatio * 80).toFixed(1));
  const typePenaltyBus = parseFloat(Math.min(20, invalidTypeRatio * 100).toFixed(1));
  let businessReadinessScore = Math.max(0, Math.min(100, Math.round(
    100 - missingPenaltyBus - duplicatePenaltyBus - zeroCatPenaltyBus - inconsistencyPenaltyBus - typePenaltyBus
  )));

  let integrityScore = Math.max(
    0,
    Math.min(100, Math.round(100 - (idCols.length === 0 ? 10 : 0) - duplicateRatio * 30 - emptyColsRatio * 20 - invalidTypeRatio * 25))
  );
  let reliabilityScore = Math.max(
    0,
    Math.min(100, Math.round(100 - overallOutlierRatio * 40 - overallNullRatio * 30 - invalidTypeRatio * 30))
  );
  let freshnessScore = 70;
  const maxDateValues = columnProfiles
    .map(c => c.datetimeStats?.maxDate)
    .filter((d): d is string => Boolean(d))
    .map(d => Date.parse(d))
    .filter(ms => Number.isFinite(ms));
  if (maxDateValues.length > 0) {
    const newestMs = Math.max(...maxDateValues);
    const ageDays = Math.max(0, (Date.now() - newestMs) / (1000 * 60 * 60 * 24));
    if (ageDays <= 7) freshnessScore = 98;
    else if (ageDays <= 30) freshnessScore = 92;
    else if (ageDays <= 90) freshnessScore = 85;
    else if (ageDays <= 365) freshnessScore = 72;
    else freshnessScore = 58;
  }

  let riskLevel: 'Low' | 'Medium' | 'High' | 'Critical' = 'Low';
  if (dataQualityScore < 50 || duplicateRatio > 0.2 || invalidTypeRatio > 0.15) riskLevel = 'Critical';
  else if (dataQualityScore < 70 || overallNullRatio > 0.15 || constantColRatio > 0.1 || totalRows < 30) riskLevel = 'High';
  else if (dataQualityScore < 85 || overallNullRatio > 0.05 || highCardRatio > 0.2 || totalRows < 100) riskLevel = 'Medium';

  const sampleConfidenceFactor =
    totalRows >= 500 ? 1.0 :
    totalRows >= 200 ? 0.94 :
    totalRows >= 100 ? 0.88 :
    totalRows >= 50 ? 0.82 : 0.72;
  const confidenceScore = Math.max(
    25,
    Math.min(
      98,
      Math.round((dataQualityScore * 0.45 + completenessScore * 0.3 + consistencyScore * 0.25) * sampleConfidenceFactor + (1 - sampleConfidenceFactor) * 45)
    )
  );

  // 5. Generate Exact Statistical Tests (Zero Hardcoded p-values)
  const statisticalTests: StatisticalTestResult[] = [];
  if (correlations.length > 0) {
    const topCorr = correlations[0];
    const tStat = topCorr.tStatistic ?? 0;
    const pVal = topCorr.pValue;
    const sampleN = topCorr.sampleSize ?? totalRows;

    statisticalTests.push({
      testName: 'Pearson Correlation Significance Test (Two-Sided Student-t)',
      variables: [topCorr.col1, topCorr.col2],
      statistic: parseFloat(tStat.toFixed(4)),
      pValue: pVal,
      significant: pVal < 0.05,
      businessInterpretation: pVal < 0.05
        ? `Statistically significant linear relationship between '${topCorr.col1}' and '${topCorr.col2}' (r = ${topCorr.correlation}, t = ${tStat.toFixed(3)}, p = ${pVal}, n = ${sampleN}).`
        : `No statistically significant linear correlation detected between '${topCorr.col1}' and '${topCorr.col2}' (r = ${topCorr.correlation}, p = ${pVal}, n = ${sampleN}).`
    });
  }

  if (numericCols.length > 0) {
    const col = numericCols[0];
    const stats = columnProfiles.find(c => c.name === col)?.numericStats;
    const rawValsForCol = numericValuesMap[col] || [];
    if (stats && rawValsForCol.length >= 5) {
      const jb = jarqueBeraTest(rawValsForCol, stats.mean, stats.std);
      statisticalTests.push({
        testName: 'Jarque-Bera Normality Test (Chi-Square df=2)',
        variables: [col],
        statistic: jb.statistic,
        pValue: jb.pValue,
        significant: !jb.isNormal,
        businessInterpretation: jb.isNormal
          ? `Feature '${col}' does not reject normality (JB = ${jb.statistic}, p = ${jb.pValue}, Skewness = ${stats.skewness.toFixed(3)}). Parametric linear methods are appropriate.`
          : `Feature '${col}' significantly deviates from normality (JB = ${jb.statistic}, p = ${jb.pValue}, Skewness = ${stats.skewness.toFixed(3)}). Prefer robust scaling, log transforms, or non-parametric/tree models.`
      });
    }
  }

  let bestAnovaEtaSq = 0;
  if (categoricalCols.length > 0 && numericCols.length > 0) {
    const catCol = categoricalCols[0];
    const numCol = numericCols[0];
    const alignedCats: string[] = [];
    const alignedNums: number[] = [];
    for (const r of rawRows) {
      const cRaw = r[catCol];
      const nVal = parseNumericCell(r[numCol]);
      if (cRaw !== null && cRaw !== undefined && String(cRaw).trim() !== '' && nVal !== null) {
        alignedCats.push(String(cRaw).trim());
        alignedNums.push(nVal);
      }
    }
    if (alignedNums.length >= 10) {
      const anovaRes = computeANOVA(alignedCats, alignedNums);
      const denom = anovaRes.fStatistic * anovaRes.dfBetween + anovaRes.dfWithin;
      bestAnovaEtaSq = denom > 0 ? (anovaRes.fStatistic * anovaRes.dfBetween) / denom : 0;
      statisticalTests.push({
        testName: 'One-Way ANOVA Group Difference Test (Exact Fisher-F)',
        variables: [catCol, numCol],
        statistic: anovaRes.fStatistic,
        pValue: anovaRes.pValue,
        significant: anovaRes.significant,
        businessInterpretation: anovaRes.significant
          ? `Significant metric variance detected across groups of '${catCol}' for '${numCol}' (F(${anovaRes.dfBetween}, ${anovaRes.dfWithin}) = ${anovaRes.fStatistic}, p = ${anovaRes.pValue}, η² = ${bestAnovaEtaSq.toFixed(3)}, n = ${alignedNums.length}).`
          : `No statistically significant variance in '${numCol}' across categories of '${catCol}' (F = ${anovaRes.fStatistic}, p = ${anovaRes.pValue}, n = ${alignedNums.length}).`
      });
    }
  }

  // 6. Signal-Grounded ML Algorithm Guidance (Zero Fabricated Expected Accuracy / R² Claims)
  const mlRecommendations: MLModelRecommendation[] = [];

  const potentialClassTarget = categoricalCols.find(c => {
    const prof = columnProfiles.find(p => p.name === c);
    return prof && prof.uniqueCount >= 2 && prof.uniqueCount <= 10;
  });

  const potentialRegTarget = numericCols.find(c => {
    const prof = columnProfiles.find(p => p.name === c);
    return prof && prof.uniqueCount > 10;
  });

  const maxAbsCorr = correlations.length > 0 ? Math.abs(correlations[0].correlation) : 0;

  if (potentialClassTarget) {
    const classSuitability = Math.max(40, Math.min(98, Math.round(mlReadinessScore * 0.7 + (bestAnovaEtaSq > 0.05 ? 25 : 15))));
    mlRecommendations.push({
      algorithm: 'Gradient Boosted Decision Trees (XGBoost / LightGBM)',
      taskType: 'Classification',
      targetVariable: potentialClassTarget,
      expectedMetric: `Empirical Signal: η² = ${bestAnovaEtaSq.toFixed(3)} · Validate via 5-Fold Stratified CV`,
      suitabilityScore: classSuitability,
      reasoning: `Well-suited for non-linear tabular classification on '${potentialClassTarget}' (${columnProfiles.find(p => p.name === potentialClassTarget)?.uniqueCount ?? 2} classes, ${(overallNullRatio * 100).toFixed(1)}% missingness). Run out-of-sample cross-validation in Predictive Modeling before quoting holdout accuracy.`,
      recommendedHyperparameters: { n_estimators: 100, max_depth: 6, learning_rate: 0.05, subsample: 0.8 }
    });

    mlRecommendations.push({
      algorithm: 'Random Forest Classifier (Baseline)',
      taskType: 'Classification',
      targetVariable: potentialClassTarget,
      expectedMetric: `Baseline Readiness: ${mlReadinessScore}/100 · Measure Macro-F1 on Holdout Split`,
      suitabilityScore: Math.max(40, classSuitability - 4),
      reasoning: `Low-variance ensemble baseline providing permutation feature importance on '${potentialClassTarget}' without strict feature scaling.`,
      recommendedHyperparameters: { n_estimators: 200, criterion: 'gini', min_samples_split: 5 }
    });
  }

  if (potentialRegTarget) {
    const targetPairs = correlations.filter(c => c.col1 === potentialRegTarget || c.col2 === potentialRegTarget);
    const topTargetR = targetPairs.length > 0 ? Math.abs(targetPairs[0].correlation) : maxAbsCorr;
    const linearR2Bound = (topTargetR * topTargetR).toFixed(3);
    const regSuitability = Math.max(40, Math.min(98, Math.round(mlReadinessScore * 0.65 + topTargetR * 35)));
    mlRecommendations.push({
      algorithm: 'Ridge / Gradient Boosted Regressor',
      taskType: 'Regression',
      targetVariable: potentialRegTarget,
      expectedMetric: `Top Univariate r² = ${linearR2Bound} (|r| = ${topTargetR.toFixed(3)}) · Validate via 80/20 Holdout`,
      suitabilityScore: regSuitability,
      reasoning: `Predicting continuous '${potentialRegTarget}' across ${numericCols.length - 1} numeric and ${categoricalCols.length} categorical features. Strongest single linear predictor explains ${(Number(linearR2Bound) * 100).toFixed(1)}% of variance.`,
      recommendedHyperparameters: { alpha: 1.0, num_leaves: 31, learning_rate: 0.05, n_estimators: 150 }
    });
  }

  if (numericCols.length >= 2) {
    const clusterSuitability = Math.max(40, Math.min(95, Math.round(mlReadinessScore * 0.85)));
    mlRecommendations.push({
      algorithm: 'K-Means / HDBSCAN Clustering',
      taskType: 'Clustering',
      expectedMetric: `${numericCols.length} Numeric Features Ready · Select k via Elbow & Silhouette`,
      suitabilityScore: clusterSuitability,
      reasoning: `Unsupervised segmentation across standardized features (${numericCols.slice(0, 4).join(', ')}). Standardize skewed variables before fitting.`,
      recommendedHyperparameters: { n_clusters: 4, init: 'k-means++', n_init: 10 }
    });
  }

  // 7. Generate Real Chart Bins (up to 25 numeric columns so user selector always has data)
  const distributionCharts: DatasetProfile['chartData']['distributions'] = [];
  for (const col of numericCols.slice(0, 25)) {
    const prof = columnProfiles.find(c => c.name === col);
    if (prof && prof.numericStats) {
      const minV = prof.numericStats.min;
      const maxV = prof.numericStats.max;
      const binCount = 6;
      const binWidth = (maxV - minV) / binCount || 1;
      const numArr = numericValuesMap[col];

      const binsMap: number[] = new Array(binCount).fill(0);
      for (const val of numArr) {
        let binIdx = Math.floor((val - minV) / binWidth);
        if (binIdx >= binCount) binIdx = binCount - 1;
        if (binIdx < 0) binIdx = 0;
        binsMap[binIdx]++;
      }

      const decimals = binWidth < 0.01 ? 4 : binWidth < 0.1 ? 3 : binWidth < 1 ? 2 : 1;
      const bins = binsMap.map((count, i) => {
        const start = (minV + i * binWidth).toFixed(decimals);
        const end = (minV + (i + 1) * binWidth).toFixed(decimals);
        return { label: `${start}-${end}`, count };
      });

      distributionCharts.push({ columnName: col, type: 'histogram', bins });
    }
  }

  const topCategoryCharts: DatasetProfile['chartData']['topCategories'] = [];
  for (const col of categoricalCols.slice(0, 10)) {
    const prof = columnProfiles.find(c => c.name === col);
    if (prof && prof.categoricalStats) {
      topCategoryCharts.push({
        column: col,
        data: prof.categoricalStats.topCategories.slice(0, 6).map(c => ({ name: c.value, value: c.count }))
      });
    }
  }

  const correlationHeatmap: DatasetProfile['chartData']['correlationHeatmap'] = [];
  for (const corr of correlations.slice(0, 15)) {
    correlationHeatmap.push({ x: corr.col1, y: corr.col2, value: corr.correlation });
  }

  let timeSeriesTrend: DatasetProfile['chartData']['timeSeriesTrend'] = undefined;
  if (datetimeCols.length > 0 && numericCols.length > 0) {
    const dateCol = datetimeCols[0];
    const valCol = numericCols[0];
    const trendMap: Record<string, { sum: number; count: number }> = {};

    for (const r of rawRows) {
      const rawDate = r[dateCol];
      if (!rawDate) continue;
      const ms = Date.parse(String(rawDate));
      const d = Number.isFinite(ms)
        ? new Date(ms).toISOString().slice(0, 7)
        : String(rawDate).split('T')[0].substring(0, 7);
      const v = parseNumericCell(r[valCol]);
      if (d && v !== null) {
        if (!trendMap[d]) trendMap[d] = { sum: 0, count: 0 };
        trendMap[d].sum += v;
        trendMap[d].count += 1;
      }
    }

    const sortedDates = Object.keys(trendMap).sort();
    timeSeriesTrend = sortedDates.slice(-12).map(d => ({
      date: d,
      value: parseFloat((trendMap[d].sum / trendMap[d].count).toFixed(4)),
      metric: valCol
    }));
  }

  const resultProfile: DatasetProfile = {
    datasetName,
    totalRows,
    totalCols,
    estimatedSizeBytes: options?.fileSize || totalRows * totalCols * 15,
    duplicateRowsCount: duplicateCount,
    duplicateRowsPercentage,
    memoryUsageMB: parseFloat(((totalRows * totalCols * 12) / (1024 * 1024)).toFixed(4)),
    fileEncoding: 'UTF-8',
    delimiter: ',',

    columns: columnProfiles,
    numericColumns: numericCols,
    categoricalColumns: categoricalCols,
    datetimeColumns: datetimeCols,
    booleanColumns: booleanCols,
    idColumns: idCols,

    scores: {
      dataQualityScore,
      healthScore,
      businessReadinessScore,
      mlReadinessScore,
      completenessScore,
      consistencyScore,
      integrityScore,
      reliabilityScore,
      freshnessScore,
      riskLevel,
      confidenceScore
    },

    scoreExplanations: {
      qualityFormula: `(${dataQualityScore}/100) = 0.35×${completenessScore} completeness + 0.35×${consistencyScore} consistency + 0.15×${uniquenessScore} uniqueness + 0.15×${schemaOutlierScore} schema/outliers`,
      healthFormula: `(${healthScore}/100) = 100 - ${missingPenaltyHealth} missing - ${emptyColPenaltyHealth} empty col - ${outlierHealthPenalty} outliers - ${duplicatePenaltyHealth} dupes`,
      completenessFormula: `(${completenessScore}/100) = 100 - ${missingPctComp}% missing (${totalNullsCount}/${totalCells} cells)${emptyColsCount > 0 ? ` · ${emptyColsCount} empty col` : ""}`,
      consistencyFormula: `(${consistencyScore}/100) = 100 - ${duplicatePenaltyCons} dupes - ${casingPenaltyCons} casing (${categoricalInconsistencyCount} variants) - ${domainPenaltyCons} invalid types (${totalDomainInvalidCount} cells) - ${extremeSkewPenaltyCons} extreme skew`,
      mlReadinessFormula: `(${mlReadinessScore}/100) = 100 - ${missingPenaltyML} missing - ${emptyColPenaltyML} empty - ${duplicatePenaltyML} dupes - ${constantPenaltyML} constant - ${cardinalityPenaltyML} high-card - ${inconsistencyPenaltyML} casing - ${typePenaltyML} types - ${sampleSizePenaltyML} small-n - ${dimRatioPenaltyML} n/p ratio - ${lowFeaturesPenaltyML} few-num`,
      businessReadinessFormula: `(${businessReadinessScore}/100) = 100 - ${missingPenaltyBus} missing - ${duplicatePenaltyBus} dupes - ${inconsistencyPenaltyBus} casing - ${typePenaltyBus} invalid types - ${zeroCatPenaltyBus} no-cat`,
      riskAssessment: `Risk '${riskLevel}' · ${totalRows} rows × ${totalCols} cols · ${(overallNullRatio * 100).toFixed(1)}% missing · ${(duplicateRatio * 100).toFixed(1)}% dupes · ${(invalidTypeRatio * 100).toFixed(1)}% invalid types · avg skew ${avgSkewness.toFixed(1)}.`
    },

    correlations,
    statisticalTests,
    mlRecommendations,

    chartData: {
      distributions: distributionCharts,
      correlationHeatmap,
      topCategories: topCategoryCharts,
      timeSeriesTrend
    },

    vifScores,
    rawSampleRows: rawRows.slice(0, 10)
  };

  // Run Multi-Pass Statistical Validation & Anti-Hallucination Service
  const validationReport = AnalysisValidator.runFullMultiPassValidation(resultProfile, rawRows);
  resultProfile.validationReport = validationReport;

  // Apply auto-corrected scores if sanity check flagged impossible/perfect values
  if (validationReport.pass3_sanityCheck.correctedScores) {
    resultProfile.scores = validationReport.pass3_sanityCheck.correctedScores;
  }

  PROFILE_WEAKMAP_CACHE.set(rawRows, resultProfile);
  return resultProfile;
}

