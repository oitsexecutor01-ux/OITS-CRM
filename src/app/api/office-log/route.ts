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
import { crmReadScopes, dailyLogAuthorScope } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";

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
    const noteIds = userIds.flatMap((id) => [
      lateReasonNoteId(id, date),
      earlyCheckoutNoteId(id, date),
      priorityNoteId(id, nextDate),
    ]);

    const orgId = user.organizationId ?? "legacy-sivan-films";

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
          AND: [scope.reminder],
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
    ]);

    const geofence = parseOfficeGeofence(geofenceNote?.content);
    const noteMap = new Map(notes.map((n) => [n.id, n.content]));
    const attendanceMap = new Map(attendanceRecords.map((a) => [a.userId, a]));
    const walletMap = new Map(staffWallets.map((w) => [w.userId, w]));

    const staffRows = users.map((u) => {
      const att = attendanceMap.get(u.id) ?? null;
      const isLate = att ? isLateCheckIn(att.checkInAt) : false;
      const lateMins = att ? lateMinutes(att.checkInAt) : 0;
      const isEarly = att?.checkOutAt ? isEarlyCheckOut(att.checkOutAt) : false;
      const earlyMins = att?.checkOutAt ? earlyCheckoutMinutes(att.checkOutAt) : 0;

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
      const expenseTotal = userExpenses.reduce((sum, e) => sum + Number(e.amount), 0);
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
            updatedAt: l.updatedAt.toISOString(),
          })),
        },
        blockers,
        followUps: {
          total: userFollowUps.length,
          completed: userFollowUps.filter((f) => f.status === "COMPLETED").length,
          pending: userFollowUps.filter((f) => f.status === "PENDING" || f.status === "SNOOZED").length,
        },
        reminders: {
          total: userReminders.length,
          completed: userReminders.filter((r) => r.status === "COMPLETED").length,
          pending: userReminders.filter((r) => r.status !== "COMPLETED").length,
        },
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
          walletBalance: wallet ? Number(wallet.balance) : 0,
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

    return NextResponse.json(
      {
        date,
        today,
        summary,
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
          expenses: staffExpenses.map((e) => ({
            id: e.id,
            staffName: e.staff.name,
            category: e.category,
            amount: Number(e.amount),
            expenseDate: e.expenseDate.toISOString(),
            note: e.note,
            hasBill: !!e.billFileName,
          })),
          allocations: staffAllocations.map((a) => ({
            id: a.id,
            staffName: a.staff.name,
            allocatedBy: a.allocatedBy.name,
            amount: Number(a.amount),
            purpose: a.purpose,
            allocationDate: a.allocationDate.toISOString(),
          })),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
