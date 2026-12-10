import { withRealtime } from "@/lib/realtime/publish";
import { ensureRepeatLead } from "@/lib/sales-flow";
import { crmReadScopes } from "@/lib/org-access";
import { assertScopedAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { enquirySchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("enquiries:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const stage = searchParams.get("stage")?.trim() || "";
    const ownerId = searchParams.get("ownerId")?.trim() || "";
    const companyId = searchParams.get("companyId")?.trim() || "";

    const scope = await crmReadScopes(user);
    const where: Prisma.EnquiryWhereInput = { AND: [scope.enquiry] };
    // The active pipeline excludes both first-time and repeat-project conversions.
    // Keep history available to other callers and direct enquiry links.
    if (searchParams.get("unconverted") === "true") {
      where.client = null;
      where.handoffs = { none: {} };
    }
    if (stage) where.stage = enquirySchema.shape.stage.parse(stage);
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
            address: true, state: true, postalCode: true, country: true, latitude: true, longitude: true,
            client: { where: scope.client, select: { id: true, clientCode: true } },
          },
        },
        contact: { select: { id: true, name: true, phone: true, email: true } },
        owner: { select: { id: true, name: true, role: true } },
        client: { where: scope.client, select: { id: true, clientCode: true } },
        handoffs: { where: { AND: [scope.handoff, { client: scope.client }] }, take: 1, orderBy: { createdAt: "asc" }, select: { client: { select: { id: true, clientCode: true } } } },
        _count: { select: { activities: { where: scope.activity } } },
      },
    });

    return NextResponse.json({ enquiries: enquiries.map((enquiry) => ({
      ...enquiry, client: enquiry.client ?? enquiry.handoffs[0]?.client ?? null,
    })) });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("enquiries:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = enquirySchema.parse(body);
    await assertScopedAssignment(user, parsed.ownerId || user.id);

    const enquiry = await prisma.$transaction(async (tx) => {
      const scope = await crmReadScopes(user, tx);
      const company = await tx.company.findUnique({ where: { id: parsed.companyId, AND: [scope.company] }, select: { id: true } });
      if (!company) throw new ApiError("Company not found.", 404);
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

      if (created.stage === "REPEAT") await ensureRepeatLead(tx, created, user.id);
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return NextResponse.json({ enquiry }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("enquiries", POSTHandler);
