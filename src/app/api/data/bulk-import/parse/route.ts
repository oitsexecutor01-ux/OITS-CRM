import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { BULK_MAX_BYTES, BULK_MAX_ROWS, readBulkTable } from "@/lib/bulk-data-import";

export async function POST(request: Request) {
  const { errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !/\.(xlsx|xls|csv)$/i.test(file.name)) throw new ApiError("Choose an Excel (.xlsx, .xls) or CSV file.");
    if (!file.size || file.size > BULK_MAX_BYTES) throw new ApiError("Choose a non-empty file up to 5 MB.");
    const requestedSheet = form.get("sheetName");
    const headerInput = form.get("headerRow");
    const headerRow = headerInput === null ? undefined : Number(headerInput);
    if (headerRow !== undefined && (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > BULK_MAX_ROWS + 1)) throw new ApiError("Choose a valid header row number.");
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer", raw: true, sheetRows: BULK_MAX_ROWS + 2 });
    } catch { throw new ApiError("Unable to read this file. Save it as a valid Excel or CSV file and try again."); }
    const sheetName = typeof requestedSheet === "string" ? requestedSheet : workbook.SheetNames[0];
    if (!workbook.SheetNames.includes(sheetName)) throw new ApiError("Choose a worksheet from this file.");
    const sheet = workbook.Sheets[sheetName];
    const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
    if (range.e.c >= 100 || range.e.r >= BULK_MAX_ROWS + 1) throw new ApiError(`Use a sheet with up to ${BULK_MAX_ROWS.toLocaleString()} data rows and 100 columns.`);
    let table;
    try { table = readBulkTable(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true, range: { s: { r: 0, c: 0 }, e: range.e } }), headerRow); }
    catch (error) { throw new ApiError(error instanceof Error ? error.message : "Invalid spreadsheet."); }
    return NextResponse.json({ ...table, fileName: file.name, sheetName, sheetNames: workbook.SheetNames });
  } catch (error) { return handleApiError(error); }
}
