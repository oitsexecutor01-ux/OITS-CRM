import { assertWorkOwner, assertAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { leadSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        convertedEnquiry: {
          select: { id: true, title: true, stage: true, companyId: true },
        },
        activities: {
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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = leadSchema.parse(body);

    const existing = await prisma.lead.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    assertWorkOwner(user, existing.assignedStaffId);
    assertAssignment(user, parsed.assignedStaffId, existing.assignedStaffId);

    if (parsed.status === "CONVERTED" && !existing.convertedEnquiryId) {
      return NextResponse.json({ error: "Use Convert to Enquiry to convert this lead." }, { status: 400 });
    }

    const lead = await prisma.lead.update({
      where: { id },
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
        status: existing.convertedEnquiryId ? "CONVERTED" : parsed.status ?? existing.status,
        notes: parsed.notes || null,
        assignedStaffId: parsed.assignedStaffId === undefined ? existing.assignedStaffId : parsed.assignedStaffId || null,
      },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        _count: { select: { activities: true } },
      },
    });

    return NextResponse.json({ lead });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireAuth("leads:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await prisma.lead.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
