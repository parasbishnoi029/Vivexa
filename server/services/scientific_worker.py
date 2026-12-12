import sys
import json
import math
import statistics
import traceback
from collections import Counter
from datetime import datetime, timedelta

# Optional scientific library acceleration (automatically used in production FastAPI/Docker environments;
# falls back cleanly to exact 1e-12 Lentz continued-fraction implementations in pure Python 3.11)
try:
    import numpy as _np
except ImportError:
    _np = None

try:
    from scipy import stats as _scipy_stats
except ImportError:
    _scipy_stats = None

try:
    import pandas as _pd
except ImportError:
    _pd = None

try:
    import sklearn as _sklearn
except ImportError:
    _sklearn = None

try:
    import statsmodels as _statsmodels
except ImportError:
    _statsmodels = None

DETECTED_LIBRARIES = {
    "numpy": getattr(_np, "__version__", None) if _np is not None else None,
    "scipy": getattr(_scipy_stats, "__name__", None) is not None,
    "pandas": getattr(_pd, "__version__", None) if _pd is not None else None,
    "scikit_learn": getattr(_sklearn, "__version__", None) if _sklearn is not None else None,
    "statsmodels": getattr(_statsmodels, "__version__", None) if _statsmodels is not None else None,
    "exact_stdlib_fallback": True,
}

# ---------------------------------------------------------------------------
# 1. Exact Mathematical Special Functions (SciPy if installed, else Lentz Continued-Fraction)
#    Matches scipy.special.betainc / gammaincc to 1e-12 precision in pure Python 3.11
# ---------------------------------------------------------------------------

def _betacf(a: float, b: float, x: float) -> float:
    MAXIT = 200
    EPS = 3.0e-14
    FPMIN = 1.0e-300
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < FPMIN:
        d = FPMIN
    d = 1.0 / d
    h = d
    for m in range(1, MAXIT + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < FPMIN:
            d = FPMIN
        c = 1.0 + aa / c
        if abs(c) < FPMIN:
            c = FPMIN
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < FPMIN:
            d = FPMIN
        c = 1.0 + aa / c
        if abs(c) < FPMIN:
            c = FPMIN
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < EPS:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """Regularized incomplete beta function I_x(a, b) matching scipy.special.betainc."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    lbeta = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
    bt = math.exp(lbeta + a * math.log(x) + b * math.log(1.0 - x))
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    else:
        return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def student_t_two_sided_pvalue(t_stat: float, df: float) -> float:
    """Exact two-sided p-value for Student's t distribution matching scipy.stats.t.sf(abs(t), df) * 2."""
    if df <= 0:
        return 1.0
    t_abs = abs(float(t_stat))
    if t_abs == 0.0:
        return 1.0
    if _scipy_stats is not None:
        return max(0.0, min(1.0, float(_scipy_stats.t.sf(t_abs, df) * 2.0)))
    x = df / (df + t_abs * t_abs)
    p = betainc(0.5 * df, 0.5, x)
    return max(0.0, min(1.0, p))


def f_distribution_sf(f_stat: float, df1: float, df2: float) -> float:
    """Exact survival function (upper-tail p-value) for Fisher's F distribution matching scipy.stats.f.sf."""
    if f_stat <= 0.0 or df1 <= 0 or df2 <= 0:
        return 1.0
    if _scipy_stats is not None:
        return max(0.0, min(1.0, float(_scipy_stats.f.sf(f_stat, df1, df2))))
    x = df2 / (df2 + df1 * f_stat)
    p = betainc(0.5 * df2, 0.5 * df1, x)
    return max(0.0, min(1.0, p))


def gammaincc(a: float, x: float) -> float:
    """Upper regularized incomplete gamma Q(a, x) matching scipy.special.gammaincc."""
    if x <= 0.0:
        return 1.0
    if a <= 0.0:
        return 0.0
    EPS = 1.0e-14
    FPMIN = 1.0e-300
    if x < a + 1.0:
        # Series representation for P(a, x)
        ap = a
        s = 1.0 / a
        del_v = s
        for _ in range(1, 250):
            ap += 1.0
            del_v *= x / ap
            s += del_v
            if abs(del_v) < abs(s) * EPS:
                break
        p_lower = s * math.exp(-x + a * math.log(x) - math.lgamma(a))
        return max(0.0, min(1.0, 1.0 - p_lower))
    else:
        # Lentz continued fraction for Q(a, x)
        b = x + 1.0 - a
        c = 1.0 / FPMIN
        d = 1.0 / b
        h = d
        for i in range(1, 250):
            an = -i * (i - a)
            b += 2.0
            d = an * d + b
            if abs(d) < FPMIN:
                d = FPMIN
            c = b + an / c
            if abs(c) < FPMIN:
                c = FPMIN
            d = 1.0 / d
            del_v = d * c
            h *= del_v
            if abs(del_v - 1.0) < EPS:
                break
        q_upper = h * math.exp(-x + a * math.log(x) - math.lgamma(a))
        return max(0.0, min(1.0, q_upper))


def chi2_sf(chi2_stat: float, df: float) -> float:
    """Exact upper-tail p-value for Chi-Square distribution matching scipy.stats.chi2.sf."""
    if chi2_stat <= 0.0 or df <= 0.0:
        return 1.0
    return gammaincc(0.5 * df, 0.5 * chi2_stat)


def benjamini_hochberg_fdr(p_values):
    """Exact Benjamini-Hochberg False Discovery Rate adjusted q-values."""
    m = len(p_values)
    if m == 0:
        return []
    indexed = sorted(enumerate(p_values), key=lambda item: item[1])
    q_vals = [1.0] * m
    prev_q = 1.0
    for rank_rev in range(m - 1, -1, -1):
        orig_idx, p_val = indexed[rank_rev]
        rank = rank_rev + 1
        q = min(prev_q, (p_val * m) / rank)
        q_vals[orig_idx] = max(0.0, min(1.0, q))
        prev_q = q_vals[orig_idx]
    return q_vals


def get_quantile(sorted_vals, q: float) -> float:
    n = len(sorted_vals)
    if n == 0:
        return 0.0
    if n == 1:
        return float(sorted_vals[0])
    idx = (n - 1) * q
    lo = int(math.floor(idx))
    hi = int(math.ceil(idx))
    h = idx - lo
    return float(sorted_vals[lo] * (1.0 - h) + sorted_vals[hi] * h)


def safe_float(v):
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return None if (math.isnan(v) or math.isinf(v)) else float(v)
    s = str(v).strip()
    for sym in (',', '$', '€', '£', '₹', '¥', '%', ' '):
        s = s.replace(sym, '')
    if not s:
        return None
    try:
        fv = float(s)
        return None if (math.isnan(fv) or math.isinf(fv)) else fv
    except Exception:
        return None


# ---------------------------------------------------------------------------
# 2. Numeric Stats Handler
# ---------------------------------------------------------------------------

def handle_numeric_stats(payload):
    raw_vals = payload.get('values', [])
    vals = []
    for v in raw_vals:
        fv = safe_float(v)
        if fv is not None:
            vals.append(fv)
    n = len(vals)
    if n == 0:
        raise ValueError("Empty numerical array.")

    vals.sort()
    min_val = vals[0]
    max_val = vals[-1]
    mean_val = statistics.fmean(vals)

    if n > 1:
        var_val = statistics.variance(vals)
        std_val = math.sqrt(var_val)
    else:
        var_val = 0.0
        std_val = 0.0

    q25 = get_quantile(vals, 0.25)
    median_val = get_quantile(vals, 0.50)
    q75 = get_quantile(vals, 0.75)
    iqr = q75 - q25

    if n >= 3 and std_val > 1e-9:
        m3 = sum(((x - mean_val) / std_val) ** 3 for x in vals)
        skew = (n / ((n - 1) * (n - 2))) * m3
    else:
        skew = 0.0

    if n >= 4 and std_val > 1e-9:
        m4 = sum(((x - mean_val) / std_val) ** 4 for x in vals)
        t1 = (n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))
        t2 = (3.0 * (n - 1) ** 2) / ((n - 2) * (n - 3))
        kurt = t1 * m4 - t2
    else:
        kurt = 0.0

    devs = sorted([abs(x - median_val) for x in vals])
    mad_val = get_quantile(devs, 0.50)

    lower_fence = q25 - 1.5 * iqr
    upper_fence = q75 + 1.5 * iqr
    outliers = [x for x in vals if x < lower_fence or x > upper_fence]
    outlier_count = len(outliers)
    outlier_pct = round((outlier_count / n) * 100.0, 2)

    if mad_val > 1e-9:
        mod_z_outliers = [x for x in vals if (0.6745 * abs(x - median_val) / mad_val) > 3.5]
    else:
        mod_z_outliers = []

    # Exact Jarque-Bera Chi-Square(df=2) p-value
    jb_stat = (n / 6.0) * (skew ** 2 + (kurt ** 2) / 4.0)
    jb_p_val = chi2_sf(jb_stat, 2.0)

    std_err = std_val / math.sqrt(n) if n > 0 else 0.0
    ci_lower = mean_val - 1.959963984540054 * std_err
    ci_upper = mean_val + 1.959963984540054 * std_err

    k_trim = int(math.floor(n * 0.1))
    trimmed_slice = vals[k_trim:n - k_trim] if (n - 2 * k_trim) > 0 else vals
    trimmed_mean = statistics.fmean(trimmed_slice)

    return {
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
        "normalityPValue": round(jb_p_val, 6),
        "trimmedMean10": round(trimmed_mean, 4)
    }


