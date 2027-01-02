import { canRemovePipelineRecord, forbiddenResponse } from "@/lib/rbac";
import { Prisma } from "@prisma/client";
import { retryTransactionConflict } from "@/lib/retry-transaction-conflict";
import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertWorkOwner, assertScopedAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { leadSchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const scope = await crmReadScopes(user);
    const lead = await prisma.lead.findUnique({
      where: { id, AND: [scope.lead] },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        convertedEnquiry: {
          where: scope.enquiry,
          select: { id: true, title: true, stage: true, companyId: true },
        },
        activities: {
          where: scope.activity,
          orderBy: { occurredAt: "desc" },
          include: {
            staff: { select: { id: true, name: true, role: true } },
          },
        },
      },
    });

    if (!lead) {
      return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    }

    return NextResponse.json({ lead });
  } catch (error) {
    return handleApiError(error);
  }
}

async function PATCHHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const stageOnly = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 1 && "status" in body;
    const stage = stageOnly ? leadSchema.pick({ status: true }).required().parse(body).status : undefined;
    const parsed = stageOnly ? null : leadSchema.parse(body);

    const lead = await retryTransactionConflict(() => prisma.$transaction(async (tx) => {
      const scope = await crmReadScopes(user, tx);
      const where = { id, AND: [scope.lead] };
      const existing = await tx.lead.findUnique({ where });
      if (!existing) throw new ApiError("Lead not found.", 404);
      assertWorkOwner(user, existing.assignedStaffId);
      if (parsed) await assertScopedAssignment(user, parsed.assignedStaffId, existing.assignedStaffId, tx);
      const nextStatus = stage ?? parsed?.status ?? existing.status;
      if (nextStatus === "CONVERTED" && !existing.convertedEnquiryId) {
        throw new ApiError("Use Convert to Enquiry to convert this lead.");
      }
      const updated = await tx.lead.update({
        where: { ...where, assignedStaffId: existing.assignedStaffId, status: existing.status },
        data: {
          ...(parsed ? {
            companyName: parsed.companyName,
            contactName: parsed.contactName,
            jobTitle: parsed.jobTitle || null,
            email: parsed.email || null,
            phone: parsed.phone || null,
            whatsappNumber: parsed.whatsappNumber || null,
            city: parsed.location?.city || parsed.city || null,
            industry: parsed.industry || null,
            source: parsed.source,
            ...(parsed.service !== undefined || parsed.location ? { profile: {
              ...(existing.profile && typeof existing.profile === "object" && !Array.isArray(existing.profile) ? existing.profile : {}),
              ...(parsed.service !== undefined ? { service: parsed.service } : {}),
              ...(parsed.location ? { location: parsed.location } : {}),
            } } : {}),
            notes: parsed.notes || null,
            assignedStaffId: parsed.assignedStaffId === undefined ? existing.assignedStaffId : parsed.assignedStaffId || null,
          } : {}),
          status: existing.convertedEnquiryId ? "CONVERTED" : nextStatus,
        },
        include: {
          assignedStaff: { select: { id: true, name: true, role: true } },
          _count: { select: { activities: { where: scope.activity } } },
        },
      });
      if (updated.status !== existing.status) await tx.activity.create({ data: {
        type: "STAGE_CHANGE", summary: `Lead stage moved from ${existing.status} to ${updated.status}.`,
        fromStage: existing.status, toStage: updated.status, staffId: user.id,
        companyId: updated.companyId, leadId: updated.id,
      } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 }));

    return NextResponse.json({ lead });
  } catch (error) {
    return handleApiError(error);
  }
}

async function DELETEHandler(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("leads:delete");
  if (errorResponse) return errorResponse;
  if (!canRemovePipelineRecord(user) || !user.organizationId) return forbiddenResponse();

  try {
    const { id } = await context.params;
    await prisma.lead.delete({ where: { id, organizationId: user.organizationId, AND: [(await crmReadScopes(user)).lead] } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("leads", PATCHHandler);
export const DELETE = withRealtime("leads", DELETEHandler);
