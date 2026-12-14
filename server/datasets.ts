import express from "express";
import multer from "multer";
import { createClient } from "@supabase/supabase-js";
import Papa from "papaparse";
import ExcelJS from "exceljs";
import { checkDatasetUploadLimit } from "./limits";
import { hydrateParquetObjectToLocalLake, loadLocalStagedSnapshotRows } from "./services/parquetObjectStore";
import { arrowFlightEngine } from "./services/arrowFlightEngine";
import { PurePostgresStore, shouldUsePurePostgresMode } from "./services/purePostgresStore";
import {
  extractRequestedWorkspaceId,
  resolvePureWorkspaceAccess,
  verifyPureAssetAccess,
} from "./services/orgAccessGuard";

const upload = multer({ limits: { fileSize: 100 * 1024 * 1024 } });
export const datasetsRouter = express.Router({ mergeParams: true });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder");

const successResponse = (data: any, meta?: any) => {
  return { success: true, data, meta: meta || null, error: null };
};

async function parseUploadedBuffer(
  buffer: Buffer,
  filename: string
): Promise<{ rows: Record<string, any>[]; columns: string[] }> {
  const fileExt = filename.split(".").pop()?.toLowerCase() || "csv";
  if (["csv", "tsv", "txt"].includes(fileExt)) {
    const textContent = buffer.toString("utf-8");
    const parsed = Papa.parse<Record<string, any>>(textContent, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: "greedy",
    });
    const rows = Array.isArray(parsed.data) ? parsed.data : [];
    const columns =
      parsed.meta?.fields && parsed.meta.fields.length > 0
        ? parsed.meta.fields
        : rows[0]
        ? Object.keys(rows[0])
        : [];
    return { rows, columns };
  }

  if (["xlsx", "xls", "ods"].includes(fileExt)) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const firstSheet = workbook.worksheets[0];
    if (!firstSheet) return { rows: [], columns: [] };
    let columns: string[] = [];
    const rows: Record<string, any>[] = [];
    let isFirst = true;
    firstSheet.eachRow({ includeEmpty: false }, (row) => {
      const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
      if (isFirst) {
        columns = vals.map((v, idx) => (v !== null && v !== undefined && String(v).trim() ? String(v).trim() : `col_${idx + 1}`));
        isFirst = false;
        return;
      }
      const obj: Record<string, any> = {};
      columns.forEach((c, idx) => {
        const rawVal = vals[idx];
        obj[c] = rawVal && typeof rawVal === "object" && "result" in (rawVal as any) ? (rawVal as any).result : rawVal ?? null;
      });
      rows.push(obj);
    });
    return { rows, columns };
  }

  if (["json", "jsonl"].includes(fileExt)) {
    const jsonText = buffer.toString("utf-8").trim();
    const parsedJson = jsonText.startsWith("[") || jsonText.startsWith("{")
      ? JSON.parse(jsonText)
      : jsonText
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line));
    const rows = Array.isArray(parsedJson) ? parsedJson : parsedJson.data || parsedJson.records || [];
    const columns = rows[0] ? Object.keys(rows[0]) : [];
    return { rows, columns };
  }

  return { rows: [], columns: [] };
}

async function loadDatasetRows(
  userClient: any,
  dataset: any
): Promise<{ rows: Record<string, any>[]; columns: string[] }> {
  const storagePath = String(dataset?.parquet_uri || dataset?.storage_path || "");
  if (storagePath.startsWith("file://") || storagePath.startsWith("s3://")) {
    const hydrated = await hydrateParquetObjectToLocalLake(storagePath).catch(() => null);
    const localRows = loadLocalStagedSnapshotRows(
      hydrated?.localPath || (storagePath.startsWith("file://") ? storagePath.slice("file://".length) : "")
    );
    if (localRows && localRows.length > 0) {
      return { rows: localRows, columns: Object.keys(localRows[0] || {}) };
    }
  }
  if (Array.isArray(dataset?.sample_rows_json) && dataset.sample_rows_json.length > 0) {
    const cols =
      Array.isArray(dataset.columns_json) && dataset.columns_json.length > 0
        ? dataset.columns_json
        : Object.keys(dataset.sample_rows_json[0] || {});
    return { rows: dataset.sample_rows_json, columns: cols };
  }
  if (!storagePath || shouldUsePurePostgresMode(dataset?.user_id)) {
    return { rows: [], columns: [] };
  }
  const { data: blob, error } = await userClient.storage.from("datasets").download(storagePath);
  if (error || !blob) {
    return { rows: [], columns: [] };
  }
  const arrayBuf = await blob.arrayBuffer();
  return parseUploadedBuffer(Buffer.from(arrayBuf), String(dataset.name || "dataset.csv"));
}

