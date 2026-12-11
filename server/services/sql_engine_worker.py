import sys
import json
import sqlite3
import math
import traceback

try:
    import duckdb as _duckdb
except ImportError:
    _duckdb = None

USE_DUCKDB = _duckdb is not None
ENGINE_NAME = (
    f"DuckDB {getattr(_duckdb, '__version__', '1.x')} Columnar Analytical SQL + Apache Arrow IPC"
    if USE_DUCKDB
    else f"SQLite {sqlite3.sqlite_version} Analytical SQL + Apache Arrow IPC"
)

if USE_DUCKDB:
    duck_conn = _duckdb.connect(database=":memory:")
    conn = None
else:
    duck_conn = None
    conn = sqlite3.connect(":memory:")
    # Register mathematical UDFs for analytical queries
    conn.create_function("SQRT", 1, lambda x: math.sqrt(float(x)) if x is not None and float(x) >= 0 else None)
    conn.create_function("POW", 2, lambda x, y: math.pow(float(x), float(y)) if x is not None and y is not None else None)
    conn.create_function("LOG", 1, lambda x: math.log(float(x)) if x is not None and float(x) > 0 else None)
    conn.create_function("LOG10", 1, lambda x: math.log10(float(x)) if x is not None and float(x) > 0 else None)
    conn.create_function("EXP", 1, lambda x: math.exp(float(x)) if x is not None else None)

    class StdDevAggregate:
        def __init__(self):
            self.vals = []
        def step(self, value):
            if value is not None:
                try:
                    self.vals.append(float(value))
                except Exception:
                    pass
        def finalize(self):
            n = len(self.vals)
            if n < 2:
                return 0.0
            mean = sum(self.vals) / n
            return math.sqrt(sum((x - mean) ** 2 for x in self.vals) / (n - 1))

    conn.create_aggregate("STDDEV", 1, StdDevAggregate)
    conn.create_aggregate("STDEV", 1, StdDevAggregate)


def safe_ident(name: str) -> str:
    return '"' + str(name).replace('"', '""') + '"'


def infer_col_type(rows, col):
    non_null = 0
    all_int = True
    all_float = True
    for r in rows[:250]:
        v = r.get(col)
        if v is None or v == "" or isinstance(v, bool):
            continue
        non_null += 1
        if isinstance(v, int):
            continue
        if isinstance(v, float):
            all_int = False
            continue
        s = str(v).strip()
        try:
            int(s)
        except Exception:
            all_int = False
            try:
                float(s)
            except Exception:
                all_float = False
                break
    if non_null == 0 or not all_float:
        return "VARCHAR" if USE_DUCKDB else "TEXT"
    if all_int:
        return "BIGINT" if USE_DUCKDB else "INTEGER"
    return "DOUBLE" if USE_DUCKDB else "REAL"


def _coerce_value(v, col_type: str):
    if v is None or v == "":
        return None
    if col_type in ("INTEGER", "BIGINT"):
        try:
            return int(float(v))
        except Exception:
            return None
    if col_type in ("REAL", "DOUBLE"):
        try:
            return float(v)
        except Exception:
            return None
    return str(v)


def register_table(table_name: str, rows: list):
    if not rows:
        if USE_DUCKDB:
            duck_conn.execute(f"DROP TABLE IF EXISTS {safe_ident(table_name)}")
            duck_conn.execute(f"CREATE TABLE {safe_ident(table_name)} (id BIGINT)")
        else:
            cur = conn.cursor()
            cur.execute(f"DROP TABLE IF EXISTS {safe_ident(table_name)}")
            cur.execute(f"CREATE TABLE {safe_ident(table_name)} (id INTEGER)")
            conn.commit()
        return {"tableName": table_name, "rowCount": 0, "columns": ["id"], "engine": ENGINE_NAME}

    cols = list(rows[0].keys())
    col_types = [infer_col_type(rows, c) for c in cols]
    col_defs = ", ".join(f"{safe_ident(c)} {t}" for c, t in zip(cols, col_types))
    placeholders = ", ".join(["?"] * len(cols))

    batch = [
        [_coerce_value(r.get(c), t) for c, t in zip(cols, col_types)]
        for r in rows
    ]

    if USE_DUCKDB:
        duck_conn.execute(f"DROP TABLE IF EXISTS {safe_ident(table_name)}")
        duck_conn.execute(f"CREATE TABLE {safe_ident(table_name)} ({col_defs})")
        duck_conn.executemany(f"INSERT INTO {safe_ident(table_name)} VALUES ({placeholders})", batch)
    else:
        cur = conn.cursor()
        cur.execute(f"DROP TABLE IF EXISTS {safe_ident(table_name)}")
        cur.execute(f"CREATE TABLE {safe_ident(table_name)} ({col_defs})")
        cur.executemany(f"INSERT INTO {safe_ident(table_name)} VALUES ({placeholders})", batch)
        conn.commit()

    return {"tableName": table_name, "rowCount": len(batch), "columns": cols, "engine": ENGINE_NAME}


