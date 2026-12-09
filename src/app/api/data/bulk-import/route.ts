import { withRealtime } from "@/lib/realtime/publish";
import { dataFolders } from "@/lib/data-folders";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { hasUserPermission } from "@/lib/rbac";
import { analyzeBulkRows, BULK_BATCH_SIZE, bulkRequestSchema } from "@/lib/bulk-data-import";
import { bulkDuplicateIndex, commitBulkData, bulkImportCampaign, campaignImportFolderId } from "@/lib/bulk-data-import-server";

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;
  if (!hasUserPermission(user, "leads:write")) return NextResponse.json({ error: "You cannot add Data records." }, { status: 403 });
  try {
    const input = bulkRequestSchema.extend({ action: z.enum(["PREVIEW", "COMMIT"]) }).parse(await request.json());
    if (!input.folderId && !input.campaignId) throw new ApiError("Choose a folder before importing.");
    if (new Set(input.rows.map(row => row.rowNumber)).size !== input.rows.length) throw new ApiError("Row numbers must be unique.");
    if (input.action === "PREVIEW") {
      if (input.campaignId) await bulkImportCampaign(user, input.campaignId);
      if (input.folderId && !await dataFolders().findFirst({ where: { id: input.folderId, ownerId: user.id } })) throw new ApiError("Choose one of your own folders before importing.", 404);
      const folderId = input.folderId || (input.campaignId ? campaignImportFolderId(input.campaignId, user.id) : undefined);
      return NextResponse.json({ rows: analyzeBulkRows(input.rows, await bulkDuplicateIndex(user, undefined, input.reuseExisting, folderId)) });
    }
    if (input.rows.length > BULK_BATCH_SIZE) throw new ApiError(`Send at most ${BULK_BATCH_SIZE} rows in each import batch.`);
    // Only validated values are used. Preview flags, IDs and requested updates
    // supplied by the browser have no authority here. Existing companies are
    // reused only after a server-side access check and are never overwritten.
    return NextResponse.json(await commitBulkData(user, input.fileName, input.rows, input.folderId, input.reuseExisting, input.campaignId), { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("data", POSTHandler);
