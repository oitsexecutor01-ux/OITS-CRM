import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";

export async function PATCH(_request: Request) {
  void _request;
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  return NextResponse.json({ error: "Only Platform Admin can change company modules." }, { status: 403 });
}
