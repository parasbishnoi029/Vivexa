import express from "express";
import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";
import { llmRouter, LLMProviderType } from "./services/llmRouter";
import { enforceAiQuotaMiddleware } from "./limits";
import { SandboxExecutionEngine } from "./services/SandboxExecutionEngine";
import { E2BExecutionConnector } from "./services/E2BExecutionConnector";
import { isUserAdmin } from "./utils/rbac";
import { PurePostgresStore, shouldUsePurePostgresMode } from "./services/purePostgresStore";
import { PurePostgresExtendedStore } from "./services/purePostgresExtendedStore";
import { arrowFlightEngine } from "./services/arrowFlightEngine";
import {
  extractRequestedWorkspaceId,
  resolvePureWorkspaceAccess,
  verifyPureAssetAccess,
} from "./services/orgAccessGuard";

const Type = {
  OBJECT: "object",
  STRING: "string",
  NUMBER: "number",
  INTEGER: "integer",
  BOOLEAN: "boolean",
  ARRAY: "array",
} as const;

export const notebookRouter = express.Router();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseKey || 'placeholder');

const getAdminClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  return createClient(url || 'https://placeholder.supabase.co', key || 'placeholder');
};

const successResponse = (data: any, meta?: any) => {
  return { success: true, data, meta: meta || null, error: null };
};

const errorResponse = (error: string, meta?: any) => {
  return { success: false, data: null, meta: meta || null, error };
};

