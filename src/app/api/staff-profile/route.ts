import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import {
  attendanceDate,
  distanceMeters,
  earlyCheckoutMinutes,
  earlyCheckoutNoteId,
  isEarlyCheckOut,
  isLateCheckIn,
  lateMinutes,
  lateReasonNoteId,
  officeGeofenceNoteId,
  parseOfficeGeofence,
  resolveUserGeofence,
} from "@/lib/attendance";
import { canAccessAdminPage } from "@/lib/admin-page-access-server";
import { logDateSchema } from "@/lib/daily-logs";
import { crmReadScopes, dailyLogAuthorScope } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";

function shiftDate(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function dayStartIst(date: string) {
  return new Date(`${date}T00:00:00+05:30`);
}

function dayEndIst(date: string) {
  return new Date(dayStartIst(date).getTime() + 86_400_000);
}

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    if (!(await canAccessAdminPage(user, "staff-profile"))) {
      throw new ApiError("You are not access this page", 403);
    }

    const { searchParams } = new URL(request.url);
    const today = attendanceDate();
    const to = logDateSchema.parse(searchParams.get("to") ?? today);
    const from = logDateSchema.parse(searchParams.get("from") ?? shiftDate(to, -29));
    if (from > to) {
      throw new ApiError("Start date cannot be after end date.", 400);
    }

    const [scope, authors] = await Promise.all([
      crmReadScopes(user),
      dailyLogAuthorScope(user),
    ]);

    const roster = await prisma.user.findMany({
      where: { id: scope.ownerIds, isActive: true },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        orgRole: true,
        roleTitle: true,
        department: true,
        departmentName: true,
        createdAt: true,
        reportsTo: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    });

    const requestedUserId = searchParams.get("userId");
    const targetUser = requestedUserId
      ? roster.find((u) => u.id === requestedUserId)
      : roster[0] ?? null;

    if (requestedUserId && !targetUser) {
      throw new ApiError("Staff member not found or outside your team.", 404);
    }

    if (!targetUser) {
      return NextResponse.json(
        {
          today,
          from,
          to,
          staffList: [],
          profile: null,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const orgId = user.organizationId ?? "legacy-sivan-films";
    const start = dayStartIst(from);
    const end = dayEndIst(to);
    const staffId = targetUser.id;

    const [
      attendanceRecords,
      geofenceNote,
      dailyLogs,
      tasks,
      taskUpdates,
      followUps,
      reminders,
      appointments,
      leads,
      enquiries,
      quotations,
      receipts,
      handoffs,
      expenses,
      allocations,
      wallet,
    ] = await Promise.all([
      prisma.attendance.findMany({
        where: { userId: staffId, workDate: { gte: from, lte: to } },
        orderBy: [{ workDate: "desc" }, { checkInAt: "desc" }],
      }),
      prisma.personalNote.findFirst({
        where: { id: officeGeofenceNoteId(orgId) },
        select: { content: true },
      }),
      prisma.dailyLog.findMany({
        where: {
          author: authors,
          authorId: staffId,
          workDate: { gte: from, lte: to },
        },
        select: {
          id: true,
          workDate: true,
          title: true,
          project: true,
          details: true,
          status: true,
          minutes: true,
          pendingWork: true,
          blockers: true,
          nextPlan: true,
          reviewRemark: true,
          startedAt: true,
          approvedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
      }),
      prisma.staffTask.findMany({
        where: {
          AND: [
            scope.task,
            { assigneeId: staffId },
            {
              OR: [
                { status: { not: "COMPLETED" } },
                { updatedAt: { gte: start, lt: end } },
              ],
            },
          ],
        },
        select: {
          id: true,
          title: true,
          project: true,
          priority: true,
          status: true,
          dueDate: true,
          createdAt: true,
          updatedAt: true,
          updates: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { details: true, blockers: true, nextPlan: true, minutes: true, createdAt: true },
          },
        },
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
        take: 200,
      }),
      prisma.taskUpdate.findMany({
        where: {
          task: scope.task,
          authorId: staffId,
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          taskId: true,
          minutes: true,
          blockers: true,
          details: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.followUp.findMany({
        where: {
          AND: [
            scope.followUp,
            { assignedToId: staffId },
            {
              OR: [
                { status: { in: ["PENDING", "SNOOZED"] } },
                { dueAt: { gte: start, lt: end } },
              ],
            },
          ],
        },
        select: {
          id: true,
          title: true,
          status: true,
          dueAt: true,
          completedAt: true,
          company: { select: { name: true } },
        },
        orderBy: { dueAt: "desc" },
        take: 150,
      }),
      prisma.reminder.findMany({
        where: {
          AND: [
            scope.reminder,
            { userId: staffId },
            {
              OR: [
                { status: { not: "COMPLETED" } },
                { remindAt: { gte: start, lt: end } },
              ],
            },
          ],
        },
        select: {
          id: true,
          title: true,
          status: true,
          remindAt: true,
          companyName: true,
        },
        orderBy: { remindAt: "desc" },
        take: 150,
      }),
      prisma.appointment.findMany({
        where: {
          AND: [
            scope.appointment,
            { assignedStaffId: staffId, retiredAt: null, startsAt: { gte: start, lt: end } },
          ],
        },
        select: {
          id: true,
          title: true,
          status: true,
          startsAt: true,
          company: { select: { name: true } },
        },
        orderBy: { startsAt: "desc" },
        take: 100,
      }),
      prisma.lead.findMany({
        where: {
          AND: [scope.lead, { assignedStaffId: staffId, createdAt: { gte: start, lt: end } }],
        },
        select: {
          id: true,
          companyName: true,
          contactName: true,
          source: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
      prisma.enquiry.findMany({
        where: {
          AND: [scope.enquiry, { ownerId: staffId, createdAt: { gte: start, lt: end } }],
        },
        select: {
          id: true,
          title: true,
          stage: true,
          quotedAmount: true,
          createdAt: true,
          company: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
      prisma.quotation.findMany({
        where: {
          AND: [scope.quotation, { createdById: staffId, createdAt: { gte: start, lt: end } }],
        },
        select: {
          id: true,
          quoteRef: true,
          amount: true,
          currency: true,
          status: true,
          createdAt: true,
          company: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.receipt.findMany({
        where: {
          AND: [scope.receipt, { recordedById: staffId, receivedAt: { gte: start, lt: end } }],
        },
        select: {
          id: true,
          receiptNumber: true,
          amount: true,
          currency: true,
          paymentMode: true,
          receivedAt: true,
          company: { select: { name: true } },
        },
        orderBy: { receivedAt: "desc" },
        take: 100,
      }),
      prisma.deliveryHandoff.findMany({
        where: {
          AND: [
            scope.handoff,
            { deliveryOwnerId: staffId },
            {
              OR: [
                { status: { not: "COMPLETED" } },
                { createdAt: { gte: start, lt: end } },
              ],
            },
          ],
        },
        select: {
          id: true,
          agreedScope: true,
          status: true,
          targetDeliveryDate: true,
          company: { select: { name: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
      prisma.staffExpense.findMany({
        where: {
          organizationId: orgId,
          staffId,
          expenseDate: { gte: start, lt: end },
        },
        select: {
          id: true,
          category: true,
          amount: true,
          expenseDate: true,
          note: true,
          billFileName: true,
        },
        orderBy: { expenseDate: "desc" },
        take: 150,
      }),
      prisma.staffAllocation.findMany({
        where: {
          organizationId: orgId,
          staffId,
          allocationDate: { gte: start, lt: end },
        },
        select: {
          id: true,
          amount: true,
          purpose: true,
          allocationDate: true,
          allocatedBy: { select: { name: true } },
        },
        orderBy: { allocationDate: "desc" },
        take: 100,
      }),
      prisma.staffFinanceWallet.findUnique({
        where: { userId: staffId },
        select: { balance: true, totalAllocated: true, totalSpent: true },
      }),
    ]);

    const reasonNoteIds = attendanceRecords.flatMap((a) => [
      lateReasonNoteId(staffId, a.workDate),
      earlyCheckoutNoteId(staffId, a.workDate),
    ]);
    const reasonNotes = reasonNoteIds.length
      ? await prisma.personalNote.findMany({
          where: { id: { in: reasonNoteIds } },
          select: { id: true, content: true },
        })
      : [];
    const reasonMap = new Map(reasonNotes.map((n) => [n.id, n.content]));
    const geofence = parseOfficeGeofence(geofenceNote?.content);
    const rule = resolveUserGeofence(staffId, geofence);

    const attendanceList = attendanceRecords.map((att) => {
      const late = isLateCheckIn(att.checkInAt, att);
      const lateMins = lateMinutes(att.checkInAt, att);
      const early = att.checkOutAt ? isEarlyCheckOut(att.checkOutAt, att) : false;
      const earlyMins = att.checkOutAt ? earlyCheckoutMinutes(att.checkOutAt, att) : 0;
      const workedMins = att.checkOutAt
        ? Math.max(0, Math.floor((att.checkOutAt.getTime() - att.checkInAt.getTime()) / 60_000))
        : att.workDate === today
          ? Math.max(0, Math.floor((Date.now() - att.checkInAt.getTime()) / 60_000))
          : null;

      let geofenceStatus: "office" | "custom" | "exempt" | "outside" | "none" = "none";
      let distanceFromTargetMeters: number | null = null;
      if (rule) {
        if (rule.mode === "exempt") {
          geofenceStatus = "exempt";
        } else {
          const dist = distanceMeters(
            att.checkInLatitude,
            att.checkInLongitude,
            rule.latitude,
            rule.longitude,
          );
          distanceFromTargetMeters = Math.round(dist);
          geofenceStatus = dist > rule.radiusMeters ? "outside" : rule.mode;
        }
      }

      return {
        id: att.id,
        workDate: att.workDate,
        checkInAt: att.checkInAt.toISOString(),
        checkOutAt: att.checkOutAt ? att.checkOutAt.toISOString() : null,
        workedMinutes: workedMins,
        isActiveToday: !att.checkOutAt && att.workDate === today,
        isLate: late,
        lateMinutes: lateMins,
        lateReason: reasonMap.get(lateReasonNoteId(staffId, att.workDate)) ?? "",
        isEarlyCheckout: early,
        earlyCheckoutMinutes: earlyMins,
        earlyCheckoutReason: reasonMap.get(earlyCheckoutNoteId(staffId, att.workDate)) ?? "",
        geofenceStatus,
        distanceFromTargetMeters,
      };
    });

    const completedSessions = attendanceList.filter((a) => a.checkOutAt && a.workedMinutes !== null);
    const totalWorkedMinutes = completedSessions.reduce((sum, a) => sum + (a.workedMinutes ?? 0), 0);
    const avgWorkedMinutes = completedSessions.length
      ? Math.round(totalWorkedMinutes / completedSessions.length)
      : 0;

    const tasksCompleted = tasks.filter((t) => t.status === "COMPLETED").length;
    const tasksPending = tasks.filter((t) => t.status !== "COMPLETED").length;
    const tasksOverdue = tasks.filter(
      (t) => t.status !== "COMPLETED" && t.dueDate && t.dueDate < today,
    ).length;

    const followUpsPending = followUps.filter((f) => f.status === "PENDING" || f.status === "SNOOZED").length;
    const followUpsCompleted = followUps.filter((f) => f.status === "COMPLETED").length;
    const remindersPending = reminders.filter((r) => r.status !== "COMPLETED").length;
    const remindersCompleted = reminders.filter((r) => r.status === "COMPLETED").length;

    const quotationsAmount = quotations.reduce((sum, q) => sum + Number(q.amount), 0);
    const receiptsAmount = receipts.reduce((sum, r) => sum + Number(r.amount), 0);
    const expensesTotal = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const allocationsTotal = allocations.reduce((sum, a) => sum + Number(a.amount), 0);

    return NextResponse.json(
      {
        today,
        from,
        to,
        staffList: roster.map((u) => ({
          id: u.id,
          name: u.name,
          role: u.roleTitle || u.orgRole || u.role,
          department: u.departmentName || u.department || "",
        })),
        profile: {
          user: {
            id: targetUser.id,
            name: targetUser.name,
            email: targetUser.email,
            role: targetUser.roleTitle || targetUser.orgRole || targetUser.role,
            department: targetUser.departmentName || targetUser.department || "",
            reportsTo: targetUser.reportsTo?.name ?? "",
            joinedAt: targetUser.createdAt.toISOString(),
          },
          summary: {
            presentDays: attendanceList.length,
            lateDays: attendanceList.filter((a) => a.isLate).length,
            earlyCheckoutDays: attendanceList.filter((a) => a.isEarlyCheckout).length,
            missingCheckoutDays: attendanceList.filter((a) => !a.checkOutAt && a.workDate < today).length,
            totalWorkedMinutes,
            avgWorkedMinutes,
            tasksCompleted,
            tasksPending,
            tasksOverdue,
            taskUpdateMinutes: taskUpdates.reduce((sum, u) => sum + u.minutes, 0),
            dailyLogsCount: dailyLogs.length,
            dailyLogsPendingApproval: dailyLogs.filter((l) => l.status === "PENDING_APPROVAL").length,
            dailyLogsBlocked: dailyLogs.filter((l) => l.status === "BLOCKED").length,
            dailyLogsMinutes: dailyLogs.reduce((sum, l) => sum + l.minutes, 0),
            followUpsCompleted,
            followUpsPending,
            remindersCompleted,
            remindersPending,
            appointmentsCount: appointments.length,
            leadsCount: leads.length,
            enquiriesCount: enquiries.length,
            quotationsCount: quotations.length,
            quotationsAmount,
            receiptsCount: receipts.length,
            receiptsAmount,
            handoffsPending: handoffs.filter((h) => h.status !== "COMPLETED").length,
            expensesCount: expenses.length,
            expensesTotal,
            allocationsTotal,
            walletBalance: wallet ? Number(wallet.balance) : 0,
            walletTotalAllocated: wallet ? Number(wallet.totalAllocated) : 0,
            walletTotalSpent: wallet ? Number(wallet.totalSpent) : 0,
          },
          attendance: attendanceList,
          tasks: tasks.map((t) => ({
            id: t.id,
            title: t.title,
            project: t.project,
            priority: t.priority,
            status: t.status,
            dueDate: t.dueDate,
            isOverdue: t.status !== "COMPLETED" && !!t.dueDate && t.dueDate < today,
            latestUpdate: t.updates[0]
              ? {
                  details: t.updates[0].details,
                  blockers: t.updates[0].blockers,
                  nextPlan: t.updates[0].nextPlan,
                  minutes: t.updates[0].minutes,
                  createdAt: t.updates[0].createdAt.toISOString(),
                }
              : null,
          })),
          dailyLogs: dailyLogs.map((l) => ({
            id: l.id,
            workDate: l.workDate,
            title: l.title,
            project: l.project,
            details: l.details,
            status: l.status,
            minutes: l.minutes,
            pendingWork: l.pendingWork,
            blockers: l.blockers,
            nextPlan: l.nextPlan,
            reviewRemark: l.reviewRemark,
          })),
          sales: {
            followUps: followUps.map((f) => ({
              id: f.id,
              title: f.title,
              companyName: f.company.name,
              status: f.status,
              dueAt: f.dueAt.toISOString(),
            })),
            reminders: reminders.map((r) => ({
              id: r.id,
              title: r.title,
              companyName: r.companyName ?? "",
              status: r.status,
              remindAt: r.remindAt.toISOString(),
            })),
            leads: leads.map((l) => ({
              id: l.id,
              companyName: l.companyName,
              contactName: l.contactName,
              source: l.source,
              status: l.status,
              createdAt: l.createdAt.toISOString(),
            })),
            enquiries: enquiries.map((e) => ({
              id: e.id,
              title: e.title,
              companyName: e.company.name,
              stage: e.stage,
              quotedAmount: e.quotedAmount ? Number(e.quotedAmount) : null,
              createdAt: e.createdAt.toISOString(),
            })),
            quotations: quotations.map((q) => ({
              id: q.id,
              quoteRef: q.quoteRef,
              companyName: q.company.name,
              amount: Number(q.amount),
              currency: q.currency,
              status: q.status,
              createdAt: q.createdAt.toISOString(),
            })),
            receipts: receipts.map((r) => ({
              id: r.id,
              receiptNumber: r.receiptNumber,
              companyName: r.company.name,
              amount: Number(r.amount),
              currency: r.currency,
              paymentMode: r.paymentMode,
              receivedAt: r.receivedAt.toISOString(),
            })),
            handoffs: handoffs.map((h) => ({
              id: h.id,
              companyName: h.company.name,
              agreedScope: h.agreedScope,
              status: h.status,
              targetDeliveryDate: h.targetDeliveryDate ? h.targetDeliveryDate.toISOString() : null,
            })),
          },
          finance: {
            expenses: expenses.map((e) => ({
              id: e.id,
              category: e.category,
              amount: Number(e.amount),
              expenseDate: e.expenseDate.toISOString(),
              note: e.note,
              hasBill: !!e.billFileName,
            })),
            allocations: allocations.map((a) => ({
              id: a.id,
              amount: Number(a.amount),
              purpose: a.purpose,
              allocationDate: a.allocationDate.toISOString(),
              allocatedBy: a.allocatedBy.name,
            })),
          },
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
