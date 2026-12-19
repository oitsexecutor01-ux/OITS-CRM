import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; txId: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can delete event transactions." }, { status: 403 });
  }
  try {
    const { id: eventId, txId } = await params;
    const tx = await prisma.financeEventTransaction.findFirst({ where: { id: txId, eventId } });
    if (!tx) throw new ApiError("Event transaction not found.", 404);
    await prisma.financeEventTransaction.delete({ where: { id: txId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
