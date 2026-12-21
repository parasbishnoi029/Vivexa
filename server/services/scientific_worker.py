"""
Vivexa Scientific Worker Entrypoint (JSON-Lines stdio daemon + FastAPI shared dispatcher).
Delegates math, statistical profiling, forecasting, and ML handlers to modular submodules
under `server/services/scientific/`.
"""

import json
import os
import sys
import traceback

_CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
if _CURRENT_DIR not in sys.path:
    sys.path.insert(0, _CURRENT_DIR)

from scientific import (  # noqa: E402
    DETECTED_LIBRARIES,
    add_date_offset,
    benjamini_hochberg_fdr,
    betainc,
    chi2_sf,
    evaluate_metrics,
    f_distribution_sf,
    gammaincc,
    get_quantile,
    handle_anova,
    handle_correlations,
    handle_dataset_summary,
    handle_forecast,
    handle_numeric_stats,
    handle_prediction_model,
    rank_data,
    safe_float,
    student_t_two_sided_pvalue,
)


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
