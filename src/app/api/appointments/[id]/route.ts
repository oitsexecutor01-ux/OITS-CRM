import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";

const retired: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> = async () => {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  return NextResponse.json({ error: "Appointments have moved to Follow-ups. Choose Type and Purpose when creating a follow-up.", code: "APPOINTMENTS_RETIRED" }, { status: 410 });
}
export const PATCH = retired;
export const DELETE = retired;