function serializeRowsToCsv(rows: Record<string, any>[], columns: string[]): Buffer {
  const colsList = columns.length > 0 ? columns : Object.keys(rows[0] || {});
  const header = colsList.join(",");
  const csvLines = [header];
  for (const row of rows) {
    const line = colsList
      .map((col: string) => {
        let val = row[col];
        if (val === null || val === undefined) return "";
        val = String(val);
        if (val.includes(",") || val.includes('"') || val.includes("\n")) {
          val = `"${val.replace(/"/g, '""')}"`;
        }
        return val;
      })
      .join(",");
    csvLines.push(line);
  }
  return Buffer.from(csvLines.join("\n"), "utf-8");
}

function computeCompletenessQuality(rows: Record<string, any>[], columns: string[]): number {
  if (rows.length === 0 || columns.length === 0) return 0;
  let total = rows.length * columns.length;
  let filled = 0;
  for (const row of rows) {
    for (const col of columns) {
      const v = row[col];
      if (v !== null && v !== undefined && String(v).trim() !== "") filled++;
    }
  }
  return Number(((filled / Math.max(1, total)) * 100).toFixed(2));
}

// GET /api/v1/datasets
datasetsRouter.get("/", async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized" }));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const requestedWsId = extractRequestedWorkspaceId(req);
    const access = await resolvePureWorkspaceAccess(user, requestedWsId);
    if (!access.allowed) {
      return res.status(access.status).json(successResponse(null, { error: access.error }));
    }
    const rows = await PurePostgresStore.listDatasets(user.id, {
      workspaceId: access.workspaceId,
      isPersonalWorkspace: access.isPersonalScope,
    });
    return res.json(successResponse(rows));
  }

  const { data, error } = await supabase
    .from("datasets")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return res.status(500).json(successResponse(null, { error: error.message }));
  }

  res.json(successResponse(data || []));
});

// GET /api/v1/datasets/:id
datasetsRouter.get("/:id", async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized" }));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const ds = await PurePostgresStore.getDataset(id);
    if (!ds) return res.status(404).json(successResponse(null, { error: "Dataset not found" }));
    const access = await verifyPureAssetAccess(user, ds, { requireWrite: false });
    if (!access.allowed) {
      return res.status(access.status).json(successResponse(null, { error: access.error }));
    }
    return res.json(successResponse(ds));
  }

  const { data, error } = await supabase
    .from("datasets")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    return res.status(404).json(successResponse(null, { error: "Dataset not found" }));
  }

  res.json(successResponse(data));
});

// PATCH /api/v1/datasets/:id — Rename or update dataset status (works in Pure-Postgres and Supabase)
datasetsRouter.patch("/:id", async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized" }));
  }

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : undefined;
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : undefined;

  if (name !== undefined && !name) {
    return res.status(400).json(successResponse(null, { error: "Dataset name cannot be empty" }));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const existing = await PurePostgresStore.getDataset(id);
    if (!existing) {
      return res.status(404).json(successResponse(null, { error: "Dataset not found" }));
    }
    const access = await verifyPureAssetAccess(user, existing, { requireWrite: true });
    if (!access.allowed) {
      return res.status(access.status).json(successResponse(null, { error: access.error }));
    }
    const updated = await PurePostgresStore.updateDataset(id, {
      ...(name !== undefined ? { name } : {}),
      ...(status !== undefined ? { status } : {}),
    });
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "DATASET_UPDATED",
      resource_type: "DATASET",
      resource_id: id,
      metadata: { name, status, workspaceId: existing.workspace_id || null },
    });
    return res.json(successResponse(updated));
  }

  const authHeader = req.headers.authorization;
  const userClient = authHeader
    ? createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder", {
        global: { headers: { Authorization: authHeader } },
      })
    : supabase;

  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  if (name !== undefined) updates.name = name;
  if (status !== undefined) updates.status = status;

  const { data, error } = await userClient
    .from("datasets")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .maybeSingle();

  if (error || !data) {
    return res.status(error ? 500 : 404).json(successResponse(null, { error: error?.message || "Dataset not found" }));
  }

  return res.json(successResponse(data));
});

