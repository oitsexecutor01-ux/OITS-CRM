import { NextResponse } from "next/server";
import { requirePlatformAdmin, PLATFORM_COOKIE, platformCookieOptions } from "@/lib/platform-admin-auth";
export async function POST(request: Request) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  const response = NextResponse.json({ success: true });
  response.cookies.set(PLATFORM_COOKIE, "", { ...platformCookieOptions, maxAge: 0 });
  return response;
}
