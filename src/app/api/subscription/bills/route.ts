import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { systemPrisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isLeadership(user)) {
    return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  }
  try {
    const bills = await systemPrisma.subscriptionPayment.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        plan: true,
        billingPeriod: true,
        amountPaise: true,
        currency: true,
        status: true,
        verified: true,
        provider: true,
        orderId: true,
        paymentId: true,
        invoiceRef: true,
        periodStart: true,
        periodEnd: true,
        verifiedAt: true,
        createdAt: true,
      },
    });
    return NextResponse.json({ bills }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
