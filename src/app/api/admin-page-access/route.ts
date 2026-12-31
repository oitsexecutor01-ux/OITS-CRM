import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { isLeadership } from "@/lib/organization";
import { prisma } from "@/lib/prisma";
import {
  adminPageAccessUpdateSchema,
  computeExpiryIso,
  type AdminPageGrant,
} from "@/lib/admin-page-access";
import {
  getAdminPageAccessMap,
  getUserAdminPageAccess,
  saveAdminPageAccessMap,
} from "@/lib/admin-page-access-server";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const isAdmin = isLeadership(user);
    const access = await getUserAdminPageAccess(user);
    if (!isAdmin) {
      return NextResponse.json(
        { isAdmin: false, access },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const grants = await getAdminPageAccessMap(user.organizationId);
    return NextResponse.json(
      { isAdmin: true, access, grants },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    if (!isLeadership(user)) {
      throw new ApiError("Only admins can manage Office Log and Staff Profile access.", 403);
    }

    const body = adminPageAccessUpdateSchema.parse(await request.json());

    const target = await prisma.user.findFirst({
      where: {
        id: body.userId,
        ...(user.organizationId ? { organizationId: user.organizationId } : {}),
      },
      select: { id: true, name: true },
    });
    if (!target) {
      throw new ApiError("Team member not found in your organization.", 404);
    }

    const map = await getAdminPageAccessMap(user.organizationId);
    const current = { ...(map[body.userId] ?? {}) };
    const now = Date.now();

    const grant: AdminPageGrant | null =
      body.action === "revoke"
        ? null
        : {
            expiresAt: computeExpiryIso(body.duration!, body.customDays, now),
            grantedAt: new Date(now).toISOString(),
            grantedById: user.id,
          };

    if (body.page === "office-log" || body.page === "both" || body.page === "all") {
      current.officeLog = grant;
    }
    if (body.page === "staff-profile" || body.page === "both" || body.page === "all") {
      current.staffProfile = grant;
    }
    if (body.page === "billing" || body.page === "all") {
      current.billing = grant;
    }

    if (!current.officeLog && !current.staffProfile && !current.billing) {
      delete map[body.userId];
    } else {
      map[body.userId] = current;
    }

    await saveAdminPageAccessMap(user.organizationId, user.id, map);

    return NextResponse.json({
      isAdmin: true,
      grants: map,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
