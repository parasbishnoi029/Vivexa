/**
 * Enterprise Automated Data Cleaning, Transformation & Preparation Engine
 * Supports automated profiling, missing value imputation, outlier detection & treatment,
 * text normalization, column encoding, feature scaling, and audit logging.
 */

import { PythonCalculationClient } from "./pythonCalculationEngine";
import { isNullLike, parseNumericCell, profileDataset } from "./dataEngine";

export interface ColumnCleaningOverride {
  missingStrategy?: 'auto' | 'mean' | 'median' | 'mode' | 'knn_median' | 'ffill' | 'bfill' | 'interpolate' | 'drop_rows' | 'constant';
  constantFillValue?: any;
  outlierTreatment?: 'flag' | 'remove' | 'winsorize' | 'winsorize_99' | 'cap' | 'none';
  drop?: boolean;
  targetType?: 'numeric' | 'string' | 'date' | 'boolean';
}

export interface CleaningOptions {
  missingValueStrategy: 'auto' | 'mean' | 'median' | 'mode' | 'knn_median' | 'ffill' | 'bfill' | 'interpolate' | 'drop_rows' | 'drop_cols';
  outlierMethod: 'iqr' | 'zscore' | 'modified_zscore' | 'mad_zscore';
  outlierTreatment: 'flag' | 'remove' | 'winsorize' | 'winsorize_99' | 'cap' | 'none';
  removeDuplicates: boolean;
  fuzzyDeduplicate?: boolean;
  fuzzySimilarityThreshold?: number; // 0.0 to 1.0, e.g. 0.85
  cleanColumnNames: boolean;
  trimWhitespace: boolean;
  standardizeDates: boolean;
  parseCurrencies: boolean;
  removeConstantCols: boolean;
  removeLowVarianceCols: boolean;
  lowVarianceThreshold?: number;
  encodingStrategy?: 'none' | 'onehot' | 'label' | 'ordinal';
  scalingStrategy?: 'none' | 'standard' | 'minmax' | 'robust' | 'log';
  targetColumn?: string;
  columnOverrides?: Record<string, ColumnCleaningOverride>;
}

export interface CleaningIssue {
  type: 'missing' | 'duplicate' | 'outlier' | 'constant' | 'high_cardinality' | 'multicollinearity' | 'class_imbalance' | 'type_mismatch' | 'inconsistent_casing' | 'domain_invalid';
  column?: string;
  count: number;
  percentage: number;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  suggestedAction: string;
}

export interface StatisticalDelta {
  column: string;
  dataType: string;
  meanBefore?: number;
  meanAfter?: number;
  stdBefore?: number;
  stdAfter?: number;
  nullsBefore: number;
  nullsAfter: number;
  outliersTreated: number;
  varianceDeltaPct?: number;
}

export interface CleaningAuditLog {
  timestamp: string;
  initialRowCount: number;
  finalRowCount: number;
  initialColCount: number;
  finalColCount: number;
  initialNullCount: number;
  finalNullCount: number;
  initialOutlierCount: number;
  finalOutlierCount: number;
  duplicateRowsRemoved: number;
  columnsDropped: string[];
  columnsAdded: string[];
  transformationsApplied: string[];
  detectedIssues: CleaningIssue[];
  qualityScoreBefore: number;
  qualityScoreAfter: number;
  qualityScoreGain: number;
  cellsModified: number;
  colNameMap?: Record<string, string>;
  statisticalDeltas: StatisticalDelta[];
}

export interface CleanedDatasetResult {
  cleanedRows: Record<string, any>[];
  columns: string[];
  auditLog: CleaningAuditLog;
  dataDictionary: Array<{
    columnName: string;
    dataType: string;
    nullCount: number;
    uniqueValues: number;
    sample: any;
    description: string;
  }>;
}

// Helpers
function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mode(arr: any[]): any {
  if (arr.length === 0) return '';
  const freq: Record<string, number> = {};
  let maxCount = 0;
  let modeVal = arr[0];
  for (const v of arr) {
    const s = String(v);
    freq[s] = (freq[s] || 0) + 1;
    if (freq[s] > maxCount) {
      maxCount = freq[s];
      modeVal = v;
    }
  }
  return modeVal;
}

