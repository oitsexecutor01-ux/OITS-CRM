import { assertAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { enquirySchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { errorResponse } = await requireAuth("enquiries:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const stage = searchParams.get("stage")?.trim() || "";
    const ownerId = searchParams.get("ownerId")?.trim() || "";
    const companyId = searchParams.get("companyId")?.trim() || "";

    const where: Prisma.EnquiryWhereInput = {};
    if (stage) where.stage = stage as Prisma.EnumEnquiryStageFilter;
    if (ownerId) where.ownerId = ownerId;
    if (companyId) where.companyId = companyId;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { service: { contains: search, mode: "insensitive" } },
        { requirement: { contains: search, mode: "insensitive" } },
        { company: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const enquiries = await prisma.enquiry.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        company: {
          select: {
            id: true,
            name: true,
            city: true,
            client: { select: { id: true, clientCode: true } },
          },
        },
        contact: { select: { id: true, name: true, phone: true, email: true } },
        owner: { select: { id: true, name: true, role: true } },
        client: { select: { id: true, clientCode: true } },
        handoffs: { take: 1, orderBy: { createdAt: "asc" }, select: { client: { select: { id: true, clientCode: true } } } },
        _count: { select: { activities: true } },
      },
    });

    return NextResponse.json({ enquiries: enquiries.map((enquiry) => ({
      ...enquiry, client: enquiry.client ?? enquiry.handoffs[0]?.client ?? null,
    })) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("enquiries:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = enquirySchema.parse(body);
    assertAssignment(user, parsed.ownerId || user.id);

    const enquiry = await prisma.$transaction(async (tx) => {
      await validateCompanyLinks(tx, parsed);
      const created = await tx.enquiry.create({
        data: {
          title: parsed.title,
          service: parsed.service,
          requirement: parsed.requirement,
          quotedAmount: parsed.quotedAmount ?? null,
          currency: parsed.currency,
          stage: parsed.stage,
          expectedDecisionDate: parsed.expectedDecisionDate
            ? new Date(parsed.expectedDecisionDate)
            : null,
          notes: parsed.notes || null,
          lostReason: parsed.lostReason || null,
          companyId: parsed.companyId,
          contactId: parsed.contactId || null,
          ownerId: parsed.ownerId || user.id,
        },
        include: {
          company: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true, role: true } },
        },
      });

      await tx.activity.create({
        data: {
          type: "STAGE_CHANGE",
          summary: `Enquiry "${created.title}" created in stage ${created.stage}.`,
          outcome: `Service: ${created.service}`,
          toStage: created.stage,
          staffId: user.id,
          companyId: created.companyId,
          contactId: created.contactId,
          enquiryId: created.id,
        },
      });

      return created;
    });

    return NextResponse.json({ enquiry }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
