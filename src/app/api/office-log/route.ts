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
import { nextWorkDate, priorityNoteId } from "@/lib/attendance-review";
import { canAccessAdminPage } from "@/lib/admin-page-access-server";
import { logDateSchema } from "@/lib/daily-logs";
import {
  dailyLogTodosNoteId,
  formatReminderTime,
  parseDailyLogTodos,
  selectTodosForDate,
  type DailyLogTodoView,
} from "@/lib/daily-log-todos";
import {
  parseRegularTaskLogs,
  parseRegularTasks,
  regularTaskCompletionsForDate,
  regularTaskLogsNoteId,
  regularTasksNoteId,
} from "@/lib/regular-tasks";
import { crmReadScopes, dailyLogAuthorScope } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";
import { isFinanceAdmin } from "@/lib/staff-finance-access";

function dayBoundsIst(date: string) {
  const start = new Date(`${date}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start, end };
}

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    if (!(await canAccessAdminPage(user, "office-log"))) {
      throw new ApiError("You are not access this page", 403);
    }

    const { searchParams } = new URL(request.url);
    const today = attendanceDate();
    const date = logDateSchema.parse(searchParams.get("date") ?? today);
    const nextDate = nextWorkDate(date);
    const { start, end } = dayBoundsIst(date);
    const canViewFinanceTransactions = isFinanceAdmin(user);

    const [scope, authors] = await Promise.all([
      crmReadScopes(user),
      dailyLogAuthorScope(user),
    ]);

    const users = await prisma.user.findMany({
      where: { id: scope.ownerIds, isActive: true },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        orgRole: true,
        roleTitle: true,
        departmentName: true,
        department: true,
      },
      orderBy: { name: "asc" },
    });

    const userIds = users.map((u) => u.id);
    const orgId = user.organizationId ?? "legacy-sivan-films";
    const noteIds = userIds.flatMap((id) => [
      lateReasonNoteId(id, date),
      earlyCheckoutNoteId(id, date),
      priorityNoteId(id, nextDate),
      dailyLogTodosNoteId(id),
      regularTaskLogsNoteId(id),
    ]).concat(regularTasksNoteId(orgId));

    const [
      attendanceRecords,
      notes,
      geofenceNote,
      dailyLogs,
      staffTasks,
      taskUpdates,
      followUps,
      reminders,
      appointments,
      activities,
      leads,
      enquiries,
      quotations,
      receipts,
      handoffs,
      whatsAppConversations,
      aiCalls,
      pendingAiRecords,
      productionOrders,
      staffExpenses,
      staffAllocations,
      staffWallets,
      financeTransactions,
      financeEventTransactions,
    ] = await Promise.all([
      prisma.attendance.findMany({
        where: { userId: scope.ownerIds, workDate: date },
        orderBy: { checkInAt: "asc" },
      }),
      noteIds.length
        ? prisma.personalNote.findMany({
            where: { id: { in: noteIds } },
            select: { id: true, ownerId: true, content: true },
          })
        : Promise.resolve([]),
      prisma.personalNote.findFirst({
        where: { id: officeGeofenceNoteId(orgId) },
        select: { content: true },
      }),
      prisma.dailyLog.findMany({
        where: { author: authors, workDate: date },
        select: {
          id: true,
          authorId: true,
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
        orderBy: { createdAt: "desc" },
      }),
      prisma.staffTask.findMany({
        where: {
          AND: [
            scope.task,
            {
              OR: [
                { dueDate: date },
                { createdAt: { gte: start, lt: end } },
              ],
            },
          ],
        },
        select: {
          id: true,
          title: true,
          project: true,
          assigneeId: true,
          dueDate: true,
          priority: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.taskUpdate.findMany({
        where: {
          task: scope.task,
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          taskId: true,
          authorId: true,
          fromStatus: true,
          status: true,
          details: true,
          minutes: true,
          blockers: true,
          nextPlan: true,
          createdAt: true,
          task: {
            select: { id: true, title: true, project: true, assigneeId: true, status: true },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.followUp.findMany({
        where: {
          AND: [scope.followUp],
          dueAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          title: true,
          status: true,
          dueAt: true,
          assignedToId: true,
          completedAt: true,
          company: { select: { name: true } },
        },
        orderBy: { dueAt: "asc" },
      }),
      prisma.reminder.findMany({
        where: {
          AND: [scope.reminder, { userId: user.id }],
          remindAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          title: true,
          status: true,
          remindAt: true,
          userId: true,
          companyName: true,
        },
        orderBy: { remindAt: "asc" },
      }),
      prisma.appointment.findMany({
        where: {
          AND: [scope.appointment],
          retiredAt: null,
          startsAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          title: true,
          status: true,
          startsAt: true,
          assignedStaffId: true,
          company: { select: { name: true } },
        },
        orderBy: { startsAt: "asc" },
      }),
      prisma.activity.findMany({
        where: {
          AND: [scope.activity],
          occurredAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          type: true,
          summary: true,
          outcome: true,
          staffId: true,
          occurredAt: true,
        },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.lead.findMany({
        where: {
          AND: [scope.lead],
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          companyName: true,
          contactName: true,
          status: true,
          source: true,
          assignedStaffId: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.enquiry.findMany({
        where: {
          AND: [scope.enquiry],
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          title: true,
          stage: true,
          quotedAmount: true,
          ownerId: true,
          createdAt: true,
          company: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.quotation.findMany({
        where: {
          AND: [scope.quotation],
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          quoteRef: true,
          amount: true,
          currency: true,
          status: true,
          createdById: true,
          createdAt: true,
          company: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.receipt.findMany({
        where: {
          AND: [scope.receipt],
          receivedAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          receiptNumber: true,
          amount: true,
          currency: true,
          paymentMode: true,
          recordedById: true,
          receivedAt: true,
          company: { select: { name: true } },
        },
        orderBy: { receivedAt: "desc" },
      }),
      prisma.deliveryHandoff.findMany({
        where: {
          AND: [
            scope.handoff,
            {
              OR: [
                { createdAt: { gte: start, lt: end } },
                { targetDeliveryDate: { gte: start, lt: end } },
              ],
            },
          ],
        },
        select: {
          id: true,
          agreedScope: true,
          status: true,
          deliveryOwnerId: true,
          targetDeliveryDate: true,
          createdAt: true,
          company: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.whatsAppConversation.findMany({
        where: {
          organizationId: orgId,
          lastMessageAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          senderName: true,
          phone: true,
          lastMessageAt: true,
          lastCustomerMessageAt: true,
          lastMessagePreview: true,
          ownerId: true,
          company: { select: { name: true } },
        },
        orderBy: { lastMessageAt: "desc" },
        take: 100,
      }),
      prisma.aiCallRecord.findMany({
        where: {
          organizationId: orgId,
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          phone: true,
          direction: true,
          status: true,
          durationSeconds: true,
          summary: true,
          outcome: true,
          initiatedById: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.pendingAiRecord.findMany({
        where: {
          organizationId: orgId,
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          channel: true,
          senderName: true,
          phone: true,
          companyName: true,
          summary: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.productionOrder.findMany({
        where: {
          organizationId: orgId,
          OR: [
            { createdAt: { gte: start, lt: end } },
            { dueDate: { gte: start, lt: end } },
          ],
        },
        select: {
          id: true,
          batchCode: true,
          productName: true,
          quantity: true,
          unit: true,
          status: true,
          assignedLine: true,
          dueDate: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.staffExpense.findMany({
        where: {
          organizationId: orgId,
          staffId: scope.ownerIds,
          expenseDate: { gte: start, lt: end },
        },
        select: {
          id: true,
          staffId: true,
          category: true,
          amount: true,
          expenseDate: true,
          note: true,
          billFileName: true,
          previousBalance: true,
          newBalance: true,
          staff: { select: { name: true } },
        },
        orderBy: { expenseDate: "desc" },
      }),
      prisma.staffAllocation.findMany({
        where: {
          organizationId: orgId,
          staffId: scope.ownerIds,
          allocationDate: { gte: start, lt: end },
        },
        select: {
          id: true,
          staffId: true,
          amount: true,
          purpose: true,
          allocationDate: true,
          previousBalance: true,
          newBalance: true,
          staff: { select: { name: true } },
          allocatedBy: { select: { name: true } },
        },
        orderBy: { allocationDate: "desc" },
      }),
      prisma.staffFinanceWallet.findMany({
        where: {
          organizationId: orgId,
          userId: scope.ownerIds,
        },
        select: {
          userId: true,
          balance: true,
          totalAllocated: true,
          totalSpent: true,
        },
      }),
      canViewFinanceTransactions
        ? prisma.financeTransaction.findMany({
            where: { organizationId: orgId, date: { gte: start, lt: end } },
            select: {
              id: true,
              type: true,
              amount: true,
              description: true,
              date: true,
              paymentMethod: true,
              notes: true,
              createdBy: { select: { id: true, name: true } },
              category: { select: { name: true } },
            },
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
            take: 200,
          })
        : Promise.resolve([]),
      canViewFinanceTransactions
        ? prisma.financeEventTransaction.findMany({
            where: { organizationId: orgId, date: { gte: start, lt: end } },
            select: {
              id: true,
              type: true,
              amount: true,
              description: true,
              date: true,
              paymentMethod: true,
              notes: true,
              createdBy: { select: { id: true, name: true } },
              category: { select: { name: true } },
              event: { select: { name: true } },
            },
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
            take: 200,
          })
        : Promise.resolve([]),
    ]);

    const geofence = parseOfficeGeofence(geofenceNote?.content);
    const noteMap = new Map(notes.map((n) => [n.id, n.content]));
    const routineTemplates = new Map(
      parseRegularTasks(noteMap.get(regularTasksNoteId(orgId))).map((template) => [template.id, template]),
    );
    const regularTaskCompletions = regularTaskCompletionsForDate(
      users.map((staff) => ({
        ownerId: staff.id,
        logs: parseRegularTaskLogs(noteMap.get(regularTaskLogsNoteId(staff.id))),
      })),
      date,
    );
    const attendanceMap = new Map(attendanceRecords.map((a) => [a.userId, a]));
    const walletMap = new Map(staffWallets.map((w) => [w.userId, w]));

    const staffRows = users.map((u) => {
      const att = attendanceMap.get(u.id) ?? null;
      const isLate = att ? isLateCheckIn(att.checkInAt, att) : false;
      const lateMins = att ? lateMinutes(att.checkInAt, att) : 0;
      const isEarly = att?.checkOutAt ? isEarlyCheckOut(att.checkOutAt, att) : false;
      const earlyMins = att?.checkOutAt ? earlyCheckoutMinutes(att.checkOutAt, att) : 0;

      const rule = resolveUserGeofence(u.id, geofence);
      let geofenceStatus: "office" | "custom" | "exempt" | "outside" | "none" = "none";
      let distanceFromTargetMeters: number | null = null;
      if (att && rule) {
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

      const lateReason = noteMap.get(lateReasonNoteId(u.id, date)) ?? "";
      const earlyCheckoutReason = noteMap.get(earlyCheckoutNoteId(u.id, date)) ?? "";
      const tomorrowPriority = noteMap.get(priorityNoteId(u.id, nextDate)) ?? "";

      const userLogs = dailyLogs.filter((l) => l.authorId === u.id);
      const userTasksForDate = staffTasks.filter((t) => t.assigneeId === u.id);
      const userTaskUpdates = taskUpdates.filter((tu) => tu.authorId === u.id);

      const touchedTaskIds = new Set<string>([
        ...userTasksForDate.map((t) => t.id),
        ...userTaskUpdates.map((tu) => tu.taskId),
      ]);
      const completedTasksCount = userTasksForDate.filter((t) => t.status === "COMPLETED").length +
        userTaskUpdates.filter(
          (tu) => tu.status === "COMPLETED" && !userTasksForDate.some((t) => t.id === tu.taskId),
        ).length;
      const pendingTasksCount = userTasksForDate.filter((t) => t.status !== "COMPLETED").length;

      const taskMinutes = userTaskUpdates.reduce((sum, tu) => sum + tu.minutes, 0);
      const logMinutes = userLogs.reduce((sum, l) => sum + l.minutes, 0);
      const blockers = [
        ...userLogs.map((l) => l.blockers).filter(Boolean),
        ...userTaskUpdates.map((tu) => tu.blockers).filter(Boolean),
      ];

      const userFollowUps = followUps.filter((f) => f.assignedToId === u.id);
      const userReminders = reminders.filter((r) => r.userId === u.id);
      const userAppointments = appointments.filter((a) => a.assignedStaffId === u.id);
      const userActivities = activities.filter((a) => a.staffId === u.id);
      const userLeads = leads.filter((l) => l.assignedStaffId === u.id);
      const userEnquiries = enquiries.filter((e) => e.ownerId === u.id);
      const userQuotations = quotations.filter((q) => q.createdById === u.id);
      const userReceipts = receipts.filter((r) => r.recordedById === u.id);
      const userExpenses = staffExpenses.filter((e) => e.staffId === u.id);
      const userAllocations = staffAllocations.filter((a) => a.staffId === u.id);
      const expenseTotal = userExpenses.reduce((sum, e) => sum + Number(e.amount), 0);
      const allocationTotal = userAllocations.reduce((sum, a) => sum + Number(a.amount), 0);
      const wallet = walletMap.get(u.id);

      const hasLog = userLogs.length > 0;
      const logStatuses = userLogs.map((l) => l.status);
      const allLogsCompleted = hasLog && logStatuses.every((s) => s === "COMPLETED" || s === "APPROVED");
      const checkedOut = !!att?.checkOutAt;

      let dayStatus: "complete" | "in_progress" | "attention" | "absent" = "absent";
      if (!att) {
        dayStatus = hasLog || userTaskUpdates.length > 0 || userActivities.length > 0 ? "attention" : "absent";
      } else if (checkedOut && allLogsCompleted && pendingTasksCount === 0) {
        dayStatus = "complete";
      } else if (isLate || isEarly || blockers.length > 0 || logStatuses.includes("BLOCKED")) {
        dayStatus = "attention";
      } else {
        dayStatus = "in_progress";
      }

      return {
        user: {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.roleTitle || u.orgRole || u.role,
          department: u.departmentName || u.department || "",
        },
        dayStatus,
        attendance: att
          ? {
              checkInAt: att.checkInAt.toISOString(),
              checkOutAt: att.checkOutAt ? att.checkOutAt.toISOString() : null,
              isLate,
              lateMinutes: lateMins,
              lateReason,
              isEarlyCheckout: isEarly,
              earlyCheckoutMinutes: earlyMins,
              earlyCheckoutReason,
              geofenceStatus,
              distanceFromTargetMeters,
              tomorrowPriority,
            }
          : null,
        tasks: {
          total: touchedTaskIds.size,
          completed: completedTasksCount,
          pending: pendingTasksCount,
          minutes: taskMinutes,
          items: userTasksForDate.map((t) => ({
            id: t.id,
            title: t.title,
            project: t.project,
            priority: t.priority,
            status: t.status,
            dueDate: t.dueDate,
          })),
          updates: userTaskUpdates.map((tu) => ({
            id: tu.id,
            taskId: tu.taskId,
            taskTitle: tu.task.title,
            fromStatus: tu.fromStatus,
            status: tu.status,
            details: tu.details,
            minutes: tu.minutes,
            blockers: tu.blockers,
            nextPlan: tu.nextPlan,
            createdAt: tu.createdAt.toISOString(),
          })),
        },
        dailyLogs: {
          count: userLogs.length,
          minutes: logMinutes,
          pendingApproval: userLogs.filter((l) => l.status === "PENDING_APPROVAL").length,
          blocked: userLogs.filter((l) => l.status === "BLOCKED").length,
          approved: userLogs.filter((l) => l.status === "APPROVED").length,
          completed: userLogs.filter((l) => l.status === "COMPLETED").length,
          items: userLogs.map((l) => ({
            id: l.id,
            title: l.title,
            project: l.project,
            details: l.details,
            status: l.status,
            minutes: l.minutes,
            pendingWork: l.pendingWork,
            blockers: l.blockers,
            nextPlan: l.nextPlan,
            reviewRemark: l.reviewRemark,
            startedAt: l.startedAt ? l.startedAt.toISOString() : null,
            approvedAt: l.approvedAt ? l.approvedAt.toISOString() : null,
            createdAt: l.createdAt.toISOString(),
            updatedAt: l.updatedAt.toISOString(),
          })),
        },
        blockers,
        followUps: {
          total: userFollowUps.length,
          completed: userFollowUps.filter((f) => f.status === "COMPLETED").length,
          pending: userFollowUps.filter((f) => f.status === "PENDING" || f.status === "SNOOZED").length,
        },
        reminders: u.id === user.id ? {
          total: userReminders.length,
          completed: userReminders.filter((r) => r.status === "COMPLETED").length,
          pending: userReminders.filter((r) => r.status !== "COMPLETED").length,
        } : null,
        appointments: {
          total: userAppointments.length,
        },
        sales: {
          activities: userActivities.length,
          leads: userLeads.length,
          enquiries: userEnquiries.length,
          quotations: userQuotations.length,
          quotationAmount: userQuotations.reduce((sum, q) => sum + Number(q.amount), 0),
          receipts: userReceipts.length,
          receiptAmount: userReceipts.reduce((sum, r) => sum + Number(r.amount), 0),
        },
        finance: {
          expenseCount: userExpenses.length,
          expenseTotal,
          allocationTotal,
          walletBalance: wallet ? Number(wallet.balance) : 0,
          activity: [
            ...userAllocations.map((allocation) => ({
              id: `allocation-${allocation.id}`,
              type: "ALLOCATION" as const,
              title: "Wallet allocation received",
              amount: Number(allocation.amount),
              description: `${allocation.allocatedBy.name} · ${allocation.purpose}`,
              date: allocation.allocationDate.toISOString(),
              previousBalance: Number(allocation.previousBalance),
              newBalance: Number(allocation.newBalance),
            })),
            ...userExpenses.map((expense) => ({
              id: `expense-${expense.id}`,
              type: "EXPENSE" as const,
              title: `${expense.category} expense`,
              amount: Number(expense.amount),
              description: expense.note,
              date: expense.expenseDate.toISOString(),
              previousBalance: Number(expense.previousBalance),
              newBalance: Number(expense.newBalance),
            })),
          ].sort((a, b) => b.date.localeCompare(a.date)),
        },
      };
    });

    const presentCount = staffRows.filter((r) => !!r.attendance).length;
    const lateCount = staffRows.filter((r) => r.attendance?.isLate).length;
    const loggedOffCount = staffRows.filter((r) => !!r.attendance?.checkOutAt).length;
    const activeNowCount = staffRows.filter((r) => r.attendance && !r.attendance.checkOutAt).length;
    const absentCount = staffRows.length - presentCount;

    const summary = {
      totalStaff: staffRows.length,
      present: presentCount,
      absent: absentCount,
      late: lateCount,
      loggedOff: loggedOffCount,
      activeNow: activeNowCount,
      dailyLogsSubmitted: staffRows.filter((r) => r.dailyLogs.count > 0).length,
      dailyLogsPendingApproval: dailyLogs.filter((l) => l.status === "PENDING_APPROVAL").length,
      dailyLogsBlocked: dailyLogs.filter((l) => l.status === "BLOCKED").length,
      tasksTotal: staffTasks.length,
      tasksCompleted: staffTasks.filter((t) => t.status === "COMPLETED").length,
      tasksPending: staffTasks.filter((t) => t.status !== "COMPLETED").length,
      taskUpdatesCount: taskUpdates.length,
      followUpsTotal: followUps.length,
      followUpsCompleted: followUps.filter((f) => f.status === "COMPLETED").length,
      followUpsPending: followUps.filter((f) => f.status === "PENDING" || f.status === "SNOOZED").length,
      remindersTotal: reminders.length,
      remindersPending: reminders.filter((r) => r.status !== "COMPLETED").length,
      appointmentsTotal: appointments.length,
      leadsCount: leads.length,
      enquiriesCount: enquiries.length,
      quotationsCount: quotations.length,
      quotationsAmount: quotations.reduce((sum, q) => sum + Number(q.amount), 0),
      receiptsCount: receipts.length,
      receiptsAmount: receipts.reduce((sum, r) => sum + Number(r.amount), 0),
      activitiesCount: activities.length,
      handoffsCount: handoffs.length,
      whatsAppCount: whatsAppConversations.length,
      aiCallsCount: aiCalls.length,
      pendingAiCount: pendingAiRecords.filter((p) => p.status === "PENDING").length,
      productionCount: productionOrders.length,
      expensesCount: staffExpenses.length,
      expensesTotal: staffExpenses.reduce((sum, e) => sum + Number(e.amount), 0),
      allocationsTotal: staffAllocations.reduce((sum, a) => sum + Number(a.amount), 0),
    };

    const userNameMap = new Map(users.map((u) => [u.id, u.name]));
    const financeTransactionItems = [
      ...financeTransactions.map((transaction) => ({
        id: `company-${transaction.id}`,
        type: transaction.type,
        amount: transaction.amount,
        description: transaction.description,
        categoryName: transaction.category?.name ?? "",
        eventName: "",
        paymentMethod: transaction.paymentMethod,
        notes: transaction.notes,
        createdById: transaction.createdBy.id,
        createdBy: transaction.createdBy.name,
        date: transaction.date.toISOString(),
      })),
      ...financeEventTransactions.map((transaction) => ({
        id: `event-${transaction.id}`,
        type: transaction.type,
        amount: transaction.amount,
        description: transaction.description,
        categoryName: transaction.category?.name ?? "",
        eventName: transaction.event.name,
        paymentMethod: transaction.paymentMethod,
        notes: transaction.notes,
        createdById: transaction.createdBy.id,
        createdBy: transaction.createdBy.name,
        date: transaction.date.toISOString(),
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    const todos: DailyLogTodoView[] = [];
    for (const u of users) {
      const items = parseDailyLogTodos(noteMap.get(dailyLogTodosNoteId(u.id)));
      todos.push(...selectTodosForDate(items, date, u.id, u.name));
    }
    todos.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.isShifted !== b.isShifted) return a.isShifted ? -1 : 1;
      return a.createdAt.localeCompare(b.createdAt);
    });

    type OverviewCategory = "log" | "todo" | "attendance" | "task" | "sales" | "ops" | "finance";
    interface OverviewFeedItem {
      id: string;
      category: OverviewCategory;
      actorId: string | null;
      actorName: string;
      title: string;
      subtitle: string;
      details: string;
      status: string;
      badgeText?: string;
      timestamp: string;
      href: string;
      meta?: string[];
    }

    const overviewFeed: OverviewFeedItem[] = [];

    for (const row of staffRows) {
      const staffName = row.user.name;

      // Attendance check-in / check-out
      if (row.attendance) {
        const meta: string[] = [];
        if (row.attendance.isLate) {
          meta.push(`Late by ${row.attendance.lateMinutes}m`);
        }
        if (row.attendance.geofenceStatus !== "none") {
          const dist = row.attendance.distanceFromTargetMeters;
          meta.push(
            row.attendance.geofenceStatus === "outside"
              ? `Outside geofence${dist !== null ? ` (${dist}m)` : ""}`
              : row.attendance.geofenceStatus === "office"
                ? `Office${dist !== null ? ` (${dist}m)` : ""}`
                : row.attendance.geofenceStatus === "custom"
                  ? `Assigned site${dist !== null ? ` (${dist}m)` : ""}`
                  : "Exempt",
          );
        }
        overviewFeed.push({
          id: `att-in-${row.user.id}-${row.attendance.checkInAt}`,
          category: "attendance",
          actorId: row.user.id,
          actorName: staffName,
          title: `${staffName} checked in`,
          subtitle: "Attendance",
          details: row.attendance.lateReason ? `Late reason: ${row.attendance.lateReason}` : "",
          status: row.attendance.isLate ? "ATTENTION" : "COMPLETED",
          badgeText: row.attendance.isLate ? "Late Check-in" : "Checked In",
          timestamp: row.attendance.checkInAt,
          href: `/staff-profile?userId=${encodeURIComponent(row.user.id)}`,
          meta: meta.length ? meta : undefined,
        });

        if (row.attendance.checkOutAt) {
          const outMeta: string[] = [];
          if (row.attendance.isEarlyCheckout) {
            outMeta.push(`Early by ${row.attendance.earlyCheckoutMinutes}m`);
          }
          if (row.attendance.tomorrowPriority) {
            outMeta.push(`Next priority: ${row.attendance.tomorrowPriority}`);
          }
          overviewFeed.push({
            id: `att-out-${row.user.id}-${row.attendance.checkOutAt}`,
            category: "attendance",
            actorId: row.user.id,
            actorName: staffName,
            title: `${staffName} logged off`,
            subtitle: "Attendance",
            details: row.attendance.earlyCheckoutReason
              ? `Early checkout reason: ${row.attendance.earlyCheckoutReason}`
              : "",
            status: row.attendance.isEarlyCheckout ? "ATTENTION" : "COMPLETED",
            badgeText: row.attendance.isEarlyCheckout ? "Early Log-off" : "Logged Off",
            timestamp: row.attendance.checkOutAt,
            href: `/staff-profile?userId=${encodeURIComponent(row.user.id)}`,
            meta: outMeta.length ? outMeta : undefined,
          });
        }
      }
    }

    // Daily Log To-Dos (including unfinished items auto-shifted from previous days)
    for (const todo of todos) {
      const meta: string[] = [];
      if (todo.reminderTime) {
        meta.push(`Reminder: ${formatReminderTime(todo.reminderTime)}`);
      }
      if (todo.isShifted && todo.shiftedFromDate) {
        meta.push(`Shifted from ${todo.shiftedFromDate}`);
      }
      if (todo.logTitle) {
        meta.push(`Log: ${todo.logTitle}`);
      }
      overviewFeed.push({
        id: `todo-${todo.id}-${todo.done ? "done" : todo.isShifted ? "shifted" : "new"}`,
        category: "todo",
        actorId: todo.ownerId,
        actorName: todo.ownerName,
        title: todo.done ? `Completed To-Do: ${todo.text}` : todo.text,
        subtitle: todo.isShifted
          ? `To-Do · Auto-shifted from ${todo.shiftedFromDate}`
          : "Daily Log To-Do",
        details: todo.done && todo.completedDate
          ? `Finished on ${todo.completedDate}`
          : "Auto-shifts to next day if not finished",
        status: todo.done ? "COMPLETED" : todo.isShifted ? "ATTENTION" : "PENDING",
        badgeText: todo.done ? "To-Do Done" : todo.isShifted ? "Shifted" : "To-Do",
        timestamp: todo.done && todo.completedAt ? todo.completedAt : todo.updatedAt || todo.createdAt,
        href: "/daily-logs",
        meta: meta.length ? meta : undefined,
      });
    }

    // Daily Logs (added via Add Log / Daily Logs)
    for (const l of dailyLogs) {
      const actorName = userNameMap.get(l.authorId) ?? "Staff";
      const meta: string[] = [];
      if (l.project) meta.push(l.project);
      if (l.minutes > 0) meta.push(`${l.minutes}m`);
      if (l.pendingWork) meta.push(`Pending: ${l.pendingWork}`);
      if (l.blockers) meta.push(`Blocker: ${l.blockers}`);
      if (l.nextPlan) meta.push(`Next: ${l.nextPlan}`);
      if (l.reviewRemark) meta.push(`Remark: ${l.reviewRemark}`);
      overviewFeed.push({
        id: `log-${l.id}`,
        category: "log",
        actorId: l.authorId,
        actorName,
        title: l.title,
        subtitle: `Daily Log${l.project ? ` · ${l.project}` : ""}`,
        details: l.details,
        status: l.status,
        timestamp: l.updatedAt.toISOString(),
        href: "/daily-logs",
        meta: meta.length ? meta : undefined,
      });
    }

    // Task Updates (completions, status changes, progress updates)
    for (const tu of taskUpdates) {
      const actorName = userNameMap.get(tu.authorId) ?? "Staff";
      const isCompleted = tu.status === "COMPLETED";
      const meta: string[] = [];
      if (tu.fromStatus && tu.fromStatus !== tu.status) {
        meta.push(`${tu.fromStatus.replaceAll("_", " ")} → ${tu.status.replaceAll("_", " ")}`);
      }
      if (tu.minutes > 0) meta.push(`${tu.minutes}m`);
      if (tu.blockers) meta.push(`Blocker: ${tu.blockers}`);
      if (tu.nextPlan) meta.push(`Next: ${tu.nextPlan}`);
      overviewFeed.push({
        id: `task-update-${tu.id}`,
        category: "task",
        actorId: tu.authorId,
        actorName,
        title: isCompleted ? `Completed: ${tu.task.title}` : tu.task.title,
        subtitle: `Task Update${tu.task.project ? ` · ${tu.task.project}` : ""}`,
        details: tu.details,
        status: tu.status,
        badgeText: isCompleted ? "Task Completed" : undefined,
        timestamp: tu.createdAt.toISOString(),
        href: "/tasks",
        meta: meta.length ? meta : undefined,
      });
    }

    for (const completion of regularTaskCompletions) {
      const template = routineTemplates.get(completion.routineId);
      const actorId = completion.completedById || completion.ownerId;
      const project = completion.project ?? template?.project ?? "";
      overviewFeed.push({
        id: `regular-task-completion-${completion.ownerId}-${completion.routineId}-${completion.workDate}`,
        category: "task",
        actorId,
        actorName: userNameMap.get(actorId) ?? "Staff",
        title: `Completed: ${completion.title ?? template?.title ?? "Regular task"}`,
        subtitle: `Regular Task${project ? ` · ${project}` : ""}`,
        details: completion.note,
        status: "COMPLETED",
        badgeText: "Regular Task Completed",
        timestamp: completion.completedAt,
        href: "/regular-tasks",
      });
    }

    // Tasks created today (avoid duplicating if already updated at same time)
    for (const t of staffTasks) {
      if (t.createdAt >= start && t.createdAt < end) {
        const actorName = t.assigneeId ? userNameMap.get(t.assigneeId) ?? "Staff" : "Unassigned";
        overviewFeed.push({
          id: `task-created-${t.id}`,
          category: "task",
          actorId: t.assigneeId,
          actorName,
          title: t.title,
          subtitle: `Task Assigned${t.project ? ` · ${t.project}` : ""}`,
          details: t.priority ? `Priority: ${t.priority}` : "",
          status: t.status,
          badgeText: t.status === "COMPLETED" ? "Completed" : "New Task",
          timestamp: t.createdAt.toISOString(),
          href: "/tasks",
        });
      }
    }

    // Follow-ups, Reminders, Appointments, Sales Activities, Leads, Enquiries, Quotations, Receipts
    for (const f of followUps) {
      const actorName = userNameMap.get(f.assignedToId) ?? "Staff";
      overviewFeed.push({
        id: `followup-${f.id}`,
        category: "sales",
        actorId: f.assignedToId,
        actorName,
        title: f.title,
        subtitle: `Follow-up · ${f.company.name}`,
        details: "",
        status: f.status,
        timestamp: (f.completedAt ?? f.dueAt).toISOString(),
        href: "/follow-ups",
      });
    }

    for (const r of reminders) {
      const actorName = userNameMap.get(r.userId) ?? "Staff";
      overviewFeed.push({
        id: `reminder-${r.id}`,
        category: "sales",
        actorId: r.userId,
        actorName,
        title: r.title,
        subtitle: `Reminder${r.companyName ? ` · ${r.companyName}` : ""}`,
        details: "",
        status: r.status,
        timestamp: r.remindAt.toISOString(),
        href: "/reminders",
      });
    }

    for (const a of appointments) {
      const actorName = userNameMap.get(a.assignedStaffId) ?? "Staff";
      overviewFeed.push({
        id: `appt-${a.id}`,
        category: "sales",
        actorId: a.assignedStaffId,
        actorName,
        title: a.title,
        subtitle: `Appointment · ${a.company.name}`,
        details: "",
        status: a.status,
        timestamp: a.startsAt.toISOString(),
        href: "/appointments",
      });
    }

    for (const act of activities) {
      const actorName = userNameMap.get(act.staffId) ?? "Staff";
      overviewFeed.push({
        id: `activity-${act.id}`,
        category: "sales",
        actorId: act.staffId,
        actorName,
        title: act.summary || `${act.type.replaceAll("_", " ")} update`,
        subtitle: `Activity · ${act.type.replaceAll("_", " ")}`,
        details: act.outcome ?? "",
        status: "COMPLETED",
        badgeText: act.type.replaceAll("_", " "),
        timestamp: act.occurredAt.toISOString(),
        href: "/activities",
      });
    }

    for (const l of leads) {
      const actorName = l.assignedStaffId ? userNameMap.get(l.assignedStaffId) ?? "Staff" : "Unassigned";
      overviewFeed.push({
        id: `lead-${l.id}`,
        category: "sales",
        actorId: l.assignedStaffId,
        actorName,
        title: l.companyName,
        subtitle: `New Lead · ${l.contactName}${l.source ? ` · ${l.source}` : ""}`,
        details: "",
        status: l.status,
        timestamp: l.createdAt.toISOString(),
        href: "/leads",
      });
    }

    for (const e of enquiries) {
      const actorName = e.ownerId ? userNameMap.get(e.ownerId) ?? "Staff" : "Unassigned";
      overviewFeed.push({
        id: `enquiry-${e.id}`,
        category: "sales",
        actorId: e.ownerId,
        actorName,
        title: e.title,
        subtitle: `Enquiry · ${e.company.name}`,
        details: e.quotedAmount ? `Quoted: ₹${Number(e.quotedAmount).toLocaleString("en-IN")}` : "",
        status: e.stage,
        timestamp: e.createdAt.toISOString(),
        href: "/enquiries",
      });
    }

    for (const q of quotations) {
      const actorName = userNameMap.get(q.createdById) ?? "Staff";
      overviewFeed.push({
        id: `quote-${q.id}`,
        category: "sales",
        actorId: q.createdById,
        actorName,
        title: `${q.quoteRef} · ${q.company.name}`,
        subtitle: "Quotation",
        details: `Amount: ₹${Number(q.amount).toLocaleString("en-IN")}`,
        status: q.status,
        timestamp: q.createdAt.toISOString(),
        href: "/quotations",
      });
    }

    for (const r of receipts) {
      const actorName = userNameMap.get(r.recordedById) ?? "Staff";
      overviewFeed.push({
        id: `receipt-${r.id}`,
        category: "sales",
        actorId: r.recordedById,
        actorName,
        title: `${r.receiptNumber} · ${r.company.name}`,
        subtitle: `Receipt · ${r.paymentMode}`,
        details: `Received: ₹${Number(r.amount).toLocaleString("en-IN")}`,
        status: "RECEIVED",
        timestamp: r.receivedAt.toISOString(),
        href: "/reports",
      });
    }

    // Ops & Messaging
    for (const h of handoffs) {
      const actorName = h.deliveryOwnerId ? userNameMap.get(h.deliveryOwnerId) ?? "Staff" : "Unassigned";
      overviewFeed.push({
        id: `handoff-${h.id}`,
        category: "ops",
        actorId: h.deliveryOwnerId,
        actorName,
        title: h.company.name,
        subtitle: "Delivery Handoff",
        details: h.agreedScope,
        status: h.status,
        timestamp: (h.createdAt >= start && h.createdAt < end ? h.createdAt : h.targetDeliveryDate ?? h.createdAt).toISOString(),
        href: "/handoffs",
      });
    }

    for (const w of whatsAppConversations) {
      const actorName = w.ownerId ? userNameMap.get(w.ownerId) ?? "Staff" : "Unassigned";
      const needsReply =
        !!w.lastCustomerMessageAt &&
        w.lastCustomerMessageAt.getTime() >= w.lastMessageAt.getTime() - 1000;
      overviewFeed.push({
        id: `wa-${w.id}`,
        category: "ops",
        actorId: w.ownerId,
        actorName,
        title: w.senderName || w.company?.name || w.phone,
        subtitle: "WhatsApp Message",
        details: w.lastMessagePreview ?? "",
        status: needsReply ? "ATTENTION" : "ACTIVE",
        badgeText: needsReply ? "Needs Reply" : "Replied",
        timestamp: w.lastMessageAt.toISOString(),
        href: "/whatsapp",
      });
    }

    for (const c of aiCalls) {
      const actorName = c.initiatedById ? userNameMap.get(c.initiatedById) ?? "System" : "System";
      overviewFeed.push({
        id: `aicall-${c.id}`,
        category: "ops",
        actorId: c.initiatedById,
        actorName,
        title: `${c.phone} (${c.direction})`,
        subtitle: "AI Call",
        details: c.summary,
        status: c.status,
        timestamp: c.createdAt.toISOString(),
        href: "/oculix",
      });
    }

    for (const p of pendingAiRecords) {
      overviewFeed.push({
        id: `ai-${p.id}`,
        category: "ops",
        actorId: null,
        actorName: "Oculix AI",
        title: `${p.senderName || p.companyName || p.phone} · ${p.channel}`,
        subtitle: "AI Record",
        details: p.summary,
        status: p.status,
        timestamp: p.createdAt.toISOString(),
        href: "/oculix",
      });
    }

    for (const p of productionOrders) {
      overviewFeed.push({
        id: `prod-${p.id}`,
        category: "ops",
        actorId: null,
        actorName: p.assignedLine || "Production",
        title: `${p.batchCode} · ${p.productName}`,
        subtitle: `Production Order · ${p.quantity} ${p.unit}`,
        details: "",
        status: p.status,
        timestamp: (p.createdAt >= start && p.createdAt < end ? p.createdAt : p.dueDate ?? p.createdAt).toISOString(),
        href: "/production",
      });
    }

    // Finance
    for (const transaction of financeTransactionItems) {
      const amount = Number(transaction.amount).toLocaleString("en-IN");
      const meta = [
        transaction.categoryName,
        transaction.paymentMethod,
        transaction.notes,
      ].filter(Boolean);
      overviewFeed.push({
        id: `finance-tx-${transaction.id}`,
        category: "finance",
        actorId: transaction.createdById,
        actorName: transaction.createdBy,
        title: `${transaction.type === "INCOME" ? "Income" : "Expense"} · ₹${amount}`,
        subtitle: `Finance Transaction${transaction.eventName ? ` · ${transaction.eventName}` : ""}`,
        details: transaction.description,
        status: "COMPLETED",
        badgeText: transaction.type === "INCOME" ? "Income" : "Expense",
        timestamp: transaction.date,
        href: "/finance/transactions",
        meta: meta.length ? meta : undefined,
      });
    }

    for (const e of staffExpenses) {
      overviewFeed.push({
        id: `exp-${e.id}`,
        category: "finance",
        actorId: e.staffId,
        actorName: e.staff.name,
        title: `${e.category} · ₹${Number(e.amount).toLocaleString("en-IN")}`,
        subtitle: "Staff Expense",
        details: e.note,
        status: e.billFileName ? "APPROVED" : "PENDING",
        badgeText: e.billFileName ? "Bill Attached" : "No Bill",
        timestamp: e.expenseDate.toISOString(),
        href: "/finance/staff",
      });
    }

    for (const a of staffAllocations) {
      overviewFeed.push({
        id: `alloc-${a.id}`,
        category: "finance",
        actorId: a.staffId,
        actorName: a.staff.name,
        title: `Wallet Allocated · ₹${Number(a.amount).toLocaleString("en-IN")}`,
        subtitle: `Allocated by ${a.allocatedBy.name}`,
        details: a.purpose,
        status: "COMPLETED",
        timestamp: a.allocationDate.toISOString(),
        href: "/finance/staff",
      });
    }

    overviewFeed.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return NextResponse.json(
      {
        date,
        today,
        summary,
        overviewFeed,
        todos,
        staffRows,
        salesActivity: {
          followUps: followUps.map((f) => ({
            id: f.id,
            title: f.title,
            companyName: f.company.name,
            status: f.status,
            dueAt: f.dueAt.toISOString(),
            assignedTo: userNameMap.get(f.assignedToId) ?? "Staff",
          })),
          reminders: reminders.map((r) => ({
            id: r.id,
            title: r.title,
            companyName: r.companyName ?? "",
            status: r.status,
            remindAt: r.remindAt.toISOString(),
            assignedTo: userNameMap.get(r.userId) ?? "Staff",
          })),
          appointments: appointments.map((a) => ({
            id: a.id,
            title: a.title,
            companyName: a.company.name,
            status: a.status,
            startsAt: a.startsAt.toISOString(),
            assignedTo: userNameMap.get(a.assignedStaffId) ?? "Staff",
          })),
          leads: leads.map((l) => ({
            id: l.id,
            companyName: l.companyName,
            contactName: l.contactName,
            source: l.source,
            status: l.status,
            assignedTo: l.assignedStaffId ? userNameMap.get(l.assignedStaffId) ?? "Staff" : "Unassigned",
            createdAt: l.createdAt.toISOString(),
          })),
          enquiries: enquiries.map((e) => ({
            id: e.id,
            title: e.title,
            companyName: e.company.name,
            stage: e.stage,
            quotedAmount: e.quotedAmount ? Number(e.quotedAmount) : null,
            owner: e.ownerId ? userNameMap.get(e.ownerId) ?? "Staff" : "Unassigned",
            createdAt: e.createdAt.toISOString(),
          })),
          quotations: quotations.map((q) => ({
            id: q.id,
            quoteRef: q.quoteRef,
            companyName: q.company.name,
            amount: Number(q.amount),
            currency: q.currency,
            status: q.status,
            createdBy: userNameMap.get(q.createdById) ?? "Staff",
            createdAt: q.createdAt.toISOString(),
          })),
          receipts: receipts.map((r) => ({
            id: r.id,
            receiptNumber: r.receiptNumber,
            companyName: r.company.name,
            amount: Number(r.amount),
            currency: r.currency,
            paymentMode: r.paymentMode,
            recordedBy: userNameMap.get(r.recordedById) ?? "Staff",
            receivedAt: r.receivedAt.toISOString(),
          })),
        },
        opsActivity: {
          handoffs: handoffs.map((h) => ({
            id: h.id,
            companyName: h.company.name,
            agreedScope: h.agreedScope,
            status: h.status,
            owner: h.deliveryOwnerId ? userNameMap.get(h.deliveryOwnerId) ?? "Staff" : "Unassigned",
            targetDeliveryDate: h.targetDeliveryDate ? h.targetDeliveryDate.toISOString() : null,
          })),
          whatsApp: whatsAppConversations.map((w) => ({
            id: w.id,
            senderName: w.senderName || w.company?.name || w.phone,
            phone: w.phone,
            lastMessageAt: w.lastMessageAt.toISOString(),
            preview: w.lastMessagePreview ?? "",
            owner: w.ownerId ? userNameMap.get(w.ownerId) ?? "Staff" : "Unassigned",
            needsReply:
              !!w.lastCustomerMessageAt &&
              w.lastCustomerMessageAt.getTime() >= w.lastMessageAt.getTime() - 1000,
          })),
          aiCalls: aiCalls.map((c) => ({
            id: c.id,
            phone: c.phone,
            direction: c.direction,
            status: c.status,
            durationSeconds: c.durationSeconds,
            summary: c.summary,
            outcome: c.outcome ?? "",
            initiatedBy: c.initiatedById ? userNameMap.get(c.initiatedById) ?? "System" : "System",
            createdAt: c.createdAt.toISOString(),
          })),
          pendingAi: pendingAiRecords.map((p) => ({
            id: p.id,
            channel: p.channel,
            senderName: p.senderName || p.companyName || p.phone,
            phone: p.phone,
            summary: p.summary,
            status: p.status,
            createdAt: p.createdAt.toISOString(),
          })),
          production: productionOrders.map((p) => ({
            id: p.id,
            batchCode: p.batchCode,
            productName: p.productName,
            quantity: p.quantity,
            unit: p.unit,
            status: p.status,
            assignedLine: p.assignedLine,
            dueDate: p.dueDate ? p.dueDate.toISOString() : null,
          })),
        },
        staffFinance: {
          canViewTransactions: canViewFinanceTransactions,
          transactions: financeTransactionItems,
          expenses: staffExpenses.map((e) => ({
            id: e.id,
            staffName: e.staff.name,
            category: e.category,
            amount: Number(e.amount),
            expenseDate: e.expenseDate.toISOString(),
            note: e.note,
            hasBill: !!e.billFileName,
            previousBalance: Number(e.previousBalance),
            newBalance: Number(e.newBalance),
          })),
          allocations: staffAllocations.map((a) => ({
            id: a.id,
            staffName: a.staff.name,
            allocatedBy: a.allocatedBy.name,
            amount: Number(a.amount),
            purpose: a.purpose,
            allocationDate: a.allocationDate.toISOString(),
            previousBalance: Number(a.previousBalance),
            newBalance: Number(a.newBalance),
          })),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
