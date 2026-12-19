import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

const createEventTxSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  amount: z.coerce.number().positive("Amount must be greater than 0."),
  description: z.string().trim().min(1, "Description is required.").max(200),
  categoryId: z.string().trim().nullable().optional(),
  date: z.string().trim().optional(),
  paymentMethod: z.string().trim().max(50).default("Bank Transfer"),
  notes: z.string().trim().max(500).default(""),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can record event transactions." }, { status: 403 });
  }
  try {
    const { id: eventId } = await params;
    const event = await prisma.financeEvent.findUnique({ where: { id: eventId } });
    if (!event) throw new ApiError("Event not found.", 404);

    const body = createEventTxSchema.parse(await request.json());
    if (body.categoryId) {
      const cat = await prisma.financeEventCategory.findFirst({ where: { id: body.categoryId, eventId, type: body.type } });
      if (!cat) throw new ApiError("Selected category does not belong to this event.", 400);
    }

    const transaction = await prisma.financeEventTransaction.create({
      data: {
        organizationId: user.organizationId,
        eventId,
        type: body.type,
        amount: body.amount,
        description: body.description,
        categoryId: body.categoryId || null,
        date: body.date ? new Date(body.date) : new Date(),
        paymentMethod: body.paymentMethod,
        notes: body.notes,
        createdById: user.id,
      },
      include: { category: { select: { id: true, name: true, type: true, color: true, icon: true } } },
    });
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