READ_ONLY_SQLITE_ACTIONS = {
    sqlite3.SQLITE_SELECT,
    sqlite3.SQLITE_READ,
    sqlite3.SQLITE_FUNCTION,
}
if hasattr(sqlite3, "SQLITE_RECURSIVE"):
    READ_ONLY_SQLITE_ACTIONS.add(sqlite3.SQLITE_RECURSIVE)


def _readonly_authorizer(action_code, arg1, arg2, db_name, trigger_name):
    if action_code in READ_ONLY_SQLITE_ACTIONS:
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


FORBIDDEN_DUCKDB_TOKENS = (
    "attach ", "detach ", "pragma ", "copy ", "export ", "import ",
    "install ", "load ", "call ", "create ", "drop ", "alter ",
    "insert ", "update ", "delete ", "truncate ", "read_csv", "read_parquet",
    "read_json", "read_text", "glob(", "getenv"
)


def execute_sql(sql: str):
    if USE_DUCKDB:
        lowered = " " + " ".join(sql.strip().lower().split()) + " "
        if not (lowered.lstrip().startswith("select ") or lowered.lstrip().startswith("with ")):
            raise ValueError("Security Policy: Only read-only SELECT / WITH analytical queries are permitted.")
        for tok in FORBIDDEN_DUCKDB_TOKENS:
            if tok in lowered:
                raise ValueError(f"Security Policy: Disallowed DuckDB SQL operation '{tok.strip()}'.")
        rel = duck_conn.execute(sql)
        cols = [d[0] for d in rel.description] if rel.description else []
        fetched = rel.fetchall()
        rows = [dict(zip(cols, r)) for r in fetched]
        return {"columns": cols, "rows": rows, "rowCount": len(rows), "engine": ENGINE_NAME}

    conn.set_authorizer(_readonly_authorizer)
    try:
        cur = conn.cursor()
        cur.execute(sql)
        cols = [d[0] for d in cur.description] if cur.description else []
        fetched = cur.fetchall()
        rows = [dict(zip(cols, r)) for r in fetched]
        return {"columns": cols, "rows": rows, "rowCount": len(rows), "engine": ENGINE_NAME}
    finally:
        conn.set_authorizer(None)


import os

import re

ALLOWED_PARQUET_DIR = os.path.realpath(os.path.join(os.getcwd(), ".vivexa_data", "parquet_lake"))


def _validate_confined_parquet_path(file_path: str) -> str:
    os.makedirs(ALLOWED_PARQUET_DIR, exist_ok=True)
    resolved = os.path.realpath(str(file_path or ""))
    prefix = ALLOWED_PARQUET_DIR if ALLOWED_PARQUET_DIR.endswith(os.sep) else ALLOWED_PARQUET_DIR + os.sep
    if not resolved.startswith(prefix) or not resolved.endswith(".parquet"):
        raise ValueError("Security Policy: Parquet path must be a .parquet file inside the confined lake directory.")
    return resolved


def _shared_table_parquet_path(table_name: str, tenant_id: str | None = None) -> str:
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "_", str(table_name or "table"))[:80]
    clean_tenant = str(tenant_id or "").strip()
    if clean_tenant and clean_tenant != "shared":
        safe_tenant = re.sub(r"[^a-zA-Z0-9_-]", "_", clean_tenant)[:64]
        return os.path.join(ALLOWED_PARQUET_DIR, f"{safe_tenant}__{safe_name}.parquet")
    return os.path.join(ALLOWED_PARQUET_DIR, f"__worker_shared_{safe_name}.parquet")


def register_table_with_shared_lake(table_name: str, rows: list, tenant_id: str | None = None):
    res = register_table(table_name, rows)
    if USE_DUCKDB and rows:
        try:
            shared_path = _validate_confined_parquet_path(_shared_table_parquet_path(table_name, tenant_id))
            escaped = shared_path.replace("'", "''")
            duck_conn.execute(f"COPY {safe_ident(table_name)} TO '{escaped}' (FORMAT PARQUET, COMPRESSION ZSTD)")
            res["sharedParquetPath"] = shared_path
        except Exception:
            pass
    return res


