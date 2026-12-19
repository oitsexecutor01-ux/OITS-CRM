import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { getProductionAccessForUser, PRODUCTION_WORKSPACE_READY } from "@/lib/feature-launch";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const access = await getProductionAccessForUser(user);
    return NextResponse.json(
      {
        launchedForUser: access.launchedForUser,
        hasRolePermission: access.hasRolePermission,
        canAccess: access.canAccess,
        canWrite: PRODUCTION_WORKSPACE_READY && access.canWrite,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
