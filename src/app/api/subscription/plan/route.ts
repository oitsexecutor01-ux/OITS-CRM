import { razorpayDemoStatus } from "@/lib/razorpay-demo";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { systemPrisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";
import { calculatePeriodEnd, snapshotSubscription } from "@/lib/subscription-billing";
import { subscriptionAmountPaise } from "@/lib/subscription-pricing";

const planInput = z.object({
  plan: z.enum(["starter", "plus", "team"]),
  period: z.enum(["monthly", "yearly"]).optional(),
  paymentId: z.string().trim().min(1).max(128).optional(),
  amountPaise: z.number().int().positive().optional(),
}).strict();

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isLeadership(user)) {
    return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  }
  try {
    const { plan, period = "monthly", paymentId, amountPaise } = planInput.parse(await request.json());
    if (plan !== "starter" && razorpayDemoStatus() !== "missing") {
      return NextResponse.json({ error: "Verify the test payment to activate this plan." }, { status: 403 });
    }
    const now = new Date();
    const periodEnd = plan === "starter" ? null : calculatePeriodEnd(now, period);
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
      const oldSnap = snapshotSubscription(current);
      const newSnap = snapshotSubscription({
        subscriptionPlan: plan,
        subscriptionBillingPeriod: plan === "starter" ? current.subscriptionBillingPeriod : period,
        subscriptionStartDate: plan === "starter" ? current.subscriptionStartDate : now,
        subscriptionEndDate: plan === "starter" ? current.subscriptionEndDate : periodEnd,
        subscriptionSource: "SELF_SERVICE",
      });
      await tx.organization.update({
        where: { id: user.organizationId },
        data: plan === "starter"
          ? { subscriptionPlan: plan, subscriptionSource: "SELF_SERVICE" }
          : {
              subscriptionPlan: plan,
              subscriptionBillingPeriod: period,
              subscriptionStartDate: now,
              subscriptionEndDate: periodEnd,
              subscriptionSource: "SELF_SERVICE",
            },
      });
      if (plan !== "starter") {
        const resolvedPaymentId = paymentId || `demo_${now.getTime()}`;
        await tx.subscriptionPayment.create({
          data: {
            organizationId: user.organizationId,
            plan,
            billingPeriod: period,
            amountPaise: amountPaise ?? subscriptionAmountPaise(plan, period),
            currency: "INR",
            status: "captured",
            verified: false,
            provider: "razorpay_demo",
            paymentId: resolvedPaymentId,
            invoiceRef: `INV-${resolvedPaymentId.slice(-10).toUpperCase()}`,
            periodStart: now,
            periodEnd,
            verifiedAt: now,
          },
        });
      }
      if (oldSnap.subscriptionPlan !== newSnap.subscriptionPlan) {
        await tx.subscriptionAuditLog.create({
          data: {
            organizationId: user.organizationId,
            changeSource: "SELF_SERVICE",
            actorType: "COMPANY_USER",
            actorEmail: user.email,
            actorId: user.id,
            fieldChanged: "subscriptionPlan",
            oldValue: JSON.stringify(oldSnap),
            newValue: JSON.stringify(newSnap),
            reason: "Self-service plan change",
          },
        });
      }
    });
    return NextResponse.json({ plan }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