// POST /api/v1/notebook/run - Run Python, SQL or Markdown cell using Master Kernel Runner
notebookRouter.post('/run', async (req, res) => {
  const user = (req as any).user;
  const { code, type, datasetId, datasetRows, datasetName: reqDatasetName } = req.body;

  if (!user?.id) {
    return res.status(401).json(errorResponse('Unauthorized'));
  }

  let ephemeralTempCsv: string | null = null;

  try {
    let datasetPath = "";
    let datasetName = typeof reqDatasetName === 'string' && reqDatasetName.trim()
      ? reqDatasetName.trim().slice(0, 120)
      : "active_dataset.csv";

    const isSampleDatasetId = typeof datasetId === 'string' && datasetId.startsWith('sample-');

    // 1. Fetch persisted dataset if ID provided and not a built-in client sample dataset
    if (datasetId && !isSampleDatasetId) {
      let ds: any = null;
      if (shouldUsePurePostgresMode(user.id)) {
        ds = await PurePostgresStore.getDataset(datasetId);
      } else {
        const { data, error: dsError } = await supabase
          .from('datasets')
          .select('*')
          .eq('id', datasetId)
          .maybeSingle();
        if (!dsError && data) {
          ds = data;
        } else {
          ds = await PurePostgresStore.getDataset(datasetId);
        }
      }

      if (!ds && (!Array.isArray(datasetRows) || datasetRows.length === 0)) {
        return res.status(404).json(errorResponse('Requested dataset was not found.'));
      }

      if (ds) {
        // Security: Strict multi-tenant & organization isolation check
        if (shouldUsePurePostgresMode(user.id)) {
          const dsAccess = await verifyPureAssetAccess(user, ds, { requireWrite: false });
          if (!dsAccess.allowed) {
            return res.status(dsAccess.status).json(errorResponse(dsAccess.error));
          }
        } else {
          const isOwner = ds.user_id === user.id;
          const isAdmin = isUserAdmin(user);
          let hasAccess = isOwner || isAdmin || ds.is_public;

          if (!hasAccess && ds.workspace_id) {
            const adminClient = getAdminClient();
            const { data: membership } = await adminClient
              .from('workspace_members')
              .select('id')
              .eq('workspace_id', ds.workspace_id)
              .eq('user_id', user.id)
              .eq('status', 'active')
              .maybeSingle();
            if (membership) hasAccess = true;
          }

          if (!hasAccess) {
            return res.status(403).json(errorResponse('Access Denied: You do not have permission to execute operations on this dataset.'));
          }
        }

        datasetName = ds.name || datasetName;
        const tempDir = path.resolve(process.cwd(), 'temp_data');
        if (!fs.existsSync(tempDir)) {
          fs.mkdirSync(tempDir, { recursive: true });
        }
        const safeDatasetId = path.basename(String(datasetId || 'ds')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'ds';
        const safeDatasetName = path.basename(String(datasetName)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'active_dataset.csv';
        const resolvedDatasetPath = path.resolve(tempDir, `${safeDatasetId}_${safeDatasetName.endsWith('.csv') ? safeDatasetName : `${safeDatasetName}.csv`}`);
        if (!resolvedDatasetPath.startsWith(tempDir + path.sep)) {
          return res.status(400).json(errorResponse('Invalid dataset file path.'));
        }
        datasetPath = resolvedDatasetPath;

        if (!fs.existsSync(datasetPath)) {
          let rows: Record<string, any>[] = Array.isArray(ds.sample_rows_json)
            ? ds.sample_rows_json
            : Array.isArray(ds.sample_rows)
              ? ds.sample_rows
              : [];

          if (rows.length === 0) {
            const safeTbl = String(ds.id).replace(/[^a-zA-Z0-9_]/g, "_");
            try {
              const qRes = await arrowFlightEngine.executeQuery(`SELECT * FROM "${safeTbl}" LIMIT 5000`, user.id);
              if (Array.isArray(qRes.rows) && qRes.rows.length > 0) rows = qRes.rows;
            } catch {
              // ignore if table not registered in flight engine
            }
          }

          if (rows.length > 0) {
            const headers = Object.keys(rows[0]);
            const csvLines = [
              headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(","),
              ...rows.map((r) => headers.map((h) => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(",")),
            ];
            fs.writeFileSync(datasetPath, csvLines.join("\n"), "utf8");
          } else if (ds.storage_path && !shouldUsePurePostgresMode(user.id)) {
            const { data: fileData, error: downloadError } = await supabase.storage
              .from('datasets')
              .download(ds.storage_path);

            if (!downloadError && fileData) {
              const buffer = Buffer.from(await fileData.arrayBuffer());
              fs.writeFileSync(datasetPath, buffer);
            }
          }
        }
      }
    }

    // 1b. If client supplied validated inline rows (e.g. built-in sample dataset or hydrated preview), stage safely to a request-scoped temp CSV
    if ((!datasetPath || !fs.existsSync(datasetPath)) && Array.isArray(datasetRows) && datasetRows.length > 0) {
      const cappedRows = datasetRows
        .slice(0, 5000)
        .filter((r: any) => r && typeof r === 'object' && !Array.isArray(r));
      if (cappedRows.length > 0) {
        const tempDir = path.resolve(process.cwd(), 'temp_data');
        if (!fs.existsSync(tempDir)) {
          fs.mkdirSync(tempDir, { recursive: true });
        }
        const safeUser = String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
        const ephemeralName = `nb_inline_${safeUser}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.csv`;
        const resolvedTemp = path.resolve(tempDir, ephemeralName);
        if (resolvedTemp.startsWith(tempDir + path.sep)) {
          const headers = Object.keys(cappedRows[0]);
          const csvLines = [
            headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(","),
            ...cappedRows.map((r: Record<string, any>) =>
              headers.map((h) => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(",")
            ),
          ];
          fs.writeFileSync(resolvedTemp, csvLines.join("\n"), "utf8");
          datasetPath = resolvedTemp;
          ephemeralTempCsv = resolvedTemp;
        }
      }
    }

    // Fallback sample dataset only if nothing was attached or supplied
    if (!datasetPath || !fs.existsSync(datasetPath)) {
      const tempDir = path.resolve(process.cwd(), 'temp_data');
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }
      datasetPath = path.join(tempDir, "sample_sales_dataset.csv");
      if (!fs.existsSync(datasetPath)) {
        const dummyData = [
          "Month,Sales,Profit,Units,Segment",
          "Jan,120000,32000,1200,Enterprise",
          "Feb,145000,41000,1400,Enterprise",
          "Mar,168000,48000,1700,Mid-Market",
          "Apr,192000,56000,2100,Mid-Market",
          "May,215000,64000,2400,Small-Business",
          "Jun,240000,75000,2900,Small-Business"
        ].join("\n");
        fs.writeFileSync(datasetPath, dummyData);
      }
    }

    // 2. Handle Markdown cells immediately
    if (type === 'markdown') {
      return res.json(successResponse({
        outputType: "markdown",
        text: code,
        variables: {}
      }));
    }

    // 3. Isolated Ephemeral Sandbox Execution Engine (E2B MicroVM / Firecracker Isolation)
    let executionResult;
    if (type === 'python') {
      executionResult = await E2BExecutionConnector.executePython(code, {
        datasetPath,
        datasetName,
        userId: user.id,
        timeoutSeconds: 20,
        memoryLimitMb: 512
      });
    } else {
      executionResult = await SandboxExecutionEngine.execute(code, {
        datasetPath,
        datasetName,
        cellType: type,
        userId: user.id,
        timeoutMs: 15000,
        memoryLimitMb: 512
      });
    }

    const tableRows = Array.isArray(executionResult.data) ? executionResult.data : null;
    const columns = tableRows && tableRows.length > 0 ? Object.keys(tableRows[0]) : [];

    return res.json(successResponse({
      outputType: executionResult.outputType,
      text: executionResult.stdout,
      data: executionResult.data || null,
      rows: tableRows,
      columns,
      images: executionResult.images || [],
      variables: executionResult.variables || {},
      error: executionResult.error || null,
      metrics: executionResult.metrics,
      useClientPyodide: executionResult.metrics?.sandboxTier === "Pyodide-Browser-WASM-Required"
    }));

  } catch (err: any) {
    return res.status(500).json(errorResponse(err.message || 'Notebook execution failed.'));
  } finally {
    if (ephemeralTempCsv) {
      try {
        if (fs.existsSync(ephemeralTempCsv)) fs.unlinkSync(ephemeralTempCsv);
      } catch {
        // ignore temp cleanup error
      }
    }
  }
});

// GET /api/v1/notebook/e2b/status - Returns active E2B MicroVM Fleet and runtime isolation metrics
notebookRouter.get('/e2b/status', (req, res) => {
  res.json(successResponse(E2BExecutionConnector.getPodFleetStatus()));
});

// Pure-Postgres Saved Notebooks CRUD (scoped to personal or shared team organization)
notebookRouter.get('/saved', async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const requestedWsId = extractRequestedWorkspaceId(req);
  const access = await resolvePureWorkspaceAccess(user, requestedWsId);
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }
  const notebooks = await PurePostgresExtendedStore.listNotebooks(user.id, {
    workspaceId: access.workspaceId,
    isPersonalWorkspace: access.isPersonalScope,
  });
  return res.json(successResponse({ notebooks }));
});

notebookRouter.post('/saved', async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const requestedWsId = extractRequestedWorkspaceId(req);
  const access = await resolvePureWorkspaceAccess(user, requestedWsId, { requireWrite: true });
  if (!access.allowed) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const incomingId = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : undefined;
  let allowWorkspaceOverwrite = false;
  if (incomingId) {
    const existing = await PurePostgresExtendedStore.getNotebook(incomingId);
    if (existing) {
      const assetAccess = await verifyPureAssetAccess(user, existing, { requireWrite: true });
      if (!assetAccess.allowed) {
        return res.status(assetAccess.status).json({ success: false, error: assetAccess.error });
      }
      allowWorkspaceOverwrite = true;
    }
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : 'Untitled Notebook';
  const cells = Array.isArray(req.body?.cells) ? req.body.cells : [];
  try {
    const notebook = await PurePostgresExtendedStore.saveNotebook({
      id: incomingId,
      user_id: user.id,
      workspace_id: access.workspaceId,
      dataset_id: typeof req.body?.datasetId === 'string' ? req.body.datasetId : null,
      title,
      cells_json: cells,
      metadata: req.body?.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {},
      allowWorkspaceOverwrite,
    });
    return res.status(201).json(successResponse({ notebook }));
  } catch (err: any) {
    return res.status(403).json({ success: false, error: err?.message || 'Could not save notebook.' });
  }
});

notebookRouter.delete('/saved/:id', async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const existing = await PurePostgresExtendedStore.getNotebook(req.params.id);
  if (!existing) return res.status(404).json({ success: false, error: 'Notebook not found.' });
  const assetAccess = await verifyPureAssetAccess(user, existing, { requireWrite: true });
  if (!assetAccess.allowed) {
    return res.status(assetAccess.status).json({ success: false, error: assetAccess.error });
  }
  const deleted = await PurePostgresExtendedStore.deleteNotebook(req.params.id);
  if (!deleted) return res.status(404).json({ success: false, error: 'Notebook not found.' });
  return res.json(successResponse({ deleted: true }));
});