// DELETE /api/v1/datasets/:id — Permanently delete a dataset and its storage artifact
datasetsRouter.delete("/:id", async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized" }));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const existing = await PurePostgresStore.getDataset(id);
    if (!existing) {
      return res.status(404).json(successResponse(null, { error: "Dataset not found" }));
    }
    const access = await verifyPureAssetAccess(user, existing, { requireWrite: true });
    if (!access.allowed) {
      return res.status(access.status).json(successResponse(null, { error: access.error }));
    }
    const deleted = await PurePostgresStore.deleteDataset(id);
    if (!deleted) {
      return res.status(404).json(successResponse(null, { error: "Dataset not found" }));
    }
    await PurePostgresStore.appendAuditLog({
      user_id: user.id,
      user_email: user.email,
      action: "DATASET_DELETED",
      resource_type: "DATASET",
      resource_id: id,
      metadata: { workspaceId: existing.workspace_id || null },
    });
    return res.json(successResponse({ deleted: true, id }));
  }

  const authHeader = req.headers.authorization;
  const userClient = authHeader
    ? createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder", {
        global: { headers: { Authorization: authHeader } },
      })
    : supabase;

  const { data: existing } = await userClient
    .from("datasets")
    .select("id, storage_path")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return res.status(404).json(successResponse(null, { error: "Dataset not found" }));
  }

  if (existing.storage_path && !String(existing.storage_path).startsWith("file://")) {
    await userClient.storage.from("datasets").remove([existing.storage_path]).catch(() => {});
  }

  const { error } = await userClient
    .from("datasets")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return res.status(500).json(successResponse(null, { error: error.message }));
  }

  return res.json(successResponse({ deleted: true, id }));
});

// POST /api/v1/datasets/upload
datasetsRouter.post("/upload", upload.single("file"), async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) {
    return res.status(401).json(successResponse(null, { error: "Unauthorized" }));
  }

  if (!req.file) {
    return res.status(400).json(successResponse(null, { error: "No file uploaded" }));
  }

  const limitCheck = await checkDatasetUploadLimit(user, req.file.size);
  if (!limitCheck.allowed) {
    return res.status(403).json({
      success: false,
      error: limitCheck.code || "LIMIT_EXCEEDED",
      message: limitCheck.error,
      data: null,
    });
  }

  try {
    if (shouldUsePurePostgresMode(user.id)) {
      const requestedWsId = extractRequestedWorkspaceId(req);
      const access = await resolvePureWorkspaceAccess(user, requestedWsId, { requireWrite: true });
      if (!access.allowed) {
        return res.status(access.status).json(successResponse(null, { error: access.error }));
      }
      const fileExt = req.file.originalname.split(".").pop()?.toLowerCase() || "csv";
      const parsed = await parseUploadedBuffer(req.file.buffer, req.file.originalname);
      const qualityScore =
        parsed.rows.length > 0 && parsed.columns.length > 0
          ? computeCompletenessQuality(parsed.rows, parsed.columns)
          : 100;

      const created = await PurePostgresStore.createDataset({
        user_id: user.id,
        workspace_id: access.workspaceId,
        project_id: typeof req.body?.project_id === "string" ? req.body.project_id : null,
        name: req.file.originalname,
        file_name: req.file.originalname,
        file_type: fileExt,
        row_count: parsed.rows.length,
        column_count: parsed.columns.length,
        file_size_bytes: req.file.size,
        quality: qualityScore,
        columns_json: parsed.columns,
        sample_rows_json: parsed.rows.slice(0, 200),
      });

      const lakeTableName = `ds_${created.id.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)}`;
      const lakeSnapshot =
        parsed.rows.length > 0
          ? await arrowFlightEngine
              .registerTableWithLakeSnapshot(lakeTableName, parsed.rows, { tenantId: user.id })
              .catch(() => null)
          : null;

      const finalDataset = lakeSnapshot
        ? (await PurePostgresStore.updateDataset(created.id, {
            parquet_uri: lakeSnapshot.objectUri,
            dataset_hash: lakeSnapshot.datasetHash,
          })) || created
        : created;

      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email,
        action: "DATASET_UPLOADED",
        resource_type: "DATASET",
        resource_id: finalDataset.id,
        metadata: {
          name: finalDataset.name,
          rows: parsed.rows.length,
          cols: parsed.columns.length,
          parquetUri: lakeSnapshot?.objectUri || null,
        },
      });

      return res.status(201).json(
        successResponse({
          ...finalDataset,
          lake_table_name: lakeTableName,
        })
      );
    }

    const { data: buckets } = await supabase.storage.listBuckets();
    if (!buckets?.find((b) => b.name === "datasets")) {
      await supabase.storage.createBucket("datasets", { public: false, fileSizeLimit: 104857600 });
    }

    const fileName = `${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_")}`;
    const storagePath = `${user.id}/${fileName}`;

    const { error: uploadError } = await supabase.storage
      .from("datasets")
      .upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false,
      });

    if (uploadError) {
      return res.status(500).json(successResponse(null, { error: uploadError.message }));
    }

    const { data: dbUser } = await supabase.from("users").select("id").eq("id", user.id).limit(1);
    if (!dbUser || dbUser.length === 0) {
      await supabase.from("users").upsert(
        {
          id: user.id,
          email: user.email || "",
          role: "user",
          plan: "free",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
    }

    let parsedRows = 0;
    let parsedCols = 0;
    let qualityScore = 100;
    const fileExt = req.file.originalname.split(".").pop()?.toLowerCase() || "csv";

    try {
      const parsed = await parseUploadedBuffer(req.file.buffer, req.file.originalname);
      parsedRows = parsed.rows.length;
      parsedCols = parsed.columns.length;
      if (parsedRows > 0 && parsedCols > 0) {
        qualityScore = computeCompletenessQuality(parsed.rows, parsed.columns);
      }
    } catch (parseErr) {
      console.warn("[SERVER DATASETS API] Pre-upload parse warning:", parseErr);
    }

    const { data: dbData, error: dbError } = await supabase
      .from("datasets")
      .insert({
        name: req.file.originalname,
        size_bytes: req.file.size,
        type: fileExt,
        storage_path: storagePath,
        user_id: user.id,
        status: "ready",
        rows: parsedRows,
        cols: parsedCols,
        quality: qualityScore,
        metadata: {
          row_count: parsedRows,
          column_count: parsedCols,
          file_size: req.file.size,
          data_quality_score: qualityScore,
          upload_time: new Date().toISOString(),
        },
      })
      .select()
      .single();

    if (dbError) {
      console.error("[SERVER DATASETS API] Error inserting dataset:", dbError);
      return res.status(500).json(successResponse(null, { error: dbError.message }));
    }

    res.json(successResponse(dbData));
  } catch (err: any) {
    res.status(500).json(successResponse(null, { error: err.message || "Internal server error" }));
  }
});

