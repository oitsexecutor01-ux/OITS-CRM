import { NextResponse } from "next/server";
import { z } from "zod";
import { redeemAccountToken } from "@/lib/account-token";
import { handleApiError } from "@/lib/api-helpers";
export async function POST(request: Request) {
  try {
    const { token } = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).parse(await request.json());
    await redeemAccountToken(token, "VERIFY");
    return NextResponse.json({ message: "Email verified. You can now sign in." });
  } catch (error) { return handleApiError(error); }
}
