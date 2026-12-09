import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { configureWebPush, sendDevicePush } from "@/lib/web-push";
import { handleApiError } from "@/lib/api-helpers";

export async function POST() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    if (!configureWebPush()) return NextResponse.json({ error: "Push delivery is awaiting server configuration." }, { status: 503 });
    const subscriptions = await prisma.pushSubscription.findMany({ where: { userId: user.id } });
    if (!subscriptions.length) return NextResponse.json({ error: "Enable notifications on this device first." }, { status: 400 });
    const payload = JSON.stringify({ title: "OITS CRM", body: "Device notifications are connected. Your follow-up and personal reminders will appear here.", url: "/reminders", reminderId: "push-test" });
    const results = await Promise.all(subscriptions.map(sub => sendDevicePush(sub, payload)));
    if (!results.includes("sent")) return NextResponse.json({ error: "Push was not accepted. Re-enable notifications and try again." }, { status: 502 });
    return NextResponse.json({ success: true });
  } catch (error) { return handleApiError(error); }
}
