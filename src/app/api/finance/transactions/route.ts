import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin, toMoneyNumber } from "@/lib/staff-finance-access";

const createTxSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  amount: z.coerce.number().positive("Amount must be greater than zero."),
  description: z.string().trim().min(1, "Description is required.").max(200),
  categoryId: z.string().trim().optional().nullable(),
  date: z.string().optional(),
  paymentMethod: z.string().trim().max(60).default("Bank Transfer"),
  notes: z.string().trim().max(500).default(""),
});

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Company transactions are restricted to admins." }, { status: 403 });
  }
  try {
    const params = new URL(request.url).searchParams;
    const type = params.get("type");
    const whereType: { type: "INCOME" | "EXPENSE" } | undefined =
      type === "INCOME" || type === "EXPENSE" ? { type } : undefined;
    const includeStaffEntries = type !== "INCOME";
    const [regularTransactions, eventTransactions, staffAllocations, staffExpenses] = await Promise.all([
      prisma.financeTransaction.findMany({
        where: whereType,
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: {
          category: { select: { id: true, name: true, color: true, type: true } },
          createdBy: { select: { id: true, name: true } },
        },
      }),
      prisma.financeEventTransaction.findMany({
        where: whereType,
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: {
          event: { select: { id: true, name: true } },
          category: { select: { id: true, name: true, color: true, type: true } },
          createdBy: { select: { id: true, name: true } },
        },
      }),
      includeStaffEntries
        ? prisma.staffAllocation.findMany({
            where: { organizationId: user.organizationId },
            orderBy: [{ allocationDate: "desc" }, { createdAt: "desc" }],
            include: {
              staff: { select: { id: true, name: true, email: true } },
              allocatedBy: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve([]),
      includeStaffEntries
        ? prisma.staffExpense.findMany({
            where: { organizationId: user.organizationId },
            orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
            select: {
              id: true,
              category: true,
              amount: true,
              expenseDate: true,
              note: true,
              billFileName: true,
              billMimeType: true,
              createdAt: true,
              staff: { select: { id: true, name: true, email: true } },
            },
          })
        : Promise.resolve([]),
    ]);
    const mappedAllocations = staffAllocations.map((a) => ({
      id: a.id,
      source: "STAFF_ALLOCATION" as const,
      type: "EXPENSE" as const,
      amount: toMoneyNumber(a.amount),
      description: `Allocated to ${a.staff.name} — ${a.purpose}`,
      date: a.allocationDate,
      createdAt: a.createdAt,
      paymentMethod: "Staff Wallet Allocation",
      notes: `Allocated by ${a.allocatedBy.name}`,
      category: { id: "staff-allocation", name: "Staff Allocation", color: "#4f46e5", type: "EXPENSE" as const },
      createdBy: a.allocatedBy,
      event: null as { id: string; name: string } | null,
      staffAllocation: {
        staff: a.staff,
        allocatedBy: a.allocatedBy,
      },
      staffExpense: null as {
        staff: { id: string; name: string; email: string };
        hasBill: boolean;
        billFileName: string | null;
        billMimeType: string | null;
        billUrl: string | null;
      } | null,
    }));
    const mappedStaffExpenses = staffExpenses.map((e) => ({
      id: e.id,
      source: "STAFF_EXPENSE" as const,
      type: "EXPENSE" as const,
      amount: toMoneyNumber(e.amount),
      description: `${e.staff.name} · ${e.category}${e.note ? ` — ${e.note}` : ""}`,
      date: e.expenseDate,
      createdAt: e.createdAt,
      paymentMethod: "Staff Wallet",
      notes: e.note,
      category: { id: `staff-expense:${e.category}`, name: e.category, color: "#e11d48", type: "EXPENSE" as const },
      createdBy: { id: e.staff.id, name: e.staff.name },
      event: null as { id: string; name: string } | null,
      staffAllocation: null as {
        staff: { id: string; name: string; email: string };
        allocatedBy: { id: string; name: string };
      } | null,
      staffExpense: {
        staff: e.staff,
        hasBill: Boolean(e.billFileName && e.billMimeType),
        billFileName: e.billFileName,
        billMimeType: e.billMimeType,
        billUrl: e.billFileName ? `/api/finance/staff/expenses/${encodeURIComponent(e.id)}/bill` : null,
      },
    }));
    const transactions = [
      ...regularTransactions.map((t) => ({
        ...t,
        source: "COMPANY" as const,
        event: null as { id: string; name: string } | null,
        staffAllocation: null,
        staffExpense: null,
      })),
      ...eventTransactions.map((t) => ({
        ...t,
        source: "EVENT" as const,
        staffAllocation: null,
        staffExpense: null,
      })),
      ...mappedAllocations,
      ...mappedStaffExpenses,
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return NextResponse.json({ transactions }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!isFinanceAdmin(user)) {
    return NextResponse.json({ error: "Only admins can record company transactions." }, { status: 403 });
  }
  try {
    const body = createTxSchema.parse(await request.json());
    if (body.categoryId && !await prisma.financeCategory.findFirst({ where: { id: body.categoryId, type: body.type } })) {
      throw new ApiError("Choose a category from this workspace that matches the transaction type.", 400);
    }
    const transaction = await prisma.financeTransaction.create({
      data: {
        organizationId: user.organizationId,
        type: body.type,
        amount: body.amount,
        description: body.description,
        categoryId: body.categoryId || null,
        date: body.date ? new Date(body.date) : new Date(),
        paymentMethod: body.paymentMethod,
        notes: body.notes,
        createdById: user.id,
      },
      include: {
        category: { select: { id: true, name: true, color: true, type: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
