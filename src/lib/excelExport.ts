import ExcelJS from "exceljs";
import Papa from "papaparse";

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports tabular row objects to a downloaded CSV file (RFC-4180 compliant via PapaParse).
 */
export function exportRowsToCsv(rows: Record<string, any>[], filename: string): void {
  const csv = Papa.unparse(rows || []);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const safeName = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  triggerBrowserDownload(blob, safeName);
}

/**
 * Exports one or more named sheets to a real .xlsx workbook using ExcelJS (replaces legacy SheetJS/xlsx).
 */
export async function exportSheetsToExcel(
  sheets: Array<{ name: string; rows: Record<string, any>[] }>,
  filename: string
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Vivexa Analytics";
  workbook.created = new Date();

  for (const sheetSpec of sheets) {
    const safeSheetName = (sheetSpec.name || "Sheet1").replace(/[\\/*?:[\]]/g, "_").slice(0, 31);
    const worksheet = workbook.addWorksheet(safeSheetName);
    const rows = sheetSpec.rows || [];
    if (rows.length > 0) {
      const headerSet = new Set<string>();
      for (const row of rows) {
        Object.keys(row || {}).forEach((k) => headerSet.add(k));
      }
      const headers = Array.from(headerSet);
      worksheet.columns = headers.map((header) => ({ header, key: header, width: 18 }));
      for (const row of rows) {
        worksheet.addRow(row);
      }
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true };
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const safeName = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  triggerBrowserDownload(blob, safeName);
}

/**
 * Normalizes an ExcelJS cell value to a clean JS primitive.
 */
function normalizeExcelCellValue(val: ExcelJS.CellValue): any {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined) return normalizeExcelCellValue(val.result as any);
    if ("text" in val && typeof val.text === "string") return val.text;
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((part: any) => part?.text || "").join("");
    }
    if ("hyperlink" in val && "text" in val) return String((val as any).text || (val as any).hyperlink);
    return String(val);
  }
  return val;
}

/**
 * Parses an .xlsx ArrayBuffer into sheet names + 2D grid rows using ExcelJS.
 */
export async function parseExcelArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<{ sheetNames: string[]; selectedSheet: string; grid: any[][] }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  if (!workbook.worksheets || workbook.worksheets.length === 0) {
    throw new Error(`Excel file '${fileName}' contains no worksheets.`);
  }

  const sheetNames = workbook.worksheets.map((ws) => ws.name);
  let selectedSheet = sheetNames[0];
  let grid: any[][] = [];

  for (const ws of workbook.worksheets) {
    const rows2D: any[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      rows2D.push(values.map((v) => normalizeExcelCellValue(v)));
    });
    if (rows2D.length > 0) {
      selectedSheet = ws.name;
      grid = rows2D;
      break;
    }
  }

  if (grid.length === 0) {
    throw new Error(`Excel worksheet '${selectedSheet}' in '${fileName}' is empty.`);
  }

  return { sheetNames, selectedSheet, grid };
}
