import { withRealtime } from "@/lib/realtime/publish";
import { assertLinkedWork } from "@/lib/work-access";
import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { updateClientSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("clients:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const scope = await crmReadScopes(user);
    const client = await prisma.client.findFirst({
      where: { id, AND: [scope.client] },
      include: {
        company: {
          include: {
            assignedStaff: { select: { id: true, name: true, email: true } },
            contacts: { include: { branch: true }, where: { company: scope.company }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
            enquiries: {
              where: scope.enquiry,
              orderBy: { updatedAt: "desc" },
              include: {
                quotations: {
                  where: scope.quotation,
                  orderBy: { createdAt: "desc" },
                  select: { id: true, quoteRef: true, amount: true, currency: true, status: true, acceptedAt: true },
                },
              },
            },
          },
        },
        sourceEnquiry: {
          where: scope.enquiry,
          include: {
            quotations: {
              where: scope.quotation,
              orderBy: { createdAt: "desc" },
            },
          },
        },
        convertedBy: { select: { id: true, name: true } },
        handoffs: {
          where: scope.handoff,
          orderBy: { createdAt: "desc" },
          include: {
            deliveryOwner: { select: { id: true, name: true, email: true } },
            primaryContact: true,
            history: {
              orderBy: { createdAt: "desc" },
              include: { updatedBy: { select: { id: true, name: true } } },
            },
          },
        },
        activities: {
          where: scope.activity,
          orderBy: { occurredAt: "desc" },
          include: {
            staff: { select: { id: true, name: true, role: true } },
            contact: { select: { id: true, name: true } },
            enquiry: { where: scope.enquiry, select: { id: true, title: true } },
          },
        },
      },
    });

    if (!client) {
      return NextResponse.json({ error: "Client not found." }, { status: 404 });
    }

    return NextResponse.json({ client });
  } catch (error) {
    return handleApiError(error);
  }
}

async function PATCHHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("clients:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateClientSchema.parse(body);

    const data: Record<string, unknown> = {};
    if (parsed.status !== undefined) data.status = parsed.status;
    if (parsed.service !== undefined) data.service = parsed.service;
    if (parsed.agreedScope !== undefined) data.agreedScope = parsed.agreedScope || null;
    if (parsed.acceptedQuoteRef !== undefined) data.acceptedQuoteRef = parsed.acceptedQuoteRef || null;
    if (parsed.preservedNotes !== undefined) data.preservedNotes = parsed.preservedNotes || null;
    if (parsed.kickoffDate !== undefined) {
      data.kickoffDate = parsed.kickoffDate ? new Date(parsed.kickoffDate) : null;
    }
    if (parsed.targetDeliveryDate !== undefined) {
      data.targetDeliveryDate = parsed.targetDeliveryDate
        ? new Date(parsed.targetDeliveryDate)
        : null;
    }

    if (parsed.location) data.company = { update: { ...parsed.location, locationUpdatedById: user.id, locationUpdatedAt: new Date() } };

    const updated = await prisma.$transaction(async (tx) => {
      await assertLinkedWork(tx, user, { clientId: id });
      return tx.client.update({
        where: { id, AND: [(await crmReadScopes(user, tx)).client] },
        data,
      });
    });

    return NextResponse.json({ client: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("clients", PATCHHandler);

export const DELETE = withRealtime("clients", async (
  _request: Request,
  context: { params: Promise<{ id: string }> }
) => {
  const { user, errorResponse } = await requireAuth("clients:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const scope = await crmReadScopes(user);
    await prisma.$transaction(async (tx) => {
      await assertLinkedWork(tx, user, { clientId: id });
      await tx.client.delete({ where: { id, AND: [scope.client] } });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
});
