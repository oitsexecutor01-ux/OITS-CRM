import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { prisma } from "@/lib/prisma";
import { SubscriptionPlans } from "@/components/SubscriptionPlans";
import { razorpayDemoStatus } from "@/lib/razorpay-demo";
import type { SubscriptionPlan } from "@/lib/subscription-pricing";

// Subscription access depends on the current request session and leadership role.
// AppShell also mounts the protected page only after authentication.
export const instant = false;

export default async function SubscriptionPage() {
  const user = await getAuthenticatedUser();

  if (!user) redirect("/login");
  if (!isLeadership(user)) redirect("/");

  const [org, rawBills] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { name: true, subscriptionPlan: true },
    }),
    prisma.subscriptionPayment.findMany({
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
    }),
  ]);
  const rawPlan = org?.subscriptionPlan;
  const initialPlan: SubscriptionPlan = rawPlan === "plus" || rawPlan === "team" ? rawPlan : "starter";
  const initialBills = rawBills.map((bill) => ({
    ...bill,
    periodStart: bill.periodStart ? bill.periodStart.toISOString() : null,
    periodEnd: bill.periodEnd ? bill.periodEnd.toISOString() : null,
    verifiedAt: bill.verifiedAt ? bill.verifiedAt.toISOString() : null,
    createdAt: bill.createdAt.toISOString(),
  }));

  const paymentStatus = razorpayDemoStatus();
  return (
    <SubscriptionPlans
      initialPlan={initialPlan}
      paymentStatus={paymentStatus}
      checkoutPrefill={{ name: user.name, email: user.email }}
      organizationName={org?.name ?? ""}
      initialBills={initialBills}
    />
  );
}
