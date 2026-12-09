import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { accessibleOwnerIds } from "@/lib/org-access";
import { spreadsheetIdFromInput } from "@/lib/google-sheets-data";

type Context = { params: Promise<{ id: string }> };
const editSchema = z.object({ spreadsheet: z.string().trim().min(1).max(500) }).strict();

async function changeConnection(request: Request, context: Context, remove: boolean) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (user.orgRole !== "GENERAL_MANAGER") {
    return NextResponse.json({ error: "Only the General Manager can edit or delete assigned sheets." }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    let spreadsheetId: string | undefined;
    if (!remove) {
      const input = editSchema.parse(await request.json());
      try { spreadsheetId = spreadsheetIdFromInput(input.spreadsheet); }
      catch { throw new ApiError("Enter a valid Google Sheets URL or ID."); }
    }
    const ownerIds = await accessibleOwnerIds(user);
    await prisma.$transaction(async tx => {
      // Serialize edits with the sync worker's lease claim and commit.
      await tx.$queryRaw`SELECT "id" FROM "GoogleSheetConnection" WHERE "id" = ${id} FOR UPDATE`;
      const connection = await tx.googleSheetConnection.findFirst({
        where: { id, ownerId: { in: ownerIds } },
      });
      if (!connection) throw new ApiError("Assigned spreadsheet not found.", 404);
      if (remove) {
        await tx.googleSheetConnection.delete({ where: { id } });
        return;
      }
      if (connection.spreadsheetId === spreadsheetId) return;
      // Category IDs belong to a specific spreadsheet. CRM records survive this reset.
      await tx.googleSheetCategory.deleteMany({ where: { connectionId: id } });
      await tx.googleSheetConnection.update({
        where: { id },
        data: {
          spreadsheetId, title: "Assigned spreadsheet", enabled: false,
          lastSyncedAt: null, lastAttemptAt: null, lastError: null,
          lockToken: null, lockUntil: null,
        },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return handleApiError(error); }
}

async function PATCHHandler(request: Request, context: Context) {
  return changeConnection(request, context, false);
}

async function DELETEHandler(request: Request, context: Context) {
  return changeConnection(request, context, true);
}

export const PATCH = withRealtime("sheets", PATCHHandler);
export const DELETE = withRealtime("sheets", DELETEHandler);
