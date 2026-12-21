"""Vivexa Scientific Analytics modular Python package."""

from .math_special import (
    DETECTED_LIBRARIES,
    benjamini_hochberg_fdr,
    betainc,
    chi2_sf,
    f_distribution_sf,
    gammaincc,
    get_quantile,
    safe_float,
    student_t_two_sided_pvalue,
)
from .stats_handlers import (
    handle_anova,
    handle_correlations,
    handle_dataset_summary,
    handle_numeric_stats,
    rank_data,
)
from .forecast_ml_handlers import (
    add_date_offset,
    evaluate_metrics,
    handle_forecast,
    handle_prediction_model,
)

__all__ = [
    "DETECTED_LIBRARIES",
    "benjamini_hochberg_fdr",
    "betainc",
    "chi2_sf",
    "f_distribution_sf",
    "gammaincc",
    "get_quantile",
    "safe_float",
    "student_t_two_sided_pvalue",
    "handle_anova",
    "handle_correlations",
    "handle_dataset_summary",
    "handle_numeric_stats",
    "rank_data",
    "add_date_offset",
    "evaluate_metrics",
    "handle_forecast",
    "handle_prediction_model",
]
