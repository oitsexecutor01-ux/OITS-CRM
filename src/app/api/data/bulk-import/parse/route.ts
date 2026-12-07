import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { parseBulkFileBytes } from "@/lib/bulk-file-parser";
import { validateBulkFile } from "@/lib/bulk-data-import";

export async function POST(request: Request) {
  const { errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError("Choose an Excel (.xlsx, .xls) or CSV file.");
    try {
      validateBulkFile(file);
      const requestedSheet = form.get("sheetName");
      const headerInput = form.get("headerRow");
      const result = parseBulkFileBytes(
        await file.arrayBuffer(), file.name,
        typeof requestedSheet === "string" ? requestedSheet : undefined,
        headerInput === null ? undefined : Number(headerInput),
      );
      return NextResponse.json(result);
    } catch (error) {
      throw new ApiError(error instanceof Error ? error.message : "Invalid spreadsheet.");
    }
  } catch (error) { return handleApiError(error); }
}
