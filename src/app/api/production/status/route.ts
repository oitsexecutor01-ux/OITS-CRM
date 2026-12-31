import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import {
  getFeatureLaunchAccessForUser,
  getProductionAccessForUser,
  PRODUCTION_WORKSPACE_READY,
  SOCIAL_MEDIA_FEATURE_KEY,
  STOCK_MANAGEMENT_FEATURE_KEY,
} from "@/lib/feature-launch";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const [access, socialMediaAccess, stockManagementAccess] = await Promise.all([
      getProductionAccessForUser(user),
      getFeatureLaunchAccessForUser(SOCIAL_MEDIA_FEATURE_KEY, user),
      getFeatureLaunchAccessForUser(STOCK_MANAGEMENT_FEATURE_KEY, user),
    ]);
    return NextResponse.json(
      {
        launchedForUser: access.launchedForUser,
        hasRolePermission: access.hasRolePermission,
        canAccess: access.canAccess,
        canWrite: PRODUCTION_WORKSPACE_READY && access.canWrite,
        socialMediaCanAccess: socialMediaAccess.canAccess,
        stockManagementCanAccess: stockManagementAccess.canAccess,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
