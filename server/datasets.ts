import express from "express";
import multer from "multer";
import Papa from "papaparse";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { checkDatasetUploadLimit } from "./limits";
import { hydrateParquetObjectToLocalLake, loadLocalStagedSnapshotRows } from "./services/parquetObjectStore";
import { arrowFlightEngine } from "./services/arrowFlightEngine";
import { PurePostgresStore, shouldUsePurePostgresMode } from "./services/purePostgresStore";
import {
  extractRequestedWorkspaceId,
  resolvePureWorkspaceAccess,
  verifyPureAssetAccess,
} from "./services/orgAccessGuard";

import {
  createConfiguredSupabaseClient,
  createScopedSupabaseClient,
} from "./utils/supabaseClientFactory";
import { logger } from "./utils/logger";

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  "csv",
  "tsv",
  "txt",
  "xlsx",
  "xls",
  "ods",
  "json",
  "jsonl",
  "ndjson",
  "parquet",
  "zip",
]);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const upload = multer({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
export const datasetsRouter = express.Router({ mergeParams: true });

const supabase = createConfiguredSupabaseClient();
const getUserSupabaseClient = (authHeader?: string) =>
  authHeader
    ? createScopedSupabaseClient(undefined, undefined, {
        global: { headers: { Authorization: authHeader } },
      })
    : supabase;

const successResponse = (data: any, meta?: any) => {
  return { success: true, data, meta: meta || null, error: null };
};

const errorResponse = (message: string, code?: string) => {
  return {
    success: false,
    data: null,
    meta: null,
    error: message,
    message,
    ...(code ? { code } : {}),
  };
};

class DatasetParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatasetParseError";
  }
}

function handleSingleFileUpload(req: express.Request, res: express.Response, next: express.NextFunction) {
  upload.single("file")(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res
          .status(413)
          .json(errorResponse("File exceeds the maximum server upload limit of 100 MB.", "FILE_TOO_LARGE"));
      }
      return res
        .status(400)
        .json(errorResponse(err.message || "Invalid file upload request.", err.code));
    }
    return res
      .status(400)
      .json(errorResponse(err?.message || "Failed to read uploaded file stream.", "UPLOAD_STREAM_ERROR"));
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    timeoutPromise,
  ]);
}

function sanitizeText(value: string): string {
  // PostgreSQL text/jsonb rejects NUL bytes (\u0000)
  return value.replace(/\u0000/g, "");
}

function sanitizeCellValue(rawVal: any): any {
  if (rawVal === null || rawVal === undefined) return null;
  if (typeof rawVal === "number") {
    return Number.isFinite(rawVal) ? rawVal : null;
  }
  if (typeof rawVal === "boolean") return rawVal;
  if (rawVal instanceof Date) {
    return Number.isNaN(rawVal.getTime()) ? null : rawVal.toISOString();
  }
  if (typeof rawVal === "string") {
    return sanitizeText(rawVal);
  }
  if (typeof rawVal === "object") {
    if ("result" in rawVal) return sanitizeCellValue(rawVal.result);
    if ("text" in rawVal && typeof rawVal.text === "string") return sanitizeText(rawVal.text);
    if ("richText" in rawVal && Array.isArray(rawVal.richText)) {
      return sanitizeText(rawVal.richText.map((p: any) => p?.text || "").join(""));
    }
    try {
      return sanitizeText(JSON.stringify(rawVal));
    } catch {
      return null;
    }
  }
  return sanitizeText(String(rawVal));
}

function makeUniqueServerColumns(rawCols: string[]): string[] {
  const seen = new Map<string, number>();
  return rawCols.map((col, idx) => {
    let clean = sanitizeText(String(col ?? ""))
      .replace(/^\uFEFF/, "")
      .replace(/[\r\n\t]+/g, " ")
      .trim();
    if (!clean) clean = `col_${idx + 1}`;
    const count = seen.get(clean) || 0;
    if (count > 0) {
      seen.set(clean, count + 1);
      return `${clean}_${count + 1}`;
    }
    seen.set(clean, 1);
    return clean;
  });
}

function decodeUploadedText(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString("utf16le").replace(/^\uFEFF/, "");
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.subarray(2));
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      const tmp = swapped[i];
      swapped[i] = swapped[i + 1];
      swapped[i + 1] = tmp;
    }
    return swapped.toString("utf16le").replace(/^\uFEFF/, "");
  }
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return decoded.replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("iso-8859-1").decode(buffer).replace(/^\uFEFF/, "");
  }
}

