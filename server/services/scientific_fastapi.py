"""
Vivexa Scientific Analytics Microservice (FastAPI)
Persistent HTTP service wrapping scientific_worker.py with automatic SciPy / NumPy /
Scikit-Learn / Statsmodels acceleration when installed.

Run locally or in Docker (single worker per container replica; scale horizontally with shared Parquet lake):
    uvicorn server.services.scientific_fastapi:app --host 0.0.0.0 --port 8001 --workers 1
"""

from typing import Any, Dict, List, Optional
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scientific_worker as worker  # noqa: E402
import sql_engine_worker as sql_worker  # noqa: E402

try:
    from fastapi import FastAPI, HTTPException
    from pydantic import BaseModel
except ImportError as exc:
    raise RuntimeError(
        "FastAPI is not installed in this Python environment. Install server/services/requirements.txt "
        "or use the persistent stdio scientific_worker.py daemon."
    ) from exc


app = FastAPI(
    title="Vivexa Scientific Calculation Service",
    version="2.0.0",
    description="Deterministic Python statistical, forecasting, and regression engine with full formula/code lineage.",
)


class DatasetSummaryRequest(BaseModel):
    rows: List[Dict[str, Any]]
    datasetName: str = "dataset"


class ForecastRequest(BaseModel):
    historical: List[Dict[str, Any]]
    horizon: int = 12
    confidenceInterval: int = 95
    modelPreference: str = "Auto Model Selector"
    dateCol: str = "date"
    targetCol: str = "value"


class PredictionRequest(BaseModel):
    rows: List[Dict[str, Any]]
    targetColumn: str
    featureColumns: Optional[List[str]] = None
    datasetName: str = "dataset"


class NumericStatsRequest(BaseModel):
    values: List[Any]


class AnovaRequest(BaseModel):
    categories: List[str]
    values: List[float]


class SqlQueryRequest(BaseModel):
    sql: str
    tableName: Optional[str] = None
    rows: Optional[List[Dict[str, Any]]] = None
    tenantId: Optional[str] = None
    parquetUri: Optional[str] = None


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "python_version": sys.version.split()[0],
        "libraries": {
            **worker.DETECTED_LIBRARIES,
            "duckdb": sql_worker.USE_DUCKDB,
            "sql_engine": sql_worker.ENGINE_NAME,
        },
    }


@app.post("/compute/summary")
def compute_summary(req: DatasetSummaryRequest) -> Dict[str, Any]:
    try:
        return worker.dispatch({"op": "dataset_summary", "rows": req.rows, "datasetName": req.datasetName})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/compute/forecast")
def compute_forecast(req: ForecastRequest) -> Dict[str, Any]:
    try:
        return worker.dispatch(
            {
                "op": "forecast_time_series",
                "historical": req.historical,
                "horizon": req.horizon,
                "confidenceInterval": req.confidenceInterval,
                "modelPreference": req.modelPreference,
                "dateCol": req.dateCol,
                "targetCol": req.targetCol,
            }
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/compute/predict")
def compute_predict(req: PredictionRequest) -> Dict[str, Any]:
    try:
        return worker.dispatch(
            {
                "op": "prediction_model",
                "rows": req.rows,
                "targetColumn": req.targetColumn,
                "featureColumns": req.featureColumns,
                "datasetName": req.datasetName,
            }
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/compute/stats")
def compute_stats(req: NumericStatsRequest) -> Dict[str, Any]:
    try:
        return worker.dispatch({"op": "numeric_stats", "values": req.values})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/compute/anova")
def compute_anova(req: AnovaRequest) -> Dict[str, Any]:
    try:
        return worker.dispatch({"op": "anova", "categories": req.categories, "values": req.values})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class DispatchRequest(BaseModel):
    action: str
    payload: Dict[str, Any] = {}


class SqlRegisterRequest(BaseModel):
    tableName: str
    rows: List[Dict[str, Any]]
    tenantId: Optional[str] = None


@app.post("/compute/dispatch")
def compute_dispatch(req: DispatchRequest) -> Dict[str, Any]:
    try:
        result = worker.dispatch({"action": req.action, "payload": req.payload})
        return {"ok": True, "result": result}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/compute/sql/register")
def compute_sql_register(req: SqlRegisterRequest) -> Dict[str, Any]:
    try:
        return sql_worker.register_table_with_shared_lake(req.tableName, req.rows, tenant_id=req.tenantId)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/compute/sql")
def compute_sql(req: SqlQueryRequest) -> Dict[str, Any]:
    try:
        if req.tableName and req.rows is not None:
            sql_worker.register_table_with_shared_lake(req.tableName, req.rows, tenant_id=req.tenantId)
        sql_worker.hydrate_missing_tables_from_lake(
            req.sql,
            tenant_id=req.tenantId,
            parquet_uri=req.parquetUri,
            table_name=req.tableName,
        )
        return sql_worker.execute_sql(req.sql)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
