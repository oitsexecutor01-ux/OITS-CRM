import { assertWorkOwner, assertAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { enquirySchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

const patchEnquirySchema = enquirySchema.partial().extend({
  stage: z
    .enum(["NEW", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "WON", "LOST"])
    .optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireAuth("enquiries:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const enquiry = await prisma.enquiry.findUnique({
      where: { id },
      include: {
        company: {
          include: {
            contacts: true,
            client: { select: { id: true, clientCode: true, status: true } },
          },
        },
        contact: true,
        owner: { select: { id: true, name: true, email: true, role: true } },
        client: { select: { id: true, clientCode: true, convertedAt: true } },
        handoffs: { take: 1, orderBy: { createdAt: "asc" }, select: { client: { select: { id: true, clientCode: true, convertedAt: true } } } },
        sourceLead: { select: { id: true, source: true, contactName: true } },
        activities: {
          orderBy: { occurredAt: "desc" },
          include: {
            staff: { select: { id: true, name: true, role: true } },
            contact: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!enquiry) {
      return NextResponse.json({ error: "Enquiry not found." }, { status: 404 });
    }

    return NextResponse.json({ enquiry: {
      ...enquiry, client: enquiry.client ?? enquiry.handoffs[0]?.client ?? null,
    } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("enquiries:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = patchEnquirySchema.parse(body);

    const existing = await prisma.enquiry.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Enquiry not found." }, { status: 404 });
    }

    assertWorkOwner(user, existing.ownerId);
    assertAssignment(user, parsed.ownerId, existing.ownerId);

    const updated = await prisma.$transaction(async (tx) => {
      await validateCompanyLinks(tx, {
        companyId: parsed.companyId ?? existing.companyId,
        contactId: parsed.contactId === undefined ? existing.contactId : parsed.contactId,
      });
      const data: Record<string, unknown> = {};
      if (parsed.title !== undefined) data.title = parsed.title;
      if (parsed.service !== undefined) data.service = parsed.service;
      if (parsed.requirement !== undefined) data.requirement = parsed.requirement;
      if (parsed.quotedAmount !== undefined) data.quotedAmount = parsed.quotedAmount;
      if (parsed.currency !== undefined) data.currency = parsed.currency;
      if (parsed.stage !== undefined) data.stage = parsed.stage;
      if (parsed.expectedDecisionDate !== undefined) {
        data.expectedDecisionDate = parsed.expectedDecisionDate
          ? new Date(parsed.expectedDecisionDate)
          : null;
      }
      if (parsed.notes !== undefined) data.notes = parsed.notes || null;
      if (parsed.lostReason !== undefined) data.lostReason = parsed.lostReason || null;
      if (parsed.companyId !== undefined) data.companyId = parsed.companyId;
      if (parsed.contactId !== undefined) data.contactId = parsed.contactId || null;
      if (parsed.ownerId !== undefined) data.ownerId = parsed.ownerId || null;

      const enquiry = await tx.enquiry.update({
        where: { id },
        data,
        include: {
          company: {
            select: {
              id: true,
              name: true,
              city: true,
              client: { select: { id: true, clientCode: true } },
            },
          },
          contact: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true, role: true } },
          client: { select: { id: true, clientCode: true } },
          _count: { select: { activities: true } },
        },
      });

      if (parsed.stage && parsed.stage !== existing.stage) {
        await tx.activity.create({
          data: {
            type: "STAGE_CHANGE",
            summary: `Stage moved from ${existing.stage} to ${parsed.stage}.`,
            outcome:
              parsed.stage === "LOST" && parsed.lostReason
                ? `Reason: ${parsed.lostReason}`
                : `Updated by ${user.name}`,
            fromStage: existing.stage,
            toStage: parsed.stage,
            staffId: user.id,
            companyId: enquiry.companyId,
            contactId: enquiry.contactId,
            enquiryId: enquiry.id,
          },
        });
      }

      return enquiry;
    });

    return NextResponse.json({ enquiry: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireAuth("enquiries:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await prisma.enquiry.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
