import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireAuth } from "@/lib/auth";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ROWS = 2000;

const FIELD_PATTERNS: Record<string, RegExp> = {
  companyName: /^(company|company\s*name|organization|org|business|account|firm)$/i,
  contactName: /^(contact|contact\s*name|person|full\s*name|name|poc)$/i,
  phone: /^(phone|mobile|cell|telephone|tel|contact\s*no|phone\s*number|whatsapp)$/i,
  email: /^(email|e-mail|email\s*address|mail)$/i,
  city: /^(city|location|town|place)$/i,
  industry: /^(industry|sector|vertical|domain)$/i,
  source: /^(source|lead\s*source|channel|origin)$/i,
  consentStatus: /^(consent|consent\s*status|opt\s*in|permission)$/i,
  notes: /^(notes|note|comments|remarks|description)$/i,
};

export async function POST(request: Request) {
  const { errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please upload an Excel or CSV file." }, { status: 400 });
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 5 MB size limit." },
        { status: 400 }
      );
    }

    const lowerName = file.name.toLowerCase();
    if (
      !lowerName.endsWith(".xlsx") &&
      !lowerName.endsWith(".xls") &&
      !lowerName.endsWith(".csv")
    ) {
      return NextResponse.json(
        { error: "Only .xlsx, .xls, and .csv files are supported." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return NextResponse.json({ error: "The uploaded file has no sheets." }, { status: 400 });
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
      raw: false,
    });

    if (rawRows.length === 0) {
      return NextResponse.json({ error: "The uploaded file is empty." }, { status: 400 });
    }

    if (rawRows.length > MAX_ROWS) {
      return NextResponse.json(
        { error: `Maximum ${MAX_ROWS} rows per import. File has ${rawRows.length} rows.` },
        { status: 400 }
      );
    }

    const headers = Object.keys(rawRows[0]);
    const suggestedMapping: Record<string, string> = {};
    for (const [crmField, regex] of Object.entries(FIELD_PATTERNS)) {
      const match = headers.find((h) => regex.test(h.trim()));
      if (match) suggestedMapping[crmField] = match;
    }

    const rows = rawRows.map((r) => {
      const obj: Record<string, string> = {};
      for (const h of headers) {
        obj[h] = String(r[h] ?? "").trim();
      }
      return obj;
    });

    return NextResponse.json({
      fileName: file.name,
      totalRows: rows.length,
      headers,
      suggestedMapping,
      rows,
    });
  } catch (error) {
    console.error("[Import Parse Error]:", error);
    return NextResponse.json(
      { error: "Failed to parse file. Ensure it is a valid Excel or CSV file." },
      { status: 400 }
    );
  }
}
