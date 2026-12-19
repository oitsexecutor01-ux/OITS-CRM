import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import {
  getFinanceAccessContext,
  isFinanceAdmin,
  roundMoney,
  toMoneyNumber,
} from "@/lib/staff-finance-access";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const access = await getFinanceAccessContext(user);

    // Non-admins MUST NEVER receive company-wide budget, income, expense, goals, or subscriptions.
    if (!isFinanceAdmin(user)) {
      const ownWallet = await prisma.staffFinanceWallet.findFirst({
        where: { organizationId: user.organizationId, userId: user.id },
        select: { balance: true, totalAllocated: true, totalSpent: true },
      });

      if (access.roleScope === "STAFF") {
        return NextResponse.json(
          {
            roleScope: "STAFF",
            myWallet: {
              balance: toMoneyNumber(ownWallet?.balance),
              totalAllocated: toMoneyNumber(ownWallet?.totalAllocated),
              totalSpent: toMoneyNumber(ownWallet?.totalSpent),
            },
          },
          { headers: { "Cache-Control": "private, no-store" } },
        );
      }

      const teamWallets = access.allocatableStaffIds.length
        ? await prisma.staffFinanceWallet.findMany({
            where: {
              organizationId: user.organizationId,
              userId: { in: access.allocatableStaffIds },
            },
            select: { balance: true, totalAllocated: true, totalSpent: true },
          })
        : [];

      return NextResponse.json(
        {
          roleScope: "MANAGER",
          myWallet: {
            balance: toMoneyNumber(ownWallet?.balance),
            totalAllocated: toMoneyNumber(ownWallet?.totalAllocated),
            totalSpent: toMoneyNumber(ownWallet?.totalSpent),
          },
          teamSummary: {
            activeStaffCount: access.allocatableStaffIds.length,
            totalAllocated: roundMoney(teamWallets.reduce((s, w) => s + toMoneyNumber(w.totalAllocated), 0)),
            totalSpent: roundMoney(teamWallets.reduce((s, w) => s + toMoneyNumber(w.totalSpent), 0)),
            totalBalance: roundMoney(teamWallets.reduce((s, w) => s + toMoneyNumber(w.balance), 0)),
          },
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const [transactions, eventTransactions, categories, goals, subscriptions, staffWallets, staffAllocations, staffExpenses] = await Promise.all([
      prisma.financeTransaction.findMany({
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: { category: { select: { id: true, name: true, color: true, type: true } } },
      }),
      prisma.financeEventTransaction.findMany({
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: {
          event: { select: { id: true, name: true } },
          category: { select: { id: true, name: true, color: true, type: true } },
        },
      }),
      prisma.financeCategory.findMany({ orderBy: [{ type: "asc" }, { name: "asc" }] }),
      prisma.financeGoal.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }] }),
      prisma.financeSubscription.findMany({ orderBy: [{ nextBillingDate: "asc" }] }),
      prisma.staffFinanceWallet.findMany({
        where: { organizationId: user.organizationId },
        select: { balance: true, totalAllocated: true, totalSpent: true },
      }),
      prisma.staffAllocation.findMany({
        where: { organizationId: user.organizationId },
        orderBy: [{ allocationDate: "desc" }, { createdAt: "desc" }],
        take: 20,
        include: {
          staff: { select: { id: true, name: true } },
          allocatedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.staffExpense.findMany({
        where: { organizationId: user.organizationId },
        orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
        take: 20,
        select: {
          id: true,
          category: true,
          amount: true,
          expenseDate: true,
          note: true,
          createdAt: true,
          staff: { select: { id: true, name: true } },
        },
      }),
    ]);

    const mappedAllocations = staffAllocations.map((a) => ({
      id: `alloc-${a.id}`,
      source: "STAFF_ALLOCATION" as const,
      type: "EXPENSE" as const,
      amount: toMoneyNumber(a.amount),
      description: `Allocated to ${a.staff.name} — ${a.purpose}`,
      date: a.allocationDate,
      createdAt: a.createdAt,
      paymentMethod: "Staff Wallet Allocation",
      category: { id: "staff-allocation", name: "Staff Allocation", color: "#4f46e5", type: "EXPENSE" as const },
      event: null as { id: string; name: string } | null,
      staffLabel: `${a.staff.name} (by ${a.allocatedBy.name})`,
    }));

    const mappedStaffExpenses = staffExpenses.map((e) => ({
      id: `exp-${e.id}`,
      source: "STAFF_EXPENSE" as const,
      type: "EXPENSE" as const,
      amount: toMoneyNumber(e.amount),
      description: `${e.staff.name} · ${e.category}${e.note ? ` — ${e.note}` : ""}`,
      date: e.expenseDate,
      createdAt: e.createdAt,
      paymentMethod: "Staff Wallet",
      category: { id: `staff-expense:${e.category}`, name: e.category, color: "#e11d48", type: "EXPENSE" as const },
      event: null as { id: string; name: string } | null,
      staffLabel: e.staff.name,
    }));

    const companyAndEventTransactions = [
      ...transactions.map((t) => ({
        ...t,
        source: "COMPANY" as const,
        event: null as { id: string; name: string } | null,
        staffLabel: null as string | null,
      })),
      ...eventTransactions.map((t) => ({
        ...t,
        source: "EVENT" as const,
        staffLabel: null as string | null,
      })),
    ];

    const allTransactions = [
      ...companyAndEventTransactions,
      ...mappedAllocations,
      ...mappedStaffExpenses,
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const totalStaffAllocated = roundMoney(staffWallets.reduce((s, w) => s + toMoneyNumber(w.totalAllocated), 0));
    const totalStaffSpent = roundMoney(staffWallets.reduce((s, w) => s + toMoneyNumber(w.totalSpent), 0));
    const totalStaffBalance = roundMoney(staffWallets.reduce((s, w) => s + toMoneyNumber(w.balance), 0));

    const totalIncome = companyAndEventTransactions
      .filter((t) => t.type === "INCOME")
      .reduce((sum, t) => sum + t.amount, 0);
    // Avoid double-counting: count cash disbursed to staff wallets (allocations), not both allocation and spend.
    const totalExpense = roundMoney(
      companyAndEventTransactions
        .filter((t) => t.type === "EXPENSE")
        .reduce((sum, t) => sum + t.amount, 0) + totalStaffAllocated,
    );
    const netBalance = roundMoney(totalIncome - totalExpense);

    const monthlySubscriptionCost = subscriptions
      .filter((s) => s.isActive)
      .reduce((sum, s) => {
        if (s.billingCycle === "YEARLY") return sum + s.amount / 12;
        if (s.billingCycle === "WEEKLY") return sum + s.amount * 4.33;
        return sum + s.amount;
      }, 0);

    const categoryBreakdown = categories.map((cat) => {
      const spent = transactions
        .filter((t) => t.categoryId === cat.id)
        .reduce((sum, t) => sum + t.amount, 0);
      return {
        id: cat.id,
        name: cat.name,
        type: cat.type,
        color: cat.color,
        budgetLimit: cat.budgetLimit,
        total: spent,
      };
    });

    return NextResponse.json(
      {
        roleScope: "ADMIN",
        summary: {
          totalIncome,
          totalExpense,
          netBalance,
          transactionCount: allTransactions.length,
          activeGoalsCount: goals.filter((g) => g.status === "ACTIVE").length,
          activeSubscriptionsCount: subscriptions.filter((s) => s.isActive).length,
          monthlySubscriptionCost,
        },
        staffFinanceSummary: {
          activeStaffCount: access.allocatableStaffIds.length,
          totalAllocated: totalStaffAllocated,
          totalSpent: totalStaffSpent,
          totalBalance: totalStaffBalance,
        },
        recentTransactions: allTransactions.slice(0, 8),
        categoryBreakdown,
        goals,
        subscriptions,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
