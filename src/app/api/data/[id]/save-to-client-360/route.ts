import { NextResponse } from "next/server";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { crmReadScopes } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";
import { withRealtime } from "@/lib/realtime/publish";
import { hasUserPermission } from "@/lib/rbac";
import { canManageDataRecord } from "@/lib/work-permissions";

async function POSTHandler(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;

  try {
    if (!hasUserPermission(user, "companies:read") || !hasUserPermission(user, "companies:write")) {
      throw new ApiError("You do not have permission to save to Client 360.", 403);
    }

    const { id } = await context.params;
    const company = await prisma.$transaction(async tx => {
      const scope = await crmReadScopes(user, tx);
      const record = await tx.dataRecord.findFirst({
        where: { id, ownerId: scope.ownerIds, company: scope.sheetCompany },
        select: { companyId: true, ownerId: true },
      });
      if (!record) throw new ApiError("Data record not found.", 404);
      if (!canManageDataRecord(user, record.ownerId, scope.ownerIds?.in)) {
        throw new ApiError("You cannot manage this Data record.", 403);
      }
      const company = await tx.company.findFirst({
        where: { id: record.companyId, AND: [scope.company] },
        select: { id: true, client360Visible: true, assignedStaffId: true },
      });
      if (!company) throw new ApiError("Company not found.", 404);
      if (!company.client360Visible) {
        await tx.company.update({
          where: { id: company.id, AND: [scope.company] },
          data: { client360Visible: true },
        });
      }
      return { id: company.id, assignedStaffId: company.assignedStaffId };
    });
    return NextResponse.json({ company });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("companies", POSTHandler);