// POST /api/v1/datasets/:id/cleanse — Real deterministic server-side data cleaning over stored dataset rows
datasetsRouter.post("/:id/cleanse", async (req, res) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;
    const strategy = String(req.body?.strategy || "impute_mean");

    const authHeader = req.headers.authorization;
    const userClient = authHeader
      ? createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder", {
          global: { headers: { Authorization: authHeader } },
        })
      : supabase;

    let dataset: any = null;
    if (shouldUsePurePostgresMode(user.id)) {
      const candidate = await PurePostgresStore.getDataset(id);
      if (candidate) {
        const access = await verifyPureAssetAccess(user, candidate, { requireWrite: true });
        if (!access.allowed) {
          return res.status(access.status).json({ success: false, error: access.error, data: null });
        }
        dataset = candidate;
      }
    } else {
      const { data, error: dErr } = await userClient
        .from("datasets")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (!dErr) dataset = data;
    }

    if (!dataset) {
      return res.status(404).json({ success: false, error: "Dataset not found", data: null });
    }

    const { rows: rawRows, columns } = await loadDatasetRows(userClient, dataset);
    if (rawRows.length === 0 || columns.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Unable to load underlying dataset file rows for cleaning.",
        data: null,
      });
    }

    const origRows = rawRows.length;
    const priorQuality = computeCompletenessQuality(rawRows, columns);
    let workingRows = rawRows.map((r) => ({ ...r }));

    // Identify numeric columns (>= 60% finite non-null numbers)
    const numericStats = new Map<
      string,
      { mean: number; median: number; min: number; max: number; q1: number; q3: number }
    >();
    for (const col of columns) {
      const nums = workingRows
        .map((r) => r[col])
        .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);
      if (nums.length >= Math.max(1, Math.floor(workingRows.length * 0.4))) {
        const meanVal = nums.reduce((a, b) => a + b, 0) / nums.length;
        const mid = Math.floor(nums.length / 2);
        const medianVal = nums.length % 2 !== 0 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
        const q1 = nums[Math.floor((nums.length - 1) * 0.25)];
        const q3 = nums[Math.floor((nums.length - 1) * 0.75)];
        numericStats.set(col, {
          mean: Number(meanVal.toFixed(6)),
          median: Number(medianVal.toFixed(6)),
          min: nums[0],
          max: nums[nums.length - 1],
          q1,
          q3,
        });
      }
    }

    let cellsModified = 0;
    switch (strategy) {
      case "drop_null": {
        workingRows = workingRows.filter((row) =>
          columns.every((c) => row[c] !== null && row[c] !== undefined && String(row[c]).trim() !== "")
        );
        break;
      }
      case "remove_duplicates": {
        const seen = new Set<string>();
        workingRows = workingRows.filter((row) => {
          const key = JSON.stringify(columns.map((c) => row[c] ?? null));
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        break;
      }
      case "prune_outlier": {
        workingRows = workingRows.filter((row) => {
          for (const [col, st] of numericStats.entries()) {
            const iqr = st.q3 - st.q1;
            if (iqr <= 0) continue;
            const lo = st.q1 - 1.5 * iqr;
            const hi = st.q3 + 1.5 * iqr;
            const val = Number(row[col]);
            if (Number.isFinite(val) && (val < lo || val > hi)) return false;
          }
          return true;
        });
        break;
      }
      case "normalize_minmax": {
        for (const row of workingRows) {
          for (const [col, st] of numericStats.entries()) {
            const range = st.max - st.min;
            const val = Number(row[col]);
            if (Number.isFinite(val) && range > 0) {
              row[col] = Number(((val - st.min) / range).toFixed(6));
              cellsModified++;
            }
          }
        }
        break;
      }
      case "impute_median":
      case "impute_mean":
      default: {
        const useMedian = strategy === "impute_median";
        for (const row of workingRows) {
          for (const [col, st] of numericStats.entries()) {
            const raw = row[col];
            if (raw === null || raw === undefined || String(raw).trim() === "" || !Number.isFinite(Number(raw))) {
              row[col] = useMedian ? st.median : st.mean;
              cellsModified++;
            }
          }
        }
        break;
      }
    }

    const cleanedRowCount = workingRows.length;
    const pruned = Math.max(0, origRows - cleanedRowCount);
    const postQuality = computeCompletenessQuality(workingRows, columns);

    const cleanedCsv = serializeRowsToCsv(workingRows, columns);
    const lakeTableName = `ds_${String(id).toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)}`;
    const lakeSnapshot = await arrowFlightEngine
      .registerTableWithLakeSnapshot(lakeTableName, workingRows, {
        tenantId: user?.id || dataset.user_id || "default_tenant",
      })
      .catch(() => null);

    let updatedDataset: any = null;
    if (shouldUsePurePostgresMode(user.id)) {
      updatedDataset = await PurePostgresStore.updateDataset(id, {
        row_count: cleanedRowCount,
        column_count: columns.length,
        file_size_bytes: cleanedCsv.length,
        quality: postQuality,
        columns_json: columns,
        sample_rows_json: workingRows.slice(0, 200),
        parquet_uri: lakeSnapshot?.objectUri || dataset.parquet_uri || null,
        dataset_hash: lakeSnapshot?.datasetHash || dataset.dataset_hash || null,
      });
      await PurePostgresStore.appendAuditLog({
        user_id: user?.id || dataset.user_id || "system",
        user_email: user?.email,
        action: "DATASET_CLEANSED",
        resource_type: "DATASET",
        resource_id: id,
        metadata: {
          strategy,
          original_rows: origRows,
          cleaned_rows: cleanedRowCount,
          cells_modified: cellsModified,
          quality_gain: Number((postQuality - priorQuality).toFixed(2)),
        },
      });
    } else {
      if (dataset.storage_path && !String(dataset.storage_path).startsWith("file://")) {
        await userClient.storage.from("datasets").upload(dataset.storage_path, cleanedCsv, {
          contentType: "text/csv",
          upsert: true,
        });
      }

      const { data: sbUpdated } = await userClient
        .from("datasets")
        .update({
          rows: cleanedRowCount,
          cols: columns.length,
          quality: postQuality,
          size_bytes: cleanedCsv.length,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select()
        .single();
      updatedDataset = sbUpdated;

      if (user?.id) {
        try {
          await userClient.from("audit_logs").insert({
            user_id: user.id,
            action: "DATASET_CLEANSED",
            resource_type: "DATASET",
            resource_id: id,
            payload: {
              strategy,
              original_rows: origRows,
              cleaned_rows: cleanedRowCount,
              cells_modified: cellsModified,
              quality_gain: Number((postQuality - priorQuality).toFixed(2)),
            },
          });
        } catch {
          // Non-fatal
        }
      }
    }

    const logs = [
      `Loaded ${origRows.toLocaleString()} actual rows across ${columns.length} columns from ${dataset.name}.`,
      `Executed deterministic '${strategy}' cleaning pass.`,
      pruned > 0
        ? `Removed ${pruned.toLocaleString()} rows matching '${strategy}' criteria (${cleanedRowCount.toLocaleString()} remaining).`
        : `Updated ${cellsModified.toLocaleString()} cell values in-place across numeric columns.`,
      `Verified exact cell completeness: ${priorQuality}% -> ${postQuality}%.`,
      ...(lakeSnapshot
        ? [`Refreshed Parquet/DuckDB lake snapshot (${lakeSnapshot.format}, hash ${lakeSnapshot.datasetHash.slice(0, 12)}...).`]
        : []),
    ];

    return res.json({
      success: true,
      error: null,
      data: {
        dataset: updatedDataset || dataset,
        originalRows: origRows,
        cleanedRows: cleanedRowCount,
        rowsPruned: pruned,
        cellsModified,
        priorQuality,
        postQuality,
        parquetUri: lakeSnapshot?.objectUri || null,
        datasetHash: lakeSnapshot?.datasetHash || null,
        logs,
      },
    });
  } catch (err: any) {
    console.error("Cleanse error:", err);
    return res.status(500).json({ success: false, error: err.message || "Internal server error", data: null });
  }
});

// POST /api/v1/datasets/:id/save-cleaned - Persist cleaned rows directly to database & storage
datasetsRouter.post("/:id/save-cleaned", async (req, res) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;
    const { cleanedRows, columns, qualityScore, transformationsApplied } = req.body;

    if (!cleanedRows || !Array.isArray(cleanedRows) || cleanedRows.length === 0) {
      return res.status(400).json({ success: false, error: "Invalid or empty cleaned dataset rows", data: null });
    }

    if (shouldUsePurePostgresMode(user.id)) {
      const existing = await PurePostgresStore.getDataset(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: "Dataset not found", data: null });
      }
      const access = await verifyPureAssetAccess(user, existing, { requireWrite: true });
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: access.error, data: null });
      }
      const colsList = columns && columns.length > 0 ? columns : Object.keys(cleanedRows[0] || {});
      const buffer = serializeRowsToCsv(cleanedRows, colsList);
      const updatedQuality =
        typeof qualityScore === "number"
          ? Math.min(100, Math.max(0, qualityScore))
          : computeCompletenessQuality(cleanedRows, colsList);
      const lakeTableName = `ds_${String(id).toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)}`;
      const lakeSnapshot = await arrowFlightEngine
        .registerTableWithLakeSnapshot(lakeTableName, cleanedRows, {
          tenantId: user?.id || existing.user_id || "default_tenant",
        })
        .catch(() => null);
      const updatedDataset = await PurePostgresStore.updateDataset(id, {
        row_count: cleanedRows.length,
        column_count: colsList.length,
        file_size_bytes: buffer.length,
        quality: updatedQuality,
        columns_json: colsList,
        sample_rows_json: cleanedRows.slice(0, 200),
        parquet_uri: lakeSnapshot?.objectUri || existing.parquet_uri || null,
        dataset_hash: lakeSnapshot?.datasetHash || existing.dataset_hash || null,
      });
      await PurePostgresStore.appendAuditLog({
        user_id: user?.id || existing.user_id || "system",
        user_email: user?.email,
        action: "DATASET_CLEANED_SAVED",
        resource_type: "DATASET",
        resource_id: id,
        metadata: {
          rows: cleanedRows.length,
          cols: colsList.length,
          quality: updatedQuality,
          transformations: transformationsApplied || [],
        },
      });
      return res.json({
        success: true,
        error: null,
        data: {
          dataset: updatedDataset || existing,
          rows: cleanedRows.length,
          cols: colsList.length,
          quality: updatedQuality,
          message: "Cleaned dataset successfully committed to database and storage!",
        },
      });
    }

    const authHeader = req.headers.authorization;
    const userClient = authHeader
      ? createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder", {
          global: { headers: { Authorization: authHeader } },
        })
      : supabase;

    const { data: dataset, error: dErr } = await userClient
      .from("datasets")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (dErr || !dataset) {
      return res.status(404).json({ success: false, error: "Dataset not found", data: null });
    }

    const colsList = columns && columns.length > 0 ? columns : Object.keys(cleanedRows[0] || {});
    const buffer = serializeRowsToCsv(cleanedRows, colsList);

    if (dataset.storage_path) {
      const { error: uploadError } = await userClient.storage
        .from("datasets")
        .upload(dataset.storage_path, buffer, {
          contentType: "text/csv",
          upsert: true,
        });

      if (uploadError) {
        console.warn("[SAVE CLEANED] Storage upload warning:", uploadError.message);
      }
    }

    const updatedQuality =
      typeof qualityScore === "number" ? Math.min(100, Math.max(0, qualityScore)) : computeCompletenessQuality(cleanedRows, colsList);

    try {
      await userClient.rpc("process_dataset_studio", {
        p_dataset_id: id,
        p_strategy: req.body.strategy || "save_cleaned",
        p_rows_count: cleanedRows.length,
        p_cols_count: colsList.length,
        p_quality_score: updatedQuality,
        p_options: { transformations: transformationsApplied || [] },
      });
    } catch {
      try {
        await userClient.rpc("update_dataset_stats", {
          p_dataset_id: id,
          p_row_count: cleanedRows.length,
          p_col_count: colsList.length,
          p_quality: updatedQuality,
        });
      } catch {
        // Direct table update below
      }
    }

    const { data: updatedDataset, error: updateError } = await userClient
      .from("datasets")
      .update({
        rows: cleanedRows.length,
        cols: colsList.length,
        quality: updatedQuality,
        size_bytes: buffer.length,
        metadata: {
          ...(dataset.metadata || {}),
          row_count: cleanedRows.length,
          column_count: colsList.length,
          file_size: buffer.length,
          data_quality_score: updatedQuality,
          last_cleaned_at: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();

    if (updateError) {
      console.error("[SAVE CLEANED] Database update error:", updateError);
      return res.status(500).json({ success: false, error: updateError.message, data: null });
    }

    if (user?.id) {
      try {
        await userClient.from("audit_logs").insert({
          user_id: user.id,
          action: "DATASET_CLEANED_SAVED",
          resource_type: "DATASET",
          resource_id: id,
          payload: {
            rows: cleanedRows.length,
            cols: colsList.length,
            quality: updatedQuality,
            transformations: transformationsApplied || [],
          },
        });
      } catch {
        // Non-fatal
      }
    }

    const lakeTableName = `ds_${String(id).toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)}`;
    await arrowFlightEngine
      .registerTableWithLakeSnapshot(lakeTableName, cleanedRows, {
        tenantId: user?.id || dataset.user_id || "default_tenant",
      })
      .catch(() => null);

    return res.json({
      success: true,
      error: null,
      data: {
        dataset: updatedDataset || dataset,
        rows: cleanedRows.length,
        cols: colsList.length,
        quality: updatedQuality,
        message: "Cleaned dataset successfully committed to database and storage!",
      },
    });
  } catch (err: any) {
    console.error("[SAVE CLEANED] Unexpected error:", err);
    return res.status(500).json({ success: false, error: err.message || "Internal server error", data: null });
  }
});

