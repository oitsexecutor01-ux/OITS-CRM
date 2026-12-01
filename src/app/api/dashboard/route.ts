import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { getIstDayRange, getIstMonthRange } from "@/lib/timezone";

export async function GET() {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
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
      todaysAppointmentsCount,
      winsThisMonthCount,
    ] = await Promise.all([
      prisma.company.count(),
      prisma.contact.count(),
      prisma.lead.count({ where: { status: { not: "CONVERTED" } } }),
      prisma.client.count(),
      prisma.enquiry.findMany({
        select: {
          stage: true,
          quotedAmount: true,
        },
      }),
      prisma.activity.findMany({
        take: 10,
        orderBy: { occurredAt: "desc" },
        include: {
          staff: { select: { id: true, name: true, role: true } },
          company: { select: { id: true, name: true } },
          enquiry: { select: { id: true, title: true } },
          lead: { select: { id: true, companyName: true } },
          client: { select: { id: true, clientCode: true } },
        },
      }),
      prisma.enquiry.count({
        where: {
          stage: "WON",
          client: null,
          handoffs: { none: {} },
        },
      }),
      prisma.followUp.count({
        where: {
          dueAt: { lt: now },
          status: { in: ["PENDING", "SNOOZED"] },
        },
      }),
      prisma.appointment.count({
        where: {
          startsAt: { gte: todayIst.start, lte: todayIst.end },
          status: "SCHEDULED",
        },
      }),
      prisma.enquiry.count({
        where: {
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
      .filter((e) => !["WON", "LOST"].includes(e.stage))
      .reduce((sum, e) => sum + (e.quotedAmount ? Number(e.quotedAmount) : 0), 0);

    const newEnquiriesCount = stageSummary["NEW"]?.count ?? 0;
    const proposalsAwaitingReplyCount = stageSummary["PROPOSAL_SENT"]?.count ?? 0;

    return NextResponse.json({
      dailyOps: {
        overdueFollowUpsCount,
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
        openEnquiriesCount: enquiries.filter((e) => !["WON", "LOST"].includes(e.stage)).length,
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