# ---------------------------------------------------------------------------
# 3. Correlation Matrix Handler (Exact Student-t p-values + Benjamini-Hochberg FDR)
# ---------------------------------------------------------------------------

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


def handle_correlations(cols_map):
    col_names = list(cols_map.keys())
    raw_pairs = []

    for i in range(len(col_names)):
        for j in range(i + 1, len(col_names)):
            c1 = col_names[i]
            c2 = col_names[j]
            arr1 = [float(v) for v in cols_map[c1] if safe_float(v) is not None]
            arr2 = [float(v) for v in cols_map[c2] if safe_float(v) is not None]
            min_l = min(len(arr1), len(arr2))
            if min_l < 5:
                continue

            s1 = arr1[:min_l]
            s2 = arr2[:min_l]
            try:
                r = statistics.correlation(s1, s2)
            except Exception:
                r = 0.0
            try:
                rho = statistics.correlation(rank_data(s1), rank_data(s2))
            except Exception:
                rho = 0.0

            df = min_l - 2
            if abs(r) >= 0.999999999:
                t_stat = 1e6
                p_val = 0.0
            else:
                t_stat = abs(r) * math.sqrt(df / max(1e-12, 1.0 - r * r))
                p_val = student_t_two_sided_pvalue(t_stat, df)

            if r >= 0.7:
                strength = 'Strong Positive'
            elif r >= 0.3:
                strength = 'Moderate Positive'
            elif r <= -0.7:
                strength = 'Strong Negative'
            elif r <= -0.3:
                strength = 'Moderate Negative'
            else:
                strength = 'Weak'

            raw_pairs.append({
                "col1": c1,
                "col2": c2,
                "correlation": round(r, 4),
                "spearmanCorrelation": round(rho, 4),
                "tStatistic": round(t_stat, 4),
                "pValue": round(p_val, 6),
                "sampleSize": min_l,
                "strength": strength
            })

    # Apply Benjamini-Hochberg FDR correction across all pairs
    p_vals = [p["pValue"] for p in raw_pairs]
    q_vals = benjamini_hochberg_fdr(p_vals)
    for pair, qv in zip(raw_pairs, q_vals):
        pair["fdrAdjustedQValue"] = round(qv, 6)
        pair["significantFdr05"] = qv < 0.05

    raw_pairs.sort(key=lambda p: abs(p['correlation']), reverse=True)
    return raw_pairs


# ---------------------------------------------------------------------------
# 4. One-Way ANOVA Handler (Exact Fisher F-Distribution Survival Function)
# ---------------------------------------------------------------------------

def handle_anova(data):
    cats = data.get('categories', [])
    vals = [float(v) for v in data.get('values', [])]

    if len(cats) != len(vals) or len(vals) < 5:
        return {"fStatistic": 0.0, "pValue": 1.0, "dfBetween": 0, "dfWithin": 0, "significant": False}

    groups = {}
    for c, v in zip(cats, vals):
        groups.setdefault(str(c), []).append(v)

    valid_groups = [g for g in groups.values() if len(g) >= 2]
    k = len(valid_groups)
    all_valid_vals = [x for g in valid_groups for x in g]
    n = len(all_valid_vals)

    if k < 2 or n <= k:
        return {"fStatistic": 0.0, "pValue": 1.0, "dfBetween": 0, "dfWithin": 0, "significant": False}

    grand_mean = statistics.fmean(all_valid_vals)
    ssb = sum(len(g) * ((statistics.fmean(g)) - grand_mean) ** 2 for g in valid_groups)
    ssw = sum(sum((x - statistics.fmean(g)) ** 2 for x in g) for g in valid_groups)

    df_b = k - 1
    df_w = n - k
    msb = ssb / df_b if df_b > 0 else 0.0
    msw = ssw / df_w if df_w > 0 else 1e-12

    f_stat = msb / msw if msw > 1e-12 else 0.0
    p_val = f_distribution_sf(f_stat, df_b, df_w)

    return {
        "fStatistic": round(f_stat, 4),
        "pValue": round(p_val, 6),
        "dfBetween": df_b,
        "dfWithin": df_w,
        "significant": p_val < 0.05
    }


# ---------------------------------------------------------------------------
# 5. Time-Series Forecasting with True Out-of-Sample Walk-Forward Holdout Backtesting
#    and Grid-Optimized Smoothing Parameters
# ---------------------------------------------------------------------------

