import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import {
  ALLOWED_BILL_MIME_TYPES,
  getFinanceAccessContext,
  sanitizeBillFilename,
} from "@/lib/staff-finance-access";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const access = await getFinanceAccessContext(user);

    const expense = await prisma.staffExpense.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        staffId: true,
        billFileName: true,
        billMimeType: true,
        billData: true,
      },
    });

    if (!expense || !expense.billData || !expense.billMimeType) {
      return NextResponse.json({ error: "Bill attachment not found." }, { status: 404 });
    }

    if (!access.readableStaffIds.includes(expense.staffId)) {
      return NextResponse.json(
        { error: "You do not have permission to view this bill." },
        { status: 403 },
      );
    }

    if (!ALLOWED_BILL_MIME_TYPES.has(expense.billMimeType)) {
      return NextResponse.json({ error: "Unsupported bill file type." }, { status: 400 });
    }

    const bytes = Buffer.from(expense.billData, "base64");
    const safeName = sanitizeBillFilename(expense.billFileName || "bill");

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": expense.billMimeType,
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