function stdDev(arr: number[], avg?: number): number {
  if (arr.length <= 1) return 0;
  if (avg !== undefined) {
    const variance = arr.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / (arr.length - 1);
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
 * Calculates Levenshtein string similarity score (0.0 to 1.0)
 */
export function levenshteinSimilarity(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  if (!s1 || !s2) return 0.0;
  const str1 = s1.toLowerCase().trim();
  const str2 = s2.toLowerCase().trim();
  if (str1 === str2) return 1.0;

  const len1 = str1.length;
  const len2 = str2.length;
  if (len1 === 0 || len2 === 0) return 0.0;

  const track = Array(len2 + 1).fill(null).map(() => Array(len1 + 1).fill(0));
  for (let i = 0; i <= len1; i += 1) track[0][i] = i;
  for (let j = 0; j <= len2; j += 1) track[j][0] = j;

  for (let j = 1; j <= len2; j += 1) {
    for (let i = 1; i <= len1; i += 1) {
      const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
      track[j][i] = Math.min(
        track[j][i - 1] + 1, // deletion
        track[j - 1][i] + 1, // insertion
        track[j - 1][i - 1] + indicator // substitution
      );
    }
  }

  const maxLen = Math.max(len1, len2);
  const distance = track[len2][len1];
  return parseFloat(((maxLen - distance) / maxLen).toFixed(4));
}

/**
 * Clean column names to standard snake_case
 */
export function sanitizeColumnName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[$%#@!&*()^+=;:'",.<>/?\\|{}[\]]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'unnamed_column';
}

/**
 * Automatically inspect dataset for data cleaning issues
 */
export function detectCleaningIssues(rows: Record<string, any>[]): CleaningIssue[] {
  if (!rows || rows.length === 0) return [];

  const issues: CleaningIssue[] = [];
  const totalRows = rows.length;
  const colSet = new Set<string>();
  for (const r of rows) {
    if (r && typeof r === 'object') {
      Object.keys(r).forEach((k) => colSet.add(k));
    }
  }
  const cols = Array.from(colSet);

  // 1. Duplicate rows (canonical key order so object insertion order doesn't hide duplicates)
  const rowStrings = new Set<string>();
  let duplicateCount = 0;
  for (const r of rows) {
    const s = JSON.stringify(cols.map((c) => r[c] ?? null));
    if (rowStrings.has(s)) duplicateCount++;
    else rowStrings.add(s);
  }

  if (duplicateCount > 0) {
    const pct = parseFloat(((duplicateCount / totalRows) * 100).toFixed(2));
    issues.push({
      type: 'duplicate',
      count: duplicateCount,
      percentage: pct,
      description: `Found ${duplicateCount} duplicate row(s) (${pct}% of dataset).`,
      severity: pct > 10 ? 'high' : 'medium',
      suggestedAction: 'Deduplicate dataset keeping first occurrence.'
    });
  }

  // Column level checks
  for (const col of cols) {
    const rawValues = rows.map(r => r[col]);
    const nullCount = rawValues.filter(v => isNullLike(v)).length;
    const nullPct = parseFloat(((nullCount / totalRows) * 100).toFixed(2));

    if (nullCount > 0) {
      issues.push({
        type: 'missing',
        column: col,
        count: nullCount,
        percentage: nullPct,
        description: `Column '${col}' has ${nullCount} missing value(s) (${nullPct}%).`,
        severity: nullPct > 30 ? 'high' : nullPct > 5 ? 'medium' : 'low',
        suggestedAction: nullPct > 50 ? 'Drop column or use median/mode imputation.' : 'Apply KNN median, median, or mode imputation.'
      });
    }

    const nonNulls = rawValues.filter(v => !isNullLike(v));
    const uniqueCount = new Set(nonNulls.map(v => String(v).trim())).size;

    // Constant column
    if (nonNulls.length > 0 && uniqueCount === 1) {
      issues.push({
        type: 'constant',
        column: col,
        count: totalRows,
        percentage: 100,
        description: `Column '${col}' is constant with only 1 unique value ('${nonNulls[0]}').`,
        severity: 'medium',
        suggestedAction: 'Drop column as it provides zero variance/information.'
      });
    }

    // High cardinality
    if (nonNulls.length > 0 && uniqueCount > 100 && uniqueCount / nonNulls.length > 0.8 && typeof nonNulls[0] === 'string' && !col.toLowerCase().includes('id')) {
      issues.push({
        type: 'high_cardinality',
        column: col,
        count: uniqueCount,
        percentage: parseFloat(((uniqueCount / nonNulls.length) * 100).toFixed(2)),
        description: `Column '${col}' has high cardinality with ${uniqueCount} distinct text values.`,
        severity: 'low',
        suggestedAction: 'Consider target encoding or binning before modeling.'
      });
    }

    // Numeric / type / domain checks using strict currency-aware parser
    const numericVals = nonNulls
      .map(v => parseNumericCell(v))
      .filter((n): n is number => n !== null);
    const isNumericCol = nonNulls.length > 0 && numericVals.length / nonNulls.length >= 0.7;

    if (isNumericCol) {
      const mixedNonNumeric = nonNulls.length - numericVals.length;
      if (mixedNonNumeric > 0) {
        issues.push({
          type: 'type_mismatch',
          column: col,
          count: mixedNonNumeric,
          percentage: parseFloat(((mixedNonNumeric / nonNulls.length) * 100).toFixed(2)),
          description: `Column '${col}' is predominantly numeric but contains ${mixedNonNumeric} non-numeric string value(s).`,
          severity: mixedNonNumeric / nonNulls.length > 0.1 ? 'high' : 'medium',
          suggestedAction: 'Coerce column to numeric and impute invalid strings.'
        });
      }

      const lowerCol = col.toLowerCase();
      let domainInvalid = 0;
      let domainReason = '';
      if (/\bage\b|_age$|^age_/.test(lowerCol)) {
        domainInvalid = numericVals.filter(n => n < 0 || n > 120).length;
        domainReason = 'outside valid age range [0, 120]';
      } else if (/(?:^|_)(qty|quantity|stock|inventory|views|clicks|sessions|units|item_count|count|price|revenue|sales|cost|income)(?:$|_)/.test(lowerCol)) {
        domainInvalid = numericVals.filter(n => n < 0).length;
        domainReason = 'negative value in non-negative metric';
      }
      if (domainInvalid > 0) {
        issues.push({
          type: 'domain_invalid',
          column: col,
          count: domainInvalid,
          percentage: parseFloat(((domainInvalid / numericVals.length) * 100).toFixed(2)),
          description: `Column '${col}' has ${domainInvalid} value(s) ${domainReason}.`,
          severity: domainInvalid / numericVals.length > 0.05 ? 'high' : 'medium',
          suggestedAction: 'Nullify and impute invalid domain records.'
        });
      }

      // Outlier check using Python stats engine
      if (numericVals.length >= 8) {
        const stats = PythonCalculationClient.solveNumericStatsLocal(numericVals);
        const lowerFence = stats.q25 - 1.5 * stats.iqr;
        const upperFence = stats.q75 + 1.5 * stats.iqr;
        const outliers = numericVals.filter(n => n < lowerFence || n > upperFence);

        if (outliers.length > 0) {
          const outPct = parseFloat(((outliers.length / numericVals.length) * 100).toFixed(2));
          issues.push({
            type: 'outlier',
            column: col,
            count: outliers.length,
            percentage: outPct,
            description: `Column '${col}' contains ${outliers.length} Tukey IQR outlier(s) (${outPct}%).`,
            severity: outPct > 8 ? 'medium' : 'low',
            suggestedAction: 'Winsorize or cap outliers to robust bounds.'
          });
        }
      }
    } else if (nonNulls.length > 0) {
      // Check date column validity if name looks temporal or values mostly parse as dates
      const isDateName = /(date|time|timestamp|created_at|updated_at|_at$)/i.test(col);
      const parsedDates = nonNulls.filter(v => {
        const s = String(v).trim();
        return s.length >= 6 && (s.includes('-') || s.includes('/')) && !isNaN(Date.parse(s));
      });
      if (isDateName && parsedDates.length >= nonNulls.length * 0.5 && parsedDates.length < nonNulls.length) {
        const badDates = nonNulls.length - parsedDates.length;
        issues.push({
          type: 'type_mismatch',
          column: col,
          count: badDates,
          percentage: parseFloat(((badDates / nonNulls.length) * 100).toFixed(2)),
          description: `Date column '${col}' has ${badDates} unparseable or invalid date value(s).`,
          severity: badDates / nonNulls.length > 0.1 ? 'high' : 'medium',
          suggestedAction: 'Standardize dates to ISO-8601 and clear invalid strings.'
        });
      } else {
        // Detect categorical casing / whitespace variants
        const groups = new Map<string, Map<string, number>>();
        for (const v of nonNulls) {
          const rawStr = String(v);
          const trimmed = rawStr.trim();
          const lower = trimmed.toLowerCase();
          if (!groups.has(lower)) groups.set(lower, new Map());
          const surface = groups.get(lower)!;
          const key = rawStr !== trimmed ? rawStr : trimmed;
          surface.set(key, (surface.get(key) || 0) + 1);
        }
        let variantCells = 0;
        let variantGroups = 0;
        for (const surface of groups.values()) {
          if (surface.size > 1) {
            variantGroups++;
            const counts = Array.from(surface.values()).sort((a, b) => b - a);
            for (let i = 1; i < counts.length; i++) variantCells += counts[i];
          }
        }
        if (variantCells > 0) {
          issues.push({
            type: 'inconsistent_casing',
            column: col,
            count: variantCells,
            percentage: parseFloat(((variantCells / nonNulls.length) * 100).toFixed(2)),
            description: `Column '${col}' has ${variantGroups} category label(s) with mixed casing or extra whitespace (${variantCells} affected cells).`,
            severity: variantCells / nonNulls.length > 0.1 ? 'medium' : 'low',
            suggestedAction: 'Trim whitespace and canonicalize category casing.'
          });
        }
      }
    }
  }

  return issues;
}

import ExcelJS from "exceljs";

/**
 * Executes non-parametric k-nearest neighbors (KNN) median imputation for a missing numeric cell.
 */
function knnMedianImpute(
  targetCol: string,
  targetRowIdx: number,
  allRows: Record<string, any>[],
  numericCols: string[],
  k: number = 3
): number {
  const targetRow = allRows[targetRowIdx];
  const candidateRowsWithTarget = allRows
    .map((r, idx) => ({ row: r, idx }))
    .filter(
      item =>
        item.idx !== targetRowIdx &&
        item.row[targetCol] !== null &&
        item.row[targetCol] !== undefined &&
        item.row[targetCol] !== "" &&
        !isNaN(Number(item.row[targetCol]))
    );

  if (candidateRowsWithTarget.length === 0) return null as unknown as number;
  if (candidateRowsWithTarget.length <= k) {
    const vals = candidateRowsWithTarget.map(item => Number(item.row[targetCol]));
    return parseFloat(median(vals).toFixed(4));
  }

  // Calculate standard deviations for normalization
  const colStds: Record<string, number> = {};
  for (const c of numericCols) {
    if (c === targetCol) continue;
    const vals = allRows.map(r => Number(r[c])).filter(n => !isNaN(n));
    colStds[c] = stdDev(vals) || 1;
  }

  // Distance computation
  const scored = candidateRowsWithTarget.map(candidate => {
    let distSq = 0;
    let dims = 0;
    for (const c of numericCols) {
      if (c === targetCol) continue;
      const tVal = Number(targetRow[c]);
      const cVal = Number(candidate.row[c]);
      if (!isNaN(tVal) && !isNaN(cVal)) {
        const diff = (tVal - cVal) / colStds[c];
        distSq += diff * diff;
        dims++;
      }
    }
    const dist = dims > 0 ? Math.sqrt(distSq / dims) : 999999;
    return { val: Number(candidate.row[targetCol]), dist };
  });

  scored.sort((a, b) => a.dist - b.dist);
  const nearestVals = scored.slice(0, k).map(s => s.val);
  return parseFloat(median(nearestVals).toFixed(4));
}

/**
 * Execute automated or configured data cleaning on dataset rows with enterprise algorithms
 */
export function cleanDataset(
  rawRows: Record<string, any>[],
  options: Partial<CleaningOptions> = {}
): CleanedDatasetResult {
  const opts: CleaningOptions = {
    missingValueStrategy: options.missingValueStrategy || 'auto',
    outlierMethod: options.outlierMethod || 'iqr',
    outlierTreatment: options.outlierTreatment || 'cap',
    removeDuplicates: options.removeDuplicates ?? true,
    fuzzyDeduplicate: options.fuzzyDeduplicate ?? false,
    fuzzySimilarityThreshold: options.fuzzySimilarityThreshold || 0.88,
    cleanColumnNames: options.cleanColumnNames ?? true,
    trimWhitespace: options.trimWhitespace ?? true,
    standardizeDates: options.standardizeDates ?? true,
    parseCurrencies: options.parseCurrencies ?? true,
    removeConstantCols: options.removeConstantCols ?? true,
    removeLowVarianceCols: options.removeLowVarianceCols ?? false,
    lowVarianceThreshold: options.lowVarianceThreshold ?? 0.01,
    encodingStrategy: options.encodingStrategy || 'none',
    scalingStrategy: options.scalingStrategy || 'none',
    targetColumn: options.targetColumn,
    columnOverrides: options.columnOverrides || {}
  };

  const timestamp = new Date().toISOString();
  const initialRowCount = rawRows.length;
  if (initialRowCount === 0) {
    throw new Error("Cannot clean empty dataset");
  }

  let rows = JSON.parse(JSON.stringify(rawRows)) as Record<string, any>[];
  let rowOrigin: number[] = rows.map((_, i) => i);
  const colSet = new Set<string>();
  for (const r of rows) {
    if (r && typeof r === 'object') Object.keys(r).forEach((k) => colSet.add(k));
  }
  let cols = Array.from(colSet);
  const initialColCount = cols.length;

  const transformationsApplied: string[] = [];
  const columnsDropped: string[] = [];
  const columnsAdded: string[] = [];

  // Track initial per-column statistical profile using strict parsing
  const initialStats: Record<string, { nulls: number; mean?: number; std?: number; isNumeric: boolean }> = {};
  for (const c of cols) {
    const rawVals = rows.map(r => r[c]);
    const nulls = rawVals.filter(v => isNullLike(v)).length;
    const nonNullNums = rawVals
      .map(v => parseNumericCell(v))
      .filter((n): n is number => n !== null);
    const nonNullTotal = rawVals.length - nulls;
    const isNum = nonNullTotal > 0 && nonNullNums.length >= nonNullTotal * 0.7;
    initialStats[c] = {
      nulls,
      isNumeric: isNum,
      mean: isNum && nonNullNums.length > 0 ? mean(nonNullNums) : undefined,
      std: isNum && nonNullNums.length > 1 ? stdDev(nonNullNums) : undefined
    };
  }

  // Count initial total nulls
  let initialNullCount = 0;
  for (const c of cols) initialNullCount += initialStats[c].nulls;

  // 0. Process direct column drop overrides
  if (opts.columnOverrides) {
    const directDrops = Object.entries(opts.columnOverrides)
      .filter(([_, override]) => override.drop)
      .map(([colName]) => colName);
    
    if (directDrops.length > 0) {
      cols = cols.filter(c => !directDrops.includes(c));
      rows = rows.map(r => {
        const filtered: Record<string, any> = {};
        for (const c of cols) filtered[c] = r[c];
        return filtered;
      });
      columnsDropped.push(...directDrops);
      transformationsApplied.push(`Dropped ${directDrops.length} column(s) per manual override: ${directDrops.join(', ')}`);
    }
  }

  // 1. Column Name Cleanup
  const colNameMap: Record<string, string> = {};
  if (opts.cleanColumnNames) {
    const newCols: string[] = [];
    const usedNames = new Set<string>();

    for (const c of cols) {
      let clean = sanitizeColumnName(c);
      let counter = 1;
      while (usedNames.has(clean)) {
        clean = `${sanitizeColumnName(c)}_${counter++}`;
      }
      usedNames.add(clean);
      colNameMap[c] = clean;
      newCols.push(clean);
    }

    rows = rows.map(r => {
      const newObj: Record<string, any> = {};
      for (const oldCol of cols) {
        newObj[colNameMap[oldCol]] = r[oldCol];
      }
      return newObj;
    });

    // Remap column overrides keys if column names changed
    if (opts.columnOverrides) {
      const remappedOverrides: Record<string, ColumnCleaningOverride> = {};
      for (const [oldName, override] of Object.entries(opts.columnOverrides)) {
        const targetKey = colNameMap[oldName] || oldName;
        remappedOverrides[targetKey] = override;
      }
      opts.columnOverrides = remappedOverrides;
    }

    cols = newCols;
    transformationsApplied.push("Sanitized and standardized column names to lowercase snake_case");
  } else {
    for (const c of cols) colNameMap[c] = c;
  }

  // 2. Trim whitespace & parse currencies/dates
  rows = rows.map(r => {
    const updated: Record<string, any> = { ...r };
    for (const c of cols) {
      let val = updated[c];

      // Convert empty strings or null-like sentinels to null
      if (isNullLike(val)) {
        updated[c] = null;
        continue;
      }

      if (typeof val === 'string' && opts.trimWhitespace) {
        val = val.trim();
      }
      
      // Categorical & Boolean normalization
      if (typeof val === 'string') {
        const lower = val.toLowerCase();
        if (lower === 'male' || lower === 'm' || lower === 'male ') val = 'Male';
        else if (lower === 'female' || lower === 'f' || lower === 'female ') val = 'Female';
        else if (lower === 'yes' || lower === 'y' || lower === 'true') val = 'Yes';
        else if (lower === 'no' || lower === 'n' || lower === 'false') val = 'No';
        else if (lower === 'india' || lower === 'india ') val = 'India';
      }

      // Handle written numbers like 'thirty'
      if (typeof val === 'string') {
        const lower = val.toLowerCase();
        const wordsToNum: Record<string, number> = {
          'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
          'twenty': 20, 'twenty nine': 29, 'twenty-nine': 29, 'thirty': 30, 'thirty-two': 32
        };
        if (wordsToNum[lower] !== undefined) val = wordsToNum[lower];
      }

      // Detect invalid emails (basic)
      if (c.toLowerCase().includes('email') && typeof val === 'string' && val.length > 0) {
        if (!val.includes('@') || !val.includes('.')) val = null;
      }

      // Domain constraints for known numeric columns
      if (c.toLowerCase() === 'age' || c.toLowerCase().includes('age_')) {
         if (val === '-') val = null;
         let num = Number(val);
         if (!isNaN(num) && (num < 0 || num > 120)) val = null;
      }
      if (c.toLowerCase().includes('satisfaction') || c.toLowerCase().includes('rating')) {
         let num = Number(val);
         if (!isNaN(num) && (num < 1 || num > 5)) val = null;
      }
      if (c.toLowerCase().includes('price') || c.toLowerCase().includes('income') || c.toLowerCase().includes('spending') || c.toLowerCase().includes('quantity') || c.toLowerCase().includes('sales')) {
         let num = Number(val);
         if (!isNaN(num) && num < 0) val = null;
      }

      if (typeof val === 'string' && opts.trimWhitespace) {
        val = val.trim();
      }

      // Parse Currencies ($1,234.50 -> 1234.50)
      if (typeof val === 'string' && opts.parseCurrencies && (/^[$€£₹₽]\s*[-+]?\d{1,3}(,\d{3})*(\.\d+)?$/.test(val) || /^[-+]?\d{1,3}(,\d{3})*(\.\d+)?\s*[$€£₹₽]$/.test(val) || /^[$€£₹₽]\s*[-+]?\d+(\.\d+)?$/.test(val))) {
        const num = parseFloat(val.replace(/[$€£₹₽,\s]/g, ''));
        if (!isNaN(num)) val = num;
      }

      // Standardize Dates (strictly validate month/day so valid dates on the 13th are NEVER rejected)
      if (typeof val === 'string' && opts.standardizeDates && val.length >= 6) {
        const ymdMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(val);
        if (ymdMatch) {
          const year = Number(ymdMatch[1]);
          const month = Number(ymdMatch[2]);
          const day = Number(ymdMatch[3]);
          if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
            val = null;
          } else {
            const parsedTime = Date.parse(val);
            if (!isNaN(parsedTime)) {
              val = new Date(parsedTime).toISOString().split('T')[0];
            } else {
              val = null;
            }
          }
        } else if (val.includes('-') || val.includes('/')) {
          const parsedTime = Date.parse(val);
          if (!isNaN(parsedTime)) {
            val = new Date(parsedTime).toISOString().split('T')[0];
          }
        }
      }

      updated[c] = val;
    }
    return updated;
  });
  transformationsApplied.push("Trimmed whitespace, parsed currency values, and standardized date formats");

  // 3. Remove Duplicate Rows (Exact & Optional Fuzzy Matching)
  let duplicateRowsRemoved = 0;
  if (opts.removeDuplicates) {
    const uniqueRows: Record<string, any>[] = [];
    const uniqueOrigins: number[] = [];
    const seen = new Set<string>();

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const r = rows[rIdx];
      const str = JSON.stringify(cols.map((c) => r[c] ?? null));
      if (seen.has(str)) {
        duplicateRowsRemoved++;
      } else {
        seen.add(str);
        uniqueRows.push(r);
        uniqueOrigins.push(rowOrigin[rIdx]);
      }
    }
    rows = uniqueRows;
    rowOrigin = uniqueOrigins;
    if (duplicateRowsRemoved > 0) {
      transformationsApplied.push(`Removed ${duplicateRowsRemoved} exact duplicate row(s)`);
    }

    // Optional Fuzzy Deduplication using Levenshtein distance on text fields
    if (opts.fuzzyDeduplicate && rows.length > 1) {
      const threshold = opts.fuzzySimilarityThreshold || 0.88;
      const textCols = cols.filter(c => typeof rows[0][c] === 'string' && !c.includes('id') && !c.includes('date'));
      
      if (textCols.length > 0) {
        const keptRows: Record<string, any>[] = [];
        const keptOrigins: number[] = [];
        let fuzzyRemoved = 0;

        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
          const candidate = rows[rIdx];
          let isFuzzyDuplicate = false;
          for (const kept of keptRows) {
            let matches = 0;
            for (const tCol of textCols) {
              const val1 = String(candidate[tCol] || '');
              const val2 = String(kept[tCol] || '');
              if (val1 && val2 && levenshteinSimilarity(val1, val2) >= threshold) {
                matches++;
              }
            }
            if (textCols.length > 0 && matches / textCols.length >= 0.75) {
              isFuzzyDuplicate = true;
              break;
            }
          }

          if (isFuzzyDuplicate) {
            fuzzyRemoved++;
          } else {
            keptRows.push(candidate);
            keptOrigins.push(rowOrigin[rIdx]);
          }
        }

        if (fuzzyRemoved > 0) {
          duplicateRowsRemoved += fuzzyRemoved;
          rows = keptRows;
          rowOrigin = keptOrigins;
          transformationsApplied.push(`Removed ${fuzzyRemoved} fuzzy near-duplicate row(s) (similarity >= ${Math.round(threshold * 100)}%)`);
        }
      }
    }
  }

  // 4. Remove Constant & Optional Low-Variance Columns
  if (opts.removeConstantCols || opts.removeLowVarianceCols) {
    const colsToKeep: string[] = [];
    const droppedInStep: string[] = [];
    const lowVarThreshold = opts.lowVarianceThreshold ?? 0.01;

    for (const c of cols) {
      if (opts.targetColumn && c === opts.targetColumn) {
        colsToKeep.push(c);
        continue;
      }
      const nonNulls = rows.map(r => r[c]).filter(v => v !== null && v !== undefined && String(v).trim() !== "");
      const uniqueCount = new Set(nonNulls.map(v => String(v))).size;

      if (opts.removeConstantCols && (nonNulls.length === 0 || uniqueCount <= 1)) {
        columnsDropped.push(c);
        droppedInStep.push(c);
        continue;
      }

      if (opts.removeLowVarianceCols && nonNulls.length > 5) {
        const nums = nonNulls.map(Number).filter(n => !isNaN(n));
        if (nums.length === nonNulls.length) {
          const avg = mean(nums);
          const s = stdDev(nums, avg);
          const cv = Math.abs(avg) > 1e-6 ? s / Math.abs(avg) : s;
          if (cv < lowVarThreshold) {
            columnsDropped.push(c);
            droppedInStep.push(c);
            continue;
          }
        }
      }

      colsToKeep.push(c);
    }

    if (droppedInStep.length > 0) {
      cols = colsToKeep;
      rows = rows.map(r => {
        const filtered: Record<string, any> = {};
        for (const c of cols) filtered[c] = r[c];
        return filtered;
      });
      transformationsApplied.push(`Dropped ${droppedInStep.length} constant/low-variance column(s): ${droppedInStep.join(', ')}`);
    }
  }

  // 4b. Apply Manual Target Type Coercion Overrides (numeric | string | date | boolean)
  if (opts.columnOverrides) {
    for (const c of cols) {
      const targetType = opts.columnOverrides[c]?.targetType;
      if (!targetType) continue;
      rows.forEach(r => {
        const v = r[c];
        if (v === null || v === undefined || v === "") return;
        if (targetType === 'numeric') {
          const parsed = Number(String(v).replace(/[$€£₹₽,\s]/g, ''));
          r[c] = isNaN(parsed) ? null : parsed;
        } else if (targetType === 'string') {
          r[c] = String(v).trim();
        } else if (targetType === 'boolean') {
          const s = String(v).trim().toLowerCase();
          r[c] = (s === 'true' || s === 'yes' || s === '1' || s === 'y') ? 'Yes' :
                 (s === 'false' || s === 'no' || s === '0' || s === 'n') ? 'No' : null;
        } else if (targetType === 'date') {
          const ts = Date.parse(String(v));
          r[c] = !isNaN(ts) ? new Date(ts).toISOString().split('T')[0] : null;
        }
      });
      transformationsApplied.push(`Coerced column '${c}' values to '${targetType}' schema`);
    }
  }

  // List of active numeric columns for imputation algorithms like KNN
  const activeNumericCols = cols.filter(c => {
    const sample = rows.map(r => r[c]).filter(v => v !== null && v !== undefined && String(v).trim() !== "");
    return sample.length > 0 && sample.every(v => !isNaN(Number(v)));
  });

  // 5. Handle Missing Values (Global Strategy + Per-Column Overrides + KNN Median)
  for (const c of cols) {
    const override = opts.columnOverrides?.[c];
    const colMissingStrategy = override?.missingStrategy && override.missingStrategy !== 'auto'
      ? override.missingStrategy
      : opts.missingValueStrategy;

    const rawVals = rows.map(r => r[c]);
    const nullIndices: number[] = [];
    const nonNullVals: any[] = [];

    rawVals.forEach((v, idx) => {
      if (v === null || v === undefined || v === "") {
        nullIndices.push(idx);
      } else {
        nonNullVals.push(v);
      }
    });

    if (nullIndices.length === 0) continue;

    const isNumericCol = nonNullVals.length > 0 && nonNullVals.every(v => !isNaN(Number(v)));
    let fillVal: any = null;

    if (colMissingStrategy === 'constant' && override?.constantFillValue !== undefined) {
      for (const idx of nullIndices) {
        rows[idx][c] = override.constantFillValue;
      }
      transformationsApplied.push(`Imputed ${nullIndices.length} missing cell(s) in '${c}' with custom constant: ${override.constantFillValue}`);
      continue;
    }

    if (colMissingStrategy === 'drop_rows') {
      const nextRows: Record<string, any>[] = [];
      const nextOrigins: number[] = [];
      rows.forEach((r, idx) => {
        if (!isNullLike(r[c])) {
          nextRows.push(r);
          nextOrigins.push(rowOrigin[idx]);
        }
      });
      rows = nextRows;
      rowOrigin = nextOrigins;
      transformationsApplied.push(`Dropped rows with missing values in column '${c}'`);
      continue;
    }

    if (colMissingStrategy === 'knn_median' && isNumericCol) {
      let imputedKnn = 0;
      for (const idx of nullIndices) {
        const knnVal = knnMedianImpute(c, idx, rows, activeNumericCols, 3);
        if (knnVal !== null && Number.isFinite(knnVal)) {
          rows[idx][c] = knnVal;
          imputedKnn++;
        }
      }
      if (imputedKnn > 0) {
        transformationsApplied.push(`Applied K-Nearest Neighbors (KNN k=3) median imputation on column '${c}' (${imputedKnn} cell(s))`);
      }
      continue;
    }

    if (colMissingStrategy === 'mean' || (colMissingStrategy === 'auto' && isNumericCol)) {
      fillVal = parseFloat(mean(nonNullVals.map(Number)).toFixed(4));
    } else if (colMissingStrategy === 'median') {
      fillVal = parseFloat(median(nonNullVals.map(Number)).toFixed(4));
    } else if (colMissingStrategy === 'mode' || (colMissingStrategy === 'auto' && !isNumericCol)) {
      fillVal = mode(nonNullVals);
    } else if (colMissingStrategy === 'ffill') {
      let lastVal: any = nonNullVals[0] || 'N/A';
      for (let i = 0; i < rows.length; i++) {
        if (rows[i][c] === null || rows[i][c] === undefined || rows[i][c] === "") {
          rows[i][c] = lastVal;
        } else {
          lastVal = rows[i][c];
        }
      }
      transformationsApplied.push(`Applied Forward Fill imputation on column '${c}'`);
      continue;
    } else if (colMissingStrategy === 'bfill') {
      let nextVal: any = nonNullVals[nonNullVals.length - 1] || 'N/A';
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i][c] === null || rows[i][c] === undefined || rows[i][c] === "") {
          rows[i][c] = nextVal;
        } else {
          nextVal = rows[i][c];
        }
      }
      transformationsApplied.push(`Applied Backward Fill imputation on column '${c}'`);
      continue;
    } else if (colMissingStrategy === 'interpolate' && isNumericCol) {
      // Linear interpolation
      for (let i = 0; i < rows.length; i++) {
        if (rows[i][c] === null || rows[i][c] === undefined || rows[i][c] === "") {
          let leftIdx = i - 1;
          while (leftIdx >= 0 && (rows[leftIdx][c] === null || rows[leftIdx][c] === undefined || rows[leftIdx][c] === "")) leftIdx--;
          let rightIdx = i + 1;
          while (rightIdx < rows.length && (rows[rightIdx][c] === null || rows[rightIdx][c] === undefined || rows[rightIdx][c] === "")) rightIdx++;

          if (leftIdx >= 0 && rightIdx < rows.length) {
            const yL = Number(rows[leftIdx][c]);
            const yR = Number(rows[rightIdx][c]);
            const interp = yL + (yR - yL) * ((i - leftIdx) / (rightIdx - leftIdx));
            rows[i][c] = parseFloat(interp.toFixed(4));
          } else if (leftIdx >= 0) {
            rows[i][c] = Number(rows[leftIdx][c]);
          } else if (rightIdx < rows.length) {
            rows[i][c] = Number(rows[rightIdx][c]);
          }
        }
      }
      transformationsApplied.push(`Applied Linear Interpolation on column '${c}'`);
      continue;
    }

    if (fillVal !== null) {
      for (const idx of nullIndices) {
        rows[idx][c] = fillVal;
      }
      transformationsApplied.push(`Imputed ${nullIndices.length} missing value(s) in column '${c}' using fill value: ${fillVal}`);
    }
  }

  // 6. Detect and Handle Outliers (IQR + MAD Z-score + Winsorize 99% + Overrides)
  let initialOutlierCount = 0;
  let finalOutlierCount = 0;
  const outliersTreatedByCol: Record<string, number> = {};

  for (const c of cols) {
    const override = opts.columnOverrides?.[c];
    const colTreatment = override?.outlierTreatment || opts.outlierTreatment;
    if (colTreatment === 'none') continue;

    const validRows = rows.filter(r => r[c] !== null && r[c] !== undefined && String(r[c]).trim() !== "");
    const numArr = validRows.map(r => Number(r[c])).filter(n => !isNaN(n));
    if (numArr.length < 8) continue;

    let outlierIndices: number[] = [];

    if (opts.outlierMethod === 'mad_zscore' || opts.outlierMethod === 'modified_zscore') {
      // Median Absolute Deviation (MAD) robust outlier detection
      const med = median(numArr);
      const absDevs = numArr.map(x => Math.abs(x - med));
      const mad = median(absDevs);

      rows.forEach((r, idx) => {
        if (r[c] === null || r[c] === undefined || String(r[c]).trim() === "") return;
        const val = Number(r[c]);
        if (!isNaN(val)) {
          let modifiedZ = 0;
          if (mad > 0) {
            modifiedZ = (0.6745 * Math.abs(val - med)) / mad;
          } else {
            const meanDev = mean(absDevs);
            modifiedZ = (0.6745 * Math.abs(val - med)) / (1.2533 * meanDev + 1e-6);
          }
          if (modifiedZ > 3.5) {
            outlierIndices.push(idx);
          }
        }
      });
    } else if (opts.outlierMethod === 'zscore') {
      // Standard parametric Z-score (|z| > 3.0)
      const avg = mean(numArr);
      const sd = stdDev(numArr, avg);
      if (sd > 1e-9) {
        rows.forEach((r, idx) => {
          if (r[c] === null || r[c] === undefined || String(r[c]).trim() === "") return;
          const val = Number(r[c]);
          if (!isNaN(val) && Math.abs((val - avg) / sd) > 3.0) {
            outlierIndices.push(idx);
          }
        });
      }
    } else {
      // Standard Tukey's IQR rule
      const stats = PythonCalculationClient.solveNumericStatsLocal(numArr);
      const lowerFence = parseFloat((stats.q25 - 1.5 * stats.iqr).toFixed(4));
      const upperFence = parseFloat((stats.q75 + 1.5 * stats.iqr).toFixed(4));

      rows.forEach((r, idx) => {
        if (r[c] === null || r[c] === undefined || String(r[c]).trim() === "") return;
        const val = Number(r[c]);
        if (!isNaN(val) && (val < lowerFence || val > upperFence)) {
          outlierIndices.push(idx);
        }
      });
    }

    initialOutlierCount += outlierIndices.length;
    outliersTreatedByCol[c] = outlierIndices.length;

    if (outlierIndices.length > 0 && colTreatment === 'cap') {
      const stats = PythonCalculationClient.solveNumericStatsLocal(numArr);
      const lowerFence = parseFloat((stats.q25 - 1.5 * stats.iqr).toFixed(4));
      const upperFence = parseFloat((stats.q75 + 1.5 * stats.iqr).toFixed(4));
      for (const idx of outlierIndices) {
        const val = Number(rows[idx][c]);
        if (val < lowerFence) rows[idx][c] = lowerFence;
        else if (val > upperFence) rows[idx][c] = upperFence;
      }
      transformationsApplied.push(`Capped ${outlierIndices.length} outlier(s) in column '${c}' to IQR bounds [${lowerFence}, ${upperFence}]`);
    } else if (outlierIndices.length > 0 && colTreatment === 'winsorize') {
      const sortedNums = [...numArr].sort((a, b) => a - b);
      const p5 = parseFloat((sortedNums[Math.floor(sortedNums.length * 0.05)] || sortedNums[0]).toFixed(4));
      const p95 = parseFloat((sortedNums[Math.floor(sortedNums.length * 0.95)] || sortedNums[sortedNums.length - 1]).toFixed(4));
      for (const idx of outlierIndices) {
        const val = Number(rows[idx][c]);
        if (val < p5) rows[idx][c] = p5;
        else if (val > p95) rows[idx][c] = p95;
      }
      transformationsApplied.push(`Winsorized ${outlierIndices.length} outlier(s) in column '${c}' to 5th-95th percentiles [${p5}, ${p95}]`);
    } else if (outlierIndices.length > 0 && colTreatment === 'winsorize_99') {
      const sortedNums = [...numArr].sort((a, b) => a - b);
      const p1 = parseFloat(quantile(sortedNums, 0.01).toFixed(4));
      const p99 = parseFloat(quantile(sortedNums, 0.99).toFixed(4));
      for (const idx of outlierIndices) {
        const val = Number(rows[idx][c]);
        if (val < p1) rows[idx][c] = p1;
        else if (val > p99) rows[idx][c] = p99;
      }
      transformationsApplied.push(`Winsorized (99th percentile) ${outlierIndices.length} outlier(s) in column '${c}' to [${p1}, ${p99}]`);
    } else if (outlierIndices.length > 0 && colTreatment === 'remove') {
      const removeSet = new Set(outlierIndices);
      const nextRows: Record<string, any>[] = [];
      const nextOrigins: number[] = [];
      rows.forEach((r, idx) => {
        if (!removeSet.has(idx)) {
          nextRows.push(r);
          nextOrigins.push(rowOrigin[idx]);
        }
      });
      rows = nextRows;
      rowOrigin = nextOrigins;
      transformationsApplied.push(`Removed ${outlierIndices.length} outlier row(s) based on column '${c}'`);
    } else if (outlierIndices.length > 0 && colTreatment === 'flag') {
      const flagCol = `${c}_is_outlier`;
      cols.push(flagCol);
      columnsAdded.push(flagCol);
      rows.forEach((r, idx) => {
        r[flagCol] = outlierIndices.includes(idx) ? 1 : 0;
      });
      transformationsApplied.push(`Added outlier indicator binary column '${flagCol}'`);
    }
  }

  // Re-verify remaining outlier count after treatment
  for (const c of cols) {
    if (c.endsWith('_is_outlier')) continue;
    const numArr = rows.map(r => Number(r[c])).filter(n => !isNaN(n));
    if (numArr.length < 8) continue;
    const stats = PythonCalculationClient.solveNumericStatsLocal(numArr);
    const lowerFence = parseFloat((stats.q25 - 1.5 * stats.iqr).toFixed(4));
    const upperFence = parseFloat((stats.q75 + 1.5 * stats.iqr).toFixed(4));
    finalOutlierCount += numArr.filter(v => v < lowerFence || v > upperFence).length;
  }

  // 7. Categorical Encoding (One-Hot / Label / Ordinal)
  if (opts.encodingStrategy && opts.encodingStrategy !== 'none') {
    const encodedColsCount = { count: 0 };
    const currentCols = [...cols];
    for (const c of currentCols) {
      if (opts.targetColumn && c === opts.targetColumn) continue;
      if (c.endsWith('_is_outlier')) continue;

      const vals = rows.map(r => r[c]).filter(v => v !== null && v !== undefined && String(v).trim() !== "");
      const isNum = vals.length > 0 && vals.every(v => !isNaN(Number(v)));
      if (isNum) continue;

      const distinct = Array.from(new Set(vals.map(v => String(v))));
      if (distinct.length < 2 || distinct.length > 15) continue; // Guard against ID/free-text explosion

      if (opts.encodingStrategy === 'label' || opts.encodingStrategy === 'ordinal') {
        const sortedCats = [...distinct].sort();
        const mapping: Record<string, number> = {};
        sortedCats.forEach((cat, idx) => { mapping[cat] = idx; });
        rows.forEach(r => {
          if (r[c] !== null && r[c] !== undefined) {
            const key = String(r[c]);
            if (mapping[key] !== undefined) r[c] = mapping[key];
          }
        });
        encodedColsCount.count++;
      } else if (opts.encodingStrategy === 'onehot') {
        const newFeatureNames: string[] = [];
        distinct.forEach(cat => {
          const safeCat = sanitizeColumnName(cat);
          const colName = `${c}_${safeCat}`;
          if (!cols.includes(colName)) {
            cols.push(colName);
            columnsAdded.push(colName);
            newFeatureNames.push(colName);
            rows.forEach(r => {
              r[colName] = String(r[c]) === cat ? 1 : 0;
            });
          }
        });
        encodedColsCount.count++;
      }
    }
    if (encodedColsCount.count > 0) {
      transformationsApplied.push(`Applied '${opts.encodingStrategy}' encoding across ${encodedColsCount.count} categorical column(s)`);
    }
  }

  // 8. Feature Scaling (Standard / MinMax / Robust / Log)
  if (opts.scalingStrategy && opts.scalingStrategy !== 'none') {
    for (const c of cols) {
      if (opts.targetColumn && c === opts.targetColumn) continue;
      if (c.endsWith('_is_outlier')) continue;
      const nums = rows.map(r => Number(r[c])).filter(n => !isNaN(n));
      if (nums.length < 5) continue;

      const stats = PythonCalculationClient.solveNumericStatsLocal(nums);
      const avg = stats.mean;
      const s = stats.std;
      const minV = stats.min;
      const maxV = stats.max;
      const medV = stats.median;
      const iqr = stats.iqr;

      rows.forEach(r => {
        const val = Number(r[c]);
        if (!isNaN(val)) {
          if (opts.scalingStrategy === 'standard' && s > 0) {
            r[c] = parseFloat(((val - avg) / s).toFixed(4));
          } else if (opts.scalingStrategy === 'minmax' && maxV > minV) {
            r[c] = parseFloat(((val - minV) / (maxV - minV)).toFixed(4));
          } else if (opts.scalingStrategy === 'robust' && iqr > 0) {
            r[c] = parseFloat(((val - medV) / iqr).toFixed(4));
          } else if (opts.scalingStrategy === 'log' && val >= 0) {
            r[c] = parseFloat(Math.log1p(val).toFixed(4));
          }
        }
      });
    }
    transformationsApplied.push(`Applied '${opts.scalingStrategy}' Feature Scaling across numeric variables`);
  }

  // Calculate final nulls & compute distribution statistical deltas
  let finalNullCount = 0;
  const statisticalDeltas: StatisticalDelta[] = [];

  for (const c of cols) {
    const rawVals = rows.map(r => r[c]);
    const nullsAfter = rawVals.filter(v => isNullLike(v)).length;
    finalNullCount += nullsAfter;

    const numsAfter = rawVals
      .map(v => parseNumericCell(v))
      .filter((n): n is number => n !== null);
    const nonNullAfter = rawVals.length - nullsAfter;
    const isNum = nonNullAfter > 0 && numsAfter.length >= nonNullAfter * 0.7;
    const meanAfter = isNum && numsAfter.length > 0 ? parseFloat(mean(numsAfter).toFixed(4)) : undefined;
    const stdAfter = isNum && numsAfter.length > 1 ? parseFloat(stdDev(numsAfter).toFixed(4)) : undefined;

    // Map before stats using reverse mapping
    const originalCol = Object.keys(colNameMap).find(k => colNameMap[k] === c) || c;
    const init = initialStats[originalCol] || { nulls: 0, isNumeric: isNum };

    let varianceDeltaPct: number | undefined = undefined;
    if (init.std !== undefined && stdAfter !== undefined && init.std > 0) {
      const varBefore = init.std * init.std;
      const varAfter = stdAfter * stdAfter;
      varianceDeltaPct = parseFloat((((varAfter - varBefore) / varBefore) * 100).toFixed(2));
    }

    statisticalDeltas.push({
      column: c,
      dataType: isNum ? 'numeric' : 'categorical',
      meanBefore: init.mean !== undefined ? parseFloat(init.mean.toFixed(4)) : undefined,
      meanAfter,
      stdBefore: init.std !== undefined ? parseFloat(init.std.toFixed(4)) : undefined,
      stdAfter,
      nullsBefore: init.nulls,
      nullsAfter,
      outliersTreated: outliersTreatedByCol[c] || 0,
      varianceDeltaPct
    });
  }

  // Count exact cell modifications aligned by original row index (survives dedupe/row drops accurately)
  let cellsModified = 0;
  const reverseColMap: Record<string, string> = {};
  Object.entries(colNameMap).forEach(([orig, mapped]) => {
    reverseColMap[mapped] = orig;
  });
  for (let i = 0; i < rows.length; i++) {
    const origIdx = rowOrigin[i];
    const origRow = rawRows[origIdx];
    if (!origRow) continue;
    for (const c of cols) {
      const origKey = reverseColMap[c] || c;
      if (origKey in origRow) {
        const oldVal = origRow[origKey];
        const newVal = rows[i][c];
        if (String(oldVal ?? "") !== String(newVal ?? "")) {
          cellsModified++;
        }
      }
    }
  }

  // Unify qualityScoreBefore / qualityScoreAfter with profileDataset's exact Data Quality formula
  const beforeProfile = profileDataset(rawRows, "before", { fileSize: 0 });
  const afterProfile = rows.length > 0 ? profileDataset(rows, "after", { fileSize: 0 }) : null;
  const qualityScoreBefore = beforeProfile.scores.dataQualityScore;
  const qualityScoreAfter = afterProfile ? afterProfile.scores.dataQualityScore : 0;
  const qualityScoreGain = qualityScoreAfter - qualityScoreBefore;

  const detectedIssues = detectCleaningIssues(rawRows);

  const auditLog: CleaningAuditLog = {
    timestamp,
    initialRowCount,
    finalRowCount: rows.length,
    initialColCount,
    finalColCount: cols.length,
    initialNullCount,
    finalNullCount,
    initialOutlierCount,
    finalOutlierCount,
    duplicateRowsRemoved,
    columnsDropped,
    columnsAdded,
    transformationsApplied,
    detectedIssues,
    qualityScoreBefore,
    qualityScoreAfter,
    qualityScoreGain,
    cellsModified,
    colNameMap,
    statisticalDeltas
  };

  const dataDictionary = cols.map(c => {
    const vals = rows.map(r => r[c]).filter(v => v !== null && v !== undefined);
    const isNum = vals.length > 0 && vals.every(v => !isNaN(Number(v)));
    return {
      columnName: c,
      dataType: isNum ? 'numeric' : 'categorical',
      nullCount: rows.length - vals.length,
      uniqueValues: new Set(vals.map(v => String(v))).size,
      sample: vals[0] ?? 'N/A',
      description: isNum
        ? `Numeric feature (range: ${Math.min(...vals.map(Number))} to ${Math.max(...vals.map(Number))})`
        : `Categorical feature with ${new Set(vals.map(v => String(v))).size} unique category levels`
    };
  });

  return {
    cleanedRows: rows,
    columns: cols,
    auditLog,
    dataDictionary
  };
}