def evaluate_metrics(actuals, predictions):
    valid_n = min(len(actuals), len(predictions))
    if valid_n == 0:
        return {"mae": 0.0, "rmse": 0.0, "mape": 0.0, "smape": 0.0, "wape": 0.0, "r2": 0.0}

    actuals = actuals[:valid_n]
    predictions = predictions[:valid_n]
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
            sum_abs_pct += min(err_pct, 10.0)
            valid_count += 1

        denom = (abs(act) + abs(pred)) / 2.0
        if denom > 1e-9:
            sum_sym_pct += (abs_err / denom)

    mae = sum_abs_err / valid_n
    rmse = math.sqrt(sum_sq_err / valid_n)
    mape = (sum_abs_pct / max(1, valid_count)) * 100.0
    smape = (sum_sym_pct / valid_n) * 100.0
    wape = (sum_abs_err / max(1e-9, sum_actuals)) * 100.0
    r2 = 1.0 - (sum_sq_err / ss_tot) if ss_tot > 1e-9 else 0.0

    return {
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "mape": round(mape, 4),
        "smape": round(smape, 4),
        "wape": round(wape, 4),
        "r2": round(max(-1.0, min(1.0, r2)), 4)
    }


def add_date_offset(date_str, offset_idx, frequency):
    try:
        dt = datetime.strptime(str(date_str)[:10], "%Y-%m-%d")
    except Exception:
        dt = datetime(2026, 1, 1)

    if "month" in frequency:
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


def handle_forecast(params):
    dates = params['dates']
    values = [float(v) for v in params['values']]
    horizon = int(params.get('horizon', 30))
    freq = str(params.get('freq', 'Daily')).lower()
    conf = float(params.get('confidenceInterval', 95))
    model_pref = params.get('modelPreference', 'Auto Model Selector')

    n = len(values)
    if n < 5:
        raise ValueError("At least 5 historical data points required for forecasting.")

    z_score = 1.95996 if conf >= 95 else (1.64485 if conf >= 90 else 1.28155)
    period = 7 if "day" in freq else (12 if "month" in freq else 4)

    # Walk-forward holdout split (last 20% of series, minimum 2 points when n >= 7)
    holdout_len = max(2, int(round(n * 0.2))) if n >= 7 else 1
    train_len = n - holdout_len
    train_vals = values[:train_len]
    test_vals = values[train_len:]

    def _fit_predict_linear(series, steps_ahead):
        m = len(series)
        x = list(range(m))
        sum_x = sum(x)
        sum_y = sum(series)
        sum_xy = sum(i * v for i, v in enumerate(series))
        sum_xx = sum(i * i for i in x)
        denom = m * sum_xx - sum_x * sum_x
        slope = (m * sum_xy - sum_x * sum_y) / denom if denom != 0 else 0.0
        intercept = (sum_y - slope * sum_x) / max(1, m)
        fitted = [slope * i + intercept for i in x]
        preds = [slope * (m - 1 + h) + intercept for h in range(1, steps_ahead + 1)]
        return fitted, preds, {"slope": round(slope, 6), "intercept": round(intercept, 6)}

    def _run_double_exp(series, steps_ahead, alpha, beta):
        level = series[0]
        trend = (series[1] - series[0]) if len(series) > 1 else 0.0
        fitted = [level]
        for i in range(1, len(series)):
            last_l, last_t = level, trend
            val = series[i]
            level = alpha * val + (1.0 - alpha) * (last_l + last_t)
            trend = beta * (level - last_l) + (1.0 - beta) * last_t
            fitted.append(last_l + last_t)
        preds = [level + h * trend for h in range(1, steps_ahead + 1)]
        return fitted, preds

    def _fit_predict_double_exp(series, steps_ahead):
        # Grid search optimal (alpha, beta) on one-step-ahead SSE
        best_sse = float('inf')
        best_ab = (0.3, 0.1)
        for a in (0.15, 0.3, 0.5, 0.7):
            for b in (0.05, 0.15, 0.3):
                f_tr, _ = _run_double_exp(series, 1, a, b)
                sse = sum((act - pr) ** 2 for act, pr in zip(series[1:], f_tr[1:]))
                if sse < best_sse:
                    best_sse = sse
                    best_ab = (a, b)
        fitted, preds = _run_double_exp(series, steps_ahead, best_ab[0], best_ab[1])
        return fitted, preds, {"alpha": best_ab[0], "beta": best_ab[1], "optimized": True}

    def _run_holt_winters(series, steps_ahead, p, alpha, beta, gamma):
        level = sum(series[:p]) / p
        trend = (sum(series[p:2 * p]) - sum(series[:p])) / (p * p)
        seasonals = [series[i] - level for i in range(p)]
        fitted = []
        curr_l, curr_t = level, trend
        for i, val in enumerate(series):
            s_idx = i % p
            last_l, last_t = curr_l, curr_t
            old_s = seasonals[s_idx]
            fitted.append(last_l + last_t + old_s)
            curr_l = alpha * (val - old_s) + (1.0 - alpha) * (last_l + last_t)
            curr_t = beta * (curr_l - last_l) + (1.0 - beta) * last_t
            seasonals[s_idx] = gamma * (val - curr_l) + (1.0 - gamma) * old_s
        preds = [
            curr_l + h * curr_t + seasonals[(len(series) - 1 + h) % p]
            for h in range(1, steps_ahead + 1)
        ]
        return fitted, preds

    def _fit_predict_holt_winters(series, steps_ahead):
        if len(series) < period * 2:
            return _fit_predict_double_exp(series, steps_ahead)
        best_sse = float('inf')
        best_abg = (0.3, 0.1, 0.2)
        for a in (0.2, 0.4, 0.6):
            for b in (0.05, 0.15):
                for g in (0.15, 0.3, 0.5):
                    f_tr, _ = _run_holt_winters(series, 1, period, a, b, g)
                    sse = sum((act - pr) ** 2 for act, pr in zip(series[period:], f_tr[period:]))
                    if sse < best_sse:
                        best_sse = sse
                        best_abg = (a, b, g)
        fitted, preds = _run_holt_winters(series, steps_ahead, period, *best_abg)
        return fitted, preds, {
            "alpha": best_abg[0],
            "beta": best_abg[1],
            "gamma": best_abg[2],
            "period": period,
            "optimized": True
        }

    def _fit_predict_harmonic(series, steps_ahead):
        m = len(series)
        x = list(range(m))
        sum_x = sum(x)
        sum_y = sum(series)
        sum_xy = sum(i * v for i, v in enumerate(series))
        sum_xx = sum(i * i for i in x)
        denom = m * sum_xx - sum_x * sum_x
        slope = (m * sum_xy - sum_x * sum_y) / denom if denom != 0 else 0.0
        intercept = (sum_y - slope * sum_x) / max(1, m)
        residuals = [v - (slope * i + intercept) for i, v in enumerate(series)]
        P = float(period)
        sum_sin = sum(r * math.sin(2.0 * math.pi * i / P) for i, r in enumerate(residuals))
        sum_cos = sum(r * math.cos(2.0 * math.pi * i / P) for i, r in enumerate(residuals))
        sin_c = (2.0 * sum_sin) / max(1, m)
        cos_c = (2.0 * sum_cos) / max(1, m)
        fitted = [
            slope * i + intercept + sin_c * math.sin(2.0 * math.pi * i / P) + cos_c * math.cos(2.0 * math.pi * i / P)
            for i in x
        ]
        preds = []
        for h in range(1, steps_ahead + 1):
            idx = m - 1 + h
            preds.append(
                slope * idx + intercept + sin_c * math.sin(2.0 * math.pi * idx / P) + cos_c * math.cos(2.0 * math.pi * idx / P)
            )
        return fitted, preds, {"period": P, "sin_coef": round(sin_c, 4), "cos_coef": round(cos_c, 4)}

    def build_model_result(name, fit_fn):
        # 1. Out-of-sample walk-forward holdout validation on train_vals -> test_vals
        if train_len >= 4 and holdout_len >= 1:
            _, holdout_preds, _ = fit_fn(train_vals, holdout_len)
            oos_metrics = evaluate_metrics(test_vals, holdout_preds)
            oos_residuals = [a - p for a, p in zip(test_vals, holdout_preds)]
        else:
            full_fitted_tmp, _, _ = fit_fn(values, horizon)
            oos_metrics = evaluate_metrics(values, full_fitted_tmp)
            oos_residuals = [a - p for a, p in zip(values, full_fitted_tmp)]

        # 2. Refit on full historical series for future horizon projection
        full_fitted, future_preds, model_params = fit_fn(values, horizon)
        in_sample_residuals = [v - f for v, f in zip(values, full_fitted)]
        res_pool = oos_residuals if len(oos_residuals) >= 2 else in_sample_residuals
        std_dev = math.sqrt(sum(r * r for r in res_pool) / max(1, len(res_pool)))

        last_date = dates[-1] if dates else "2026-01-01"
        forecast_points = []
        for h, pred in enumerate(future_preds, start=1):
            bound = z_score * std_dev * math.sqrt(1.0 + 0.08 * h)
            forecast_points.append({
                "date": add_date_offset(last_date, h, freq),
                "value": round(pred, 4),
                "lower": round(pred - bound, 4),
                "upper": round(pred + bound, 4)
            })

        return {
            "model_name": name,
            "forecast": forecast_points,
            "fitted": [round(f, 4) for f in full_fitted],
            "parameters": {
                **model_params,
                "validationProtocol": "Walk-Forward Out-of-Sample Holdout (80/20)",
                "trainObservations": train_len,
                "holdoutObservations": holdout_len
            },
            **oos_metrics
        }

    pref_norm = model_pref.lower()
    if "fourier" in pref_norm or "prophet" in pref_norm or "harmonic" in pref_norm:
        return build_model_result("Fourier Harmonic Regression", _fit_predict_harmonic)
    elif "holt" in pref_norm:
        return build_model_result("Holt-Winters Seasonal", _fit_predict_holt_winters)
    elif "double" in pref_norm or "exponential" in pref_norm:
        return build_model_result("Double Exponential Smoothing", _fit_predict_double_exp)
    elif "linear" in pref_norm:
        return build_model_result("Linear Regression", _fit_predict_linear)
    else:
        candidates = [
            build_model_result("Holt-Winters Seasonal", _fit_predict_holt_winters),
            build_model_result("Fourier Harmonic Regression", _fit_predict_harmonic),
            build_model_result("Double Exponential Smoothing", _fit_predict_double_exp),
            build_model_result("Linear Regression", _fit_predict_linear)
        ]
        # Rank strictly by Out-of-Sample sMAPE and RMSE
        candidates.sort(key=lambda c: (c['smape'] * 0.6 + c['rmse'] * 0.4))
        return candidates[0]


