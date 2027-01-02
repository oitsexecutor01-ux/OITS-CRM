import { NextResponse } from "next/server";
import { aiRobotFacts } from "@/lib/ai-robot-facts";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    return NextResponse.json(await aiRobotFacts(user), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