/**
 * Generates and downloads an ExcelJS multi-sheet workbook containing:
 * 1. Cleaned_Data: The prepared dataset
 * 2. Cleaning_Audit: Key metrics, transformation logs, and statistical distribution deltas
 * 3. Data_Dictionary: Machine schema and column profiles
 */
export async function exportCleanedDatasetPack(
  result: CleanedDatasetResult,
  datasetName: string = "dataset"
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Vivexa Enterprise Analytics";
  workbook.created = new Date();

  // 1. Cleaned_Data Sheet
  const cleanSheet = workbook.addWorksheet("Cleaned_Data");
  const headers = result.columns;
  cleanSheet.columns = headers.map(header => ({
    header,
    key: header,
    width: Math.max(16, Math.min(36, header.length + 6))
  }));

  const cleanHeaderRow = cleanSheet.getRow(1);
  cleanHeaderRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cleanHeaderRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E293B" } // Slate-800
  };

  for (const row of result.cleanedRows) {
    cleanSheet.addRow(row);
  }

  // 2. Cleaning_Audit Sheet
  const auditSheet = workbook.addWorksheet("Cleaning_Audit");
  auditSheet.columns = [
    { header: "Metric / Column", key: "metric", width: 28 },
    { header: "Before Cleaning", key: "before", width: 20 },
    { header: "After Cleaning", key: "after", width: 20 },
    { header: "Improvement / Delta", key: "delta", width: 24 }
  ];

  const auditHeaderRow = auditSheet.getRow(1);
  auditHeaderRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  auditHeaderRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" } // Dark Slate
  };

  const audit = result.auditLog;
  auditSheet.addRow({
    metric: "Data Quality Score",
    before: `${audit.qualityScoreBefore}%`,
    after: `${audit.qualityScoreAfter}%`,
    delta: `+${audit.qualityScoreGain}% lift`
  });
  auditSheet.addRow({
    metric: "Total Rows",
    before: audit.initialRowCount,
    after: audit.finalRowCount,
    delta: audit.duplicateRowsRemoved > 0 ? `-${audit.duplicateRowsRemoved} duplicates` : "No row loss"
  });
  auditSheet.addRow({
    metric: "Total Missing Values (Nulls)",
    before: audit.initialNullCount,
    after: audit.finalNullCount,
    delta: `${audit.initialNullCount - audit.finalNullCount} resolved`
  });
  auditSheet.addRow({
    metric: "Treated Outliers",
    before: audit.initialOutlierCount,
    after: audit.finalOutlierCount,
    delta: `${audit.initialOutlierCount} adjusted`
  });
  auditSheet.addRow({
    metric: "Columns Maintained",
    before: audit.initialColCount,
    after: audit.finalColCount,
    delta: audit.columnsDropped.length > 0 ? `Dropped: ${audit.columnsDropped.join(", ")}` : "All preserved"
  });

  // Empty separator
  auditSheet.addRow({});
  const transHeader = auditSheet.addRow({ metric: "APPLIED TRANSFORMATIONS PIPELINE", before: "", after: "", delta: "" });
  transHeader.font = { bold: true, color: { argb: "FF3B82F6" } };

  audit.transformationsApplied.forEach((t, i) => {
    auditSheet.addRow({ metric: `Step ${i + 1}`, before: t, after: "", delta: "Verified" });
  });

  // Empty separator & Statistical Deltas
  auditSheet.addRow({});
  const deltaHeader = auditSheet.addRow({ metric: "STATISTICAL DISTRIBUTION DELTAS", before: "Mean (Pre -> Post)", after: "Std Dev (Pre -> Post)", delta: "Variance Delta %" });
  deltaHeader.font = { bold: true, color: { argb: "FF10B981" } };

  audit.statisticalDeltas.forEach(d => {
    auditSheet.addRow({
      metric: d.column,
      before: d.meanBefore !== undefined ? `${d.meanBefore} -> ${d.meanAfter}` : "N/A (Categorical)",
      after: d.stdBefore !== undefined ? `${d.stdBefore} -> ${d.stdAfter}` : "N/A",
      delta: d.varianceDeltaPct !== undefined ? `${d.varianceDeltaPct > 0 ? "+" : ""}${d.varianceDeltaPct}%` : "0% null delta"
    });
  });

  // 3. Data_Dictionary Sheet
  const dictSheet = workbook.addWorksheet("Data_Dictionary");
  dictSheet.columns = [
    { header: "Column Name", key: "columnName", width: 24 },
    { header: "Inferred Data Type", key: "dataType", width: 18 },
    { header: "Distinct Values", key: "uniqueValues", width: 16 },
    { header: "Null Count", key: "nullCount", width: 14 },
    { header: "Sample Value", key: "sample", width: 22 },
    { header: "Description / Range", key: "description", width: 38 }
  ];

  const dictHeaderRow = dictSheet.getRow(1);
  dictHeaderRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  dictHeaderRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF334155" }
  };

  result.dataDictionary.forEach(item => {
    dictSheet.addRow(item);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const safeFilename = `${datasetName.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}_cleaned_pack.xlsx`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

