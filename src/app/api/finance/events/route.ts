import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

const createEventSchema = z.object({
  name: z.string().trim().min(1, "Event name is required.").max(120),
  description: z.string().trim().max(500).default(""),
  allocatedBudget: z.coerce.number().positive("Allocated budget must be greater than 0."),
  eventDate: z.string().trim().nullable().optional(),
});

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Company finance events are restricted to admins." }, { status: 403 });
  }
  try {
    const events = await prisma.financeEvent.findMany({
      orderBy: [{ createdAt: "desc" }],
      include: {
        _count: { select: { categories: true, transactions: true } },
        transactions: { select: { type: true, amount: true } },
      },
    });
    return NextResponse.json(
      {
        events: events.map(({ transactions, ...ev }) => {
          const totalIncome = transactions.filter((t) => t.type === "INCOME").reduce((sum, t) => sum + t.amount, 0);
          const totalExpense = transactions.filter((t) => t.type === "EXPENSE").reduce((sum, t) => sum + t.amount, 0);
          const remainingBudget = ev.allocatedBudget - totalExpense;
          const netBalance = ev.allocatedBudget + totalIncome - totalExpense;
          return { ...ev, totalIncome, totalExpense, remainingBudget, netBalance };
        }),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can create finance events." }, { status: 403 });
  }
  try {
    const body = createEventSchema.parse(await request.json());
    const created = await prisma.financeEvent.create({
      data: {
        organizationId: user.organizationId,
        name: body.name,
        description: body.description,
        allocatedBudget: body.allocatedBudget,
        eventDate: body.eventDate ? new Date(body.eventDate) : null,
        createdById: user.id,
      },
      include: { _count: { select: { categories: true, transactions: true } } },
    });
    return NextResponse.json(
      {
        event: {
          ...created,
          totalIncome: 0,
          totalExpense: 0,
          remainingBudget: created.allocatedBudget,
          netBalance: created.allocatedBudget,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