function detectCsvDelimiter(text: string, fileExt: string): string {
  if (fileExt === "tsv") return "\t";
  const sample = text.split(/\r?\n/).slice(0, 10).join("\n");
  const counts: Array<[string, number]> = [
    [",", (sample.match(/,/g) || []).length],
    [";", (sample.match(/;/g) || []).length],
    ["\t", (sample.match(/\t/g) || []).length],
    ["|", (sample.match(/\|/g) || []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

function normalizeProjectId(raw: unknown, requireUuid: boolean): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (requireUuid && !UUID_REGEX.test(trimmed)) return null;
  return trimmed.slice(0, 128);
}

function resolveUploadContentType(fileExt: string, rawMime?: string): string {
  const byExt: Record<string, string> = {
    csv: "text/csv",
    tsv: "text/tab-separated-values",
    txt: "text/plain",
    json: "application/json",
    jsonl: "application/x-ndjson",
    ndjson: "application/x-ndjson",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    xls: "application/vnd.ms-excel",
    ods: "application/vnd.oasis.opendocument.spreadsheet",
    parquet: "application/octet-stream",
    zip: "application/zip",
  };
  const candidate = (rawMime || "").trim();
  if (candidate && candidate !== "application/octet-stream") return candidate;
  return byExt[fileExt] || "application/octet-stream";
}

async function parseUploadedBuffer(
  buffer: Buffer,
  filename: string
): Promise<{ rows: Record<string, any>[]; columns: string[]; warning?: string }> {
  if (!buffer || buffer.length === 0) {
    throw new DatasetParseError(`The uploaded file '${filename}' is empty (0 bytes).`);
  }

  const fileExt = filename.split(".").pop()?.toLowerCase() || "csv";

  if (["csv", "tsv", "txt"].includes(fileExt)) {
    const textContent = decodeUploadedText(buffer);
    if (!textContent.trim()) {
      throw new DatasetParseError(`The file '${filename}' contains no readable text data.`);
    }
    const delimiter = detectCsvDelimiter(textContent, fileExt);
    const parsed = Papa.parse<Record<string, any>>(textContent, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: "greedy",
      delimiter,
    });
    const rawRows = Array.isArray(parsed.data) ? parsed.data : [];
    const rawFields =
      parsed.meta?.fields && parsed.meta.fields.length > 0
        ? parsed.meta.fields
        : rawRows[0]
          ? Object.keys(rawRows[0])
          : [];
    if (rawFields.length === 0) {
      throw new DatasetParseError(
        `Could not detect column headers in '${filename}'. Make sure the first row contains column names.`
      );
    }
    const columns = makeUniqueServerColumns(rawFields);
    const rows: Record<string, any>[] = [];
    for (const rawRow of rawRows) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const obj: Record<string, any> = {};
      let hasAnyValue = false;
      rawFields.forEach((origKey, idx) => {
        const cleanVal = sanitizeCellValue(rawRow[origKey]);
        if (cleanVal !== null && cleanVal !== undefined && String(cleanVal).trim() !== "") {
          hasAnyValue = true;
        }
        obj[columns[idx]] = cleanVal;
      });
      if (hasAnyValue) rows.push(obj);
    }
    if (rows.length === 0) {
      throw new DatasetParseError(`The file '${filename}' contains headers but zero data rows.`);
    }
    return { rows, columns };
  }

  if (["xlsx", "xls", "ods"].includes(fileExt)) {
    // Detect legacy binary OLE2 .xls signature (D0 CF 11 E0) which ExcelJS cannot read
    if (
      buffer.length >= 4 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0
    ) {
      throw new DatasetParseError(
        `Legacy binary .xls format ('${filename}') is not supported. Please save the spreadsheet as .xlsx or .csv and upload again.`
      );
    }
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as any);
    } catch (err: any) {
      throw new DatasetParseError(
        `Could not read spreadsheet '${filename}'. Ensure it is a valid .xlsx file (not corrupted or password-protected).`
      );
    }
    const firstSheet = workbook.worksheets[0];
    if (!firstSheet) {
      throw new DatasetParseError(`Spreadsheet '${filename}' contains no worksheets.`);
    }
    let columns: string[] = [];
    const rows: Record<string, any>[] = [];
    let foundHeader = false;
    firstSheet.eachRow({ includeEmpty: false }, (row) => {
      const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
      const hasContent = vals.some((v) => {
        const cleaned = sanitizeCellValue(v);
        return cleaned !== null && cleaned !== undefined && String(cleaned).trim() !== "";
      });
      if (!hasContent) return;
      if (!foundHeader) {
        const rawHeaders = vals.map((v, idx) => {
          const cleaned = sanitizeCellValue(v);
          return cleaned !== null && cleaned !== undefined && String(cleaned).trim()
            ? String(cleaned).trim()
            : `col_${idx + 1}`;
        });
        columns = makeUniqueServerColumns(rawHeaders);
        foundHeader = true;
        return;
      }
      const obj: Record<string, any> = {};
      columns.forEach((c, idx) => {
        obj[c] = sanitizeCellValue(vals[idx]);
      });
      rows.push(obj);
    });
    if (!foundHeader || rows.length === 0) {
      throw new DatasetParseError(`Spreadsheet '${filename}' contains no data rows.`);
    }
    return { rows, columns };
  }

  if (["json", "jsonl", "ndjson"].includes(fileExt)) {
    const jsonText = decodeUploadedText(buffer).trim();
    if (!jsonText) {
      throw new DatasetParseError(`The JSON file '${filename}' is empty.`);
    }
    let parsedJson: any;
    try {
      parsedJson = JSON.parse(jsonText);
    } catch {
      // Fallback to JSONL / NDJSON line-by-line parsing (lines often start with '{')
      const lines = jsonText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const jsonlRows: any[] = [];
      let badLines = 0;
      for (const line of lines) {
        try {
          jsonlRows.push(JSON.parse(line));
        } catch {
          badLines++;
        }
      }
      if (jsonlRows.length === 0) {
        throw new DatasetParseError(
          `Invalid JSON/JSONL syntax in '${filename}'. Expected a JSON array of objects or newline-delimited JSON.`
        );
      }
      parsedJson = jsonlRows;
      if (badLines > 0) {
        logger.warn({ filename, badLines }, "Skipped malformed lines during JSONL parsing");
      }
    }

    if (!Array.isArray(parsedJson) && parsedJson && typeof parsedJson === "object") {
      for (const key of ["data", "records", "rows", "items", "results", "dataset", "values"]) {
        if (Array.isArray(parsedJson[key])) {
          parsedJson = parsedJson[key];
          break;
        }
      }
    }

    const rowArray: any[] = Array.isArray(parsedJson)
      ? parsedJson
      : parsedJson && typeof parsedJson === "object"
        ? [parsedJson]
        : [];
    const objectRows = rowArray.filter((item) => item && typeof item === "object" && !Array.isArray(item));
    if (objectRows.length === 0) {
      throw new DatasetParseError(
        `JSON file '${filename}' must contain a non-empty array of objects (or JSONL objects).`
      );
    }

    const rawKeySet = new Set<string>();
    for (const item of objectRows) {
      Object.keys(item).forEach((k) => rawKeySet.add(k));
    }
    const rawKeys = Array.from(rawKeySet);
    const columns = makeUniqueServerColumns(rawKeys);
    const rows = objectRows.map((item) => {
      const obj: Record<string, any> = {};
      rawKeys.forEach((origKey, idx) => {
        obj[columns[idx]] = sanitizeCellValue(item[origKey]);
      });
      return obj;
    });
    return { rows, columns };
  }

  if (fileExt === "parquet") {
    const isBinaryParquet =
      buffer.length >= 4 &&
      buffer[0] === 0x50 && // P
      buffer[1] === 0x41 && // A
      buffer[2] === 0x52 && // R
      buffer[3] === 0x31;   // 1
    if (isBinaryParquet) {
      return {
        rows: [],
        columns: [],
        warning: "Binary Parquet file stored successfully. Use DuckDB SQL workbench or convert to CSV/JSON for instant preview.",
      };
    }
    // Misnamed text CSV/JSON file with .parquet extension
    const asText = decodeUploadedText(buffer).trim();
    if (asText.startsWith("[") || asText.startsWith("{")) {
      return parseUploadedBuffer(buffer, `${filename}.json`);
    }
    if (asText.includes(",") || asText.includes("\t")) {
      return parseUploadedBuffer(buffer, `${filename}.csv`);
    }
    throw new DatasetParseError(`Invalid Parquet file '${filename}'. Missing PAR1 binary header.`);
  }

  if (fileExt === "zip") {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new DatasetParseError(`Could not open ZIP archive '${filename}'. The file may be corrupted.`);
    }
    const supportedInner = ["csv", "tsv", "txt", "xlsx", "json", "jsonl", "ndjson", "parquet"];
    let matchedEntry: { name: string; obj: JSZip.JSZipObject } | null = null;
    zip.forEach((relativePath, zipEntry) => {
      if (zipEntry.dir || relativePath.startsWith("__MACOSX/") || relativePath.split("/").pop()?.startsWith(".")) {
        return;
      }
      const ext = (relativePath.split(".").pop() || "").toLowerCase();
      if (supportedInner.includes(ext) && !matchedEntry) {
        matchedEntry = { name: relativePath, obj: zipEntry };
      }
    });
    if (!matchedEntry) {
      throw new DatasetParseError(
        `ZIP archive '${filename}' does not contain a supported dataset file (.csv, .tsv, .xlsx, .json, .jsonl, .parquet).`
      );
    }
    const chosen = matchedEntry as { name: string; obj: JSZip.JSZipObject };
    const innerBuffer = await chosen.obj.async("nodebuffer");
    return parseUploadedBuffer(innerBuffer, chosen.name);
  }

  throw new DatasetParseError(
    `Unsupported file format '.${fileExt}'. Supported formats: CSV, TSV, TXT, XLSX, JSON, JSONL, Parquet, ZIP.`
  );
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
    return res.status(401).json(errorResponse("Unauthorized", "UNAUTHORIZED"));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const requestedWsId = extractRequestedWorkspaceId(req);
    const access = await resolvePureWorkspaceAccess(user, requestedWsId);
    if (!access.allowed) {
      return res.status(access.status).json(errorResponse(access.error || "Forbidden"));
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
    return res.status(500).json(errorResponse(error.message));
  }

  res.json(successResponse(data || []));
});

