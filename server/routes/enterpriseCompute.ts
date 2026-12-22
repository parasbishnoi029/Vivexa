import express from 'express';
import multer from 'multer';
import csvParser from 'csv-parser';
import fs from 'fs';
import crypto from 'crypto';
import sqlParserPkg from 'node-sql-parser';
import { logger } from '../utils/logger';
import { backgroundWorkerQueue } from '../services/backgroundWorker';
import { arrowFlightEngine } from '../services/arrowFlightEngine';
import { SandboxExecutionEngine } from '../services/SandboxExecutionEngine';
import { PythonCalculationEngine } from '../services/PythonCalculationEngine';
import { buildWarehousePushdownPlan, type WarehouseDialect } from '../services/warehousePushdown';

const SqlParser = sqlParserPkg.Parser;
const sqlParser = new SqlParser();
const upload = multer({
  dest: '/tmp/vivexa_uploads/',
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB max upload size
    files: 1,
  },
});

function resolveAuthenticatedTenantId(req: express.Request): string {
  const user = (req as any).user;
  return String(
    user?.organization_id ||
    user?.user_metadata?.organization_id ||
    user?.id ||
    'default_tenant'
  );
}

export const enterpriseComputeRouter = express.Router();

// 1. Dataset Streaming Upload into Apache Arrow Columnar Engine
enterpriseComputeRouter.post('/dataset/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No file uploaded.' });
  }

  const filePath = req.file.path;
  const tableName = 't_' + crypto.randomBytes(6).toString('hex');
  const authenticatedTenantId = resolveAuthenticatedTenantId(req);

  let rowCount = 0;
  const columns: string[] = [];
  const bufferedRows: Record<string, any>[] = [];

  const cleanupTempFile = () => {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (err) {
      logger.warn({ err: (err as Error)?.message || String(err), filePath }, 'enterprise_compute_temp_cleanup_failed');
    }
  };

  const readStream = fs.createReadStream(filePath);
  const stream = readStream.pipe(csvParser());

  readStream.on('error', () => {
    cleanupTempFile();
    if (!res.headersSent) {
      res.status(400).json({ success: false, error: 'Failed to read uploaded CSV stream.' });
    }
  });

  stream.on('error', () => {
    cleanupTempFile();
    if (!res.headersSent) {
      res.status(400).json({ success: false, error: 'Malformed CSV file upload.' });
    }
  });

  stream.on('headers', (headers: string[]) => {
    columns.push(...headers.map(h => h.replace(/[^a-zA-Z0-9_]/g, '')));
  });

  stream.on('data', (data: any) => {
    rowCount++;
    if (bufferedRows.length < 50000) {
      bufferedRows.push({ ...data, tenant_id: authenticatedTenantId });
    }
  });

  stream.on('end', () => {
    cleanupTempFile();

    // Ingest into tenant-isolated Arrow/SQL Engine
    arrowFlightEngine.registerTable(tableName, bufferedRows, { tenantId: authenticatedTenantId });

    if (!res.headersSent) {
      return res.json({
        success: true,
        data: {
          table_name: tableName,
          columns: columns,
          processed_rows: rowCount,
          engine: 'In-Memory-Arrow-IPC-Engine',
          message: 'File successfully streamed and ingested into In-Memory Arrow IPC + SQL worker engine.'
        }
      });
    }
  });
});

// 2. AST Sandboxed SQL Query Execution (Powered by Arrow Flight SQL Engine)
enterpriseComputeRouter.post('/sql/query', async (req, res) => {
  const { sql } = req.body;

  if (!sql) return res.status(400).json({ success: false, error: "Missing SQL query." });

  try {
    const tenantId = resolveAuthenticatedTenantId(req);
    const result = await arrowFlightEngine.executeQuery(sql, tenantId);

    return res.json({
      success: true,
      ast_validated: result.astValidated,
      rls_applied: result.rlsApplied,
      execution_ms: result.executionMs,
      engine: result.engine,
      columns: result.columns,
      data: result.rows,
      rowCount: result.rowCount,
      ipcBufferBase64: result.ipcBufferBase64
    });
  } catch (err: any) {
    return res.status(403).json({
      success: false,
      error: "Security Violation: SQL rejected by AST Sandbox or Arrow Flight Engine.",
      details: err.message
    });
  }
});

