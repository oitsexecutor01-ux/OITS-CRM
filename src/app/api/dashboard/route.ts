import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { getIstDayRange, getIstMonthRange } from "@/lib/timezone";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const scope = await crmReadScopes(user);
    const now = new Date();
    const todayIst = getIstDayRange(0);
    const monthIst = getIstMonthRange();

    const [
      companiesCount,
      contactsCount,
      activeLeadsCount,
      clientsCount,
      enquiries,
      recentActivities,
      wonUnconvertedCount,
      overdueFollowUpsCount,
      todaysFollowUpsCount,
      todaysAppointmentsCount,
      winsThisMonthCount,
    ] = await Promise.all([
      prisma.company.count({ where: scope.company }),
      prisma.contact.count({ where: { company: scope.company } }),
      prisma.lead.count({ where: { status: { not: "CONVERTED" }, ...scope.lead } }),
      prisma.client.count({ where: scope.client }),
      prisma.enquiry.findMany({
        where: scope.enquiry,
        select: {
          stage: true,
          quotedAmount: true,
        },
      }),
      prisma.activity.findMany({
        where: scope.activity,
        take: 10,
        orderBy: { occurredAt: "desc" },
        include: {
          staff: { select: { id: true, name: true, role: true } },
          company: { select: { id: true, name: true } },
          enquiry: { where: scope.enquiry, select: { id: true, title: true } },
          lead: { where: scope.lead, select: { id: true, companyName: true } },
          client: { where: scope.client, select: { id: true, clientCode: true } },
        },
      }),
      prisma.enquiry.count({
        where: {
          ...scope.enquiry,
          stage: "WON",
          client: null,
          handoffs: { none: {} },
        },
      }),
      prisma.followUp.count({
        where: {
          ...scope.followUp,
          dueAt: { lt: now },
          status: { in: ["PENDING", "SNOOZED"] },
        },
      }),
      prisma.followUp.count({
        where: {
          AND: [scope.followUp],
          dueAt: { gte: todayIst.start, lte: todayIst.end },
        },
      }),
      prisma.appointment.count({
        where: {
          ...scope.appointment,
          startsAt: { gte: todayIst.start, lte: todayIst.end },
          status: "SCHEDULED",
        },
      }),
      prisma.enquiry.count({
        where: {
          ...scope.enquiry,
          stage: "WON",
          updatedAt: { gte: monthIst.start, lte: monthIst.end },
        },
      }),
    ]);

    const stageSummary = enquiries.reduce<Record<string, { count: number; value: number }>>(
      (acc, item) => {
        if (!acc[item.stage]) {
          acc[item.stage] = { count: 0, value: 0 };
        }
        acc[item.stage].count += 1;
        acc[item.stage].value += item.quotedAmount ? Number(item.quotedAmount) : 0;
        return acc;
      },
      {}
    );

    const openPipelineValue = enquiries
      .filter((e) => !["WON", "LOST", "REPEAT"].includes(e.stage))
      .reduce((sum, e) => sum + (e.quotedAmount ? Number(e.quotedAmount) : 0), 0);

    const newEnquiriesCount = stageSummary["NEW"]?.count ?? 0;
    const proposalsAwaitingReplyCount = stageSummary["PROPOSAL_SENT"]?.count ?? 0;

    return NextResponse.json({
      dailyOps: {
        overdueFollowUpsCount,
        todaysFollowUpsCount,
        todaysAppointmentsCount,
        newEnquiriesCount,
        proposalsAwaitingReplyCount,
        winsThisMonthCount,
      },
      stats: {
        companiesCount,
        contactsCount,
        activeLeadsCount,
        clientsCount,
        openEnquiriesCount: enquiries.filter((e) => !["WON", "LOST", "REPEAT"].includes(e.stage)).length,
        openPipelineValue,
        wonUnconvertedCount,
      },
      stageSummary,
      recentActivities,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
