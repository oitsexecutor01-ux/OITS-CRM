import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { signRealtimeToken } from "@/lib/realtime/token";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  const url = process.env.NEXT_PUBLIC_REALTIME_URL;
  if (!url || !process.env.REALTIME_SECRET) return NextResponse.json({ enabled: false }, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ enabled: true, url, token: await signRealtimeToken(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
}