def hydrate_missing_tables_from_lake(
    sql: str,
    tenant_id: str | None = None,
    parquet_uri: str | None = None,
    table_name: str | None = None,
):
    if not USE_DUCKDB:
        return
    os.makedirs(ALLOWED_PARQUET_DIR, exist_ok=True)
    existing = {r[0].lower() for r in duck_conn.execute("SHOW TABLES").fetchall()}

    if parquet_uri and table_name:
        low_tbl = str(table_name).strip().lower()
        if low_tbl and low_tbl not in existing:
            raw_path = parquet_uri[len("file://"):] if parquet_uri.startswith("file://") else parquet_uri
            if raw_path.endswith(".parquet") and os.path.exists(raw_path):
                safe_path = _validate_confined_parquet_path(raw_path)
                duck_conn.execute(
                    f"CREATE OR REPLACE TABLE {safe_ident(low_tbl)} AS SELECT * FROM read_parquet(?)",
                    [safe_path],
                )
                existing.add(low_tbl)

    refs = set(re.findall(r'\b(?:from|join)\s+["`\[]?([a-zA-Z_][a-zA-Z0-9_]*)["`\]]?', sql, flags=re.IGNORECASE))
    for tbl in refs:
        low = tbl.lower()
        if low in existing:
            continue
        candidates = []
        if tenant_id and str(tenant_id).strip() and str(tenant_id).strip() != "shared":
            candidates.append(_shared_table_parquet_path(low, tenant_id))
        candidates.append(_shared_table_parquet_path(low, None))
        for candidate in candidates:
            if os.path.exists(candidate):
                safe_path = _validate_confined_parquet_path(candidate)
                duck_conn.execute(
                    f"CREATE OR REPLACE TABLE {safe_ident(low)} AS SELECT * FROM read_parquet(?)",
                    [safe_path],
                )
                existing.add(low)
                break


def register_parquet(table_name: str, parquet_path: str):
    safe_path = _validate_confined_parquet_path(parquet_path)
    if not USE_DUCKDB:
        raise ValueError("Native Parquet registration requires DuckDB runtime.")
    if not os.path.exists(safe_path):
        raise ValueError("Parquet file does not exist.")
    duck_conn.execute(
        f"CREATE OR REPLACE TABLE {safe_ident(table_name)} AS SELECT * FROM read_parquet(?)",
        [safe_path],
    )
    rel = duck_conn.execute(f"SELECT COUNT(*) FROM {safe_ident(table_name)}")
    row_count = int(rel.fetchone()[0])
    desc = duck_conn.execute(f"SELECT * FROM {safe_ident(table_name)} LIMIT 0").description
    cols = [d[0] for d in desc] if desc else []
    return {
        "tableName": table_name,
        "rowCount": row_count,
        "columns": cols,
        "engine": ENGINE_NAME,
        "format": "parquet",
    }


def export_parquet(table_name: str, parquet_path: str):
    safe_path = _validate_confined_parquet_path(parquet_path)
    if not USE_DUCKDB:
        return {"exported": False, "reason": "duckdb_unavailable"}
    escaped = safe_path.replace("'", "''")
    duck_conn.execute(f"COPY {safe_ident(table_name)} TO '{escaped}' (FORMAT PARQUET, COMPRESSION ZSTD)")
    return {"exported": True, "parquetPath": safe_path, "engine": ENGINE_NAME}


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            action = req.get("action")
            payload = req.get("payload") or {}

            if action == "register_table":
                res = register_table(str(payload.get("tableName")), payload.get("rows") or [])
            elif action == "register_parquet":
                res = register_parquet(str(payload.get("tableName")), str(payload.get("parquetPath") or ""))
            elif action == "export_parquet":
                res = export_parquet(str(payload.get("tableName")), str(payload.get("parquetPath") or ""))
            elif action == "query":
                res = execute_sql(str(payload.get("sql") or ""))
            elif action == "engine_info":
                res = {"engine": ENGINE_NAME, "duckdbAvailable": USE_DUCKDB}
            else:
                raise ValueError(f"Unknown SQL worker action: {action}")

            out = json.dumps({"id": req_id, "ok": True, "result": res}, default=str)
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