// GET /api/v1/datasets/:id
datasetsRouter.get("/:id", async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  if (!user?.id) {
    return res.status(401).json(errorResponse("Unauthorized", "UNAUTHORIZED"));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const ds = await PurePostgresStore.getDataset(id);
    if (!ds) return res.status(404).json(errorResponse("Dataset not found", "NOT_FOUND"));
    const access = await verifyPureAssetAccess(user, ds, { requireWrite: false });
    if (!access.allowed) {
      return res.status(access.status).json(errorResponse(access.error || "Forbidden"));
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
    return res.status(404).json(errorResponse("Dataset not found", "NOT_FOUND"));
  }

  res.json(successResponse(data));
});

// PATCH /api/v1/datasets/:id — Rename or update dataset status (works in Pure-Postgres and Supabase)
datasetsRouter.patch("/:id", async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  if (!user?.id) {
    return res.status(401).json(errorResponse("Unauthorized", "UNAUTHORIZED"));
  }

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : undefined;
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : undefined;

  if (name !== undefined && !name) {
    return res.status(400).json(errorResponse("Dataset name cannot be empty", "VALIDATION_ERROR"));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const existing = await PurePostgresStore.getDataset(id);
    if (!existing) {
      return res.status(404).json(errorResponse("Dataset not found", "NOT_FOUND"));
    }
    const access = await verifyPureAssetAccess(user, existing, { requireWrite: true });
    if (!access.allowed) {
      return res.status(access.status).json(errorResponse(access.error || "Forbidden"));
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
  const userClient = getUserSupabaseClient(authHeader);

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
    return res.status(error ? 500 : 404).json(errorResponse(error?.message || "Dataset not found"));
  }

  return res.json(successResponse(data));
});

