import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";

const subscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export async function GET() {
  const { errorResponse } = await requireAuth("reminders:read");
  if (errorResponse) return errorResponse;

  const publicKey =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || null;
  return NextResponse.json({
    vapidConfigured: Boolean(publicKey && process.env.VAPID_PRIVATE_KEY),
    publicKey,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("reminders:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = subscriptionSchema.parse(body);

    const sub = await prisma.pushSubscription.upsert({
      where: { endpoint: parsed.endpoint },
      update: {
        p256dh: parsed.keys.p256dh,
        auth: parsed.keys.auth,
        userId: user.id,
      },
      create: {
        endpoint: parsed.endpoint,
        p256dh: parsed.keys.p256dh,
        auth: parsed.keys.auth,
        userId: user.id,
      },
    });

    return NextResponse.json({ subscription: sub }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
