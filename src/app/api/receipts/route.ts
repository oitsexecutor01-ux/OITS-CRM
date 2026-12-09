import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { createRecordReference } from "@/lib/record-reference";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { receiptSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth("receipts:read");
  if (errorResponse) return errorResponse;

  try {
    const scope = await crmReadScopes(user);
    const receipts = await prisma.receipt.findMany({
      where: scope.receipt,
      orderBy: { receivedAt: "desc" },
      include: {
        company: { select: { id: true, name: true } },
        enquiry: { where: scope.enquiry, select: { id: true, title: true } },
        quotation: { where: scope.quotation, select: { id: true, quoteRef: true } },
        recordedBy: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json({ receipts });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("receipts:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = receiptSchema.parse(body);

    const receiptNumber =
      parsed.receiptNumber && parsed.receiptNumber.length > 0
        ? parsed.receiptNumber
        : createRecordReference(`RCPT-${new Date().getFullYear()}`);

    const receipt = await prisma.$transaction(async (tx) => {
      await assertLinkedWork(tx, user, parsed);
      await validateCompanyLinks(tx, parsed);
      const created = await tx.receipt.create({
        data: {
          receiptNumber,
          amount: parsed.amount,
          currency: parsed.currency,
          paymentMode: parsed.paymentMode,
          referenceNo: parsed.referenceNo || null,
          receivedAt: parsed.receivedAt ? new Date(parsed.receivedAt) : new Date(),
          notes: parsed.notes || null,
          companyId: parsed.companyId,
          enquiryId: parsed.enquiryId || null,
          quotationId: parsed.quotationId || null,
          recordedById: user.id,
        },
        include: {
          company: { select: { id: true, name: true } },
          quotation: { select: { id: true, quoteRef: true } },
          recordedBy: { select: { id: true, name: true } },
        },
      });

      await tx.activity.create({
        data: {
          type: "NOTE",
          summary: `Payment receipt ${created.receiptNumber} recorded (${created.currency} ${created.amount} via ${created.paymentMode}).`,
          outcome: created.referenceNo ? `Ref: ${created.referenceNo}` : undefined,
          staffId: user.id,
          companyId: created.companyId,
          enquiryId: created.enquiryId,
        },
      });

      return created;
    });

    return NextResponse.json({ receipt }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("receipts", POSTHandler);
