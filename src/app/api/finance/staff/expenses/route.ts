import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import {
  assertCanReadStaffFinance,
  getFinanceAccessContext,
  parseSafeDate,
  roundMoney,
  sanitizeBillFilename,
  toMoneyNumber,
  validateBillFile,
} from "@/lib/staff-finance-access";

const expenseSchema = z.object({
  staffId: z.string().trim().optional(),
  category: z.string().trim().min(1, "Category is required.").max(60),
  amount: z.coerce
    .number()
    .finite()
    .positive("Amount must be greater than zero.")
    .max(100_000_000, "Amount exceeds maximum allowed limit."),
  date: z.string().trim().min(1, "Date is required."),
  note: z.string().trim().max(500).default(""),
});

type LockedWalletRow = {
  id: string;
  balance: Prisma.Decimal | string | number;
  totalAllocated: Prisma.Decimal | string | number;
  totalSpent: Prisma.Decimal | string | number;
};

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const access = await getFinanceAccessContext(user);
    const params = new URL(request.url).searchParams;
    const requestedStaffId = assertCanReadStaffFinance(access, params.get("staffId"));
    const category = params.get("category")?.trim() || "";

    const expenses = await prisma.staffExpense.findMany({
      where: {
        organizationId: user.organizationId,
        staffId: requestedStaffId ? requestedStaffId : { in: access.readableStaffIds },
        ...(category ? { category: { equals: category, mode: "insensitive" } } : {}),
      },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 250,
      select: {
        id: true,
        staffId: true,
        staff: { select: { id: true, name: true, email: true, roleTitle: true } },
        category: true,
        amount: true,
        expenseDate: true,
        note: true,
        billFileName: true,
        billMimeType: true,
        previousBalance: true,
        newBalance: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        expenses: expenses.map((e) => ({
          id: e.id,
          staffId: e.staffId,
          staff: e.staff,
          category: e.category,
          amount: toMoneyNumber(e.amount),
          expenseDate: e.expenseDate,
          note: e.note,
          hasBill: Boolean(e.billFileName && e.billMimeType),
          billFileName: e.billFileName,
          billMimeType: e.billMimeType,
          billUrl: e.billFileName ? `/api/finance/staff/expenses/${encodeURIComponent(e.id)}/bill` : null,
          previousBalance: toMoneyNumber(e.previousBalance),
          newBalance: toMoneyNumber(e.newBalance),
          createdAt: e.createdAt,
        })),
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

  try {
    const contentType = request.headers.get("content-type") || "";
    let rawFields: Record<string, unknown> = {};
    let billFileName: string | null = null;
    let billMimeType: string | null = null;
    let billData: string | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      rawFields = {
        staffId: formData.get("staffId") ? String(formData.get("staffId")) : undefined,
        category: formData.get("category") ? String(formData.get("category")) : "",
        amount: formData.get("amount") ? String(formData.get("amount")) : "",
        date: formData.get("date") ? String(formData.get("date")) : "",
        note: formData.get("note") ? String(formData.get("note")) : "",
      };
      const file = formData.get("bill");
      if (file instanceof File && file.size > 0) {
        validateBillFile(file);
        const bytes = Buffer.from(await file.arrayBuffer());
        billFileName = sanitizeBillFilename(file.name);
        billMimeType = file.type;
        billData = bytes.toString("base64");
      }
    } else {
      rawFields = (await request.json()) as Record<string, unknown>;
    }

    const body = expenseSchema.parse(rawFields);
    // Reject attempts to record expenses under another staff member's ID.
    if (body.staffId && body.staffId !== user.id) {
      throw new ApiError("You can only record expenses against your own account.", 403);
    }

    const amount = roundMoney(body.amount);
    if (amount <= 0) {
      throw new ApiError("Amount must be greater than zero.", 400);
    }
    const expenseDate = parseSafeDate(body.date);

    const result = await prisma.$transaction(
      async (tx) => {
        const amountDecimal = amount.toFixed(2);
        const walletId = randomUUID();

        // Atomic upsert + row-locked decrement returning exact post-update balance in minimal round-trips.
        await tx.$executeRaw`
          INSERT INTO "StaffFinanceWallet" ("id", "organizationId", "userId", "balance", "totalAllocated", "totalSpent", "createdAt", "updatedAt")
          VALUES (${walletId}, ${user.organizationId}, ${user.id}, 0, 0, 0, NOW(), NOW())
          ON CONFLICT ("userId") DO NOTHING
        `;

        const [updatedWallet] = await tx.$queryRaw<LockedWalletRow[]>`
          UPDATE "StaffFinanceWallet"
          SET
            "balance" = "balance" - ${amountDecimal}::numeric,
            "totalSpent" = "totalSpent" + ${amountDecimal}::numeric,
            "updatedAt" = NOW()
          WHERE "userId" = ${user.id} AND "organizationId" = ${user.organizationId}
          RETURNING "id", "balance", "totalAllocated", "totalSpent"
        `;
        if (!updatedWallet) {
          throw new ApiError("Unable to update staff finance wallet.", 500);
        }

        const newBalance = toMoneyNumber(updatedWallet.balance);
        const previousBalance = roundMoney(newBalance + amount);

        const expense = await tx.staffExpense.create({
          data: {
            organizationId: user.organizationId,
            staffId: user.id,
            category: body.category,
            amount: new Prisma.Decimal(amountDecimal),
            expenseDate,
            note: body.note,
            billFileName,
            billMimeType,
            billData,
            previousBalance: new Prisma.Decimal(previousBalance.toFixed(2)),
            newBalance: new Prisma.Decimal(newBalance.toFixed(2)),
          },
          select: {
            id: true,
            staffId: true,
            staff: { select: { id: true, name: true, email: true, roleTitle: true } },
            category: true,
            amount: true,
            expenseDate: true,
            note: true,
            billFileName: true,
            billMimeType: true,
            previousBalance: true,
            newBalance: true,
            createdAt: true,
          },
        });

        return {
          expense,
          wallet: {
            userId: user.id,
            balance: updatedWallet.balance,
            totalAllocated: updatedWallet.totalAllocated,
            totalSpent: updatedWallet.totalSpent,
          },
        };
      },
      { maxWait: 10_000, timeout: 20_000 },
    );

    return NextResponse.json(
      {
        expense: {
          id: result.expense.id,
          staffId: result.expense.staffId,
          staff: result.expense.staff,
          category: result.expense.category,
          amount: toMoneyNumber(result.expense.amount),
          expenseDate: result.expense.expenseDate,
          note: result.expense.note,
          hasBill: Boolean(result.expense.billFileName && result.expense.billMimeType),
          billFileName: result.expense.billFileName,
          billMimeType: result.expense.billMimeType,
          billUrl: result.expense.billFileName
            ? `/api/finance/staff/expenses/${encodeURIComponent(result.expense.id)}/bill`
            : null,
          previousBalance: toMoneyNumber(result.expense.previousBalance),
          newBalance: toMoneyNumber(result.expense.newBalance),
          createdAt: result.expense.createdAt,
        },
        wallet: {
          userId: result.wallet.userId,
          balance: toMoneyNumber(result.wallet.balance),
          totalAllocated: toMoneyNumber(result.wallet.totalAllocated),
          totalSpent: toMoneyNumber(result.wallet.totalSpent),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