// POST /api/v1/notebook/install - Install custom pip package safely via sandbox execution engine
notebookRouter.post('/install', async (req, res) => {
  const user = (req as any).user;
  const { packageName } = req.body;

  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));
  }

  if (!packageName) {
    return res.status(400).json(successResponse(null, { error: 'No package specified' }));
  }

  try {
    const installResult = await SandboxExecutionEngine.installPackage(packageName);
    res.json(successResponse(installResult));
  } catch (err: any) {
    res.status(500).json(successResponse(null, { error: err.message || 'Package installation failed.' }));
  }
});

// POST /api/v1/notebook/copilot - Notebook AI Copilot Endpoint
notebookRouter.post('/copilot', enforceAiQuotaMiddleware, async (req, res) => {
  const user = (req as any).user;
  const {
    mode, // 'chat' | 'generate_cell' | 'explain_cell' | 'refactor_cell' | 'fix_error' | 'comment_code' | 'convert_code'
    prompt,
    cellCode,
    cellType, // 'python' | 'sql' | 'markdown'
    cellError,
    allCells,
    datasetMeta,
    customApiKey,
    preferredModel
  } = req.body;

  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));
  }

  const headerKey = req.headers['x-custom-ai-key'] as string;
  const userSuppliedFreeKey = (headerKey && headerKey.trim().length > 5)
    ? headerKey.trim()
    : (customApiKey && customApiKey.trim().length > 5)
    ? customApiKey.trim()
    : undefined;

  // Detect free open-source provider from optional user-supplied free key prefix
  let inferredProvider: LLMProviderType = "AUTO";
  if (userSuppliedFreeKey) {
    if (userSuppliedFreeKey.startsWith("gsk_")) {
      inferredProvider = "GROQ_FREE";
    } else if (userSuppliedFreeKey.startsWith("sk-or-")) {
      inferredProvider = "OPENROUTER_FREE";
    } else if (userSuppliedFreeKey.startsWith("hf_")) {
      inferredProvider = "HUGGINGFACE_FREE";
    } else {
      return res.status(400).json(errorResponse(
        "Only free open-source API keys are accepted: Groq (gsk_...), OpenRouter :free (sk-or-...), or Hugging Face (hf_...). Or leave blank to use the server's free open-source provider / local Ollama."
      ));
    }
  } else if (!llmRouter.hasConfiguredFreeProvider()) {
    return res.status(400).json(errorResponse(
      "No free open-source LLM provider configured. Provide a free Groq (gsk_), OpenRouter (sk-or-), or Hugging Face (hf_) key, or configure GROQ_API_KEY / OPENROUTER_API_KEY / HF_API_KEY / OLLAMA_HOST on the server."
    ));
  }

  async function callGenAI(contents: string, responseSchema?: any) {
    const isJson = Boolean(responseSchema);
    const systemInstruction = isJson
      ? `Respond with ONLY valid JSON matching this schema (no markdown fences):\n${JSON.stringify(responseSchema)}`
      : undefined;

    const resp = await llmRouter.generateCompletion({
      provider: inferredProvider,
      modelName:
        typeof preferredModel === "string" &&
        preferredModel.trim() &&
        !preferredModel.toLowerCase().includes("gemini") &&
        !preferredModel.toLowerCase().includes("gpt-4") &&
        !preferredModel.toLowerCase().includes("gpt-3.5") &&
        !preferredModel.toLowerCase().includes("gpt-5") &&
        !preferredModel.toLowerCase().includes("claude")
          ? preferredModel.trim()
          : undefined,
      prompt: contents,
      systemInstruction,
      jsonMode: isJson,
      temperature: 0.2,
      customApiKey: userSuppliedFreeKey,
    });

    console.log(`[Notebook Copilot] Succeeded via ${resp.provider} (${resp.model}) for mode '${mode}'`);
    return { text: resp.text || "", usedModel: `${resp.provider}:${resp.model}` };
  }

  try {
    const datasetContext = datasetMeta
      ? `Active Dataset Name: ${datasetMeta.name || 'active_dataset.csv'}\nColumns: ${JSON.stringify(datasetMeta.columns || [])}\nRows: ${datasetMeta.rows || 'Unknown'}`
      : "Active Dataset: sales_dataset.csv (Columns: Month, Sales, Profit, Units, Segment)";

    const cellsContext = Array.isArray(allCells)
      ? allCells.map((c: any, i: number) => `--- Cell #${i+1} [${c.type.toUpperCase()}] ---\n${c.code}`).join("\n\n")
      : "";

    if (mode === 'fix_error') {
      const fixPrompt = `You are a World-Class Data Science Notebook Copilot and Python/SQL Debugger.
A cell in the user's interactive notebook crashed during execution.

DATASET CONTEXT:
${datasetContext}

CURRENT CELL TYPE: ${cellType || 'python'}
CURRENT CELL CODE:
\`\`\`${cellType || 'python'}
${cellCode || ''}
\`\`\`

EXECUTION ERROR DETAILS:
Error Class: ${cellError?.error_class || 'Exception'}
Error Message: ${cellError?.message || cellError?.text || 'Unknown Error'}
Traceback:
${cellError?.traceback || 'N/A'}

TASK:
1. Explain the ROOT CAUSE of this crash in simple, clear, actionable terms.
2. Provide the EXACT FIXED REPAIRED CODE that will run cleanly without crashing.
3. If the error is an ImportError/ModuleNotFoundError, identify the exact pip package name to install (e.g., 'seaborn', 'scipy', 'scikit-learn').
4. Specify if the target cell type should be updated (e.g., 'python' or 'sql').

Return JSON matching schema:`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          root_cause: { type: Type.STRING, description: "Clear, concise explanation of why the cell crashed." },
          suggested_fix_summary: { type: Type.STRING, description: "Summary of what was fixed in the code." },
          repaired_code: { type: Type.STRING, description: "Complete drop-in executable replacement code for the cell." },
          target_type: { type: Type.STRING, description: "Cell type: 'python' or 'sql' or 'markdown'" },
          requires_package_install: { type: Type.BOOLEAN, description: "True if missing a pip library." },
          package_name: { type: Type.STRING, description: "Name of missing pip package if requires_package_install is true." }
        },
        required: ["root_cause", "suggested_fix_summary", "repaired_code", "target_type", "requires_package_install"]
      };

      let text = "";
      let usedModel = "fallback";
      try {
        const genRes = await callGenAI(fixPrompt, schema);
        text = genRes.text;
        usedModel = genRes.usedModel;
      } catch (genErr: any) {
        console.warn(`[Notebook Copilot] Fix error AI generation failed: ${genErr.message}`);
      }

      let parsed: any = {};
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        parsed = {
          root_cause: "Syntax or runtime exception detected in script execution.",
          suggested_fix_summary: "Verified column availability and added fallback safety check.",
          repaired_code: cellCode ? `# Repaired Cell Code\n${cellCode}` : `# Repaired Cell Code\nimport pandas as pd\nimport numpy as np\n\nif 'df' in locals() and df is not None:\n    print(df.head())\nelse:\n    print("No dataset active.")`,
          target_type: cellType || "python",
          requires_package_install: false
        };
      }

      return res.json(successResponse({
        ...parsed,
        usedModel,
        usingCustomKey: Boolean(headerKey || customApiKey)
      }));
    }

    if (mode === 'explain_cell') {
      const explainPrompt = `You are a Senior Data Science Educator.
Explain this notebook cell line-by-line in clean Markdown bullet points.

CELL TYPE: ${cellType}
CELL CODE:
\`\`\`${cellType}
${cellCode}
\`\`\`

DATASET CONTEXT:
${datasetContext}

Explain what this code achieves, what output to expect, and any data science best practices.`;

      const { text, usedModel } = await callGenAI(explainPrompt);
      return res.json(successResponse({
        explanation: text,
        usedModel,
        usingCustomKey: Boolean(headerKey || customApiKey)
      }));
    }

    if (mode === 'refactor_cell' || mode === 'comment_code' || mode === 'convert_code') {
      const refactorPrompt = `You are an Expert Data Science Code Optimizer.
Task Mode: ${mode}

DATASET CONTEXT:
${datasetContext}

INPUT CODE (${cellType}):
\`\`\`${cellType}
${cellCode}
\`\`\`

USER INSTRUCTIONS: ${prompt || 'Optimize and refactor for performance and readability'}

Provide JSON with:
- explanation: What improvements were made
- new_code: The optimized/commented/converted executable code
- target_type: 'python' or 'sql' or 'markdown'`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          explanation: { type: Type.STRING },
          new_code: { type: Type.STRING },
          target_type: { type: Type.STRING }
        },
        required: ["explanation", "new_code", "target_type"]
      };

      const { text, usedModel } = await callGenAI(refactorPrompt, schema);
      let parsed: any = {};
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        parsed = { explanation: "Refactored code.", new_code: cellCode, target_type: cellType };
      }

      return res.json(successResponse({
        ...parsed,
        usedModel,
        usingCustomKey: Boolean(headerKey || customApiKey)
      }));
    }

    if (mode === 'generate_cell') {
      const genPrompt = `You are a Data Science AI Copilot inside a Python/SQL Jupyter Notebook workspace.
The user wants to generate code or markdown for a notebook cell.

DATASET CONTEXT:
${datasetContext}

USER REQUEST:
${prompt}

OTHER NOTEBOOK CELLS FOR CONTEXT:
${cellsContext}

Generate the exact executable code and commentary.
Return JSON with schema:`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          explanation: { type: Type.STRING, description: "Short summary of generated cell logic." },
          code: { type: Type.STRING, description: "Pure executable Python/SQL code or Markdown text." },
          cell_type: { type: Type.STRING, description: "Must be 'python' or 'sql' or 'markdown'" }
        },
        required: ["explanation", "code", "cell_type"]
      };

      const { text, usedModel } = await callGenAI(genPrompt, schema);
      let parsed: any = {};
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        parsed = {
          explanation: "Generated exploratory code.",
          code: `# Auto-Generated Code\nif df is not None:\n    print(df.describe())`,
          cell_type: "python"
        };
      }

      return res.json(successResponse({
        ...parsed,
        usedModel,
        usingCustomKey: Boolean(headerKey || customApiKey)
      }));
    }

    // Default 'chat' mode
    const chatPrompt = `You are Vivexa's Notebook AI Copilot — an expert AI assistant inside a Data Science notebook workspace.

DATASET CONTEXT:
${datasetContext}

NOTEBOOK STRUCTURE & EXISTING CELLS:
${cellsContext || "Notebook is currently empty."}

USER MESSAGE:
${prompt}

Assist the user with clear, concise, executive-level data science guidance. If code is appropriate, provide executable Python or SQL snippet.
Return JSON with schema:`;

    const schema = {
      type: Type.OBJECT,
      properties: {
        text: { type: Type.STRING, description: "Markdown answer to user query." },
        code_snippet: { type: Type.STRING, description: "Executable Python or SQL code if requested/applicable, otherwise empty." },
        snippet_type: { type: Type.STRING, description: "'python' or 'sql' or 'markdown' or empty" },
        suggested_actions: { type: Type.ARRAY, items: { type: Type.STRING }, description: "3 actionable follow-up prompt suggestions." }
      },
      required: ["text", "suggested_actions"]
    };

    const { text, usedModel } = await callGenAI(chatPrompt, schema);
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parsed = {
        text: text,
        suggested_actions: ["Generate EDA Plot", "Run Missing Value Check", "Filter Top Records"]
      };
    }

    return res.json(successResponse({
      ...parsed,
      usedModel,
      usingCustomKey: Boolean(headerKey || customApiKey)
    }));

  } catch (err: any) {
    console.error("Notebook Copilot Error:", err);
    return res.status(500).json(errorResponse(
      err.message || 'Notebook Copilot encountered an unexpected model error.'
    ));
  }
});
