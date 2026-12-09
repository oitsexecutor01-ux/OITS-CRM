import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { createRecordReference } from "@/lib/record-reference";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { quotationSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("quotations:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const enquiryId = searchParams.get("enquiryId")?.trim() || "";

    const scope = await crmReadScopes(user);
    const where: Prisma.QuotationWhereInput = { AND: [scope.quotation] };
    if (status) where.status = status as Prisma.EnumQuotationStatusFilter;
    if (enquiryId) where.enquiryId = enquiryId;
    if (search) {
      where.OR = [
        { quoteRef: { contains: search, mode: "insensitive" } },
        { company: { name: { contains: search, mode: "insensitive" } } },
        { enquiry: { title: { contains: search, mode: "insensitive" } } },
      ];
    }

    const quotations = await prisma.quotation.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        company: { select: { id: true, name: true } },
        enquiry: { select: { id: true, title: true, stage: true, ownerId: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ quotations });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("quotations:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = quotationSchema.parse(body);
    await assertLinkedWork(prisma, user, parsed);

    const quoteRef =
      parsed.quoteRef && parsed.quoteRef.length > 0
        ? parsed.quoteRef
        : createRecordReference(`QT-${new Date().getFullYear()}`);

    const sentDate =
      parsed.sentDate
        ? new Date(parsed.sentDate)
        : parsed.status === "SENT"
        ? new Date()
        : null;

    const acceptedAt = parsed.status === "ACCEPTED" ? new Date() : null;

    const quotation = await prisma.$transaction(async (tx) => {
      await validateCompanyLinks(tx, parsed);
      const created = await tx.quotation.create({
        data: {
          quoteRef,
          amount: parsed.amount,
          currency: parsed.currency,
          status: parsed.status,
          sentDate,
          acceptedAt,
          notes: parsed.notes || null,
          companyId: parsed.companyId,
          enquiryId: parsed.enquiryId,
          createdById: user.id,
        },
        include: {
          company: { select: { id: true, name: true } },
          enquiry: { select: { id: true, title: true } },
          createdBy: { select: { id: true, name: true } },
        },
      });

      await tx.enquiry.update({
        where: { id: parsed.enquiryId },
        data: {
          quotedAmount: parsed.amount,
          currency: parsed.currency,
        },
      });

      await tx.activity.create({
        data: {
          type: "EMAIL",
          summary: `Quotation ${created.quoteRef} (${created.currency} ${created.amount}) created with status ${created.status}.`,
          outcome: created.notes || `Linked to ${created.enquiry.title}`,
          staffId: user.id,
          companyId: created.companyId,
          enquiryId: created.enquiryId,
        },
      });

      return created;
    });

    return NextResponse.json({ quotation }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("quotations", POSTHandler);
