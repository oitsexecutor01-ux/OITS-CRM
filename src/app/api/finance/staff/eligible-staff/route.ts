import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { getFinanceAccessContext, toMoneyNumber } from "@/lib/staff-finance-access";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const access = await getFinanceAccessContext(user);
    if (access.roleScope === "STAFF") {
      return NextResponse.json(
        { error: "Only managers and admins can view eligible staff for allocation." },
        { status: 403 },
      );
    }

    const q = new URL(request.url).searchParams.get("q")?.trim().toLowerCase() || "";
    const allowedSet = new Set(access.allocatableStaffIds);
    const candidates = access.nodes.filter((node) => {
      if (!node.isActive || !allowedSet.has(node.id)) return false;
      if (!q) return true;
      return (
        node.name.toLowerCase().includes(q) ||
        node.email.toLowerCase().includes(q) ||
        (node.roleTitle || "").toLowerCase().includes(q) ||
        (node.departmentName || "").toLowerCase().includes(q)
      );
    });

    const wallets = candidates.length
      ? await prisma.staffFinanceWallet.findMany({
          where: {
            organizationId: user.organizationId,
            userId: { in: candidates.map((c) => c.id) },
          },
          select: { userId: true, balance: true, totalAllocated: true, totalSpent: true },
        })
      : [];
    const walletByUserId = new Map(wallets.map((w) => [w.userId, w]));

    const staff = candidates.map((c) => {
      const w = walletByUserId.get(c.id);
      return {
        id: c.id,
        name: c.name,
        email: c.email,
        roleTitle: c.roleTitle,
        department: c.departmentName || c.department || null,
        wallet: {
          balance: toMoneyNumber(w?.balance),
          totalAllocated: toMoneyNumber(w?.totalAllocated),
          totalSpent: toMoneyNumber(w?.totalSpent),
        },
      };
    });

    return NextResponse.json(
      { staff, roleScope: access.roleScope },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
