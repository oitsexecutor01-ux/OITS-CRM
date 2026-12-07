import * as XLSX from "xlsx";
import { BULK_MAX_ROWS, readBulkTable } from "./bulk-data-import";

export function parseBulkFileBytes(bytes: ArrayBuffer, fileName: string, requestedSheet?: string, headerRow?: number) {
  if (headerRow !== undefined && (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > BULK_MAX_ROWS + 1)) {
    throw new Error("Choose a valid header row number.");
  }
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: "array", raw: true, sheetRows: BULK_MAX_ROWS + 2 });
  } catch {
    throw new Error("Unable to read this file. Save it as a valid Excel or CSV file and try again.");
  }
  const sheetName = requestedSheet ?? workbook.SheetNames[0];
  if (!workbook.SheetNames.includes(sheetName)) throw new Error("Choose a worksheet from this file.");
  const sheet = workbook.Sheets[sheetName];
  const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
  if (range.e.c >= 100 || range.e.r >= BULK_MAX_ROWS + 1) {
    throw new Error(`Use a sheet with up to ${BULK_MAX_ROWS.toLocaleString()} data rows and 100 columns.`);
  }
  const table = readBulkTable(XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1, raw: false, defval: "", blankrows: true, range: { s: { r: 0, c: 0 }, e: range.e },
  }), headerRow);
  return { ...table, fileName: fileName.trim(), sheetName, sheetNames: workbook.SheetNames };
}
