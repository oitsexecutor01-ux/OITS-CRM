import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

const createEventCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required.").max(80),
  type: z.enum(["INCOME", "EXPENSE"]),
  color: z.string().trim().max(32).default("#6366f1"),
  icon: z.string().trim().max(40).default("tag"),
  budgetLimit: z.coerce.number().positive().nullable().optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can manage event categories." }, { status: 403 });
  }
  try {
    const { id: eventId } = await params;
    const event = await prisma.financeEvent.findUnique({ where: { id: eventId } });
    if (!event) throw new ApiError("Event not found.", 404);
    const body = createEventCategorySchema.parse(await request.json());
    const category = await prisma.financeEventCategory.create({
      data: {
        organizationId: user.organizationId,
        eventId,
        name: body.name,
        type: body.type,
        color: body.color,
        icon: body.icon,
        budgetLimit: body.budgetLimit ?? null,
        createdById: user.id,
      },
      include: { _count: { select: { transactions: true } } },
    });
    return NextResponse.json(
      {
        category: {
          ...category,
          spentAmount: 0,
          remainingAmount: category.budgetLimit ?? null,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