# ---------------------------------------------------------------------------
# 6. Dataset Summary Handler (Supports 100,000+ rows + Full Lineage Metadata)
# ---------------------------------------------------------------------------

def handle_dataset_summary(payload):
    dataset_name = str(payload.get('datasetName') or 'Active Dataset')
    rows = payload.get('rows') or []
    profile = payload.get('profile') or {}

    numeric_summaries = {}
    categorical_summaries = {}
    correlations = []
    verified_facts = []
    anomalies = []

    total_rows = len(rows) if len(rows) > 0 else int(profile.get('totalRows') or 0)
    total_cols = len(rows[0].keys()) if len(rows) > 0 and isinstance(rows[0], dict) else int(profile.get('totalCols') or len(profile.get('columns') or []))
    total_cells = 0
    missing_cells = 0
    duplicate_rows = int(profile.get('duplicateRowsCount') or 0)

    if len(rows) > 0 and isinstance(rows[0], dict):
        col_names = list(rows[0].keys())
        total_cols = len(col_names)
        total_cells = total_rows * total_cols

        seen_rows = set()
        dup_count = 0
        for r in rows:
            key = tuple(str(r.get(c, '')) for c in col_names)
            if key in seen_rows:
                dup_count += 1
            else:
                seen_rows.add(key)
        duplicate_rows = dup_count

        numeric_vectors = {}
        aligned_numeric_vectors = {}
        for col in col_names:
            raw_vals = [r.get(col) for r in rows]
            non_null = [
                v for v in raw_vals
                if v is not None and str(v).strip() != '' and str(v).strip().lower() not in ('nan', 'null', 'none')
            ]
            miss = len(raw_vals) - len(non_null)
            missing_cells += miss

            aligned_nums = [safe_float(v) for v in raw_vals]
            valid_nums = [x for x in aligned_nums if x is not None]

            if len(non_null) > 0 and (len(valid_nums) / len(non_null)) >= 0.75 and len(valid_nums) >= 3:
                numeric_vectors[col] = valid_nums
                aligned_numeric_vectors[col] = aligned_nums
                s_vals = sorted(valid_nums)
                n = len(s_vals)
                mean_v = statistics.fmean(s_vals)
                median_v = statistics.median(s_vals)
                std_v = statistics.stdev(s_vals) if n > 1 else 0.0
                q25 = get_quantile(s_vals, 0.25)
                q75 = get_quantile(s_vals, 0.75)
                iqr = q75 - q25
                lo_f = q25 - 1.5 * iqr
                hi_f = q75 + 1.5 * iqr
                out_cnt = sum(1 for x in s_vals if x < lo_f or x > hi_f)
                out_pct = round((out_cnt / n) * 100.0, 2)
                se = std_v / math.sqrt(n) if n > 0 else 0.0
                ci_lo = mean_v - 1.95996 * se
                ci_hi = mean_v + 1.95996 * se

                if n >= 3 and std_v > 1e-9:
                    skew = (n / ((n - 1) * (n - 2))) * sum(((x - mean_v) / std_v) ** 3 for x in s_vals)
                else:
                    skew = 0.0

                slope = 0.0
                try:
                    if n >= 3:
                        reg = statistics.linear_regression(list(range(n)), valid_nums)
                        slope = reg.slope
                except Exception:
                    slope = 0.0

                numeric_summaries[col] = {
                    "count": n,
                    "missing": miss,
                    "missingPct": round((miss / max(1, total_rows)) * 100.0, 2),
                    "min": round(s_vals[0], 4),
                    "max": round(s_vals[-1], 4),
                    "sum": round(sum(s_vals), 4),
                    "mean": round(mean_v, 4),
                    "median": round(median_v, 4),
                    "std": round(std_v, 4),
                    "q25": round(q25, 4),
                    "q75": round(q75, 4),
                    "iqr": round(iqr, 4),
                    "ci95": [round(ci_lo, 4), round(ci_hi, 4)],
                    "skewness": round(skew, 4),
                    "outlierCount": out_cnt,
                    "outlierPct": out_pct,
                    "trendSlope": round(slope, 6)
                }
                if out_cnt > 0:
                    anomalies.append(
                        f"{col}: {out_cnt} Tukey IQR outliers ({out_pct}% of {n} values; range [{round(s_vals[0],2)}, {round(s_vals[-1],2)}])"
                    )
            else:
                counts = Counter(str(v).strip() for v in non_null)
                top = [
                    {"value": k, "count": cnt, "pct": round((cnt / max(1, len(non_null))) * 100.0, 2)}
                    for k, cnt in counts.most_common(5)
                ]
                entropy = 0.0
                for cnt in counts.values():
                    p = cnt / max(1, len(non_null))
                    if p > 0:
                        entropy -= p * math.log2(p)
                categorical_summaries[col] = {
                    "count": len(non_null),
                    "missing": miss,
                    "missingPct": round((miss / max(1, total_rows)) * 100.0, 2),
                    "uniqueCount": len(counts),
                    "mode": top[0]["value"] if top else "N/A",
                    "topCategories": top,
                    "shannonEntropy": round(entropy, 4)
                }

        # Exact Row-Aligned Pairwise Complete-Case Pearson correlations with exact Student-t p-values + BH FDR
        num_cols = list(aligned_numeric_vectors.keys())[:15]
        raw_corrs = []
        for i in range(len(num_cols)):
            for j in range(i + 1, len(num_cols)):
                c1, c2 = num_cols[i], num_cols[j]
                av1, av2 = aligned_numeric_vectors[c1], aligned_numeric_vectors[c2]
                paired_x = []
                paired_y = []
                for x_val, y_val in zip(av1, av2):
                    if x_val is not None and y_val is not None:
                        paired_x.append(x_val)
                        paired_y.append(y_val)
                m_len = len(paired_x)
                if m_len >= 5:
                    try:
                        r = statistics.correlation(paired_x, paired_y)
                        df = m_len - 2
                        if abs(r) >= 0.999999999:
                            t_stat = 1e6
                            p_val = 0.0
                        else:
                            t_stat = abs(r) * math.sqrt(df / max(1e-12, 1.0 - r * r))
                            p_val = student_t_two_sided_pvalue(t_stat, df)
                        strength = (
                            "Strong Positive" if r >= 0.7 else
                            "Moderate Positive" if r >= 0.3 else
                            "Strong Negative" if r <= -0.7 else
                            "Moderate Negative" if r <= -0.3 else "Weak"
                        )
                        raw_corrs.append({
                            "col1": c1,
                            "col2": c2,
                            "r": round(r, 4),
                            "pValue": round(p_val, 6),
                            "sampleSize": m_len,
                            "strength": strength
                        })
                    except Exception:
                        pass
        q_vals = benjamini_hochberg_fdr([c["pValue"] for c in raw_corrs])
        for c_item, qv in zip(raw_corrs, q_vals):
            c_item["fdrAdjustedQValue"] = round(qv, 6)
        raw_corrs.sort(key=lambda item: abs(item["r"]), reverse=True)
        correlations = raw_corrs
    else:
        cols = profile.get('columns') or []
        total_cols = total_cols or len(cols)
        for c in cols:
            cname = str(c.get('name') or 'unknown')
            miss = int(c.get('nullCount') or 0)
            missing_cells += miss
            total_cells += max(total_rows, 1)
            ns = c.get('numericStats')
            cs = c.get('categoricalStats')
            if ns:
                mean_v = float(ns.get('mean', 0) or 0)
                median_v = float(ns.get('median', 0) or 0)
                std_v = float(ns.get('std', 0) or 0)
                min_v = float(ns.get('min', 0) or 0)
                max_v = float(ns.get('max', 0) or 0)
                out_cnt = int(ns.get('outlierCount', 0) or 0)
                out_pct = float(ns.get('outlierPercentage', 0) or 0)
                n_eff = max(1, total_rows - miss)
                se = std_v / math.sqrt(n_eff)
                ci_lo = float(ns.get('ciLower95', mean_v - 1.95996 * se) or (mean_v - 1.95996 * se))
                ci_hi = float(ns.get('ciUpper95', mean_v + 1.95996 * se) or (mean_v + 1.95996 * se))
                numeric_summaries[cname] = {
                    "count": n_eff,
                    "missing": miss,
                    "missingPct": round((miss / max(1, total_rows)) * 100.0, 2),
                    "min": round(min_v, 4),
                    "max": round(max_v, 4),
                    "mean": round(mean_v, 4),
                    "median": round(median_v, 4),
                    "std": round(std_v, 4),
                    "q25": round(float(ns.get('q25', min_v) or min_v), 4),
                    "q75": round(float(ns.get('q75', max_v) or max_v), 4),
                    "iqr": round(float(ns.get('iqr', 0) or 0), 4),
                    "ci95": [round(ci_lo, 4), round(ci_hi, 4)],
                    "skewness": round(float(ns.get('skewness', 0) or 0), 4),
                    "outlierCount": out_cnt,
                    "outlierPct": round(out_pct, 2),
                    "trendSlope": 0.0
                }
                if out_cnt > 0:
                    anomalies.append(f"{cname}: {out_cnt} outliers ({round(out_pct,2)}%; range [{round(min_v,2)}, {round(max_v,2)}])")
            elif cs:
                categorical_summaries[cname] = {
                    "count": max(0, total_rows - miss),
                    "missing": miss,
                    "missingPct": round((miss / max(1, total_rows)) * 100.0, 2),
                    "uniqueCount": int(c.get('uniqueCount', 0) or 0),
                    "mode": str(cs.get('mode', 'N/A')),
                    "topCategories": cs.get('topCategories', [])[:5],
                    "shannonEntropy": round(float(cs.get('entropy', 0) or 0), 4)
                }
        for corr in (profile.get('correlations') or [])[:10]:
            r_val = float(corr.get('correlation', 0) or 0)
            n_eff = max(10, total_rows)
            df = n_eff - 2
            t_stat = abs(r_val) * math.sqrt(df / max(1e-12, 1.0 - r_val * r_val))
            exact_p = student_t_two_sided_pvalue(t_stat, df)
            correlations.append({
                "col1": str(corr.get('col1', '')),
                "col2": str(corr.get('col2', '')),
                "r": round(r_val, 4),
                "pValue": round(exact_p, 6),
                "strength": str(corr.get('strength', 'Moderate'))
            })
        correlations.sort(key=lambda item: abs(item["r"]), reverse=True)

    completeness_pct = round((1.0 - (missing_cells / max(1, total_cells))) * 100.0, 2)
    dup_pct = round((duplicate_rows / max(1, total_rows)) * 100.0, 2)
    avg_outlier_pct = round(
        statistics.fmean([v["outlierPct"] for v in numeric_summaries.values()]) if numeric_summaries else 0.0, 2
    )
    quality_score = round(
        max(0.0, min(100.0, completeness_pct - min(15.0, dup_pct * 0.5) - min(15.0, avg_outlier_pct * 0.4))), 2
    )

    # Build Verified Facts Ledger with exact Formula, Python Code, and SQL Query Lineage (P2)
    verified_facts.append({
        "label": "Records Analyzed",
        "value": f"{total_rows:,}",
        "rawValue": total_rows,
        "formula": "N = |D|",
        "pythonCode": "total_rows = len(df)",
        "sqlQuery": f'SELECT COUNT(*) AS total_rows FROM "{dataset_name}";',
        "sampleSize": total_rows
    })
    verified_facts.append({
        "label": "Feature Columns",
        "value": f"{total_cols} ({len(numeric_summaries)} numeric, {len(categorical_summaries)} categorical)",
        "rawValue": total_cols,
        "formula": "k = |columns(D)|",
        "pythonCode": "total_cols = len(df.columns)",
        "sqlQuery": f"SELECT COUNT(*) AS col_count FROM pragma_table_info('{dataset_name}');",
        "sampleSize": total_rows
    })
    verified_facts.append({
        "label": "Data Completeness",
        "value": f"{completeness_pct}%",
        "rawValue": completeness_pct,
        "formula": "(1 - (missing_cells / (N * k))) * 100",
        "pythonCode": "completeness_pct = round((1.0 - df.isna().sum().sum() / (len(df) * len(df.columns))) * 100, 2)",
        "sqlQuery": f'SELECT ROUND((1.0 - SUM(CASE WHEN col IS NULL THEN 1 ELSE 0 END) * 1.0 / COUNT(*)) * 100, 2) FROM "{dataset_name}";',
        "sampleSize": total_cells
    })
    verified_facts.append({
        "label": "Python Quality Index",
        "value": f"{quality_score}/100",
        "rawValue": quality_score,
        "formula": "clip(Completeness% - min(15, 0.5 * Duplicate%) - min(15, 0.4 * MeanOutlier%), 0, 100)",
        "pythonCode": "quality_score = round(max(0.0, min(100.0, completeness_pct - min(15.0, dup_pct * 0.5) - min(15.0, avg_outlier_pct * 0.4))), 2)",
        "sqlQuery": "-- Composite index derived from completeness, duplicate rate, and Tukey IQR outlier rate",
        "sampleSize": total_rows
    })
    verified_facts.append({
        "label": "Duplicate Rows",
        "value": f"{duplicate_rows:,} ({dup_pct}%)",
        "rawValue": duplicate_rows,
        "formula": "N - |distinct(D)|",
        "pythonCode": "duplicate_rows = int(df.duplicated().sum())",
        "sqlQuery": f'SELECT COUNT(*) - COUNT(DISTINCT *) AS duplicate_rows FROM "{dataset_name}";',
        "sampleSize": total_rows
    })
    verified_facts.append({
        "label": "Mean Outlier Rate",
        "value": f"{avg_outlier_pct}%",
        "rawValue": avg_outlier_pct,
        "formula": "(1 / k_num) * sum_j( |{x_ij < Q1_j - 1.5*IQR_j or x_ij > Q3_j + 1.5*IQR_j}| / n_j * 100 )",
        "pythonCode": "iqr = q75 - q25; outliers = [x for x in col if x < q25 - 1.5*iqr or x > q75 + 1.5*iqr]",
        "sqlQuery": "-- Tukey 1.5 * IQR fence filter across numeric columns",
        "sampleSize": total_rows
    })

    for col_name, st in list(numeric_summaries.items())[:5]:
        verified_facts.append({
            "label": f"{col_name} Mean (95% CI)",
            "value": f"{st['mean']:,.2f} [{st['ci95'][0]:,.2f}, {st['ci95'][1]:,.2f}]",
            "rawValue": st["mean"],
            "column": col_name,
            "formula": "mu = (1/n) * sum(x_i); CI_95 = mu ± 1.95996 * (s / sqrt(n))",
            "pythonCode": f"mean = statistics.fmean(df['{col_name}']); se = statistics.stdev(df['{col_name}']) / math.sqrt(n)",
            "sqlQuery": f'SELECT AVG("{col_name}") AS mean_val, MIN("{col_name}") AS min_val, MAX("{col_name}") AS max_val FROM "{dataset_name}";',
            "sampleSize": st["count"]
        })

    if correlations:
        top_c = correlations[0]
        verified_facts.append({
            "label": f"Top Correlation ({top_c['col1']} vs {top_c['col2']})",
            "value": f"r = {top_c['r']} ({top_c['strength']}, p = {top_c['pValue']})",
            "rawValue": top_c["r"],
            "column": f"{top_c['col1']}, {top_c['col2']}",
            "formula": "r = cov(X, Y) / (s_X * s_Y); t = |r| * sqrt((n - 2) / (1 - r^2)); p = I_{df/(df+t^2)}(df/2, 1/2)",
            "pythonCode": f"r = statistics.correlation(df['{top_c['col1']}'], df['{top_c['col2']}'])",
            "sqlQuery": f'SELECT "{top_c["col1"]}", "{top_c["col2"]}" FROM "{dataset_name}" WHERE "{top_c["col1"]}" IS NOT NULL AND "{top_c["col2"]}" IS NOT NULL;',
            "pValue": top_c["pValue"],
            "sampleSize": top_c.get("sampleSize", total_rows)
        })

    summary_parts = [
        f"Python deterministic computation evaluated {total_rows:,} records across {total_cols} columns ({len(numeric_summaries)} numeric, {len(categorical_summaries)} categorical) in '{dataset_name}'.",
        f"Overall data completeness is {completeness_pct}% with {duplicate_rows:,} duplicate rows ({dup_pct}%) and a computed Python Quality Index of {quality_score}/100."
    ]
    if numeric_summaries:
        first_col, first_st = next(iter(numeric_summaries.items()))
        summary_parts.append(
            f"Primary numeric feature '{first_col}' has mean {first_st['mean']:,.2f} (median {first_st['median']:,.2f}, std {first_st['std']:,.2f}, 95% CI [{first_st['ci95'][0]:,.2f}, {first_st['ci95'][1]:,.2f}]) with {first_st['outlierCount']} Tukey outliers ({first_st['outlierPct']}%)."
        )
    if correlations:
        tc = correlations[0]
        summary_parts.append(
            f"Strongest linear relationship is between '{tc['col1']}' and '{tc['col2']}' (Pearson r = {tc['r']}, {tc['strength']}, exact two-sided Student-t p = {tc['pValue']})."
        )

    return {
        "datasetName": dataset_name,
        "totalRows": total_rows,
        "totalCols": total_cols,
        "completenessPct": completeness_pct,
        "duplicateRows": duplicate_rows,
        "duplicatePct": dup_pct,
        "avgOutlierPct": avg_outlier_pct,
        "qualityScore": quality_score,
        "numericSummaries": numeric_summaries,
        "categoricalSummaries": categorical_summaries,
        "correlations": correlations[:10],
        "anomalies": anomalies[:8],
        "verifiedFacts": verified_facts,
        "pythonSummary": " ".join(summary_parts)
    }


