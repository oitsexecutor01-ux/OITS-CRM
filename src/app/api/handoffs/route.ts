import { withRealtime } from "@/lib/realtime/publish";
import { assertLinkedWork, assertScopedAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handoffCreateSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("handoffs:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status")?.trim() || "";
    const deliveryOwnerId = searchParams.get("deliveryOwnerId")?.trim() || "";
    const search = searchParams.get("search")?.trim() || "";

    const scope = await crmReadScopes(user);
    const where: Prisma.DeliveryHandoffWhereInput = { AND: [scope.handoff] };
    if (deliveryOwnerId) {
      where.deliveryOwnerId = deliveryOwnerId;
    }

    if (status) where.status = status as Prisma.EnumHandoffStatusFilter;
    if (search) {
      where.OR = [
        { agreedScope: { contains: search, mode: "insensitive" } },
        { acceptedQuoteRef: { contains: search, mode: "insensitive" } },
        { company: { name: { contains: search, mode: "insensitive" } } },
        { client: { clientCode: { contains: search, mode: "insensitive" } } },
      ];
    }

    const handoffs = await prisma.deliveryHandoff.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        client: { select: { id: true, clientCode: true, service: true } },
        company: {
          select: {
            id: true,
            name: true,
            city: true,
            contacts: { where: { company: scope.company }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
          },
        },
        enquiry: { where: scope.enquiry, select: { id: true, title: true } },
        primaryContact: true,
        deliveryOwner: { select: { id: true, name: true, email: true } },
        history: {
          orderBy: { createdAt: "desc" },
          include: { updatedBy: { select: { id: true, name: true } } },
        },
      },
    });

    return NextResponse.json({ handoffs });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("handoffs:assign");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = handoffCreateSchema.parse(body);

    const scope = await crmReadScopes(user);
    const client = await prisma.client.findUnique({
      where: { id: parsed.clientId, AND: [scope.client] },
      include: { company: true },
    });

    if (!client) {
      return NextResponse.json({ error: "Client not found." }, { status: 404 });
    }

    await assertScopedAssignment(user, parsed.deliveryOwnerId || undefined);
    const handoff = await prisma.$transaction(async (tx) => {
      await assertLinkedWork(tx, user, { enquiryId: parsed.enquiryId, contactId: parsed.primaryContactId, clientId: client.id });
      await validateCompanyLinks(tx, { companyId: client.companyId, enquiryId: parsed.enquiryId, contactId: parsed.primaryContactId });
      const created = await tx.deliveryHandoff.create({
        data: {
          clientId: client.id,
          companyId: client.companyId,
          enquiryId: parsed.enquiryId || client.sourceEnquiryId || null,
          primaryContactId: parsed.primaryContactId || client.primaryContactId || null,
          deliveryOwnerId: parsed.deliveryOwnerId || null,
          createdById: user.id,
          agreedScope: parsed.agreedScope,
          acceptedQuoteRef: parsed.acceptedQuoteRef || client.acceptedQuoteRef || null,
          kickoffDate: parsed.kickoffDate ? new Date(parsed.kickoffDate) : client.kickoffDate,
          targetDeliveryDate: parsed.targetDeliveryDate
            ? new Date(parsed.targetDeliveryDate)
            : client.targetDeliveryDate,
          handoffNotes: parsed.handoffNotes || null,
          status: parsed.deliveryOwnerId ? "IN_PROGRESS" : "PENDING_HANDOFF",
        },
      });

      await tx.handoffHistory.create({
        data: {
          handoffId: created.id,
          status: created.status,
          note: parsed.handoffNotes || "Delivery handoff created.",
          updatedById: user.id,
        },
      });

      await tx.activity.create({
        data: {
          type: "NOTE",
          summary: `Delivery handoff created for ${client.company.name} (${client.clientCode}).`,
          outcome: `Quote Ref: ${created.acceptedQuoteRef || "N/A"}`,
          staffId: user.id,
          companyId: client.companyId,
          clientId: client.id,
          enquiryId: created.enquiryId,
        },
      });

      return created;
    });

    return NextResponse.json({ handoff }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("handoffs", POSTHandler);
