import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { quotationPatchSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

async function PATCHHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("quotations:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = quotationPatchSchema.parse(body);

    const where = { id, AND: [(await crmReadScopes(user)).quotation] };
    const existing = await prisma.quotation.findUnique({ where });
    if (!existing) {
      return NextResponse.json({ error: "Quotation not found." }, { status: 404 });
    }

    await assertLinkedWork(prisma, user, { enquiryId: existing.enquiryId });

    const updated = await prisma.$transaction(async (tx) => {
      const data: Record<string, unknown> = {};
      if (parsed.amount !== undefined) data.amount = parsed.amount;
      if (parsed.currency !== undefined) data.currency = parsed.currency;
      if (parsed.notes !== undefined) data.notes = parsed.notes || null;
      if (parsed.status !== undefined) {
        data.status = parsed.status;
        if (parsed.status === "SENT" && !existing.sentDate) {
          data.sentDate = parsed.sentDate ? new Date(parsed.sentDate) : new Date();
        }
        if (parsed.status === "ACCEPTED" && !existing.acceptedAt) {
          data.acceptedAt = new Date();
        }
      }
      if (parsed.sentDate !== undefined && parsed.sentDate) {
        data.sentDate = new Date(parsed.sentDate);
      }

      const q = await tx.quotation.update({
        where,
        data,
        include: {
          company: { select: { id: true, name: true } },
          enquiry: { select: { id: true, title: true } },
        },
      });

      if (parsed.status && parsed.status !== existing.status) {
        await tx.activity.create({
          data: {
            type: "NOTE",
            summary: `Quotation ${q.quoteRef} status changed from ${existing.status} to ${q.status}.`,
            outcome: `Amount: ${q.currency} ${q.amount}`,
            staffId: user.id,
            companyId: q.companyId,
            enquiryId: q.enquiryId,
          },
        });
      }

      return q;
    });

    return NextResponse.json({ quotation: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

async function DELETEHandler(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("quotations:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const where = { id, AND: [(await crmReadScopes(user)).quotation] };
    const existing = await prisma.quotation.findUniqueOrThrow({ where });
    await assertLinkedWork(prisma, user, { enquiryId: existing.enquiryId });
    await prisma.quotation.delete({ where });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("quotations", PATCHHandler);
export const DELETE = withRealtime("quotations", DELETEHandler);