// GET /api/v1/datasets/:id/virtual-rows — Real paginated window streaming over stored dataset rows
datasetsRouter.get("/:id/virtual-rows", async (req, res) => {
  const start = performance.now();
  try {
    const { id } = req.params;
    const limit = Math.min(1000, Math.max(10, parseInt(req.query.limit as string) || 50));
    const offset = Math.max(0, parseInt(req.query.offset as string) || 0);
    const searchQuery = ((req.query.search as string) || "").trim().toLowerCase();
    const sortBy = (req.query.sortBy as string) || "";
    const sortDir = (req.query.sortDir as string) === "desc" ? "desc" : "asc";

    const authHeader = req.headers.authorization;
    const userClient = authHeader
      ? createClient(supabaseUrl || "https://placeholder.supabase.co", supabaseKey || "placeholder", {
          global: { headers: { Authorization: authHeader } },
        })
      : supabase;

    const user = (req as any).user;
    let dataset: any = null;
    if (shouldUsePurePostgresMode(user.id)) {
      const candidate = await PurePostgresStore.getDataset(id);
      if (candidate) {
        const access = await verifyPureAssetAccess(user, candidate, { requireWrite: false });
        if (!access.allowed) {
          return res.status(access.status).json({ success: false, error: access.error });
        }
        dataset = candidate;
      }
    } else {
      const { data, error: dErr } = await userClient
        .from("datasets")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (!dErr) dataset = data;
    }

    if (!dataset) {
      return res.status(404).json({ success: false, error: "Dataset not found" });
    }

    const tenantId = String(dataset.user_id || user?.id || "default_tenant");
    const lakeTableName = `ds_${String(id).toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)}`;
    const quoteIdent = (col: string) => `"${col.replace(/"/g, '""')}"`;

    let catalogEntry = arrowFlightEngine.getCatalog(tenantId).find((t) => t.tableName === lakeTableName);
    let cachedAllRows: Record<string, any>[] | null = null;

    if (!catalogEntry) {
      const { rows: allRows, columns } = await loadDatasetRows(userClient, dataset);
      if (allRows.length === 0 || columns.length === 0) {
        return res.status(404).json({
          success: false,
          error: "No stored rows found for this dataset.",
        });
      }
      cachedAllRows = allRows;
      await arrowFlightEngine
        .registerTableWithLakeSnapshot(lakeTableName, allRows, { tenantId })
        .catch(() => arrowFlightEngine.registerTable(lakeTableName, allRows, { tenantId }));
      catalogEntry = {
        tableName: lakeTableName,
        rowCount: allRows.length,
        columns,
        scope: "tenant",
      };
    }

    const columns = catalogEntry.columns;
    const totalDatasetRows = catalogEntry.rowCount;
    let windowRows: Record<string, any>[] = [];
    let filteredCount = totalDatasetRows;
    let engineLabel = "DuckDB / Parquet Lake SQL Pagination (Real Storage Rows)";

    try {
      const whereClause =
        searchQuery && columns.length > 0
          ? `WHERE ${columns
              .map(
                (col) =>
                  `LOWER(COALESCE(CAST(${quoteIdent(col)} AS TEXT), '')) LIKE '%${searchQuery
                    .replace(/'/g, "''")
                    .replace(/%/g, "")
                    .replace(/_/g, "")}%'`
              )
              .join(" OR ")}`
          : "";
      const orderClause =
        sortBy && columns.includes(sortBy)
          ? `ORDER BY ${quoteIdent(sortBy)} ${sortDir === "desc" ? "DESC" : "ASC"}`
          : "";

      const [countRes, pageRes] = await Promise.all([
        whereClause
          ? arrowFlightEngine.executeQuery(
              `SELECT COUNT(*) AS cnt FROM ${quoteIdent(lakeTableName)} ${whereClause}`,
              tenantId
            )
          : Promise.resolve(null),
        arrowFlightEngine.executeQuery(
          `SELECT * FROM ${quoteIdent(lakeTableName)} ${whereClause} ${orderClause} LIMIT ${limit} OFFSET ${offset}`,
          tenantId
        ),
      ]);

      if (countRes && countRes.rows?.[0]) {
        filteredCount = Number(countRes.rows[0].cnt || 0);
      }
      windowRows = pageRes.rows || [];
      engineLabel = pageRes.engine || engineLabel;
    } catch {
      const allRows = cachedAllRows || (await loadDatasetRows(userClient, dataset)).rows;
      let filtered = allRows;
      if (searchQuery) {
        filtered = allRows.filter((row) =>
          columns.some((col) => String(row[col] ?? "").toLowerCase().includes(searchQuery))
        );
      }
      if (sortBy && columns.includes(sortBy)) {
        filtered = [...filtered].sort((a, b) => {
          const valA = a[sortBy];
          const valB = b[sortBy];
          const nullA = valA === null || valA === undefined || valA === "";
          const nullB = valB === null || valB === undefined || valB === "";
          if (nullA && nullB) return 0;
          if (nullA) return 1;
          if (nullB) return -1;
          const numA = Number(valA);
          const numB = Number(valB);
          if (Number.isFinite(numA) && Number.isFinite(numB) && typeof valA !== "boolean" && typeof valB !== "boolean") {
            return sortDir === "asc" ? numA - numB : numB - numA;
          }
          return sortDir === "asc"
            ? String(valA).localeCompare(String(valB))
            : String(valB).localeCompare(String(valA));
        });
      }
      filteredCount = filtered.length;
      windowRows = filtered.slice(offset, offset + limit);
      engineLabel = "Server-Side Paginated Window Streaming (Real Storage Rows)";
    }

    const end = offset + windowRows.length;
    const executionTimeMs = parseFloat((performance.now() - start).toFixed(2));
    const nextCursor = end < filteredCount ? String(end) : null;
    const prevCursor = offset > 0 ? String(Math.max(0, offset - limit)) : null;

    const sampleSlice = windowRows.length > 0 ? windowRows : [];
    const chunkBytes = Math.max(1, Buffer.byteLength(JSON.stringify(sampleSlice)));
    const avgRowBytes = sampleSlice.length > 0 ? chunkBytes / sampleSlice.length : 128;
    const fullBytes = Math.max(chunkBytes, avgRowBytes * Math.max(1, totalDatasetRows));
    const fullMb = (fullBytes / (1024 * 1024)).toFixed(2);
    const chunkKb = (chunkBytes / 1024).toFixed(1);
    const reductionPct = Math.max(0, (1 - chunkBytes / fullBytes) * 100).toFixed(1);

    return res.json({
      success: true,
      data: {
        rows: windowRows,
        columns,
        totalRows: totalDatasetRows,
        filteredRows: filteredCount,
        offset,
        limit,
        nextCursor,
        prevCursor,
        virtualizationMetrics: {
          executionTimeMs,
          browserMemorySaved: `${fullMb} MB -> ${chunkKb} KB (${reductionPct}% reduction)`,
          algorithm: engineLabel,
        },
      },
    });
  } catch (err: any) {
    console.error("Virtual rows error:", err);
    return res.status(500).json({ success: false, error: err.message || "Internal server error" });
  }
});
