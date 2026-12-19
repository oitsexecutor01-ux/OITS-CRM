import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isLeadership } from "@/lib/organization";
import { handleApiError } from "@/lib/api-helpers";
import { checkoutInput, createDemoCheckout } from "@/lib/razorpay-demo";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isLeadership(user)) return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  try {
    const input = checkoutInput.parse(await request.json());
    return NextResponse.json(await createDemoCheckout(user, input), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
