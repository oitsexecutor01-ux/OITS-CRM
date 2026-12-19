import { razorpayDemoStatus } from "@/lib/razorpay-demo";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { systemPrisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";
import { snapshotSubscription } from "@/lib/subscription-billing";

const planInput = z.object({
  plan: z.enum(["starter", "plus", "team"]),
}).strict();

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isLeadership(user)) {
    return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  }
  try {
    const { plan } = planInput.parse(await request.json());
    if (plan !== "starter" && razorpayDemoStatus() !== "missing") {
      return NextResponse.json({ error: "Verify the test payment to activate this plan." }, { status: 403 });
    }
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
        subscriptionBillingPeriod: current.subscriptionBillingPeriod,
        subscriptionStartDate: current.subscriptionStartDate,
        subscriptionEndDate: current.subscriptionEndDate,
        subscriptionSource: "SELF_SERVICE",
      });
      await tx.organization.update({
        where: { id: user.organizationId },
        data: { subscriptionPlan: plan, subscriptionSource: "SELF_SERVICE" },
      });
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
