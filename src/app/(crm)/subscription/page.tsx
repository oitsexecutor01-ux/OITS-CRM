import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { SubscriptionPlans } from "@/components/SubscriptionPlans";

// The CRM shell waits for the session before mounting this protected page.
export const instant = false;

export default async function SubscriptionPage() {
  const user = await getAuthenticatedUser();

  if (!user) redirect("/login");
  if (!isLeadership(user)) redirect("/");

  return <SubscriptionPlans />;
}
