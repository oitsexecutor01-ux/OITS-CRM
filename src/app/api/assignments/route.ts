import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { assignmentSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("assignments:manage");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = assignmentSchema.parse(body);
    const scope = await crmReadScopes(user);

    const assignee = await prisma.user.findUnique({
      where: { id: parsed.assignedToId, AND: [{ id: scope.ownerIds }] },
      select: { id: true, name: true, isActive: true },
    });

    if (!assignee || !assignee.isActive) {
      return NextResponse.json(
        { error: "Target staff member not found or inactive." },
        { status: 404 }
      );
    }

    if (parsed.targetType === "LEAD") {
      const lead = await prisma.lead.findUnique({
        where: { id: parsed.targetId, AND: [scope.lead] },
        include: { assignedStaff: { select: { name: true } } },
      });
      if (!lead) {
        return NextResponse.json({ error: "Lead not found." }, { status: 404 });
      }

      const prevOwner = lead.assignedStaff?.name || "Unassigned";
      const updated = await prisma.$transaction(async (tx) => {
        const l = await tx.lead.update({
          where: { id: lead.id },
          data: { assignedStaffId: assignee.id },
          include: { assignedStaff: { select: { id: true, name: true, role: true } } },
        });

        await tx.activity.create({
          data: {
            type: "NOTE",
            summary: `Lead ownership changed from ${prevOwner} to ${assignee.name} by ${user.name}.`,
            outcome: parsed.note || `Assigned to ${assignee.name}`,
            staffId: user.id,
            leadId: lead.id,
            companyId: lead.companyId,
          },
        });

        return l;
      });

      return NextResponse.json({ lead: updated });
    }

    // ENQUIRY
    const enquiry = await prisma.enquiry.findUnique({
      where: { id: parsed.targetId, AND: [scope.enquiry] },
      include: { owner: { select: { name: true } } },
    });
    if (!enquiry) {
      return NextResponse.json({ error: "Enquiry not found." }, { status: 404 });
    }

    const prevOwner = enquiry.owner?.name || "Unassigned";
    const updated = await prisma.$transaction(async (tx) => {
      const e = await tx.enquiry.update({
        where: { id: enquiry.id },
        data: { ownerId: assignee.id },
        include: { owner: { select: { id: true, name: true, role: true } } },
      });

      await tx.activity.create({
        data: {
          type: "NOTE",
          summary: `Enquiry ownership changed from ${prevOwner} to ${assignee.name} by ${user.name}.`,
          outcome: parsed.note || `Assigned to ${assignee.name}`,
          staffId: user.id,
          companyId: enquiry.companyId,
          enquiryId: enquiry.id,
        },
      });

      return e;
    });

    return NextResponse.json({ enquiry: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
