"""
Time-series forecasting (80/20 walk-forward holdout) and predictive ML handlers
(one-hot encoded Ridge regression & Gaussian Naive Bayes classification).
"""

import math
import statistics
from collections import Counter
from datetime import datetime, timedelta

from .math_special import safe_float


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

    naive_metrics = None
    if train_len >= 1 and holdout_len >= 1:
        naive_preds = [train_vals[-1]] * len(test_vals)
        naive_metrics = evaluate_metrics(test_vals, naive_preds)

    def build_model_result(name, fit_fn):
        if train_len >= 4 and holdout_len >= 1:
            _, holdout_preds, _ = fit_fn(train_vals, holdout_len)
            oos_metrics = evaluate_metrics(test_vals, holdout_preds)
            oos_residuals = [a - p for a, p in zip(test_vals, holdout_preds)]
        else:
            full_fitted_tmp, _, _ = fit_fn(values, horizon)
            oos_metrics = evaluate_metrics(values, full_fitted_tmp)
            oos_residuals = [a - p for a, p in zip(values, full_fitted_tmp)]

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

        beats_naive = True
        naive_warning = None
        if naive_metrics is not None:
            if naive_metrics["mape"] > 1e-9:
                beats_naive = oos_metrics["mape"] < naive_metrics["mape"] - 1e-6
            else:
                beats_naive = oos_metrics["rmse"] < naive_metrics["rmse"] - 1e-6
            if not beats_naive:
                naive_warning = (
                    f"Model '{name}' did not beat the naive 'same as last period' baseline on holdout data "
                    f"(model MAPE {oos_metrics['mape']}% vs naive {naive_metrics['mape']}%, "
                    f"RMSE {oos_metrics['rmse']} vs naive {naive_metrics['rmse']})."
                )

        return {
            "model_name": name,
            "forecast": forecast_points,
            "fitted": [round(f, 4) for f in full_fitted],
            "naiveBaselineMape": naive_metrics["mape"] if naive_metrics is not None else None,
            "naiveBaselineSmape": naive_metrics["smape"] if naive_metrics is not None else None,
            "naiveBaselineRmse": naive_metrics["rmse"] if naive_metrics is not None else None,
            "beatsNaiveBaseline": beats_naive if naive_metrics is not None else None,
            "naiveBaselineWarning": naive_warning,
            "parameters": {
                **model_params,
                "validationProtocol": "Walk-Forward Out-of-Sample Holdout (80/20)",
                "trainObservations": train_len,
                "holdoutObservations": holdout_len,
                "naive_baseline_mape": naive_metrics["mape"] if naive_metrics is not None else None,
                "beats_naive_baseline": beats_naive if naive_metrics is not None else None,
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
        candidates.sort(key=lambda c: (c['smape'] * 0.6 + c['rmse'] * 0.4))
        return candidates[0]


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

    # 1. Split train/test indices BEFORE any preprocessing, imputation, encoding, or scaling
    train_idx = [i for i in range(n) if i % 5 != 0]
    test_idx = [i for i in range(n) if i % 5 == 0]
    if len(test_idx) < 2:
        split = max(2, int(n * 0.8))
        train_idx = list(range(split))
        test_idx = list(range(split, n))

    train_rows = [valid_rows[i] for i in train_idx]
    y_raw = [r.get(target_col) for r in valid_rows]
    y_train_raw = [y_raw[i] for i in train_idx]

    y_nums = [safe_float(v) for v in y_raw]
    valid_y_nums = [v for v in y_nums if v is not None]
    unique_y = set(str(v).strip() for v in y_raw)
    force_class = (
        ('class' in model_type.lower()) or
        (len(valid_y_nums) < len(y_raw) * 0.9) or
        (2 <= len(unique_y) <= 6 and 'regress' not in model_type.lower())
    )
    task_mode = 'classification' if force_class else 'regression'

    # 2. Detect & block obvious target-leakage columns using training data only
    leakage_name_tokens = (
        "future_", "post_", "actual_outcome", "target_leak", "label_leak",
        "ground_truth", "y_true", "next_period_", "leak_", "_leak", "_target"
    )
    norm_target = target_col.strip().lower()
    blocked_leakage_columns = []
    leakage_warnings = []
    clean_feature_cols = []

    def _pearson_abs(xs, ys):
        m = len(xs)
        if m < 6:
            return None
        mx = statistics.fmean(xs)
        my = statistics.fmean(ys)
        num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
        dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
        dy = math.sqrt(sum((y - my) ** 2 for y in ys))
        if dx < 1e-12 or dy < 1e-12:
            return None
        return abs(num / (dx * dy))

    for fc in feature_cols:
        norm_fc = fc.strip().lower()
        reason = None

        if norm_fc == norm_target or any(tok in norm_fc for tok in leakage_name_tokens):
            reason = f"name indicates potential post-outcome/target leakage"
        else:
            # Check exact string copy of target on training rows
            pairs_str = [
                (str(r.get(fc, "")).strip().lower(), str(yt).strip().lower())
                for r, yt in zip(train_rows, y_train_raw)
                if r.get(fc) is not None and str(r.get(fc)).strip() != ""
            ]
            if len(pairs_str) >= 6 and all(a == b for a, b in pairs_str):
                reason = "identical to target column on training split"

            # Check near-perfect numeric correlation (|r| >= 0.995) on training rows
            if reason is None and task_mode == 'regression':
                pairs_num = []
                for r, yt in zip(train_rows, y_train_raw):
                    fx = safe_float(r.get(fc))
                    fy = safe_float(yt)
                    if fx is not None and fy is not None:
                        pairs_num.append((fx, fy))
                if len(pairs_num) >= 6:
                    r_abs = _pearson_abs([p[0] for p in pairs_num], [p[1] for p in pairs_num])
                    if r_abs is not None and r_abs >= 0.995:
                        reason = f"near-perfect correlation with target on training split (|r|={r_abs:.4f} >= 0.995)"

        if reason is not None:
            blocked_leakage_columns.append(fc)
            leakage_warnings.append(f"Blocked feature '{fc}': {reason}.")
        else:
            clean_feature_cols.append(fc)

    if len(clean_feature_cols) == 0:
        raise ValueError(
            "All candidate feature columns were blocked as potential target leakage: "
            + "; ".join(leakage_warnings)
        )

    feature_cols = clean_feature_cols

    # 3. Fit feature types, one-hot categories, and numeric medians STRICTLY on train_rows
    col_is_numeric = {}
    one_hot_categories = {}
    expanded_feature_names = []
    expanded_to_base_col = []

    for fc in feature_cols:
        vals = [r.get(fc) for r in train_rows if r.get(fc) is not None and str(r.get(fc)).strip() != '']
        nums = [safe_float(v) for v in vals]
        valid_nums = [x for x in nums if x is not None]
        if len(vals) > 0 and (len(valid_nums) / len(vals)) >= 0.8:
            col_is_numeric[fc] = True
            expanded_feature_names.append(fc)
            expanded_to_base_col.append(fc)
        else:
            col_is_numeric[fc] = False
            counts = Counter(str(v).strip() for v in vals)
            top_cats = [c for c, _ in counts.most_common(8)]
            one_hot_categories[fc] = top_cats
            for cat_val in top_cats:
                expanded_feature_names.append(f"{fc}={cat_val}")
                expanded_to_base_col.append(fc)

    num_medians = {}
    for fc in feature_cols:
        if col_is_numeric[fc]:
            v_list = [safe_float(r.get(fc)) for r in train_rows]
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

    X_train_raw = [encode_row(valid_rows[i]) for i in train_idx]
    X_all = [encode_row(r) for r in valid_rows]

    # 4. Fit Z-score standardization STRICTLY on training rows only
    p = len(expanded_feature_names)
    means = []
    stds = []
    n_train = len(train_idx)
    for j in range(p):
        col_vals = [X_train_raw[i][j] for i in range(n_train)]
        m = statistics.fmean(col_vals) if col_vals else 0.0
        s = statistics.stdev(col_vals) if n_train > 1 else 1.0
        if s < 1e-9:
            s = 1.0
        means.append(m)
        stds.append(s)

    X_std = [[(X_all[i][j] - means[j]) / stds[j] for j in range(p)] for i in range(n)]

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
    metrics["splitBeforePreprocessing"] = True
    metrics["blockedLeakageColumns"] = blocked_leakage_columns
    leak_note = f" Blocked {len(blocked_leakage_columns)} leakage column(s): {', '.join(blocked_leakage_columns)}." if blocked_leakage_columns else ""
    python_summary = (
        f"Python 3.11 {task_mode} solver (pre-split One-Hot + Z-Score) trained on {metrics['trainSize']} records and evaluated on {metrics['testSize']} holdout test records for target '{target_col}'. "
        f"Holdout performance: {metrics['accuracy']}, {metrics['precision']}, {metrics['recall']} (F1/Split: {metrics['f1Score']}). "
        f"Top predictive driver: '{top_feat['name']}' ({top_feat['importance']}% relative importance).{leak_note}"
    )

    return {
        "taskMode": task_mode,
        "modelEngine": "Python 3.11 Ridge Regression (One-Hot)" if task_mode == "regression" else "Python 3.11 Gaussian Naive Bayes (One-Hot)",
        "targetColumn": target_col,
        "metrics": metrics,
        "featureImportance": feature_importance,
        "inferencePrediction": inference_prediction,
        "pythonSummary": python_summary,
        "splitBeforePreprocessing": True,
        "blockedLeakageColumns": blocked_leakage_columns,
        "leakageWarnings": leakage_warnings,
    }
