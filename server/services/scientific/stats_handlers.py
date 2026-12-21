"""
Statistical calculation handlers: numeric summary stats, correlation matrices,
one-way ANOVA, and dataset profiling with formula/Python/SQL lineage.
"""

import math
import statistics
from collections import Counter

from .math_special import (
    benjamini_hochberg_fdr,
    chi2_sf,
    f_distribution_sf,
    get_quantile,
    safe_float,
    student_t_two_sided_pvalue,
)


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

    p_vals = [p["pValue"] for p in raw_pairs]
    q_vals = benjamini_hochberg_fdr(p_vals)
    for pair, qv in zip(raw_pairs, q_vals):
        pair["fdrAdjustedQValue"] = round(qv, 6)
        pair["significantFdr05"] = qv < 0.05

    raw_pairs.sort(key=lambda p: abs(p['correlation']), reverse=True)
    return raw_pairs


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
