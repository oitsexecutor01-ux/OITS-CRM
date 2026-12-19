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

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: { subscriptionPlan: true },
  });
  const rawPlan = org?.subscriptionPlan;
  const initialPlan: SubscriptionPlan = rawPlan === "plus" || rawPlan === "team" ? rawPlan : "starter";

  const paymentStatus = razorpayDemoStatus();
  return <SubscriptionPlans initialPlan={initialPlan} paymentStatus={paymentStatus} checkoutPrefill={{ name: user.name, email: user.email }} />;
}
