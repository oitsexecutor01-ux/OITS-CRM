import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

const createGoalSchema = z.object({
  title: z.string().trim().min(1, "Goal title is required.").max(140),
  targetAmount: z.coerce.number().positive("Target amount must be greater than zero."),
  currentAmount: z.coerce.number().min(0).default(0),
  deadline: z.string().optional().nullable(),
});

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Company goals are restricted to admins." }, { status: 403 });
  }
  try {
    const goals = await prisma.financeGoal.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    });
    return NextResponse.json({ goals }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can create company goals." }, { status: 403 });
  }
  try {
    const body = createGoalSchema.parse(await request.json());
    const status = body.currentAmount >= body.targetAmount ? "COMPLETED" : "ACTIVE";
    const goal = await prisma.financeGoal.create({
      data: {
        organizationId: user.organizationId,
        title: body.title,
        targetAmount: body.targetAmount,
        currentAmount: body.currentAmount,
        deadline: body.deadline ? new Date(body.deadline) : null,
        status,
        createdById: user.id,
      },
    });
    return NextResponse.json({ goal }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
