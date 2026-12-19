import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  assertCanReadStaffFinance,
  getFinanceAccessContext,
  roundMoney,
  toMoneyNumber,
} from "@/lib/staff-finance-access";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const access = await getFinanceAccessContext(user);
    const params = new URL(request.url).searchParams;
    const requestedStaffId = assertCanReadStaffFinance(access, params.get("staffId"));
    const category = params.get("category")?.trim() || "";

    const scopeStaffIds = requestedStaffId ? [requestedStaffId] : access.readableStaffIds;

    const [wallets, allocations, expenses] = await Promise.all([
      prisma.staffFinanceWallet.findMany({
        where: {
          organizationId: user.organizationId,
          userId: { in: access.readableStaffIds },
        },
        select: { userId: true, balance: true, totalAllocated: true, totalSpent: true },
      }),
      prisma.staffAllocation.findMany({
        where: {
          organizationId: user.organizationId,
          staffId: { in: scopeStaffIds },
        },
        orderBy: [{ allocationDate: "desc" }, { createdAt: "desc" }],
        take: 150,
        include: {
          staff: { select: { id: true, name: true, email: true, roleTitle: true } },
          allocatedBy: { select: { id: true, name: true, email: true, roleTitle: true } },
        },
      }),
      prisma.staffExpense.findMany({
        where: {
          organizationId: user.organizationId,
          staffId: { in: scopeStaffIds },
          ...(category ? { category: { equals: category, mode: "insensitive" } } : {}),
        },
        orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
        take: 200,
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
      }),
    ]);

    const walletByUserId = new Map(wallets.map((w) => [w.userId, w]));
    const ownWallet = walletByUserId.get(user.id);
    const myWallet = {
      balance: toMoneyNumber(ownWallet?.balance),
      totalAllocated: toMoneyNumber(ownWallet?.totalAllocated),
      totalSpent: toMoneyNumber(ownWallet?.totalSpent),
    };

    const allocatableSet = new Set(access.allocatableStaffIds);
    const managedStaff =
      access.roleScope === "STAFF"
        ? []
        : access.nodes
            .filter((n) => n.isActive && allocatableSet.has(n.id))
            .map((n) => {
              const w = walletByUserId.get(n.id);
              return {
                id: n.id,
                name: n.name,
                email: n.email,
                roleTitle: n.roleTitle,
                department: n.departmentName || n.department || null,
                wallet: {
                  balance: toMoneyNumber(w?.balance),
                  totalAllocated: toMoneyNumber(w?.totalAllocated),
                  totalSpent: toMoneyNumber(w?.totalSpent),
                },
              };
            });

    const teamSummary =
      access.roleScope === "STAFF"
        ? null
        : {
            activeStaffCount: managedStaff.length,
            totalAllocated: roundMoney(managedStaff.reduce((sum, s) => sum + s.wallet.totalAllocated, 0)),
            totalSpent: roundMoney(managedStaff.reduce((sum, s) => sum + s.wallet.totalSpent, 0)),
            totalBalance: roundMoney(managedStaff.reduce((sum, s) => sum + s.wallet.balance, 0)),
          };

    return NextResponse.json(
      {
        roleScope: access.roleScope,
        currentUserId: user.id,
        myWallet,
        teamSummary,
        managedStaff,
        categories: DEFAULT_EXPENSE_CATEGORIES,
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
