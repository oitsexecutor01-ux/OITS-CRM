import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertScopedAssignment, assertWorkOwner } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { hasUserPermission } from "@/lib/rbac";
import { handoffUpdateSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

async function PATCHHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("handoffs:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = handoffUpdateSchema.parse(body);

    const scope = await crmReadScopes(user);
    const where = { id, AND: [scope.handoff] };
    const existing = await prisma.deliveryHandoff.findUnique({
      where,
      include: { company: true, client: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Delivery handoff not found." }, { status: 404 });
    }

    assertWorkOwner(user, existing.deliveryOwnerId);

    if (
      parsed.deliveryOwnerId !== undefined &&
      parsed.deliveryOwnerId !== existing.deliveryOwnerId &&
      !hasUserPermission(user, "handoffs:assign")
    ) {
      return NextResponse.json(
        { error: "You do not have permission to reassign delivery owner." },
        { status: 403 }
      );
    }

    await assertScopedAssignment(user, parsed.deliveryOwnerId, existing.deliveryOwnerId);
    const updated = await prisma.$transaction(async (tx) => {
      const data: Record<string, unknown> = {};
      if (parsed.status !== undefined) data.status = parsed.status;
      if (parsed.deliveryOwnerId !== undefined) {
        data.deliveryOwnerId = parsed.deliveryOwnerId || null;
      }
      if (parsed.agreedScope !== undefined) data.agreedScope = parsed.agreedScope;
      if (parsed.acceptedQuoteRef !== undefined) {
        data.acceptedQuoteRef = parsed.acceptedQuoteRef || null;
      }
      if (parsed.handoffNotes !== undefined) {
        data.handoffNotes = parsed.handoffNotes || null;
      }
      if (parsed.kickoffDate !== undefined) {
        data.kickoffDate = parsed.kickoffDate ? new Date(parsed.kickoffDate) : null;
      }
      if (parsed.targetDeliveryDate !== undefined) {
        data.targetDeliveryDate = parsed.targetDeliveryDate
          ? new Date(parsed.targetDeliveryDate)
          : null;
      }

      const h = await tx.deliveryHandoff.update({
        where: { ...where, deliveryOwnerId: existing.deliveryOwnerId },
        data,
        include: {
          deliveryOwner: { select: { id: true, name: true } },
        },
      });

      await tx.handoffHistory.create({
        data: {
          handoffId: id,
          status: h.status,
          note: parsed.historyNote,
          updatedById: user.id,
        },
      });

      await tx.activity.create({
        data: {
          type: "NOTE",
          summary: `Delivery handoff (${existing.client.clientCode}) updated to ${h.status}.`,
          outcome: parsed.historyNote,
          staffId: user.id,
          companyId: existing.companyId,
          clientId: existing.clientId,
          enquiryId: existing.enquiryId,
        },
      });

      return h;
    });

    return NextResponse.json({ handoff: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("handoffs", PATCHHandler);
