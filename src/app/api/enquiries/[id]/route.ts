import { canRemovePipelineRecord, forbiddenResponse } from "@/lib/rbac";
import { retryTransactionConflict } from "@/lib/retry-transaction-conflict";
import { withRealtime } from "@/lib/realtime/publish";
import { Prisma } from "@prisma/client";
import { ensureRepeatLead } from "@/lib/sales-flow";
import { crmReadScopes } from "@/lib/org-access";
import { assertWorkOwner, assertScopedAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { enquirySchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";

const patchEnquirySchema = enquirySchema.partial().extend({
  // Zod applies create defaults inside partial objects. PATCH must preserve
  // omitted values, including non-INR quotes and the current pipeline stage.
  stage: enquirySchema.shape.stage.removeDefault().optional(),
  currency: enquirySchema.shape.currency.removeDefault().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("enquiries:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const scope = await crmReadScopes(user);
    const enquiry = await prisma.enquiry.findUnique({
      where: { id, AND: [scope.enquiry] },
      include: {
        company: {
          include: {
            contacts: { where: { company: scope.company } },
            client: { where: scope.client, select: { id: true, clientCode: true, status: true } },
          },
        },
        contact: true,
        owner: { select: { id: true, name: true, email: true, role: true } },
        client: { where: scope.client, select: { id: true, clientCode: true, convertedAt: true } },
        handoffs: { where: { AND: [scope.handoff, { client: scope.client }] }, take: 1, orderBy: { createdAt: "asc" }, select: { client: { select: { id: true, clientCode: true, convertedAt: true } } } },
        sourceLead: { where: scope.lead, select: { id: true, source: true, contactName: true } },
        activities: {
          where: scope.activity,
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

async function PATCHHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("enquiries:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = patchEnquirySchema.parse(body);

    const updated = await retryTransactionConflict(() => prisma.$transaction(async (tx) => {
      // Each retry must use the current owner and stage, not the failed snapshot.
      const scope = await crmReadScopes(user, tx);
      const where = { id, AND: [scope.enquiry] };
      const existing = await tx.enquiry.findUnique({ where });
      if (!existing) throw new ApiError("Enquiry not found.", 404);
      assertWorkOwner(user, existing.ownerId);
      await assertScopedAssignment(user, parsed.ownerId, existing.ownerId, tx);

      if (parsed.companyId && parsed.companyId !== existing.companyId) {
        const company = await tx.company.findUnique({ where: { id: parsed.companyId, AND: [scope.company] }, select: { id: true } });
        if (!company) throw new ApiError("Company not found.", 404);
      }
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
        where: { ...where, ownerId: existing.ownerId },
        data,
        include: {
          company: {
            select: {
              id: true,
              name: true,
              city: true,
              client: { where: scope.client, select: { id: true, clientCode: true } },
            },
          },
          contact: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true, role: true } },
          client: { where: scope.client, select: { id: true, clientCode: true } },
          _count: { select: { activities: { where: scope.activity } } },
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

      if (enquiry.stage === "REPEAT") await ensureRepeatLead(tx, enquiry, user.id);
      return enquiry;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 }));

    return NextResponse.json({ enquiry: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

async function DELETEHandler(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("enquiries:delete");
  if (errorResponse) return errorResponse;
  if (!canRemovePipelineRecord(user) || !user.organizationId) return forbiddenResponse();

  try {
    const { id } = await context.params;
    await prisma.enquiry.delete({ where: { id, organizationId: user.organizationId, AND: [(await crmReadScopes(user)).enquiry] } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("enquiries", PATCHHandler);
export const DELETE = withRealtime("enquiries", DELETEHandler);
