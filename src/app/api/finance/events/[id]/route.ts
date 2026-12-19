import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

const updateEventSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  allocatedBudget: z.coerce.number().positive().optional(),
  status: z.enum(["ACTIVE", "COMPLETED", "CANCELLED"]).optional(),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Company finance events are restricted to admins." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const event = await prisma.financeEvent.findUnique({
      where: { id },
      include: {
        categories: {
          orderBy: [{ type: "asc" }, { name: "asc" }],
          include: {
            _count: { select: { transactions: true } },
            transactions: { select: { amount: true } },
          },
        },
        transactions: {
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          include: { category: { select: { id: true, name: true, type: true, color: true, icon: true } } },
        },
      },
    });
    if (!event) throw new ApiError("Event not found.", 404);

    const totalIncome = event.transactions.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amount, 0);
    const totalExpense = event.transactions.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amount, 0);
    const categories = event.categories.map(({ transactions, ...cat }) => {
      const spentAmount = transactions.reduce((s, t) => s + t.amount, 0);
      const remainingAmount = cat.budgetLimit !== null ? cat.budgetLimit - spentAmount : null;
      return { ...cat, spentAmount, remainingAmount };
    });

    return NextResponse.json(
      {
        event: {
          id: event.id,
          name: event.name,
          description: event.description,
          allocatedBudget: event.allocatedBudget,
          eventDate: event.eventDate,
          status: event.status,
          createdAt: event.createdAt,
          totalIncome,
          totalExpense,
          remainingBudget: event.allocatedBudget - totalExpense,
          netBalance: event.allocatedBudget + totalIncome - totalExpense,
          categories,
          transactions: event.transactions,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can update finance events." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const body = updateEventSchema.parse(await request.json());
    const existing = await prisma.financeEvent.findUnique({ where: { id } });
    if (!existing) throw new ApiError("Event not found.", 404);
    const updated = await prisma.financeEvent.update({ where: { id }, data: body });
    return NextResponse.json({ event: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can delete finance events." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const existing = await prisma.financeEvent.findUnique({ where: { id } });
    if (!existing) throw new ApiError("Event not found.", 404);
    await prisma.financeEvent.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
