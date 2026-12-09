import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertWorkOwner, assertScopedAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { leadSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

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
    const parsed = leadSchema.parse(body);

    const scope = await crmReadScopes(user);
    const where = { id, AND: [scope.lead] };
    const existing = await prisma.lead.findUnique({ where });
    if (!existing) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    assertWorkOwner(user, existing.assignedStaffId);
    await assertScopedAssignment(user, parsed.assignedStaffId, existing.assignedStaffId);

    if (parsed.status === "CONVERTED" && !existing.convertedEnquiryId) {
      return NextResponse.json({ error: "Use Convert to Enquiry to convert this lead." }, { status: 400 });
    }

    const lead = await prisma.$transaction(async (tx) => {
      const updated = await tx.lead.update({
        where: { ...where, assignedStaffId: existing.assignedStaffId, status: existing.status },
        data: {
          companyName: parsed.companyName,
          contactName: parsed.contactName,
          jobTitle: parsed.jobTitle || null,
          email: parsed.email || null,
          phone: parsed.phone || null,
          whatsappNumber: parsed.whatsappNumber || null,
          city: parsed.city || null,
          industry: parsed.industry || null,
          source: parsed.source,
          ...(parsed.service !== undefined ? { profile: { ...(existing.profile && typeof existing.profile === "object" && !Array.isArray(existing.profile) ? existing.profile : {}), service: parsed.service } } : {}),
          status: existing.convertedEnquiryId ? "CONVERTED" : parsed.status ?? existing.status,
          notes: parsed.notes || null,
          assignedStaffId: parsed.assignedStaffId === undefined ? existing.assignedStaffId : parsed.assignedStaffId || null,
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
    });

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

  try {
    const { id } = await context.params;
    await prisma.lead.delete({ where: { id, AND: [(await crmReadScopes(user)).lead] } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("leads", PATCHHandler);
export const DELETE = withRealtime("leads", DELETEHandler);
