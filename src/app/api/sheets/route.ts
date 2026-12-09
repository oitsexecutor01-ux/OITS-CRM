import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { googleSheetsConfig } from "@/lib/google-sheets";
import { spreadsheetIdFromInput } from "@/lib/google-sheets-data";
import { accessibleOwnerIds, canManageConnection, sheetReadScope } from "@/lib/org-access";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.orgRole && user.role !== "FOUNDER_ADMIN") return NextResponse.json({ error: "Ask your GM to set up your team account." }, { status: 403 });
  try {
    const where = await sheetReadScope(user);
    const teamIds = user.orgRole === "GENERAL_MANAGER" ? await accessibleOwnerIds(user) : [];
    const [connections, assignees] = await Promise.all([
      prisma.googleSheetConnection.findMany({
        where, orderBy: { createdAt: "asc" }, select: {
          id: true, spreadsheetId: true, title: true, enabled: true, lastSyncedAt: true, lastError: true, lockUntil: true,
          ownerId: true, owner: { select: { name: true } },
          categories: { orderBy: { position: "asc" }, select: { id: true, sheetId: true, name: true, rowCount: true, removedCount: true, sourceRemoved: true, lastSyncedAt: true } },
        },
      }),
      user.orgRole === "GENERAL_MANAGER" ? prisma.user.findMany({
        where: { id: { in: teamIds }, isActive: true, assignedSheet: null },
        select: { id: true, name: true }, orderBy: { name: "asc" },
      }) : Promise.resolve([]),
    ]);
    const config = googleSheetsConfig();
    const ownerIds = connections.flatMap(connection => connection.ownerId ? [connection.ownerId] : []);
    return NextResponse.json({
      connections: connections.map(connection => ({ ...connection, isSyncing: !!connection.enabled && !!connection.lockUntil && connection.lockUntil > new Date(), canManage: canManageConnection(user, connection.ownerId, ownerIds) })),
      assignees, config,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

const saveSchema = z.object({
  spreadsheet: z.string().min(1).max(500), enabled: z.boolean().default(true), ownerId: z.string().min(1).optional(),
}).strict();

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.orgRole && user.role !== "FOUNDER_ADMIN") return NextResponse.json({ error: "Ask your GM to set up your team account." }, { status: 403 });
  try {
    const input = saveSchema.parse(await request.json());
    let spreadsheetId: string;
    try { spreadsheetId = spreadsheetIdFromInput(input.spreadsheet); }
    catch { throw new ApiError("Enter a valid Google Sheets URL or ID."); }

    const ownerIds = user.orgRole === "GENERAL_MANAGER" ? await accessibleOwnerIds(user) : [];
    if (input.ownerId) {
      if (user.orgRole !== "GENERAL_MANAGER" || !ownerIds.includes(input.ownerId) ||
          !(await prisma.user.findFirst({ where: { id: input.ownerId, isActive: true, orgRole: { not: null } }, select: { id: true } }))) {
        throw new ApiError("Choose an active member of your reporting team.", 403);
      }
      const connection = await prisma.googleSheetConnection.create({
        data: { spreadsheetId, ownerId: input.ownerId, title: "Assigned spreadsheet", enabled: false },
      });
      return NextResponse.json({ connection }, { status: 201 });
    }

    const existing = await prisma.googleSheetConnection.findFirst({
      where: { spreadsheetId, AND: [await sheetReadScope(user)] },
    });
    if (existing && canManageConnection(user, existing.ownerId, ownerIds)) {
      const connection = await prisma.googleSheetConnection.update({
        where: { id: existing.id }, data: { enabled: input.enabled, ...(input.enabled ? { lastAttemptAt: null } : { lockToken: null, lockUntil: null }) },
      });
      return NextResponse.json({ connection });
    }
    if (existing || !canManageConnection(user, null, [])) {
      throw new ApiError("Use the Google Sheet assigned to your account by your GM.", 403);
    }
    const connection = await prisma.googleSheetConnection.create({ data: { spreadsheetId, enabled: input.enabled } });
    return NextResponse.json({ connection }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("sheets", POSTHandler);
