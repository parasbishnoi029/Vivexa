/**
 * Vivexa Isolated Pyodide WASM Worker
 * In-browser sandboxed Python execution with safe globals injection,
 * pandas/numpy/scipy/matplotlib support, trailing DataFrame serialization,
 * SQL->Python handoff (sql_df), and micropip package installation.
 */

importScripts("https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pyodide.js");

let pyodide = null;
let initPromise = null;
let lastDatasetKey = null;
let lastSqlKey = null;
const installedPackages = new Set(["pandas", "numpy", "matplotlib", "scipy"]);

const RESTRICTED_PATTERNS = [
  /\bimport\s+os\b/,
  /\bfrom\s+os\b/,
  /\bimport\s+subprocess\b/,
  /\bfrom\s+subprocess\b/,
  /\bimport\s+socket\b/,
  /\bfrom\s+socket\b/,
  /\bimport\s+ctypes\b/,
  /\bfrom\s+ctypes\b/,
  /\b__import__\s*\(\s*['"](?:os|subprocess|socket|ctypes|shutil)['"]\s*\)/,
  /\bopen\s*\(\s*['"]\/(?:etc|proc|sys|root|home|var)/,
];

function postStatus(status, detail) {
  try {
    self.postMessage({
      type: "status",
      status,
      detail,
      installedPackages: Array.from(installedPackages),
    });
  } catch {
    // ignore
  }
}

function checkSecurityPolicy(code) {
  for (const pattern of RESTRICTED_PATTERNS) {
    if (pattern.test(code)) {
      return {
        allowed: false,
        reason: `Sandbox Policy Violation: System resource access is blocked in the browser Python sandbox (${pattern.toString()}). Use pandas, numpy, scipy, matplotlib, or standard math/statistics libraries.`,
      };
    }
  }
  return { allowed: true };
}

async function initSandbox() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    postStatus("loading", "Loading Python WASM runtime...");
    try {
      const instance = await loadPyodide({
        stdout: () => {},
        stderr: () => {},
      });

      postStatus("loading", "Loading pandas, numpy, matplotlib, and scipy...");
      await instance.loadPackage(["pandas", "numpy", "matplotlib", "scipy"]);

      await instance.runPythonAsync(`
import sys
import io
import ast
import json
import math
import base64
import types
import warnings
warnings.filterwarnings('ignore')

import numpy as np
import pandas as pd
import scipy
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

# Dark-mode friendly default chart styling
plt.rcParams.update({
    'figure.facecolor': '#111114',
    'axes.facecolor': '#111114',
    'axes.edgecolor': '#27272a',
    'axes.labelcolor': '#d4d4d8',
    'text.color': '#f4f4f5',
    'xtick.color': '#a1a1aa',
    'ytick.color': '#a1a1aa',
    'grid.color': '#27272a',
    'grid.alpha': 0.5,
})

_captured_figures = []

def _custom_show(*args, **kwargs):
    global _captured_figures
    for fig_num in plt.get_fignums():
        fig = plt.figure(fig_num)
        buf = io.BytesIO()
        fig.savefig(buf, format='png', bbox_inches='tight', dpi=130, facecolor=fig.get_facecolor())
        buf.seek(0)
        img_b64 = base64.b64encode(buf.read()).decode('utf-8')
        _captured_figures.append(f"data:image/png;base64,{img_b64}")
    plt.close('all')

plt.show = _custom_show

df = pd.DataFrame()
raw_df = pd.DataFrame()
sql_df = pd.DataFrame()
params = {}
metadata = {}
schema = {}
summary = {}
column_info = {}

_VIVEXA_SYSTEM_NAMES = {
    'sys', 'io', 'ast', 'json', 'math', 'base64', 'types', 'warnings',
    'matplotlib', 'plt', 'scipy', 'pd', 'np', 'micropip', 'In', 'Out'
}

def _vivexa_clean_value(v):
    if v is None:
        return None
    try:
        if isinstance(v, (bool, np.bool_)):
            return bool(v)
        if isinstance(v, (int, np.integer)):
            return int(v)
        if isinstance(v, (float, np.floating)):
            fv = float(v)
            if math.isnan(fv) or math.isinf(fv):
                return None
            return round(fv, 6) if abs(fv) < 1e12 else fv
        if pd.isna(v):
            return None
    except Exception:
        pass
    if hasattr(v, 'isoformat'):
        try:
            return v.isoformat()
        except Exception:
            pass
    return str(v)

def _vivexa_df_to_table(frame, max_rows=500):
    if isinstance(frame, pd.Series):
        name = str(frame.name) if frame.name is not None else 'value'
        frame = frame.to_frame(name=name).reset_index()
    if not isinstance(frame, pd.DataFrame):
        return None
    limited = frame.head(max_rows).copy()
    if not isinstance(limited.index, pd.RangeIndex) or limited.index.name is not None:
        limited = limited.reset_index()
    cols = [str(c) for c in limited.columns]
    records = []
    for row_vals in limited.itertuples(index=False, name=None):
        rec = {}
        for idx, col in enumerate(cols):
            rec[col] = _vivexa_clean_value(row_vals[idx])
        records.append(rec)
    return {
        "columns": cols,
        "rows": records,
        "totalRows": int(len(frame)),
    }

def _vivexa_rebuild_dataset_helpers(frame, ds_name="dataset"):
    global metadata, schema, summary, column_info
    cols = list(frame.columns)
    num_cols = list(frame.select_dtypes(include=[np.number]).columns)
    cat_cols = [c for c in cols if c not in num_cols]
    metadata = {
        "name": ds_name,
        "rows": int(len(frame)),
        "columns": int(len(cols)),
        "column_names": cols,
        "numeric_columns": num_cols,
        "categorical_columns": cat_cols,
    }
    schema = {str(c): str(frame[c].dtype) for c in cols}
    column_info = {}
    for c in cols:
        s = frame[c]
        null_count = int(s.isna().sum())
        info = {
            "dtype": str(s.dtype),
            "nulls": null_count,
            "unique": int(s.nunique(dropna=True)),
        }
        if c in num_cols and len(s.dropna()) > 0:
            info["min"] = _vivexa_clean_value(s.min())
            info["max"] = _vivexa_clean_value(s.max())
            info["mean"] = _vivexa_clean_value(s.mean())
        column_info[str(c)] = info
    summary = {
        "row_count": int(len(frame)),
        "column_count": int(len(cols)),
        "missing_cells": int(frame.isna().sum().sum()) if len(cols) > 0 else 0,
        "numeric_columns": num_cols,
    }

def _vivexa_exec_cell(code_str):
    tree = ast.parse(code_str, mode='exec')
    last_val = None
    if tree.body and isinstance(tree.body[-1], ast.Expr):
        last_expr = tree.body.pop()
        if tree.body:
            exec(compile(tree, '<notebook>', 'exec'), globals())
        expr_mod = ast.Expression(body=last_expr.value)
        ast.fix_missing_locations(expr_mod)
        last_val = eval(compile(expr_mod, '<notebook>', 'eval'), globals())
    else:
        exec(compile(tree, '<notebook>', 'exec'), globals())

    table_payload = None
    result_text = ""
    if isinstance(last_val, (pd.DataFrame, pd.Series)):
        table_payload = _vivexa_df_to_table(last_val, 500)
    elif last_val is not None:
        result_text = repr(last_val)
        if len(result_text) > 12000:
            result_text = result_text[:12000] + "... [truncated]"

    return json.dumps({
        "table": table_payload,
        "result": result_text,
    })

def _vivexa_collect_variables():
    result = {}
    for k, v in list(globals().items()):
        if k.startswith('_') or k in _VIVEXA_SYSTEM_NAMES:
            continue
        if isinstance(v, types.ModuleType):
            continue
        if callable(v) and not isinstance(v, (pd.DataFrame, pd.Series)):
            continue
        try:
            tname = type(v).__name__
            if isinstance(v, pd.DataFrame):
                r, c = v.shape
                summary_str = f"DataFrame ({r:,} × {c})"
                val_str = f"Columns: {', '.join([str(col) for col in v.columns[:6]])}" + ("..." if c > 6 else "")
                size_val = [int(r), int(c)]
            elif isinstance(v, pd.Series):
                summary_str = f"Series ({len(v):,} rows, {v.dtype})"
                val_str = str(v.head(3).tolist())
                size_val = int(len(v))
            elif isinstance(v, np.ndarray):
                summary_str = f"ndarray {tuple(int(d) for d in v.shape)} ({v.dtype})"
                val_str = str(v)[:100]
                size_val = [int(d) for d in v.shape]
            elif isinstance(v, (list, tuple, set)):
                summary_str = f"{tname} ({len(v):,} items)"
                val_str = str(v)[:100]
                size_val = int(len(v))
            elif isinstance(v, dict):
                summary_str = f"dict ({len(v):,} keys)"
                val_str = ", ".join([str(dk) for dk in list(v.keys())[:5]])
                size_val = int(len(v))
            else:
                val_str = repr(v)
                if len(val_str) > 100:
                    val_str = val_str[:100] + "..."
                summary_str = f"{tname} = {val_str[:60]}"
                size_val = None

            result[k] = {
                "name": k,
                "type": tname,
                "value": val_str,
                "summary": summary_str,
                "size": size_val,
            }
        except Exception:
            pass
    return json.dumps(result)
      `);

      pyodide = instance;
      postStatus("ready", "Python WASM kernel ready");
      return pyodide;
    } catch (err) {
      initPromise = null;
      postStatus("error", err?.message || "Failed to initialize Python WASM runtime");
      throw err;
    }
  })();

  return initPromise;
}

// Warm up sandbox immediately when the worker starts
initSandbox().catch((err) => {
  console.warn("Pyodide pre-initialization notice:", err);
});

self.onmessage = async (event) => {
  const {
    id,
    code,
    dataset,
    datasetKey,
    datasetName,
    sqlRows,
    sqlKey,
    params,
    action,
    packageName,
    values,
  } = event.data || {};

  if (action === "ping") {
    self.postMessage({
      id,
      type: "pong",
      ready: !!pyodide,
      installedPackages: Array.from(installedPackages),
    });
    return;
  }

  if (action === "warmup") {
    try {
      await initSandbox();
      self.postMessage({
        id,
        success: true,
        ready: true,
        installedPackages: Array.from(installedPackages),
      });
    } catch (err) {
      self.postMessage({
        id,
        success: false,
        ready: false,
        error: err?.message || "Pyodide warmup failed",
      });
    }
    return;
  }

  if (action === "install_package") {
    const pkg = String(packageName || "").trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(pkg)) {
      self.postMessage({
        id,
        success: false,
        error: `Invalid package name: "${pkg}"`,
      });
      return;
    }
    try {
      const pyInstance = await initSandbox();
      try {
        await pyInstance.loadPackage(pkg);
      } catch {
        await pyInstance.loadPackage("micropip");
        pyInstance.globals.set("_vivexa_pkg_to_install", pkg);
        await pyInstance.runPythonAsync(`
import micropip
await micropip.install(_vivexa_pkg_to_install)
        `);
      }
      installedPackages.add(pkg);
      self.postMessage({
        id,
        success: true,
        packageName: pkg,
        installedPackages: Array.from(installedPackages),
      });
    } catch (err) {
      self.postMessage({
        id,
        success: false,
        packageName: pkg,
        error: err?.message || `Failed to install package "${pkg}" in browser Pyodide runtime.`,
      });
    }
    return;
  }

  if (action === "calculate_stats") {
    try {
      const pyInstance = await initSandbox();
      const rawVals = Array.isArray(values) ? values : [];
      pyInstance.globals.set("_vivexa_stat_vals_json", JSON.stringify(rawVals));
      const resJson = await pyInstance.runPythonAsync(`
import json
import numpy as np
import scipy.stats as sp_stats

_vals = [float(x) for x in json.loads(_vivexa_stat_vals_json) if x is not None]
_arr = np.array(_vals)
_n = len(_arr)
if _n == 0:
    _res = {}
else:
    _mean = float(np.mean(_arr))
    _std = float(np.std(_arr, ddof=1)) if _n > 1 else 0.0
    _var = float(np.var(_arr, ddof=1)) if _n > 1 else 0.0
    _q25 = float(np.percentile(_arr, 25))
    _med = float(np.median(_arr))
    _q75 = float(np.percentile(_arr, 75))
    _iqr = _q75 - _q25
    _skew = float(sp_stats.skew(_arr)) if _n >= 3 and _std > 0 else 0.0
    _kurt = float(sp_stats.kurtosis(_arr)) if _n >= 4 and _std > 0 else 0.0
    _mad = float(sp_stats.median_abs_deviation(_arr)) if _n > 0 else 0.0
    _lower_fence = _q25 - 1.5 * _iqr
    _upper_fence = _q75 + 1.5 * _iqr
    _outliers = _arr[(_arr < _lower_fence) | (_arr > _upper_fence)]
    _std_err = _std / np.sqrt(_n) if _n > 0 else 0.0
    _ci_low = _mean - 1.95996 * _std_err
    _ci_high = _mean + 1.95996 * _std_err

    _res = {
        "count": _n,
        "min": float(np.min(_arr)),
        "max": float(np.max(_arr)),
        "mean": round(_mean, 4),
        "std": round(_std, 4),
        "median": round(_med, 4),
        "q25": round(_q25, 4),
        "q75": round(_q75, 4),
        "iqr": round(_iqr, 4),
        "skewness": round(_skew, 6),
        "kurtosis": round(_kurt, 6),
        "zeroCount": int(np.sum(_arr == 0)),
        "negativeCount": int(np.sum(_arr < 0)),
        "outlierCount": len(_outliers),
        "outlierPercentage": round((len(_outliers) / _n) * 100.0, 2),
        "variance": round(_var, 6),
        "standardError": round(_std_err, 6),
        "ciLower95": round(_ci_low, 4),
        "ciUpper95": round(_ci_high, 4),
        "mad": round(_mad, 4),
        "modifiedZOutlierCount": int(np.sum((0.6745 * np.abs(_arr - _med) / _mad) > 3.5)) if _mad > 0 else 0,
        "normalityPValue": float(sp_stats.jarque_bera(_arr).pvalue) if _n >= 5 else 1.0,
        "trimmedMean10": round(float(sp_stats.trim_mean(_arr, 0.10)), 4)
    }
json.dumps(_res)
      `);
      self.postMessage({ id, success: true, data: JSON.parse(resJson) });
    } catch (err) {
      self.postMessage({ id, success: false, error: err?.message || "Stats calculation failed" });
    }
    return;
  }

  if (action === "reset") {
    try {
      lastDatasetKey = null;
      lastSqlKey = null;
      if (pyodide) {
        await pyodide.runPythonAsync(`
for _name in list(globals().keys()):
    if not _name.startswith('_') and _name not in _VIVEXA_SYSTEM_NAMES:
        del globals()[_name]
df = pd.DataFrame()
raw_df = pd.DataFrame()
sql_df = pd.DataFrame()
params = {}
metadata = {}
schema = {}
summary = {}
column_info = {}
_captured_figures = []
        `);
      }
      self.postMessage({ id, success: true, message: "Python kernel state reset." });
    } catch (err) {
      self.postMessage({ id, success: false, error: err?.message || "Failed to reset kernel." });
    }
    return;
  }

  // 1. Enforce static security policy check
  const securityCheck = checkSecurityPolicy(String(code || ""));
  if (!securityCheck.allowed) {
    self.postMessage({
      id,
      success: false,
      error: securityCheck.reason,
      securityBlocked: true,
    });
    return;
  }

  try {
    const pyInstance = await initSandbox();

    // 2. Safely inject active dataset via globals.set (only re-hydrate when dataset changes or df is empty)
    if (Array.isArray(dataset) && dataset.length > 0) {
      const incomingKey = datasetKey || `${datasetName || "dataset"}:${dataset.length}`;
      const dfEmpty = pyInstance.runPython(
        "('df' not in globals()) or (not isinstance(globals().get('df'), pd.DataFrame)) or len(globals().get('df')) == 0"
      );
      if (incomingKey !== lastDatasetKey || dfEmpty) {
        pyInstance.globals.set("_vivexa_dataset_json", JSON.stringify(dataset));
        pyInstance.globals.set("_vivexa_dataset_name", String(datasetName || "dataset"));
        await pyInstance.runPythonAsync(`
_raw_rows = json.loads(_vivexa_dataset_json)
df = pd.DataFrame(_raw_rows)
for _col in df.columns:
    if df[_col].dtype == object:
        _cleaned = df[_col].astype(str).str.replace(r'[$,£€¥%\\s,]', '', regex=True)
        _converted = pd.to_numeric(_cleaned, errors='coerce')
        if _converted.notna().sum() >= max(1, int(len(df) * 0.85)) and df[_col].notna().sum() > 0:
            df[_col] = _converted
raw_df = df.copy()
_vivexa_rebuild_dataset_helpers(df, _vivexa_dataset_name)
        `);
        lastDatasetKey = incomingKey;
      }
    }

    // 3. Safely inject latest SQL result rows as sql_df for SQL -> Python workflow
    if (Array.isArray(sqlRows) && sqlRows.length > 0) {
      const incomingSqlKey = sqlKey || `sql:${sqlRows.length}`;
      if (incomingSqlKey !== lastSqlKey) {
        pyInstance.globals.set("_vivexa_sql_json", JSON.stringify(sqlRows));
        await pyInstance.runPythonAsync(`
sql_df = pd.DataFrame(json.loads(_vivexa_sql_json))
        `);
        lastSqlKey = incomingSqlKey;
      }
    }

    // 3b. Inject interactive notebook parameters as `params` dict + top-level variables
    if (params && typeof params === "object") {
      pyInstance.globals.set("_vivexa_params_json", JSON.stringify(params));
      await pyInstance.runPythonAsync(`
params = json.loads(_vivexa_params_json)
for _pk, _pv in params.items():
    if isinstance(_pk, str) and _pk.isidentifier() and not _pk.startswith('_') and _pk not in _VIVEXA_SYSTEM_NAMES and _pk not in ('df', 'raw_df', 'sql_df', 'params', 'metadata', 'schema', 'summary', 'column_info'):
        globals()[_pk] = _pv
      `);
    }

    // 4. Reset output capture buffers and execute cell via AST runner
    await pyInstance.runPythonAsync(`
_captured_figures = []
sys.stdout = io.StringIO()
sys.stderr = io.StringIO()
    `);

    const startTime = performance.now();
    pyInstance.globals.set("_vivexa_user_code", String(code || ""));
    const execPayloadJson = await pyInstance.runPythonAsync(`_vivexa_exec_cell(_vivexa_user_code)`);

    // 5. Capture any un-shown matplotlib figures
    await pyInstance.runPythonAsync(`
if len(plt.get_fignums()) > 0:
    plt.show()
    `);

    // 6. Harvest stdout, stderr, figures, table output, and variables
    const stdout = pyInstance.runPython("sys.stdout.getvalue()");
    const stderr = pyInstance.runPython("sys.stderr.getvalue()");
    const figuresJson = pyInstance.runPython("json.dumps(_captured_figures)");
    const variablesJson = pyInstance.runPython("_vivexa_collect_variables()");

    const execPayload = JSON.parse(execPayloadJson || "{}");
    const figures = JSON.parse(figuresJson || "[]");
    const variables = JSON.parse(variablesJson || "{}");
    const executionDuration = ((performance.now() - startTime) / 1000).toFixed(2);

    const tableObj = execPayload.table || null;

    self.postMessage({
      id,
      success: true,
      stdout: stdout || "",
      stderr: stderr || "",
      result: execPayload.result || "",
      tableData: tableObj ? tableObj.rows : undefined,
      columns: tableObj ? tableObj.columns : undefined,
      totalRows: tableObj ? tableObj.totalRows : undefined,
      figures,
      variables,
      executionTime: `${executionDuration}s`,
      engine: "Pyodide WASM",
    });
  } catch (err) {
    // Capture any partial stdout/stderr before reporting traceback
    let stdout = "";
    let stderr = "";
    try {
      if (pyodide) {
        stdout = pyodide.runPython("sys.stdout.getvalue()") || "";
        stderr = pyodide.runPython("sys.stderr.getvalue()") || "";
      }
    } catch {
      // ignore
    }
    self.postMessage({
      id,
      success: false,
      stdout,
      stderr,
      error: err?.message || "An unexpected error occurred during Python execution.",
      executionTime: "0.00s",
      engine: "Pyodide WASM",
    });
  }
};
