import { attachFrontendSession, permittedMutationOrigin } from "@/lib/split-hosting";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkPlatformCredentials, signPlatformToken, PLATFORM_COOKIE, platformCookieOptions } from "@/lib/platform-admin-auth";
import { handleApiError } from "@/lib/api-helpers";

const attempts = new Map<string, { count: number; until: number }>();
export async function POST(request: Request) {
  if (!permittedMutationOrigin(request, true)) return NextResponse.json({ error: "Cross-origin request denied." }, { status: 403 });
  try {
    const input = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(128) }).parse(await request.json());
    const now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const previous = attempts.get(ip);
    if (previous && previous.count >= 10) return NextResponse.json({ error: "Too many sign-in attempts. Try again in 15 minutes." }, { status: 429, headers: { "Retry-After": String(Math.ceil((previous.until - now) / 1000)) } });
    attempts.set(ip, { count: (previous?.count || 0) + 1, until: previous?.until || now + 900_000 });
    if (!await checkPlatformCredentials(input.email, input.password)) return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    const token = await signPlatformToken();
    attempts.delete(ip);
    const response = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(PLATFORM_COOKIE, token, platformCookieOptions);
    attachFrontendSession(response, request, token);
    return response;
  } catch (error) { return handleApiError(error); }
}