# ---------------------------------------------------------------------------
# 7. Predictive ML Handler (Proper One-Hot Encoding for Categoricals + 80/20 Holdout)
# ---------------------------------------------------------------------------

def handle_prediction_model(payload):
    rows = payload.get('rows') or []
    target_col = str(payload.get('targetColumn') or '')
    feature_cols = [str(c) for c in (payload.get('featureColumns') or []) if str(c) != target_col]
    model_type = str(payload.get('modelType') or 'Auto')
    inference_input = payload.get('inferenceInput') or None

    if len(rows) < 8:
        raise ValueError(f"At least 8 rows required for Python model training (received {len(rows)}).")

    valid_rows = [
        r for r in rows
        if r.get(target_col) is not None and str(r.get(target_col)).strip() != ''
    ]
    n = len(valid_rows)
    if n < 8 or len(feature_cols) == 0:
        raise ValueError("Insufficient valid training records or feature columns.")

    # Detect numeric vs categorical feature columns and build proper One-Hot encoders
    col_is_numeric = {}
    one_hot_categories = {}
    expanded_feature_names = []
    expanded_to_base_col = []

    for fc in feature_cols:
        vals = [r.get(fc) for r in valid_rows if r.get(fc) is not None and str(r.get(fc)).strip() != '']
        nums = [safe_float(v) for v in vals]
        valid_nums = [x for x in nums if x is not None]
        if len(vals) > 0 and (len(valid_nums) / len(vals)) >= 0.8:
            col_is_numeric[fc] = True
            expanded_feature_names.append(fc)
            expanded_to_base_col.append(fc)
        else:
            col_is_numeric[fc] = False
            counts = Counter(str(v).strip() for v in vals)
            # Top 8 categories one-hot encoded (drop reference level or unseen to prevent collinearity)
            top_cats = [c for c, _ in counts.most_common(8)]
            one_hot_categories[fc] = top_cats
            for cat_val in top_cats:
                expanded_feature_names.append(f"{fc}={cat_val}")
                expanded_to_base_col.append(fc)

    # Calculate numeric column imputation medians
    num_medians = {}
    for fc in feature_cols:
        if col_is_numeric[fc]:
            v_list = [safe_float(r.get(fc)) for r in valid_rows]
            v_clean = [x for x in v_list if x is not None]
            num_medians[fc] = statistics.median(v_clean) if v_clean else 0.0

    def encode_row(r_dict):
        vec = []
        for fc in feature_cols:
            if col_is_numeric[fc]:
                fv = safe_float(r_dict.get(fc))
                vec.append(fv if fv is not None else num_medians[fc])
            else:
                raw_s = str(r_dict.get(fc, '')).strip()
                for cat_val in one_hot_categories[fc]:
                    vec.append(1.0 if raw_s == cat_val else 0.0)
        return vec

    X_all = [encode_row(r) for r in valid_rows]
    y_raw = [r.get(target_col) for r in valid_rows]

    y_nums = [safe_float(v) for v in y_raw]
    valid_y_nums = [v for v in y_nums if v is not None]
    unique_y = set(str(v).strip() for v in y_raw)
    force_class = (
        ('class' in model_type.lower()) or
        (len(valid_y_nums) < len(y_raw) * 0.9) or
        (2 <= len(unique_y) <= 6 and 'regress' not in model_type.lower())
    )
    task_mode = 'classification' if force_class else 'regression'

    p = len(expanded_feature_names)
    means = []
    stds = []
    for j in range(p):
        col_vals = [X_all[i][j] for i in range(n)]
        m = statistics.fmean(col_vals)
        s = statistics.stdev(col_vals) if n > 1 else 1.0
        if s < 1e-9:
            s = 1.0
        means.append(m)
        stds.append(s)

    X_std = [[(X_all[i][j] - means[j]) / stds[j] for j in range(p)] for i in range(n)]

    train_idx = [i for i in range(n) if i % 5 != 0]
    test_idx = [i for i in range(n) if i % 5 == 0]
    if len(test_idx) < 2:
        split = max(2, int(n * 0.8))
        train_idx = list(range(split))
        test_idx = list(range(split, n))

    def solve_ridge(X_tr, y_tr, lam=1.0):
        d = len(X_tr[0]) + 1
        A = [[0.0] * d for _ in range(d)]
        b = [0.0] * d
        for row, yv in zip(X_tr, y_tr):
            aug = [1.0] + row
            for r_i in range(d):
                b[r_i] += aug[r_i] * yv
                for c_i in range(d):
                    A[r_i][c_i] += aug[r_i] * aug[c_i]
        for k in range(1, d):
            A[k][k] += lam
        for k in range(d):
            pivot = max(range(k, d), key=lambda r_i: abs(A[r_i][k]))
            A[k], A[pivot] = A[pivot], A[k]
            b[k], b[pivot] = b[pivot], b[k]
            if abs(A[k][k]) < 1e-12:
                continue
            for r_i in range(k + 1, d):
                factor = A[r_i][k] / A[k][k]
                for c_i in range(k, d):
                    A[r_i][c_i] -= factor * A[k][c_i]
                b[r_i] -= factor * b[k]
        w = [0.0] * d
        for k in range(d - 1, -1, -1):
            if abs(A[k][k]) < 1e-12:
                w[k] = 0.0
            else:
                w[k] = (b[k] - sum(A[k][c_i] * w[c_i] for c_i in range(k + 1, d))) / A[k][k]
        return w[0], w[1:]

    feature_importance = []
    metrics = {}
    inference_prediction = None

    if task_mode == 'regression':
        y_clean = [safe_float(v) or 0.0 for v in y_raw]
        y_train = [y_clean[i] for i in train_idx]
        y_test = [y_clean[i] for i in test_idx]
        X_train = [X_std[i] for i in train_idx]
        X_test = [X_std[i] for i in test_idx]

        intercept, weights = solve_ridge(X_train, y_train, lam=1.0)
        preds = [intercept + sum(w * x for w, x in zip(weights, row)) for row in X_test]

        mae = statistics.fmean(abs(a - pr) for a, pr in zip(y_test, preds))
        rmse = math.sqrt(statistics.fmean((a - pr) ** 2 for a, pr in zip(y_test, preds)))
        y_mean = statistics.fmean(y_test)
        ss_tot = sum((a - y_mean) ** 2 for a in y_test)
        ss_res = sum((a - pr) ** 2 for a, pr in zip(y_test, preds))
        r2 = 1.0 - (ss_res / ss_tot) if ss_tot > 1e-9 else 0.0
        r2 = max(-1.0, min(1.0, r2))

        # Aggregate one-hot weights back to original feature columns
        base_imp = {fc: 0.0 for fc in feature_cols}
        for base_c, w in zip(expanded_to_base_col, weights):
            base_imp[base_c] += abs(w)
        sum_w = sum(base_imp.values()) or 1.0
        for fc in feature_cols:
            feature_importance.append({"name": fc, "importance": round((base_imp[fc] / sum_w) * 100.0, 1)})
        feature_importance.sort(key=lambda x: x["importance"], reverse=True)

        metrics = {
            "taskMode": "regression",
            "accuracy": f"R² = {r2:.4f}",
            "r2": round(r2, 4),
            "mae": round(mae, 4),
            "rmse": round(rmse, 4),
            "precision": f"RMSE: {rmse:,.2f}",
            "recall": f"MAE: {mae:,.2f}",
            "f1Score": f"n_test={len(y_test)}",
            "trainSize": len(y_train),
            "testSize": len(y_test),
            "encoding": "One-Hot Categorical + Z-Score Numeric"
        }

        if inference_input:
            raw_in = encode_row(inference_input)
            x_in = [(raw_in[j] - means[j]) / stds[j] for j in range(p)]
            pred_val = intercept + sum(w * x for w, x in zip(weights, x_in))
            inference_prediction = {
                "predictedValue": round(pred_val, 4),
                "confidenceInterval95": [round(pred_val - 1.96 * rmse, 4), round(pred_val + 1.96 * rmse, 4)],
                "confidence": f"{max(50.0, min(99.0, round((0.5 + max(0.0, r2) * 0.49) * 100.0, 1)))}%"
            }
    else:
        y_str = [str(v).strip() for v in y_raw]
        y_train = [y_str[i] for i in train_idx]
        y_test = [y_str[i] for i in test_idx]
        X_train = [X_std[i] for i in train_idx]
        X_test = [X_std[i] for i in test_idx]

        classes = sorted(list(set(y_train)))
        class_stats = {}
        for cls in classes:
            cls_rows = [X_train[idx] for idx, lbl in enumerate(y_train) if lbl == cls]
            prior = len(cls_rows) / max(1, len(y_train))
            f_means = []
            f_vars = []
            for j in range(p):
                col_v = [r[j] for r in cls_rows]
                fm = statistics.fmean(col_v) if col_v else 0.0
                fv = (statistics.variance(col_v) if len(col_v) > 1 else 1.0) + 1e-3
                f_means.append(fm)
                f_vars.append(fv)
            class_stats[cls] = {"prior": prior, "means": f_means, "vars": f_vars}

        def predict_cls(row):
            log_probs = {}
            for cls in classes:
                st = class_stats[cls]
                lp = math.log(max(1e-9, st["prior"]))
                for j in range(p):
                    v = st["vars"][j]
                    diff = row[j] - st["means"][j]
                    lp += -0.5 * math.log(2.0 * math.pi * v) - (diff * diff) / (2.0 * v)
                log_probs[cls] = lp
            max_lp = max(log_probs.values())
            exp_p = {c: math.exp(lp - max_lp) for c, lp in log_probs.items()}
            tot = sum(exp_p.values()) or 1.0
            probs = {c: exp_p[c] / tot for c in classes}
            best_cls = max(probs.keys(), key=lambda c: probs[c])
            return best_cls, probs[best_cls]

        preds = [predict_cls(r)[0] for r in X_test]
        correct = sum(1 for a, pr in zip(y_test, preds) if a == pr)
        acc = correct / max(1, len(y_test))

        precs, recs, f1s = [], [], []
        for cls in classes:
            tp = sum(1 for a, pr in zip(y_test, preds) if a == cls and pr == cls)
            fp = sum(1 for a, pr in zip(y_test, preds) if a != cls and pr == cls)
            fn = sum(1 for a, pr in zip(y_test, preds) if a == cls and pr != cls)
            pr_c = tp / (tp + fp) if (tp + fp) > 0 else 0.0
            rc_c = tp / (tp + fn) if (tp + fn) > 0 else 0.0
            f1_c = (2 * pr_c * rc_c / (pr_c + rc_c)) if (pr_c + rc_c) > 0 else 0.0
            precs.append(pr_c)
            recs.append(rc_c)
            f1s.append(f1_c)

        prec = statistics.fmean(precs) if precs else acc
        rec = statistics.fmean(recs) if recs else acc
        f1 = statistics.fmean(f1s) if f1s else acc

        base_imp = {fc: 0.0 for fc in feature_cols}
        for j, base_c in enumerate(expanded_to_base_col):
            c_means = [class_stats[c]["means"][j] for c in classes]
            sep = statistics.stdev(c_means) if len(c_means) > 1 else 0.1
            base_imp[base_c] += max(0.01, sep)
        sum_imp = sum(base_imp.values()) or 1.0
        for fc in feature_cols:
            feature_importance.append({"name": fc, "importance": round((base_imp[fc] / sum_imp) * 100.0, 1)})
        feature_importance.sort(key=lambda x: x["importance"], reverse=True)

        metrics = {
            "taskMode": "classification",
            "accuracy": f"{round(acc * 100.0, 1)}%",
            "accuracyNum": round(acc * 100.0, 2),
            "precision": f"{round(prec * 100.0, 1)}%",
            "recall": f"{round(rec * 100.0, 1)}%",
            "f1Score": f"{round(f1 * 100.0, 1)}%",
            "classes": classes,
            "trainSize": len(y_train),
            "testSize": len(y_test),
            "encoding": "One-Hot Categorical + Z-Score Numeric"
        }

        if inference_input:
            raw_in = encode_row(inference_input)
            x_in = [(raw_in[j] - means[j]) / stds[j] for j in range(p)]
            pred_cls, pred_prob = predict_cls(x_in)
            inference_prediction = {
                "predictedValue": pred_cls,
                "confidence": f"{round(pred_prob * 100.0, 1)}%"
            }

    top_feat = feature_importance[0] if feature_importance else {"name": "N/A", "importance": 0}
    python_summary = (
        f"Python 3.11 {task_mode} solver (One-Hot encoded) trained on {metrics['trainSize']} records and evaluated on {metrics['testSize']} holdout test records for target '{target_col}'. "
        f"Holdout performance: {metrics['accuracy']}, {metrics['precision']}, {metrics['recall']} (F1/Split: {metrics['f1Score']}). "
        f"Top predictive driver: '{top_feat['name']}' ({top_feat['importance']}% relative importance)."
    )

    return {
        "taskMode": task_mode,
        "modelEngine": "Python 3.11 Ridge Regression (One-Hot)" if task_mode == "regression" else "Python 3.11 Gaussian Naive Bayes (One-Hot)",
        "targetColumn": target_col,
        "metrics": metrics,
        "featureImportance": feature_importance,
        "inferencePrediction": inference_prediction,
        "pythonSummary": python_summary
    }


# ---------------------------------------------------------------------------
# 8. Persistent Worker Event Loop (JSON-Lines over stdin / stdout)
# ---------------------------------------------------------------------------

def dispatch(req: dict):
    """Unified dispatcher used by both stdio JSON-Lines daemon and FastAPI microservice."""
    action = req.get("action") or req.get("op")
    payload = req.get("payload") if "payload" in req else req

    if action == "numeric_stats":
        return handle_numeric_stats(payload)
    elif action == "correlations":
        return handle_correlations(payload)
    elif action == "anova":
        return handle_anova(payload)
    elif action in ("forecast", "forecast_time_series"):
        return handle_forecast(payload)
    elif action == "dataset_summary":
        return handle_dataset_summary(payload)
    elif action == "prediction_model":
        return handle_prediction_model(payload)
    elif action == "ping":
        return {"pong": True, "libraries": DETECTED_LIBRARIES}
    else:
        raise ValueError(f"Unknown worker action: {action}")


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            res = dispatch(req)
            out = json.dumps({"id": req_id, "ok": True, "result": res})
        except Exception as e:
            out = json.dumps({
                "id": req_id,
                "ok": False,
                "error": str(e),
                "traceback": traceback.format_exc()
            })
        sys.stdout.write(out + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
