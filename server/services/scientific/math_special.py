"""
Exact mathematical special functions & library detection.
Uses SciPy / NumPy when installed, falling back cleanly to 1e-12 Lentz continued-fraction
implementations in pure Python 3.11.
"""

import math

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
