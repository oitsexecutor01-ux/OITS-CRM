import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";
import { forbiddenResponse } from "@/lib/rbac";
import { googleSheetsConfig } from "@/lib/google-sheets";
import { spreadsheetIdFromInput } from "@/lib/google-sheets-data";

export async function GET() {
  const { user, errorResponse } = await requireAuth("companies:read");
  if (errorResponse) return errorResponse;
  if (user.role !== "FOUNDER_ADMIN") return forbiddenResponse("Sheet categories are currently available to admins only.");
  try {
    const connections = await prisma.googleSheetConnection.findMany({ orderBy: { createdAt: "asc" }, include: {
      categories: { orderBy: { position: "asc" }, select: { id: true, sheetId: true, name: true, rowCount: true, removedCount: true, sourceRemoved: true, lastSyncedAt: true } },
    } });
    const config = googleSheetsConfig();
    return NextResponse.json({ connections, config: { configured: config.configured, email: config.email } });
  } catch (error) { return handleApiError(error); }
}

const saveSchema = z.object({ spreadsheet: z.string().min(1).max(500), enabled: z.boolean().default(true) }).strict();
export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (user.role !== "FOUNDER_ADMIN") return forbiddenResponse("Only admins can configure Google Sheets.");
  try {
    const input = saveSchema.parse(await request.json());
    let spreadsheetId: string;
    try { spreadsheetId = spreadsheetIdFromInput(input.spreadsheet); }
    catch { return NextResponse.json({ error: "Enter a valid Google Sheets URL or ID." }, { status: 400 }); }
    const connection = await prisma.googleSheetConnection.upsert({
      where: { spreadsheetId }, create: { spreadsheetId, enabled: input.enabled },
      update: { enabled: input.enabled },
    });
    return NextResponse.json({ connection });
  } catch (error) { return handleApiError(error); }
}
