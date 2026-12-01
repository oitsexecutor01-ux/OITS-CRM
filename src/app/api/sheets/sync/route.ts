import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { forbiddenResponse } from "@/lib/rbac";
import { handleApiError } from "@/lib/api-helpers";
import { SheetSyncError, syncGoogleSheet } from "@/lib/google-sheets";
export const maxDuration = 300;
export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (user.role !== "FOUNDER_ADMIN") return forbiddenResponse("Only admins can run Google Sheets sync.");
  try {
    const { connectionId } = z.object({ connectionId: z.string().min(1).max(100) }).strict().parse(await request.json());
    return NextResponse.json(await syncGoogleSheet(connectionId));
  } catch (error) {
    if (error instanceof SheetSyncError) return NextResponse.json({ error: error.message }, { status: error.status });
    return handleApiError(error);
  }
}
