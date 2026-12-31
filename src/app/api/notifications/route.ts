import { NextResponse } from "next/server";
import { z } from "zod";
import { reminderSoundId } from "@/lib/alert-sounds";
import { attendanceDate, canReadTeamAttendance } from "@/lib/attendance";
import { requireAuth } from "@/lib/auth";
import { isUserOnLeaveOnDate } from "@/lib/leave-requests";
import { loadOrgLeaveRequests } from "@/lib/leave-requests-server";
import { prisma, systemPrisma } from "@/lib/prisma";
import { dailyLogAuthorScope } from "@/lib/org-access";
import { isLeadership } from "@/lib/organization";
import { chatMembers } from "@/lib/chat-server";
import { chatGroups, chatContacts, directChatChannel } from "@/lib/chat-access";
import { canReviewDailyLog } from "@/lib/daily-logs";
import { handleApiError } from "@/lib/api-helpers";
import {
  isRoutineScheduledOnDate,
  parseRegularTaskLogs,
  parseRegularTasks,
  regularTaskLogsNoteId,
  regularTasksNoteId,
} from "@/lib/regular-tasks";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const [authors, members] = await Promise.all([dailyLogAuthorScope(user), chatMembers(user.organizationId)]);
    const channels = [
      ...chatGroups(user, members).map((group) => group.id),
      ...chatContacts(user, members).map((member) => directChatChannel(user.id, member.id)),
    ];
    const reads = await prisma.chatRead.findMany({ where: { userId: user.id, channel: { in: channels } } });
    const readAt = new Map(reads.map((read) => [read.channel, read.readAt]));

    const now = new Date();
    const today = attendanceDate(now);
    const istHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(now));
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const twoDaysFromNow = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const todayEnd = new Date(`${today}T23:59:59.999+05:30`);

    const [
      tasks,
      logs,
      reminders,
      chat,
      inAppNotifications,
      announcements,
      reminderAlerts,
      newLeads,
      newEnquiries,
      pendingQuotations,
      financeSubsDue,
      financeGoalsDue,
      todayAttendance,
      productionDue,
      pendingHandoffs,
      whatsAppConversations,
      campaignsDue,
      regularTaskNote,
      regularTaskLogNote,
      organization,
      leaveRequests,
    ] = await Promise.all([
      prisma.staffTask.count({ where: { assigneeId: user.id, status: { not: "COMPLETED" } } }),
      prisma.dailyLog.count({
        where: {
          author: {
            AND: [authors, { id: { in: members.filter((member) => canReviewDailyLog(user, member)).map((member) => member.id) } }],
          },
          status: "PENDING_APPROVAL",
        },
      }),
      prisma.reminder.count({ where: { userId: user.id, status: "DELIVERED" } }),
      channels.length
        ? prisma.chatMessage.count({
            where: {
              AND: [{ OR: [{ senderId: null }, { senderId: { not: user.id } }] }],
              OR: channels.map((channel) => ({ channel, createdAt: { gt: readAt.get(channel) || new Date(0) } })),
            },
          })
        : Promise.resolve(0),
      systemPrisma.inAppNotification.findMany({
        where: { userId: user.id, readAt: null },
        orderBy: [{ createdAt: "desc" }],
        take: 20,
        select: { id: true, title: true, message: true, href: true, featureKey: true, createdAt: true },
      }),
      systemPrisma.announcement.findMany({
        where: {
          OR: [
            { audience: "EVERYONE" },
            { recipients: { some: { userId: user.id } } },
          ],
        },
        orderBy: [{ publishedAt: "desc" }],
        take: 10,
        include: {
          recipients: {
            where: { userId: user.id },
            select: { readAt: true },
          },
        },
      }),
      prisma.reminder.findMany({
        where: { userId: user.id, status: "DELIVERED" },
        orderBy: { deliveredAt: "desc" },
        select: { id: true, remindAt: true },
        take: 30,
      }),
      prisma.lead.count({ where: { assignedStaffId: user.id, status: "NEW" } }),
      prisma.enquiry.count({ where: { ownerId: user.id, stage: "NEW" } }),
      prisma.quotation.count({ where: { createdById: user.id, status: "SENT", sentDate: { lte: threeDaysAgo } } }),
      prisma.financeSubscription.count({ where: { organizationId: user.organizationId, isActive: true, nextBillingDate: { lte: threeDaysFromNow } } }),
      prisma.financeGoal.count({ where: { organizationId: user.organizationId, status: "ACTIVE", deadline: { lte: threeDaysFromNow } } }),
      prisma.attendance.findUnique({
        where: { userId_workDate: { userId: user.id, workDate: today } },
        select: { checkInAt: true, checkOutAt: true },
      }),
      prisma.productionOrder.count({ where: { organizationId: user.organizationId, status: { in: ["PLANNED", "IN_PROGRESS"] }, dueDate: { lte: twoDaysFromNow } } }),
      prisma.deliveryHandoff.count({ where: { deliveryOwnerId: user.id, status: "PENDING_HANDOFF" } }),
      prisma.whatsAppConversation.findMany({
        where: { organizationId: user.organizationId, lastCustomerMessageAt: { not: null } },
        select: {
          lastCustomerMessageAt: true,
          cursors: { where: { userId: user.id }, select: { lastReadAt: true } },
        },
        take: 50,
      }),
      prisma.campaign.count({
        where: {
          ownerId: user.id,
          status: "PLANNED",
          date: { lte: todayEnd },
        },
      }),
      prisma.personalNote.findUnique({ where: { id: regularTasksNoteId(user.organizationId) }, select: { content: true } }),
      prisma.personalNote.findUnique({ where: { id: regularTaskLogsNoteId(user.id) }, select: { content: true } }),
      isLeadership(user)
        ? systemPrisma.organization.findUnique({ where: { id: user.organizationId }, select: { subscriptionEndDate: true } })
        : Promise.resolve(null),
      loadOrgLeaveRequests(user.organizationId),
    ]);

    const financeDueCount = financeSubsDue + financeGoalsDue;
    const onLeaveToday = Boolean(isUserOnLeaveOnDate(leaveRequests, user.id, today));
    const pendingLeaveRequests = canReadTeamAttendance(user)
      ? leaveRequests.filter((req) => req.status === "PENDING").length
      : 0;
    const attendancePending = onLeaveToday ? 0 : !todayAttendance ? 1 : !todayAttendance.checkOutAt && istHour >= 18 ? 1 : 0;
    const attendanceCount = attendancePending + pendingLeaveRequests;
    const attendanceLabel = pendingLeaveRequests > 0
      ? "Attendance & leave requests"
      : !todayAttendance
        ? "Attendance check-in pending"
        : "Attendance check-out pending";
    const unreadWhatsApp = whatsAppConversations.filter((conv) => {
      if (!conv.lastCustomerMessageAt) return false;
      const lastRead = conv.cursors[0]?.lastReadAt ?? new Date(0);
      return conv.lastCustomerMessageAt > lastRead;
    }).length;
    const routines = onLeaveToday
      ? []
      : parseRegularTasks(regularTaskNote?.content).filter(
          (tpl) => tpl.assigneeId === user.id && isRoutineScheduledOnDate(tpl, today),
        );
    const completedRoutineIds = new Set(
      parseRegularTaskLogs(regularTaskLogNote?.content)
        .filter((entry) => entry.workDate === today && entry.status === "COMPLETED")
        .map((entry) => entry.routineId),
    );
    const pendingRegularTasks = routines.filter((tpl) => !completedRoutineIds.has(tpl.id)).length;
    const subscriptionDue = organization?.subscriptionEndDate && organization.subscriptionEndDate <= sevenDaysFromNow ? 1 : 0;

    return NextResponse.json(
      {
        items: [
          { href: "/group-chat", label: "Unread chat messages", count: chat },
          { href: "/tasks", label: "Your active tasks", count: tasks },
          { href: "/daily-logs", label: "Logs awaiting your review", count: logs },
          { href: "/reminders", label: "Due reminders", count: reminders },
          { href: "/leads", label: "New leads assigned to you", count: newLeads },
          { href: "/enquiries", label: "New enquiries assigned to you", count: newEnquiries },
          { href: "/quotations", label: "Quotations awaiting follow-up", count: pendingQuotations },
          { href: "/finance", label: "Finance bills & goals due", count: financeDueCount },
          { href: "/attendance", label: attendanceLabel, count: attendanceCount },
          { href: "/regular-tasks", label: "Today's regular tasks pending", count: pendingRegularTasks },
          { href: "/production", label: "Production orders due soon", count: productionDue },
          { href: "/handoffs", label: "Pending delivery handoffs", count: pendingHandoffs },
          { href: "/whatsapp", label: "Unread WhatsApp messages", count: unreadWhatsApp },
          { href: "/campaigns", label: "Scheduled campaigns due", count: campaignsDue },
          { href: "/subscription", label: "Subscription renewal due", count: subscriptionDue },
        ],
        notifications: inAppNotifications,
        reminderAlerts: reminderAlerts.map(r => ({ id: r.id, alarmId: reminderSoundId(r.id, r.remindAt) })),
        announcements: announcements.map((a) => ({
          id: a.id,
          category: a.category,
          title: a.title,
          message: a.message,
          publishedAt: a.publishedAt,
          isRead: a.recipients.some((r) => r.readAt !== null),
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

const markReadSchema = z.object({
  kind: z.enum(["notification", "announcement"]),
  id: z.string().min(1),
});

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const body = markReadSchema.parse(await request.json());
    if (body.kind === "notification") {
      await systemPrisma.inAppNotification.updateMany({
        where: { id: body.id, userId: user.id },
        data: { readAt: new Date() },
      });
    } else {
      await systemPrisma.announcementRecipient.upsert({
        where: { announcementId_userId: { announcementId: body.id, userId: user.id } },
        create: {
          announcementId: body.id,
          userId: user.id,
          organizationId: user.organizationId,
          readAt: new Date(),
        },
        update: { readAt: new Date() },
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