// DELETE /api/v1/datasets/:id — Permanently delete a dataset and its storage artifact
datasetsRouter.delete("/:id", async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  if (!user?.id) {
    return res.status(401).json(errorResponse("Unauthorized", "UNAUTHORIZED"));
  }

  if (shouldUsePurePostgresMode(user.id)) {
    const existing = await PurePostgresStore.getDataset(id);
    if (!existing) {
      return res.status(404).json(errorResponse("Dataset not found", "NOT_FOUND"));
    }
    const access = await verifyPureAssetAccess(user, existing, { requireWrite: true });
    if (!access.allowed) {
      return res.status(access.status).json(errorResponse(access.error || "Forbidden"));
    }
    const deleted = await PurePostgresStore.deleteDataset(id);
    if (!deleted) {
      return res.status(404).json(errorResponse("Dataset not found", "NOT_FOUND"));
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
  const userClient = getUserSupabaseClient(authHeader);

  const { data: existing } = await userClient
    .from("datasets")
    .select("id, storage_path")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return res.status(404).json(errorResponse("Dataset not found", "NOT_FOUND"));
  }

  if (existing.storage_path && !String(existing.storage_path).startsWith("file://")) {
    await userClient.storage.from("datasets").remove([existing.storage_path]).catch((err) => {
      logger.warn({ err: err?.message || err, datasetId: id, storagePath: existing.storage_path }, "dataset_storage_delete_failed");
    });
  }

  const { error } = await userClient
    .from("datasets")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return res.status(500).json(errorResponse(error.message));
  }

  return res.json(successResponse({ deleted: true, id }));
});