// 2b. HTTP Arrow IPC SQL Endpoints (backward-compatible /flight/* paths; tenant derived strictly from authenticated user)
enterpriseComputeRouter.post('/flight/query', async (req, res) => {
  const { sql } = req.body;
  if (!sql) return res.status(400).json({ success: false, error: "Missing SQL query for Arrow IPC execution." });

  try {
    const tenantId = resolveAuthenticatedTenantId(req);
    const result = await arrowFlightEngine.executeQuery(sql, tenantId);
    return res.json({
      success: true,
      protocol: "arrow.ipc.http.v1",
      data: result
    });
  } catch (err: any) {
    const isForbidden =
      err?.message?.startsWith("Access Denied:") || err?.message?.startsWith("Security Policy:");
    return res.status(isForbidden ? 403 : 400).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.get('/flight/info/:table', (req, res) => {
  try {
    const tenantId = resolveAuthenticatedTenantId(req);
    const info = arrowFlightEngine.getFlightInfo(req.params.table, tenantId);
    return res.json({ success: true, flightInfo: info });
  } catch (err: any) {
    const status = err?.message?.startsWith("Access Denied:") ? 403 : 404;
    return res.status(status).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.get('/flight/catalog', (req, res) => {
  const tenantId = resolveAuthenticatedTenantId(req);
  const catalog = arrowFlightEngine.getCatalog(tenantId);
  return res.json({ success: true, catalog });
});

// 2c. Server-Side Isolated MicroVM Fallback (E2B Cloud Sandbox only; untrusted host Python disabled by default)
enterpriseComputeRouter.post('/python/execute', async (req, res) => {
  const { code } = req.body;
  if (!code) {
    return res.status(400).json({ success: false, error: "Missing python code." });
  }

  try {
    const { E2BExecutionConnector } = await import('../services/E2BExecutionConnector');
    const user = (req as any).user;
    const execResult = await E2BExecutionConnector.executePython(code, {
      userId: user?.id,
      timeoutSeconds: 15,
      memoryLimitMb: 512,
    });

    const requiresClientPyodide =
      execResult.metrics?.sandboxTier === "Pyodide-Browser-WASM-Required";

    return res.status(requiresClientPyodide ? 403 : 200).json({
      success: execResult.success,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      data: execResult.data,
      images: execResult.images,
      variables: execResult.variables,
      error: execResult.error?.message || (execResult.success ? undefined : execResult.stderr),
      metrics: execResult.metrics,
      engine: execResult.metrics?.sandboxTier || "Pyodide-Browser-WASM-Required",
      useClientPyodide: requiresClientPyodide,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err.message || "Isolated Python execution failed",
      engine: "Pyodide-Browser-WASM-Required",
      useClientPyodide: true,
    });
  }
});

// 2d. High-Precision Python Numerical & Statistical Calculations
enterpriseComputeRouter.post('/python/calculate-stats', async (req, res) => {
  try {
    const { values } = req.body;
    if (!values || !Array.isArray(values) || values.length === 0) {
      return res.status(400).json({ success: false, error: "Missing or invalid values array." });
    }
    const result = await PythonCalculationEngine.calculateNumericStats(values);
    return res.json({
      success: true,
      data: result,
      engine: "Python-3-Scientific-Subprocessor"
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.post('/python/calculate-correlations', async (req, res) => {
  try {
    const { columns } = req.body;
    if (!columns || typeof columns !== 'object') {
      return res.status(400).json({ success: false, error: "Missing columns map." });
    }
    const result = await PythonCalculationEngine.calculateCorrelations(columns);
    return res.json({
      success: true,
      data: result,
      engine: "Python-3-Scientific-Subprocessor"
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.post('/python/calculate-anova', async (req, res) => {
  try {
    const { categories, values } = req.body;
    if (!categories || !values) {
      return res.status(400).json({ success: false, error: "Categories and values required." });
    }
    const result = await PythonCalculationEngine.calculateANOVA(categories, values);
    return res.json({
      success: true,
      data: result,
      engine: "Python-3-Scientific-Subprocessor"
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.post('/python/calculate-forecast', async (req, res) => {
  try {
    const { dates, values, horizon = 30, freq = "Daily", confidenceInterval = 95, modelPreference = "Auto Model Selector" } = req.body;
    if (!dates || !values) {
      return res.status(400).json({ success: false, error: "Dates and values required." });
    }
    const result = await PythonCalculationEngine.calculateForecast(
      dates,
      values,
      Number(horizon),
      freq,
      Number(confidenceInterval),
      modelPreference
    );
    return res.json({
      success: true,
      data: result,
      engine: "Python-3-Scientific-Subprocessor"
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Isolated Background Worker Queue Execution (Prevents Main Thread Blocking)
enterpriseComputeRouter.post('/cluster/execute', (req, res) => {
  const rawIterations = Number(req.body?.iterations ?? 1000000);
  const safeIterations = Number.isFinite(rawIterations)
    ? Math.max(1, Math.min(5_000_000, Math.floor(rawIterations)))
    : 1_000_000;
  const script = typeof req.body?.script === 'string' ? req.body.script.slice(0, 10_000) : undefined;

  const job = backgroundWorkerQueue.enqueue('BATCH_CLUSTER_COMPUTE', {
    iterations: safeIterations,
    script,
  });

  return res.json({
    success: true,
    message: 'High-compute cluster task dispatched to isolated background worker thread pool.',
    job_id: job.id,
    status: job.status,
    createdAt: job.createdAt
  });
});

// 4. Check Background Worker Job Status
enterpriseComputeRouter.get('/cluster/jobs/:id', (req, res) => {
  const job = backgroundWorkerQueue.getJob(req.params.id);
  if (!job) {
    return res.status(404).json({ success: false, error: 'Background job not found' });
  }
  return res.json({ success: true, job });
});

// 5. List All Cluster Background Jobs
enterpriseComputeRouter.get('/cluster/jobs', (req, res) => {
  return res.json({ success: true, jobs: backgroundWorkerQueue.getAllJobs() });
});

// 6. Workspace Rate Limiting & Token Budget Telemetry
enterpriseComputeRouter.get('/workspace/token-budget', (req, res) => {
  const workspaceId = (req.query.workspaceId as string) || (req.headers['x-workspace-id'] as string) || "default-workspace";
  const { getWorkspaceTokenConfig } = require('../limits');
  const config = getWorkspaceTokenConfig(workspaceId, "pro");

  return res.json({
    success: true,
    data: {
      workspaceId: config.workspaceId,
      usedTokensToday: config.usedTokensToday,
      dailyTokenCap: config.dailyTokenCap,
      remainingTokens: Math.max(0, config.dailyTokenCap - config.usedTokensToday),
      queryTimeoutMs: config.queryTimeoutMs,
      utilizationPct: Number(((config.usedTokensToday / config.dailyTokenCap) * 100).toFixed(2)),
      resetAt: new Date(config.lastReset + 24 * 60 * 60 * 1000).toISOString()
    }
  });
});

// 7. Submit MicroVM / Heavy AI Asynchronous Execution
enterpriseComputeRouter.post('/microvm/execute-async', (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 50_000) : '';
  const datasetName = typeof req.body?.datasetName === 'string' ? req.body.datasetName.slice(0, 200) : '';
  const rawTimeout = Number(req.body?.timeoutMs ?? 15000);
  const safeTimeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(1_000, Math.min(30_000, Math.floor(rawTimeout)))
    : 15_000;

  const job = backgroundWorkerQueue.enqueue(
    'HEAVY_AI_CODE_EXECUTION',
    { code, datasetName },
    safeTimeoutMs
  );

  return res.json({
    success: true,
    message: 'Heavy AI code execution offloaded to background worker queue.',
    job_id: job.id,
    status: job.status,
    createdAt: job.createdAt
  });
});

// 8. Multi-Dialect Read-Only Warehouse SQL Pushdown Planner
const ALLOWED_PUSHDOWN_DIALECTS = new Set<WarehouseDialect>([
  'postgres',
  'snowflake',
  'bigquery',
  'redshift',
  'databricks',
  'mysql',
]);
const ALLOWED_PUSHDOWN_AGGS = new Set<'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX'>([
  'SUM',
  'AVG',
  'COUNT',
  'MIN',
  'MAX',
]);

enterpriseComputeRouter.post('/pushdown-plan', (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid request body.' });
    }

    const rawDialect = String(body.dialect ?? '').trim().toLowerCase() as WarehouseDialect;
    if (!ALLOWED_PUSHDOWN_DIALECTS.has(rawDialect)) {
      return res.status(400).json({
        success: false,
        error: `Unsupported warehouse dialect. Allowed: ${Array.from(ALLOWED_PUSHDOWN_DIALECTS).join(', ')}.`,
      });
    }

    const rawAgg = body.agg === undefined || body.agg === null ? 'SUM' : String(body.agg).trim().toUpperCase();
    if (!ALLOWED_PUSHDOWN_AGGS.has(rawAgg as 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX')) {
      return res.status(400).json({
        success: false,
        error: `Unsupported aggregation. Allowed: ${Array.from(ALLOWED_PUSHDOWN_AGGS).join(', ')}.`,
      });
    }

    const tableName = typeof body.tableName === 'string' ? body.tableName.trim() : '';
    const dimensionCol = typeof body.dimensionCol === 'string' ? body.dimensionCol.trim() : '';
    const measureCol = typeof body.measureCol === 'string' ? body.measureCol.trim() : '';
    const dateCol = typeof body.dateCol === 'string' && body.dateCol.trim() ? body.dateCol.trim() : null;

    if (!tableName || !dimensionCol || !measureCol) {
      return res.status(400).json({
        success: false,
        error: 'tableName, dimensionCol, and measureCol are required strings.',
      });
    }

    const rawLimit = body.limit === undefined ? 50 : Number(body.limit);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Math.floor(rawLimit))) : 50;

    const rawRowCount = body.estimatedRowCount === undefined ? 0 : Number(body.estimatedRowCount);
    const estimatedRowCount = Number.isFinite(rawRowCount)
      ? Math.max(0, Math.min(10_000_000_000, Math.floor(rawRowCount)))
      : 0;

    const plan = buildWarehousePushdownPlan(
      {
        dialect: rawDialect,
        tableName,
        dimensionCol,
        measureCol,
        agg: rawAgg as 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX',
        dateCol,
        limit,
      },
      estimatedRowCount
    );

    return res.json({
      success: true,
      data: plan,
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || 'Failed to generate warehouse pushdown plan.',
    });
  }
});

