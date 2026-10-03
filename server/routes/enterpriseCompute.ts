import express from 'express';
import multer from 'multer';
import csvParser from 'csv-parser';
import fs from 'fs';
import sqlParserPkg from 'node-sql-parser';
import { backgroundWorkerQueue } from '../services/backgroundWorker';
import { arrowFlightEngine } from '../services/arrowFlightEngine';
import { SandboxExecutionEngine } from '../services/SandboxExecutionEngine';
import { PythonCalculationEngine } from '../services/PythonCalculationEngine';

const SqlParser = sqlParserPkg.Parser;
const sqlParser = new SqlParser();
const upload = multer({ dest: '/tmp/vivexa_uploads/' });

export const enterpriseComputeRouter = express.Router();

// 1. Dataset Streaming Upload into Apache Arrow Columnar Engine
enterpriseComputeRouter.post('/dataset/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No file uploaded.' });
  }

  const filePath = req.file.path;
  const tableName = 't_' + Math.random().toString(36).substring(2, 9);

  let rowCount = 0;
  const columns: string[] = [];
  const bufferedRows: Record<string, any>[] = [];

  const stream = fs.createReadStream(filePath).pipe(csvParser());

  stream.on('headers', (headers: string[]) => {
    columns.push(...headers.map(h => h.replace(/[^a-zA-Z0-9_]/g, '')));
  });

  stream.on('data', (data: any) => {
    rowCount++;
    if (bufferedRows.length < 50000) {
      bufferedRows.push({ ...data, tenant_id: 'demo_tenant' });
    }
  });

  stream.on('end', () => {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}

    // Ingest into in-memory Arrow Engine
    arrowFlightEngine.registerTable(tableName, bufferedRows);

    return res.json({
      success: true,
      data: {
        table_name: tableName,
        columns: columns,
        processed_rows: rowCount,
        engine: 'Apache-Arrow-Vectorized-Engine',
        message: 'File successfully streamed and ingested into Arrow Columnar Engine.'
      }
    });
  });
});

// 2. AST Sandboxed SQL Query Execution (Powered by Arrow Flight SQL Engine)
enterpriseComputeRouter.post('/sql/query', async (req, res) => {
  const { sql } = req.body;

  if (!sql) return res.status(400).json({ success: false, error: "Missing SQL query." });

  try {
    const tenantId = (req as any).user?.organization_id || "demo_tenant";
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

// 2b. Arrow Flight SQL Protocol Wire Endpoints
enterpriseComputeRouter.post('/flight/query', async (req, res) => {
  const { sql, tenantId = "demo_tenant" } = req.body;
  if (!sql) return res.status(400).json({ success: false, error: "Missing SQL query for Flight SQL descriptor." });

  try {
    const result = await arrowFlightEngine.executeQuery(sql, tenantId);
    return res.json({
      success: true,
      protocol: "arrow.flight.protocol.v1",
      data: result
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.get('/flight/info/:table', (req, res) => {
  try {
    const info = arrowFlightEngine.getFlightInfo(req.params.table);
    return res.json({ success: true, flightInfo: info });
  } catch (err: any) {
    return res.status(404).json({ success: false, error: err.message });
  }
});

enterpriseComputeRouter.get('/flight/catalog', (req, res) => {
  const catalog = arrowFlightEngine.getCatalog();
  return res.json({ success: true, catalog });
});

// 2c. Server-Side Sandboxed Container Worker Fallback (for locked enterprise environments)
enterpriseComputeRouter.post('/python/execute', async (req, res) => {
  const { code, dataset } = req.body;
  if (!code) {
    return res.status(400).json({ success: false, error: "Missing python code." });
  }

  try {
    const execResult = await SandboxExecutionEngine.execute(code, {
      cellType: "python",
      timeoutMs: 15000,
      memoryLimitMb: 512
    });

    return res.json({
      success: execResult.success,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      data: execResult.data,
      images: execResult.images,
      variables: execResult.variables,
      metrics: execResult.metrics,
      engine: "Server-Sandboxed-Container-Worker",
      fallbackActive: true
    });
  } catch (err: any) {
    return res.json({
      success: false,
      error: err.message || "Server container python execution failed",
      engine: "Server-Sandboxed-Container-Worker",
      fallbackActive: true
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
  const { iterations = 50000000, script } = req.body;

  const job = backgroundWorkerQueue.enqueue('BATCH_CLUSTER_COMPUTE', {
    iterations,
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
  const { code, datasetName, timeoutMs = 60000 } = req.body;

  const job = backgroundWorkerQueue.enqueue(
    'HEAVY_AI_CODE_EXECUTION',
    { code, datasetName },
    timeoutMs
  );

  return res.json({
    success: true,
    message: 'Heavy AI code execution offloaded to background worker queue.',
    job_id: job.id,
    status: job.status,
    createdAt: job.createdAt
  });
});
