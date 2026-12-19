import { reportingBranchIds } from "@/lib/organization";
import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";

function getMonthRangeIst(monthParam: string | null): { month: string; start: Date; end: Date } {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);

  let year = istNow.getUTCFullYear();
  let monthIdx = istNow.getUTCMonth();

  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [y, m] = monthParam.split("-").map(Number);
    year = y;
    monthIdx = m - 1;
  }

  const start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0) - istOffsetMs);
  const end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999) - istOffsetMs);
  const month = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;

  return { month, start, end };
}

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("reports:read", "Sales and activity reports");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const { month, start, end } = getMonthRangeIst(searchParams.get("month"));

    const scope = await crmReadScopes(user);
    const staffId = searchParams.get("staff");
    const branchId = searchParams.get("branch");
    const teamPlan = user.organization?.subscriptionPlan === "team";
    if ((staffId || branchId) && !teamPlan) {
      return NextResponse.json({ error: "Staff and reporting branch filters require Team.", nextPlan: "Team", code: "SUBSCRIPTION_LIMIT" }, { status: 402 });
    }
    const roster = await prisma.user.findMany({
      where: { id: scope.ownerIds, isActive: true },
      select: { id: true, name: true, role: true, isActive: true, reportsToId: true },
    });
    const branchIds = branchId ? reportingBranchIds(branchId, roster) : null;
    const filtered = roster.filter(person => (!staffId || person.id === staffId) && (!branchIds || branchIds.includes(person.id)));
    const owners = staffId || branchId ? { in: filtered.map(person => person.id) } : undefined;
    const users = filtered.filter(person => person.isActive);
    const [enquiries, quotations, receipts, leads, activities] = await Promise.all([
      prisma.enquiry.findMany({
        where: { AND: [scope.enquiry, { ownerId: owners }], createdAt: { gte: start, lte: end } },
        select: { id: true, stage: true, quotedAmount: true, ownerId: true },
      }),
      prisma.quotation.findMany({
        where: { AND: [scope.quotation, { createdById: owners }], createdAt: { gte: start, lte: end } },
        select: {
          id: true,
          quoteRef: true,
          amount: true,
          currency: true,
          status: true,
          sentDate: true,
          company: { select: { name: true } },
        },
      }),
      prisma.receipt.findMany({
        where: { AND: [scope.receipt, { recordedById: owners }], receivedAt: { gte: start, lte: end } },
        orderBy: { receivedAt: "desc" },
        include: {
          company: { select: { id: true, name: true } },
          quotation: { where: scope.quotation, select: { id: true, quoteRef: true } },
          recordedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.lead.findMany({
        where: { AND: [scope.lead, { assignedStaffId: owners }], createdAt: { gte: start, lte: end } },
        select: { id: true, status: true, assignedStaffId: true },
      }),
      prisma.activity.findMany({
        where: { AND: [scope.activity, { staffId: owners }], occurredAt: { gte: start, lte: end } },
        select: { id: true, staffId: true },
      }),
    ]);

    const wonEnquiries = enquiries.filter((e) => e.stage === "WON");
    const lostEnquiries = enquiries.filter((e) => e.stage === "LOST");
    const wonValue = wonEnquiries.reduce(
      (sum, e) => sum + (e.quotedAmount ? Number(e.quotedAmount) : 0),
      0
    );

    const teamPerformance = users.map((u) => {
      const userLeads = leads.filter((l) => l.assignedStaffId === u.id).length;
      const userEnquiries = enquiries.filter((e) => e.ownerId === u.id);
      const userWon = userEnquiries.filter((e) => e.stage === "WON");
      const userWonValue = userWon.reduce(
        (sum, e) => sum + (e.quotedAmount ? Number(e.quotedAmount) : 0),
        0
      );
      const userActivities = activities.filter((a) => a.staffId === u.id).length;

      return {
        userId: u.id,
        name: u.name,
        role: u.role,
        assignedLeads: userLeads,
        ownedEnquiries: userEnquiries.length,
        wonCount: userWon.length,
        wonValue: userWonValue,
        activitiesLogged: userActivities,
      };
    });

    const quotationSummary = {
      totalCount: quotations.length,
      totalAmount: quotations.reduce((sum, q) => sum + Number(q.amount), 0),
      byStatus: quotations.reduce<Record<string, { count: number; amount: number }>>(
        (acc, q) => {
          if (!acc[q.status]) acc[q.status] = { count: 0, amount: 0 };
          acc[q.status].count += 1;
          acc[q.status].amount += Number(q.amount);
          return acc;
        },
        {}
      ),
    };

    const totalReceiptsAmount = receipts.reduce((sum, r) => sum + Number(r.amount), 0);

    return NextResponse.json({
      month,
      salesSummary: {
        totalEnquiries: enquiries.length,
        wonCount: wonEnquiries.length,
        lostCount: lostEnquiries.length,
        wonValue,
        conversionRate:
          enquiries.length > 0
            ? Math.round((wonEnquiries.length / enquiries.length) * 100)
            : 0,
        totalLeads: leads.length,
        totalReceiptsAmount,
        receiptsCount: receipts.length,
      },
      teamPerformance,
      filterOptions: teamPlan ? roster.map(({ id, name, reportsToId }) => ({ id, name, reportsToId })) : undefined,
      quotationSummary,
      receipts,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
