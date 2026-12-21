import { requireAuth } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { razorpayDemoStatus } from "@/lib/razorpay-demo";
export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isLeadership(user)) return Response.json({ error: "Leadership access required." }, { status: 403 });
  const plan = user.organization?.subscriptionPlan;
  return Response.json({ initialPlan: plan === "plus" || plan === "team" ? plan : "starter", paymentStatus: razorpayDemoStatus(), checkoutPrefill: { name: user.name, email: user.email } }, { headers: { "Cache-Control": "no-store" } });
}
