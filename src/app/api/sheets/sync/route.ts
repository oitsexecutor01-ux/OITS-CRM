import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { accessibleOwnerIds, canManageConnection, sheetReadScope } from "@/lib/org-access";
import { handleApiError } from "@/lib/api-helpers";
import { SheetSyncError, syncGoogleSheet } from "@/lib/google-sheets";
export const maxDuration = 300;
async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.orgRole && user.role !== "FOUNDER_ADMIN") return NextResponse.json({ error: "Ask your GM to set up your team account." }, { status: 403 });
  try {
    const { connectionId } = z.object({ connectionId: z.string().min(1).max(100) }).strict().parse(await request.json());
    const connection = await prisma.googleSheetConnection.findFirst({ where: { id: connectionId, AND: [await sheetReadScope(user)] }, select: { ownerId: true } });
    const ownerIds = user.orgRole === "GENERAL_MANAGER" ? await accessibleOwnerIds(user) : [];
    if (!connection || !canManageConnection(user, connection.ownerId, ownerIds)) {
      return NextResponse.json({ error: "Spreadsheet not found." }, { status: 404 });
    }
    return NextResponse.json(await syncGoogleSheet(connectionId));
  } catch (error) {
    if (error instanceof SheetSyncError) {
      if (error.code === "SYNC_IN_PROGRESS") return NextResponse.json({ status: "RUNNING", message: error.message }, { status: 202 });
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return handleApiError(error);
  }
}

export const POST = withRealtime("sheets", POSTHandler);
