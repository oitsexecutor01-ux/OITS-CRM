import { attachFrontendSession } from "@/lib/split-hosting";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { redeemAccountToken } from "@/lib/account-token";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
export async function POST(request: Request) {
  try {
    const input = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(8).max(128) }).parse(await request.json());
    const result = await redeemAccountToken(input.token, ["INVITE", "RESET_PASSWORD"], await bcrypt.hash(input.password, 12), true);
    const response = NextResponse.json({ message: "Your password is saved and you are signed in.", signedIn: true, user: result.user });
    response.cookies.set(SESSION_COOKIE_NAME, result.sessionToken!, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_MAX_AGE_SECONDS,
    });
    attachFrontendSession(response, request, result.sessionToken);
    return response;
  } catch (error) { return handleApiError(error); }
}