// POST /api/v1/datasets/upload
datasetsRouter.post("/upload", handleSingleFileUpload, async (req, res) => {
  const user = (req as any).user;
  if (!user?.id) {
    return res.status(401).json(errorResponse("Unauthorized. Please sign in and retry.", "UNAUTHORIZED"));
  }

  if (!req.file) {
    return res.status(400).json(errorResponse("No file was attached to the upload request.", "NO_FILE"));
  }

  const originalName = sanitizeText(req.file.originalname || "dataset.csv").trim() || "dataset.csv";
  const fileExt = originalName.split(".").pop()?.toLowerCase() || "";

  if (!req.file.size || req.file.size <= 0 || !req.file.buffer || req.file.buffer.length === 0) {
    return res.status(400).json(errorResponse(`The file '${originalName}' is empty (0 bytes).`, "EMPTY_FILE"));
  }

  if (!ALLOWED_UPLOAD_EXTENSIONS.has(fileExt)) {
    return res.status(400).json(
      errorResponse(
        `Unsupported file type '.${fileExt || "unknown"}'. Supported formats: CSV, TSV, TXT, XLSX, XLS, ODS, JSON, JSONL, NDJSON, Parquet, ZIP.`,
        "UNSUPPORTED_FORMAT"
      )
    );
  }

  const limitCheck = await checkDatasetUploadLimit(user, req.file.size);
  if (!limitCheck.allowed) {
    return res.status(limitCheck.code === "FILE_SIZE_LIMIT_EXCEEDED" ? 413 : 403).json(
      errorResponse(limitCheck.error || "Upload quota exceeded.", limitCheck.code || "LIMIT_EXCEEDED")
    );
  }

  try {
    if (shouldUsePurePostgresMode(user.id)) {
      const requestedWsId = extractRequestedWorkspaceId(req);
      const access = await resolvePureWorkspaceAccess(user, requestedWsId, { requireWrite: true });
      if (!access.allowed) {
        return res.status(access.status).json(errorResponse(access.error || "Workspace write permission denied."));
      }

      const parsed = await parseUploadedBuffer(req.file.buffer, originalName);
      const qualityScore =
        parsed.rows.length > 0 && parsed.columns.length > 0
          ? computeCompletenessQuality(parsed.rows, parsed.columns)
          : 100;

      const projectId = normalizeProjectId(req.body?.project_id, false);
      const created = await PurePostgresStore.createDataset({
        user_id: user.id,
        workspace_id: access.workspaceId,
        project_id: projectId,
        name: originalName,
        file_name: originalName,
        file_type: fileExt,
        row_count: parsed.rows.length,
        column_count: parsed.columns.length,
        file_size_bytes: req.file.size,
        quality: qualityScore,
        columns_json: parsed.columns,
        sample_rows_json: parsed.rows.slice(0, 200),
      });

      const lakeTableName = `ds_${created.id.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)}`;
      let lakeSnapshot: { objectUri: string; datasetHash: string } | null = null;
      if (parsed.rows.length > 0) {
        // Bound lake snapshotting so slow S3/worker operations never stall upload completion
        lakeSnapshot = await withTimeout(
          arrowFlightEngine
            .registerTableWithLakeSnapshot(lakeTableName, parsed.rows, { tenantId: user.id })
            .catch((lakeErr) => {
              logger.warn({ err: lakeErr?.message || lakeErr, datasetId: created.id }, "Lake snapshot skipped during upload");
              return null;
            }),
          12_000
        );
      }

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
      }).catch((err) => {
        logger.warn({ err: err?.message || err, datasetId: finalDataset.id }, "dataset_upload_audit_log_failed");
      });

      return res.status(201).json(
        successResponse(
          {
            ...finalDataset,
            lake_table_name: lakeTableName,
          },
          parsed.warning ? { warning: parsed.warning } : undefined
        )
      );
    }

    // Parse & validate BEFORE uploading to Supabase Storage to avoid storing broken files
    const parsed = await parseUploadedBuffer(req.file.buffer, originalName);
    const parsedRows = parsed.rows.length;
    const parsedCols = parsed.columns.length;
    const qualityScore =
      parsedRows > 0 && parsedCols > 0 ? computeCompletenessQuality(parsed.rows, parsed.columns) : 100;

    const { data: buckets, error: bucketListErr } = await supabase.storage.listBuckets();
    if (!bucketListErr && !buckets?.find((b) => b.name === "datasets")) {
      const { error: createBucketErr } = await supabase.storage.createBucket("datasets", {
        public: false,
        fileSizeLimit: MAX_UPLOAD_BYTES,
      });
      if (createBucketErr && !String(createBucketErr.message || "").toLowerCase().includes("already exists")) {
        logger.warn({ err: createBucketErr.message }, "Bucket creation warning during upload");
      }
    }

    const safeFileName = `${Date.now()}_${originalName.replace(/[^a-zA-Z0-9.-]/g, "_")}`;
    const storagePath = `${user.id}/${safeFileName}`;
    const contentType = resolveUploadContentType(fileExt, req.file.mimetype);

    const { error: uploadError } = await supabase.storage
      .from("datasets")
      .upload(storagePath, req.file.buffer, {
        contentType,
        upsert: false,
      });

    if (uploadError) {
      logger.error({ err: uploadError.message, fileName: originalName }, "Supabase storage upload failed");
      return res.status(500).json(errorResponse(`Storage upload failed: ${uploadError.message}`, "STORAGE_ERROR"));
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

    const projectId = normalizeProjectId(req.body?.project_id, true);
    const insertPayload: Record<string, any> = {
      name: originalName,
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
    };
    if (projectId) insertPayload.project_id = projectId;

    const { data: dbData, error: dbError } = await supabase
      .from("datasets")
      .insert(insertPayload)
      .select()
      .single();

    if (dbError) {
      // Remove orphaned object from storage when database insert fails
      await supabase.storage.from("datasets").remove([storagePath]).catch((err) => {
        logger.warn({ err: err?.message || err, storagePath }, "dataset_orphan_storage_cleanup_failed");
      });
      logger.error({ err: dbError }, "Error inserting dataset");
      return res.status(500).json(errorResponse(`Failed to save dataset record: ${dbError.message}`, "DB_INSERT_ERROR"));
    }

    return res.status(201).json(
      successResponse(dbData, parsed.warning ? { warning: parsed.warning } : undefined)
    );
  } catch (err: any) {
    if (err instanceof DatasetParseError) {
      return res.status(400).json(errorResponse(err.message, "PARSE_ERROR"));
    }
    logger.error({ err: err?.message || err }, "Unexpected dataset upload error");
    return res.status(500).json(errorResponse(err?.message || "Internal server error during upload.", "UPLOAD_FAILED"));
  }
});

// POST /api/v1/datasets/:id/cleanse — Real deterministic server-side data cleaning over stored dataset rows
datasetsRouter.post("/:id/cleanse", async (req, res) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;
    const strategy = String(req.body?.strategy || "impute_mean");

    const authHeader = req.headers.authorization;
    const userClient = getUserSupabaseClient(authHeader);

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
    logger.error({ err }, "Dataset cleanse error");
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
    const userClient = getUserSupabaseClient(authHeader);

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
        logger.warn({ err: uploadError.message }, "Save cleaned dataset storage upload warning");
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
      logger.error({ err: updateError }, "Save cleaned dataset database update error");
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
    logger.error({ err }, "Save cleaned dataset unexpected error");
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
    const userClient = getUserSupabaseClient(authHeader);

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
    logger.error({ err }, "Dataset virtual rows error");
    return res.status(500).json({ success: false, error: err.message || "Internal server error" });
  }
});
