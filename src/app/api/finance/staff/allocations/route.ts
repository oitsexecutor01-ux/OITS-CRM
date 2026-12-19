import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import {
  assertCanAllocateToStaff,
  assertCanReadStaffFinance,
  getFinanceAccessContext,
  parseSafeDate,
  roundMoney,
  toMoneyNumber,
} from "@/lib/staff-finance-access";

const allocateSchema = z.object({
  staffId: z.string().trim().min(1, "Please select a staff member."),
  amount: z.coerce
    .number()
    .finite()
    .positive("Amount must be greater than zero.")
    .max(100_000_000, "Amount exceeds maximum allowed limit."),
  purpose: z.string().trim().min(1, "Purpose is required.").max(250),
  date: z.string().trim().min(1, "Date is required."),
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

    const allocations = await prisma.staffAllocation.findMany({
      where: {
        organizationId: user.organizationId,
        staffId: requestedStaffId ? requestedStaffId : { in: access.readableStaffIds },
      },
      orderBy: [{ allocationDate: "desc" }, { createdAt: "desc" }],
      take: 200,
      include: {
        staff: { select: { id: true, name: true, email: true, roleTitle: true } },
        allocatedBy: { select: { id: true, name: true, email: true, roleTitle: true } },
      },
    });

    return NextResponse.json(
      {
        allocations: allocations.map((a) => ({
          id: a.id,
          staffId: a.staffId,
          staff: a.staff,
          allocatedById: a.allocatedById,
          allocatedBy: a.allocatedBy,
          amount: toMoneyNumber(a.amount),
          purpose: a.purpose,
          allocationDate: a.allocationDate,
          previousBalance: toMoneyNumber(a.previousBalance),
          newBalance: toMoneyNumber(a.newBalance),
          createdAt: a.createdAt,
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
    const body = allocateSchema.parse(await request.json());
    const amount = roundMoney(body.amount);
    if (amount <= 0) {
      throw new ApiError("Amount must be greater than zero.", 400);
    }
    const allocationDate = parseSafeDate(body.date);

    const result = await prisma.$transaction(
      async (tx) => {
        // Re-validate hierarchy & active status inside the transaction so concurrent role/status changes cannot bypass rules.
        const access = await getFinanceAccessContext(user, tx);
        assertCanAllocateToStaff(access, body.staffId);

        const targetUser = access.nodes.find((n) => n.id === body.staffId && n.isActive);
        if (!targetUser) {
          throw new ApiError("Selected staff member is not active or does not exist.", 404);
        }

        const amountDecimal = amount.toFixed(2);
        const walletId = randomUUID();

        // Atomic upsert + row-locked increment returning exact post-update balance in minimal round-trips.
        await tx.$executeRaw`
          INSERT INTO "StaffFinanceWallet" ("id", "organizationId", "userId", "balance", "totalAllocated", "totalSpent", "createdAt", "updatedAt")
          VALUES (${walletId}, ${user.organizationId}, ${targetUser.id}, 0, 0, 0, NOW(), NOW())
          ON CONFLICT ("userId") DO NOTHING
        `;

        const [updatedWallet] = await tx.$queryRaw<LockedWalletRow[]>`
          UPDATE "StaffFinanceWallet"
          SET
            "balance" = "balance" + ${amountDecimal}::numeric,
            "totalAllocated" = "totalAllocated" + ${amountDecimal}::numeric,
            "updatedAt" = NOW()
          WHERE "userId" = ${targetUser.id} AND "organizationId" = ${user.organizationId}
          RETURNING "id", "balance", "totalAllocated", "totalSpent"
        `;
        if (!updatedWallet) {
          throw new ApiError("Unable to update staff finance wallet.", 500);
        }

        const newBalance = toMoneyNumber(updatedWallet.balance);
        const previousBalance = roundMoney(newBalance - amount);

        const allocation = await tx.staffAllocation.create({
          data: {
            organizationId: user.organizationId,
            staffId: targetUser.id,
            allocatedById: user.id,
            amount: new Prisma.Decimal(amountDecimal),
            purpose: body.purpose,
            allocationDate,
            previousBalance: new Prisma.Decimal(previousBalance.toFixed(2)),
            newBalance: new Prisma.Decimal(newBalance.toFixed(2)),
          },
          include: {
            staff: { select: { id: true, name: true, email: true, roleTitle: true } },
            allocatedBy: { select: { id: true, name: true, email: true, roleTitle: true } },
          },
        });

        return {
          allocation,
          wallet: {
            userId: targetUser.id,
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
        allocation: {
          id: result.allocation.id,
          staffId: result.allocation.staffId,
          staff: result.allocation.staff,
          allocatedById: result.allocation.allocatedById,
          allocatedBy: result.allocation.allocatedBy,
          amount: toMoneyNumber(result.allocation.amount),
          purpose: result.allocation.purpose,
          allocationDate: result.allocation.allocationDate,
          previousBalance: toMoneyNumber(result.allocation.previousBalance),
          newBalance: toMoneyNumber(result.allocation.newBalance),
          createdAt: result.allocation.createdAt,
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
