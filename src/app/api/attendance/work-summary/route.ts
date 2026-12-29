import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { attendanceDate, isLateCheckIn, lateMinutes, lateReasonNoteId } from "@/lib/attendance";
import { logDateSchema, DAILY_LOG_STATUSES } from "@/lib/daily-logs";
import { dailyLogTodosNoteId, parseDailyLogTodos, selectTodosForDate } from "@/lib/daily-log-todos";
import { TASK_STATUSES, TASK_PRIORITIES } from "@/lib/staff-tasks";
import { crmReadScopes, dailyLogAuthorScope } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";
import { hasUserPermission } from "@/lib/rbac";
import { canFinishDailyLog, priorityNoteId } from "@/lib/attendance-review";
import { canReviewWork } from "@/lib/attendance-review-server";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const params = new URL(request.url).searchParams;
    const checkout = params.get("mode") === "checkout";
    const date = logDateSchema.parse(params.get("date") ?? attendanceDate());
    const end = new Date(new Date(`${date}T00:00:00+05:30`).getTime() + 86400000);
    const [scope, authors] = await Promise.all([crmReadScopes(user), dailyLogAuthorScope(user)]);
    const [logs, tasks, followUps, reminders, handoffs, priority, attendance, lateReasonNote, todosNote] = await Promise.all([
      prisma.dailyLog.findMany({
        where: { author: authors, authorId: user.id, OR: [{ workDate: date }, { workDate: { lt: date }, status: { not: "COMPLETED" } }] },
        select: { id: true, title: true, project: true, workDate: true, status: true, pendingWork: true, blockers: true, nextPlan: true, version: true },
        orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
      }),
      prisma.staffTask.findMany({
        where: { AND: [scope.task], assigneeId: user.id, status: { not: "COMPLETED" } },
        select: { id: true, title: true, project: true, dueDate: true, status: true, priority: true, version: true, updates: { orderBy: { createdAt: "desc" }, take: 1, select: { details: true, blockers: true, nextPlan: true } } },
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      }),
      hasUserPermission(user, "followups:read") ? prisma.followUp.findMany({
        where: { AND: [scope.followUp], assignedToId: user.id, status: { in: ["PENDING", "SNOOZED"] }, dueAt: { lt: end } },
        select: { id: true, title: true, status: true, dueAt: true },
        orderBy: { dueAt: "asc" },
      }) : [],
      hasUserPermission(user, "reminders:read") ? prisma.reminder.findMany({
        where: { AND: [scope.reminder], userId: user.id, status: { not: "COMPLETED" }, remindAt: { lt: end } },
        select: { id: true, title: true, status: true, remindAt: true, updatedAt: true, message: true },
        orderBy: { remindAt: "asc" },
      }) : [],
      hasUserPermission(user, "handoffs:read") ? prisma.deliveryHandoff.findMany({
        where: { AND: [scope.handoff], deliveryOwnerId: user.id, status: { not: "COMPLETED" } },
        select: { id: true, agreedScope: true, company: { select: { name: true } }, status: true, targetDeliveryDate: true },
        orderBy: { targetDeliveryDate: { sort: "asc", nulls: "last" } },
      }) : [],
      prisma.personalNote.findFirst({ where: { id: priorityNoteId(user.id, date), ownerId: user.id }, select: { content: true } }),
      prisma.attendance.findUnique({ where: { userId_workDate: { userId: user.id, workDate: date } }, select: { checkInAt: true, shiftStart: true, shiftEnd: true } }),
      prisma.personalNote.findFirst({ where: { id: lateReasonNoteId(user.id, date), ownerId: user.id }, select: { content: true } }),
      prisma.personalNote.findFirst({ where: { id: dailyLogTodosNoteId(user.id), ownerId: user.id }, select: { content: true } }),
    ]);
    const todos = selectTodosForDate(parseDailyLogTodos(todosNote?.content), date, user.id, user.name);
    const statusLabel = (status: string, labels: Readonly<Record<string, string>> = {}) =>
      labels[status] ?? status.toLowerCase().replaceAll("_", " ");
    const logItem = (log: typeof logs[number]) => ({
      id: log.id, title: log.title, status: statusLabel(log.status, DAILY_LOG_STATUSES),
      date: log.workDate, detail: [log.project, log.pendingWork, log.blockers, log.nextPlan].filter(Boolean).join(" · "),
      review: checkout && canReviewWork(user, "log") && log.status !== "COMPLETED"
        ? { kind: "log", version: log.version, canFinish: canFinishDailyLog(log.status) } : undefined,
      missed: log.status !== "COMPLETED" ? (log.workDate === date ? "Missed today · unfinished" : "Overdue") : undefined,
    });
    return NextResponse.json({
      priority: priority?.content ?? "",
      checkInAt: attendance?.checkInAt ? attendance.checkInAt.toISOString() : null,
      isLate: attendance?.checkInAt ? isLateCheckIn(attendance.checkInAt, attendance) : false,
      lateMinutes: attendance?.checkInAt ? lateMinutes(attendance.checkInAt, attendance) : 0,
      lateReason: lateReasonNote?.content ?? "",
      todos,
      sections: [
        { title: "Today's Daily Logs", href: "/daily-logs", items: logs.filter(log => log.workDate === date).map(logItem) },
        { title: "My assigned Staff Tasks", href: "/tasks", items: tasks.map(task => ({
          id: task.id, title: task.title, status: statusLabel(task.status, TASK_STATUSES), date: task.dueDate,
          detail: [task.project, statusLabel(task.priority, TASK_PRIORITIES) + " priority", task.updates?.[0]?.details, task.updates?.[0]?.blockers, task.updates?.[0]?.nextPlan].filter(Boolean).join(" · "),
          review: checkout && canReviewWork(user, "task") ? { kind: "task", version: task.version, canFinish: true } : undefined,
          missed: task.dueDate && task.dueDate <= date ? (task.dueDate === date ? "Missed today · unfinished" : "Overdue") : undefined,
        })) },
        { title: "Unfinished earlier Daily Logs", href: "/daily-logs", items: logs.filter(log => log.workDate < date).map(logItem) },
        { title: "Follow-ups due today or overdue", href: "/follow-ups", items: followUps.map(row => ({
          id: row.id, title: row.title, status: statusLabel(row.status), date: attendanceDate(row.dueAt),
        })) },
        { title: "Reminders due today or overdue", href: "/reminders", items: reminders.map(row => ({
          id: row.id, title: row.title, status: statusLabel(row.status), date: attendanceDate(row.remindAt), detail: row.message ?? "",
          review: checkout && canReviewWork(user, "reminder") ? { kind: "reminder", version: row.updatedAt.toISOString(), canFinish: true } : undefined,
          missed: attendanceDate(row.remindAt) < date ? "Overdue" : row.remindAt <= new Date() ? "Missed today" : "Still due today",
        })) },
        { title: "Open delivery handoffs", href: "/handoffs", items: handoffs.map(row => ({
          id: row.id, title: row.company.name, detail: row.agreedScope, status: statusLabel(row.status),
          date: row.targetDeliveryDate ? attendanceDate(row.targetDeliveryDate) : null,
        })) },
      ],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
