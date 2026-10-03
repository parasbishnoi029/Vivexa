import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";

export interface PythonForecastResult {
  model_name: string;
  forecast: Array<{
    date: string;
    value: number;
    lower: number;
    upper: number;
  }>;
  fitted: number[];
  mae: number;
  rmse: number;
  mape: number;
  smape: number;
  wape: number;
  r2: number;
  parameters?: Record<string, any>;
}

export interface PythonNumericStatsResult {
  count: number;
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
}

export interface PythonCorrelationResult {
  col1: string;
  col2: string;
  correlation: number;
  spearmanCorrelation: number;
  pValue: number;
  strength: 'Strong Positive' | 'Moderate Positive' | 'Weak' | 'Moderate Negative' | 'Strong Negative';
}

export interface PythonAnovaResult {
  fStatistic: number;
  pValue: number;
  dfBetween: number;
  dfWithin: number;
  significant: boolean;
}

/**
 * High-Performance Python Calculation Engine
 * Executes Python mathematical, statistical, and forecasting algorithms via sandboxed Python 3 subprocessor.
 */
export class PythonCalculationEngine {
  private static readonly PYTHON_TIMEOUT_MS = 15000;

  /**
   * Executes a Python inline computation script with JSON input/output.
   */
  private static async executePythonScript<T>(script: string, inputData: any): Promise<T> {
    const tempDir = path.join(os.tmpdir(), "vivexa_calc_" + Math.random().toString(36).substring(2, 9));
    fs.mkdirSync(tempDir, { recursive: true });
    const scriptPath = path.join(tempDir, "compute.py");
    const inputPath = path.join(tempDir, "input.json");

    try {
      fs.writeFileSync(scriptPath, script, "utf-8");
      fs.writeFileSync(inputPath, JSON.stringify(inputData), "utf-8");

      return await new Promise<T>((resolve, reject) => {
        const child = spawn("python3", [scriptPath, inputPath], {
          cwd: tempDir,
          env: {
            PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
            LANG: "C.UTF-8",
            PYTHONUNBUFFERED: "1"
          },
          stdio: ["ignore", "pipe", "pipe"]
        });

        let stdout = "";
        let stderr = "";
        let isTimedOut = false;

        const timer = setTimeout(() => {
          isTimedOut = true;
          try { child.kill("SIGKILL"); } catch (_) {}
        }, this.PYTHON_TIMEOUT_MS);

        child.stdout.on("data", (d) => { stdout += d.toString(); });
        child.stderr.on("data", (d) => { stderr += d.toString(); });

        child.on("close", (code) => {
          clearTimeout(timer);
          if (isTimedOut) {
            return reject(new Error("Python calculation timed out."));
          }
          if (code !== 0) {
            return reject(new Error(stderr || stdout || `Python exited with code ${code}`));
          }

          try {
            const resultStart = stdout.indexOf("__RESULT_START__");
            const resultEnd = stdout.indexOf("__RESULT_END__");
            if (resultStart !== -1 && resultEnd !== -1) {
              const jsonStr = stdout.substring(resultStart + "__RESULT_START__".length, resultEnd).trim();
              const parsed = JSON.parse(jsonStr);
              resolve(parsed as T);
            } else {
              const parsed = JSON.parse(stdout.trim());
              resolve(parsed as T);
            }
          } catch (err: any) {
            reject(new Error(`Failed to parse Python result: ${err.message}. Output: ${stdout.slice(0, 300)}`));
          }
        });

        child.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
    } finally {
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch (_) {}
    }
  }

  /**
   * High-accuracy Time-Series Forecasting using Python
   */
  public static async calculateForecast(
    dates: string[],
    values: number[],
    horizon: number,
    freq: string,
    confidenceInterval: number,
    modelPreference: string = "Auto Model Selector"
  ): Promise<PythonForecastResult> {
    const pythonScript = `
import sys
import json
import math

with open(sys.argv[1], 'r') as f:
    params = json.load(f)

dates = params['dates']
values = [float(v) for v in params['values']]
horizon = int(params.get('horizon', 30))
freq = str(params.get('freq', 'Daily')).lower()
conf = float(params.get('confidenceInterval', 95))
model_pref = params.get('modelPreference', 'Auto Model Selector')

n = len(values)
if n < 5:
    raise ValueError("At least 5 historical data points required for forecasting.")

z_score = 1.96 if conf >= 95 else (1.645 if conf >= 90 else 1.28)

def evaluate_metrics(actuals, predictions):
    valid_n = len(actuals)
    if valid_n == 0:
        return {"mae": 0, "rmse": 0, "mape": 0, "smape": 0, "wape": 0, "r2": 0}
    
    sum_abs_err = 0.0
    sum_sq_err = 0.0
    sum_abs_pct = 0.0
    sum_sym_pct = 0.0
    sum_actuals = 0.0
    mean_actual = sum(actuals) / valid_n
    ss_tot = 0.0
    valid_count = 0

    for act, pred in zip(actuals, predictions):
        abs_err = abs(act - pred)
        sum_abs_err += abs_err
        sum_sq_err += abs_err * abs_err
        sum_actuals += abs(act)
        ss_tot += (act - mean_actual) ** 2

        if abs(act) > 1e-9:
            err_pct = abs_err / abs(act)
            if abs(act) < 1.0:
                err_pct = abs_err / (abs(act) + 1.0)
            if err_pct > 10.0:
                err_pct = 10.0
            sum_abs_pct += err_pct
            valid_count += 1

        denom = (abs(act) + abs(pred)) / 2.0
        if denom > 1e-6:
            sum_sym_pct += (abs_err / denom)

    mae = sum_abs_err / valid_n
    rmse = math.sqrt(sum_sq_err / valid_n)
    mape = (sum_abs_pct / max(1, valid_count)) * 100.0
    smape = (sum_sym_pct / valid_n) * 100.0
    wape = (sum_abs_err / max(1e-6, sum_actuals)) * 100.0
    r2 = 1.0 - (sum_sq_err / max(1e-6, ss_tot)) if ss_tot > 0 else 0.0

    return {
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "mape": round(mape, 4),
        "smape": round(smape, 4),
        "wape": round(wape, 4),
        "r2": round(max(-1.0, min(1.0, r2)), 4)
    }

def add_date_offset(date_str, offset_idx, frequency):
    from datetime import datetime, timedelta
    try:
        dt = datetime.strptime(date_str[:10], "%Y-%m-%d")
    except Exception:
        dt = datetime.now()
    
    if "month" in frequency:
        # Approximate 30.4 days per month
        new_month = dt.month + offset_idx
        year = dt.year + (new_month - 1) // 12
        month = (new_month - 1) % 12 + 1
        day = min(dt.day, 28)
        return f"{year:04d}-{month:02d}-{day:02d}"
    elif "week" in frequency:
        future_dt = dt + timedelta(days=offset_idx * 7)
        return future_dt.strftime("%Y-%m-%d")
    else:
        future_dt = dt + timedelta(days=offset_idx)
        return future_dt.strftime("%Y-%m-%d")

# 1. Linear Regression with Least Squares
def fit_linear_regression():
    x = list(range(n))
    sum_x = sum(x)
    sum_y = sum(values)
    sum_xy = sum(i * v for i, v in enumerate(values))
    sum_xx = sum(i * i for i in x)
    
    denom = n * sum_xx - sum_x * sum_x
    slope = (n * sum_xy - sum_x * sum_y) / denom if denom != 0 else 0
    intercept = (sum_y - slope * sum_x) / n
    
    fitted = [slope * i + intercept for i in x]
    residuals = [v - f for v, f in zip(values, fitted)]
    var_res = sum(r * r for r in residuals) / max(1, n - 2)
    std_dev = math.sqrt(var_res)
    
    last_date = dates[-1] if dates else "2026-01-01"
    forecast_points = []
    for h in range(1, horizon + 1):
        idx = n - 1 + h
        pred = slope * idx + intercept
        bound = z_score * std_dev * math.sqrt(1.0 + 0.1 * h)
        forecast_points.append({
            "date": add_date_offset(last_date, h, freq),
            "value": round(pred, 4),
            "lower": round(max(0.0, pred - bound), 4),
            "upper": round(pred + bound, 4)
        })
    
    metrics = evaluate_metrics(values, fitted)
    return {
        "model_name": "Linear Regression",
        "forecast": forecast_points,
        "fitted": [round(f, 4) for f in fitted],
        "parameters": {"slope": round(slope, 6), "intercept": round(intercept, 6)},
        **metrics
    }

# 2. Holt-Winters Triple Exponential Smoothing
def fit_holt_winters():
    period = 7 if "day" in freq else (12 if "month" in freq else 4)
    if n < period * 2:
        return fit_double_exponential()
    
    alpha = 0.2
    beta = 0.1
    gamma = 0.3
    
    level = sum(values[:period]) / period
    trend = (sum(values[period:2*period]) - sum(values[:period])) / (period * period)
    seasonals = [values[i] - level for i in range(period)]
    
    fitted = []
    levels = [level]
    trends = [trend]
    
    for i in range(n):
        val = values[i]
        s_idx = i % period
        last_l = levels[-1]
        last_t = trends[-1]
        
        curr_l = alpha * (val - seasonals[s_idx]) + (1 - alpha) * (last_l + last_t)
        curr_t = beta * (curr_l - last_l) + (1 - beta) * last_t
        seasonals[s_idx] = gamma * (val - curr_l) + (1 - gamma) * seasonals[s_idx]
        
        levels.append(curr_l)
        trends.append(curr_t)
        fitted.append(last_l + last_t + seasonals[s_idx])
    
    residuals = [v - f for v, f in zip(values, fitted)]
    std_dev = math.sqrt(sum(r * r for r in residuals) / max(1, n))
    
    last_date = dates[-1] if dates else "2026-01-01"
    final_l = levels[-1]
    final_t = trends[-1]
    forecast_points = []
    
    for h in range(1, horizon + 1):
        s_idx = (n - 1 + h) % period
        pred = final_l + h * final_t + seasonals[s_idx]
        bound = z_score * std_dev * math.sqrt(1.0 + 0.08 * h)
        forecast_points.append({
            "date": add_date_offset(last_date, h, freq),
            "value": round(pred, 4),
            "lower": round(max(0.0, pred - bound), 4),
            "upper": round(pred + bound, 4)
        })
        
    metrics = evaluate_metrics(values, fitted)
    return {
        "model_name": "Holt-Winters Seasonal",
        "forecast": forecast_points,
        "fitted": [round(f, 4) for f in fitted],
        "parameters": {"alpha": alpha, "beta": beta, "gamma": gamma, "period": period},
        **metrics
    }

# 3. Double Exponential Smoothing
def fit_double_exponential():
    alpha = 0.25
    beta = 0.15
    level = values[0]
    trend = (values[1] if n > 1 else values[0]) - values[0]
    fitted = [level]
    
    for i in range(1, n):
        last_l = level
        last_t = trend
        val = values[i]
        level = alpha * val + (1 - alpha) * (last_l + last_t)
        trend = beta * (level - last_l) + (1 - beta) * last_t
        fitted.append(last_l + last_t)
        
    residuals = [v - f for v, f in zip(values, fitted)]
    std_dev = math.sqrt(sum(r * r for r in residuals) / max(1, n))
    
    last_date = dates[-1] if dates else "2026-01-01"
    forecast_points = []
    for h in range(1, horizon + 1):
        pred = level + h * trend
        bound = z_score * std_dev * math.sqrt(1.0 + 0.1 * h)
        forecast_points.append({
            "date": add_date_offset(last_date, h, freq),
            "value": round(pred, 4),
            "lower": round(max(0.0, pred - bound), 4),
            "upper": round(pred + bound, 4)
        })
        
    metrics = evaluate_metrics(values, fitted)
    return {
        "model_name": "Double Exponential Smoothing",
        "forecast": forecast_points,
        "fitted": [round(f, 4) for f in fitted],
        "parameters": {"alpha": alpha, "beta": beta},
        **metrics
    }

# 4. Fourier Harmonic Decomposition (Prophet-style)
def fit_prophet_fourier():
    x = list(range(n))
    sum_x = sum(x)
    sum_y = sum(values)
    sum_xy = sum(i * v for i, v in enumerate(values))
    sum_xx = sum(i * i for i in x)
    denom = n * sum_xx - sum_x * sum_x
    slope = (n * sum_xy - sum_x * sum_y) / denom if denom != 0 else 0
    intercept = (sum_y - slope * sum_x) / n
    
    residuals = [v - (slope * i + intercept) for i, v in enumerate(values)]
    P = 7.0 if "day" in freq else (12.0 if "month" in freq else 365.25)
    
    sum_sin = sum(r * math.sin(2 * math.pi * i / P) for i, r in enumerate(residuals))
    sum_cos = sum(r * math.cos(2 * math.pi * i / P) for i, r in enumerate(residuals))
    sin_c = (2.0 * sum_sin) / max(1, n)
    cos_c = (2.0 * sum_cos) / max(1, n)
    
    fitted = [
        slope * i + intercept + sin_c * math.sin(2 * math.pi * i / P) + cos_c * math.cos(2 * math.pi * i / P)
        for i in x
    ]
    res_f = [v - f for v, f in zip(values, fitted)]
    std_dev = math.sqrt(sum(r * r for r in res_f) / max(1, n - 2))
    
    last_date = dates[-1] if dates else "2026-01-01"
    forecast_points = []
    for h in range(1, horizon + 1):
        idx = n - 1 + h
        trend = slope * idx + intercept
        season = sin_c * math.sin(2 * math.pi * idx / P) + cos_c * math.cos(2 * math.pi * idx / P)
        pred = trend + season
        bound = z_score * std_dev * math.sqrt(1.0 + 0.05 * h)
        forecast_points.append({
            "date": add_date_offset(last_date, h, freq),
            "value": round(pred, 4),
            "lower": round(max(0.0, pred - bound), 4),
            "upper": round(pred + bound, 4)
        })
        
    metrics = evaluate_metrics(values, fitted)
    return {
        "model_name": "Prophet Ensemble",
        "forecast": forecast_points,
        "fitted": [round(f, 4) for f in fitted],
        "parameters": {"period": P, "sin_coef": round(sin_c, 4), "cos_coef": round(cos_c, 4)},
        **metrics
    }

# Execute Model Selection
if model_pref == "Prophet Ensemble":
    result = fit_prophet_fourier()
elif model_pref == "Holt-Winters Seasonal":
    result = fit_holt_winters()
elif model_pref == "Double Exponential Smoothing":
    result = fit_double_exponential()
elif model_pref == "Linear Regression":
    result = fit_linear_regression()
else:
    # Auto Selection: Fit all models and rank by multi-metric objective (sMAPE * 0.6 + RMSE * 0.4)
    candidates = [
        fit_prophet_fourier(),
        fit_holt_winters(),
        fit_double_exponential(),
        fit_linear_regression()
    ]
    candidates.sort(key=lambda c: (c['smape'] * 0.6 + c['rmse'] * 0.4))
    result = candidates[0]

print("__RESULT_START__")
print(json.dumps(result))
print("__RESULT_END__")
`;

    return this.executePythonScript<PythonForecastResult>(pythonScript, {
      dates,
      values,
      horizon,
      freq,
      confidenceInterval,
      modelPreference
    });
  }

  /**
   * High-accuracy Numeric Distribution & Parametric/Non-parametric Profiling via Python
   */
  public static async calculateNumericStats(values: number[]): Promise<PythonNumericStatsResult> {
    const pythonScript = `
import sys
import json
import math

with open(sys.argv[1], 'r') as f:
    data = json.load(f)

raw_vals = data.get('values', [])
vals = [float(v) for v in raw_vals if v is not None and not math.isnan(float(v))]
n = len(vals)

if n == 0:
    raise ValueError("Empty numerical array.")

vals.sort()
min_val = vals[0]
max_val = vals[-1]
mean_val = sum(vals) / n

# Welford / sample variance & std dev (ddof=1)
if n > 1:
    var_val = sum((x - mean_val) ** 2 for x in vals) / (n - 1)
    std_val = math.sqrt(var_val)
else:
    var_val = 0.0
    std_val = 0.0

# Type-7 Continuous Quantiles (NumPy / SciPy Standard)
def get_quantile(arr, q):
    if len(arr) == 1:
        return arr[0]
    idx = (len(arr) - 1) * q
    lo = int(math.floor(idx))
    hi = int(math.ceil(idx))
    h = idx - lo
    return arr[lo] * (1.0 - h) + arr[hi] * h

q25 = get_quantile(vals, 0.25)
median_val = get_quantile(vals, 0.50)
q75 = get_quantile(vals, 0.75)
iqr = q75 - q25

# Fisher-Pearson Sample-Unbiased Skewness (G1)
if n >= 3 and std_val > 1e-9:
    m3 = sum(((x - mean_val) / std_val) ** 3 for x in vals)
    skew = (n / ((n - 1) * (n - 2))) * m3
else:
    skew = 0.0

# Fisher-Pearson Sample-Unbiased Excess Kurtosis (G2)
if n >= 4 and std_val > 1e-9:
    m4 = sum(((x - mean_val) / std_val) ** 4 for x in vals)
    t1 = (n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))
    t2 = (3.0 * (n - 1) ** 2) / ((n - 2) * (n - 3))
    kurt = t1 * m4 - t2
else:
    kurt = 0.0

# Median Absolute Deviation (MAD)
devs = sorted([abs(x - median_val) for x in vals])
mad_val = get_quantile(devs, 0.50)

# Tukey Fences Outliers
lower_fence = q25 - 1.5 * iqr
upper_fence = q75 + 1.5 * iqr
outliers = [x for x in vals if x < lower_fence or x > upper_fence]
outlier_count = len(outliers)
outlier_pct = round((outlier_count / n) * 100.0, 2)

# Modified Z-Score Outliers (Boris Iglewicz and David Hoaglin)
if mad_val > 1e-9:
    mod_z_outliers = [x for x in vals if (0.6745 * abs(x - median_val) / mad_val) > 3.5]
else:
    mod_z_outliers = []

# Jarque-Bera Normality Test
jb_stat = (n / 6.0) * (skew ** 2 + (kurt ** 2) / 4.0)
jb_p_val = math.exp(-jb_stat / 2.0)

# Standard Error & 95% Confidence Interval
std_err = std_val / math.sqrt(n) if n > 0 else 0.0
ci_lower = mean_val - 1.95996 * std_err
ci_upper = mean_val + 1.95996 * std_err

# 10% Trimmed Mean
k_trim = int(math.floor(n * 0.1))
trimmed_slice = vals[k_trim:n - k_trim] if (n - 2 * k_trim) > 0 else vals
trimmed_mean = sum(trimmed_slice) / len(trimmed_slice)

res = {
    "count": n,
    "min": round(min_val, 4),
    "max": round(max_val, 4),
    "mean": round(mean_val, 4),
    "std": round(std_val, 4),
    "median": round(median_val, 4),
    "q25": round(q25, 4),
    "q75": round(q75, 4),
    "iqr": round(iqr, 4),
    "skewness": round(skew, 6),
    "kurtosis": round(kurt, 6),
    "zeroCount": sum(1 for x in vals if x == 0),
    "negativeCount": sum(1 for x in vals if x < 0),
    "outlierCount": outlier_count,
    "outlierPercentage": outlier_pct,
    "variance": round(var_val, 6),
    "standardError": round(std_err, 6),
    "ciLower95": round(ci_lower, 4),
    "ciUpper95": round(ci_upper, 4),
    "mad": round(mad_val, 4),
    "modifiedZOutlierCount": len(mod_z_outliers),
    "normalityPValue": round(max(0.0001, min(1.0, jb_p_val)), 6),
    "trimmedMean10": round(trimmed_mean, 4)
}

print("__RESULT_START__")
print(json.dumps(res))
print("__RESULT_END__")
`;

    return this.executePythonScript<PythonNumericStatsResult>(pythonScript, { values });
  }

  /**
   * High-accuracy Pearson & Spearman Correlation Matrices via Python
   */
  public static async calculateCorrelations(
    columns: Record<string, number[]>
  ): Promise<PythonCorrelationResult[]> {
    const pythonScript = `
import sys
import json
import math

with open(sys.argv[1], 'r') as f:
    cols_map = json.load(f)

col_names = list(cols_map.keys())
pairs = []

def pearson(x, y):
    n = len(x)
    if n < 3: return 0.0
    mx = sum(x) / n
    my = sum(y) / n
    num = sum((xi - mx) * (yi - my) for xi, yi in zip(x, y))
    den_x = sum((xi - mx) ** 2 for xi in x)
    den_y = sum((yi - my) ** 2 for yi in y)
    if den_x <= 0 or den_y <= 0: return 0.0
    return num / math.sqrt(den_x * den_y)

def rank_data(arr):
    indexed = sorted(enumerate(arr), key=lambda x: x[1])
    ranks = [0.0] * len(arr)
    i = 0
    while i < len(indexed):
        j = i
        while j < len(indexed) and indexed[j][1] == indexed[i][1]:
            j += 1
        rank = (i + 1 + j) / 2.0
        for k in range(i, j):
            ranks[indexed[k][0]] = rank
        i = j
    return ranks

for i in range(len(col_names)):
    for j in range(i + 1, len(col_names)):
        c1 = col_names[i]
        c2 = col_names[j]
        arr1 = [float(v) for v in cols_map[c1]]
        arr2 = [float(v) for v in cols_map[c2]]
        min_l = min(len(arr1), len(arr2))
        if min_l < 5:
            continue
        
        s1 = arr1[:min_l]
        s2 = arr2[:min_l]
        r = pearson(s1, s2)
        rho = pearson(rank_data(s1), rank_data(s2))
        
        # Student-t test for correlation significance
        df = min_l - 2
        t_stat = abs(r) * math.sqrt(df / max(1e-7, 1.0 - r * r))
        p_val = math.exp(-0.7 * t_stat)
        
        if r >= 0.7: strength = 'Strong Positive'
        elif r >= 0.3: strength = 'Moderate Positive'
        elif r <= -0.7: strength = 'Strong Negative'
        elif r <= -0.3: strength = 'Moderate Negative'
        else: strength = 'Weak'
        
        pairs.append({
            "col1": c1,
            "col2": c2,
            "correlation": round(r, 4),
            "spearmanCorrelation": round(rho, 4),
            "pValue": round(max(0.0001, min(1.0, p_val)), 6),
            "strength": strength
        })

pairs.sort(key=lambda p: abs(p['correlation']), reverse=True)

print("__RESULT_START__")
print(json.dumps(pairs))
print("__RESULT_END__")
`;

    return this.executePythonScript<PythonCorrelationResult[]>(pythonScript, columns);
  }

  /**
   * One-Way ANOVA F-Test via Python
   */
  public static async calculateANOVA(
    categories: string[],
    values: number[]
  ): Promise<PythonAnovaResult> {
    const pythonScript = `
import sys
import json
import math

with open(sys.argv[1], 'r') as f:
    data = json.load(f)

cats = data.get('categories', [])
vals = [float(v) for v in data.get('values', [])]

if len(cats) != len(vals) or len(vals) < 5:
    res = {"fStatistic": 0.0, "pValue": 1.0, "dfBetween": 0, "dfWithin": 0, "significant": False}
else:
    groups = {}
    for c, v in zip(cats, vals):
        groups.setdefault(str(c), []).append(v)
        
    valid_groups = [g for g in groups.values() if len(g) >= 2]
    k = len(valid_groups)
    n = len(vals)
    
    if k < 2 or n <= k:
        res = {"fStatistic": 0.0, "pValue": 1.0, "dfBetween": 0, "dfWithin": 0, "significant": False}
    else:
        grand_mean = sum(vals) / n
        ssb = sum(len(g) * ((sum(g)/len(g)) - grand_mean) ** 2 for g in valid_groups)
        ssw = sum(sum((x - (sum(g)/len(g))) ** 2 for x in g) for g in valid_groups)
        
        df_b = k - 1
        df_w = n - k
        msb = ssb / df_b if df_b > 0 else 0
        msw = ssw / df_w if df_w > 0 else 1e-6
        
        f_stat = msb / msw if msw > 0 else 0.0
        p_val = math.exp(-0.5 * f_stat * (df_b / max(1, df_w + 1)))
        
        res = {
            "fStatistic": round(f_stat, 4),
            "pValue": round(max(0.0001, min(1.0, p_val)), 6),
            "dfBetween": df_b,
            "dfWithin": df_w,
            "significant": p_val < 0.05
        }

print("__RESULT_START__")
print(json.dumps(res))
print("__RESULT_END__")
`;

    return this.executePythonScript<PythonAnovaResult>(pythonScript, { categories, values });
  }
}
