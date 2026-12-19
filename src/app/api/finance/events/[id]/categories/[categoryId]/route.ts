import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; categoryId: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can delete event categories." }, { status: 403 });
  }
  try {
    const { id: eventId, categoryId } = await params;
    const category = await prisma.financeEventCategory.findFirst({ where: { id: categoryId, eventId } });
    if (!category) throw new ApiError("Event category not found.", 404);
    await prisma.financeEventCategory.delete({ where: { id: categoryId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
