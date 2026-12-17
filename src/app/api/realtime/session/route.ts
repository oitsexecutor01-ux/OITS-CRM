import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { signRealtimeToken } from "@/lib/realtime/token";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  const url = process.env.NEXT_PUBLIC_REALTIME_URL;
  const relay = url && URL.parse(url);
  const disabled = () => NextResponse.json({ enabled: false }, { headers: { "Cache-Control": "no-store" } });
  if (!relay || !process.env.REALTIME_SECRET) return disabled();

  // The local relay runs separately from Next.js. Keep polling while it is offline.
  if (process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1"].includes(relay.hostname)) {
    const health = await fetch(new URL("/health", relay), {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(800),
    }).catch(() => null);
    if (!health?.ok) return disabled();
  }

  return NextResponse.json({ enabled: true, url, token: await signRealtimeToken(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
}
