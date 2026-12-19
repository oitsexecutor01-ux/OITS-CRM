import { systemPrisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { handleApiError } from "@/lib/api-helpers";
import { verifyInput, verifyDemoCheckout } from "@/lib/razorpay-demo";
import { calculatePeriodEnd, snapshotSubscription } from "@/lib/subscription-billing";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isLeadership(user)) return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  try {
    const input = verifyInput.parse(await request.json());
    const result = await verifyDemoCheckout(user, input);
    const periodStart = new Date();
    const periodEnd = calculatePeriodEnd(periodStart, result.period);

    await systemPrisma.$transaction(async (tx) => {
      const current = await tx.organization.findUnique({
        where: { id: user.organizationId },
        select: {
          subscriptionPlan: true,
          subscriptionBillingPeriod: true,
          subscriptionStartDate: true,
          subscriptionEndDate: true,
          subscriptionSource: true,
        },
      });
      if (!current) return;

      const existingPayment = await tx.subscriptionPayment.findUnique({
        where: {
          provider_paymentId: {
            provider: "razorpay_test",
            paymentId: result.paymentId,
          },
        },
        select: { id: true, organizationId: true },
      });
      if (existingPayment) {
        if (existingPayment.organizationId !== user.organizationId) {
          throw new Error("CRM_CROSS_COMPANY_REFERENCE");
        }
        return;
      }

      await tx.subscriptionPayment.create({
        data: {
          organizationId: user.organizationId,
          plan: result.plan,
          billingPeriod: result.period,
          amountPaise: result.amount,
          currency: result.currency,
          status: "captured",
          verified: true,
          provider: "razorpay_test",
          orderId: result.orderId,
          paymentId: result.paymentId,
          invoiceRef: result.orderId,
          periodStart,
          periodEnd,
          verifiedAt: periodStart,
        },
      });

      const oldSnap = snapshotSubscription(current);
      const newSnap = snapshotSubscription({
        subscriptionPlan: result.plan,
        subscriptionBillingPeriod: result.period,
        subscriptionStartDate: periodStart,
        subscriptionEndDate: periodEnd,
        subscriptionSource: "VERIFIED_PAYMENT",
      });

      await tx.organization.update({
        where: { id: user.organizationId },
        data: {
          subscriptionPlan: result.plan,
          subscriptionBillingPeriod: result.period,
          subscriptionStartDate: periodStart,
          subscriptionEndDate: periodEnd,
          subscriptionSource: "VERIFIED_PAYMENT",
        },
      });

      await tx.subscriptionAuditLog.create({
        data: {
          organizationId: user.organizationId,
          changeSource: "VERIFIED_PAYMENT",
          actorType: "PAYMENT_SYSTEM",
          actorEmail: user.email,
          actorId: user.id,
          fieldChanged: "subscription",
          oldValue: JSON.stringify(oldSnap),
          newValue: JSON.stringify(newSnap),
          reason: `Verified payment captured (${result.orderId})`,
          paymentId: result.paymentId,
        },
      });
    });

    return NextResponse.json(
      {
        ...result,
        subscriptionStartDate: periodStart.toISOString(),
        subscriptionEndDate: periodEnd.toISOString(),
        subscriptionSource: "VERIFIED_PAYMENT",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
