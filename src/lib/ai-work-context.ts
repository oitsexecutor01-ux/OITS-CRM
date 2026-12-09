import { prisma } from "./prisma";
import { crmReadScopes, dailyLogAuthorScope } from "./org-access";
import type { OrgAccount } from "./organization";
import { hasUserPermission } from "./rbac";
import { getIstDateKey } from "./timezone";
import type { Prisma } from "@prisma/client";

// Apply the same server-side scopes used by the three work pages. No owner IDs
// or record context supplied by the browser are trusted.
export async function aiWorkContext(user: OrgAccount, now = new Date()) {
  const [scope, authors] = await Promise.all([crmReadScopes(user), dailyLogAuthorScope(user)]);
  const today = getIstDateKey(now);
  const start = new Date(`${today}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86400000);
  const week = new Date(start.getTime() + 7 * 86400000);
  const lastWeek = getIstDateKey(new Date(start.getTime() - 7 * 86400000));
  const followWhere: Prisma.FollowUpWhereInput = { AND: [scope.followUp], status: { in: ["PENDING", "SNOOZED"] } };
  const taskWhere: Prisma.StaffTaskWhereInput = { AND: [scope.task], status: { not: "COMPLETED" } };
  const logWhere: Prisma.DailyLogWhereInput = { author: authors };
  const canReadFollowUps = hasUserPermission(user, "followups:read");
  const [followUpToday, followUpOverdue, taskPending, taskOverdue, logToday, logPendingApproval, logBlocked,
    followUps, upcomingFollowUps, tasks, logs] = await Promise.all([
    canReadFollowUps ? prisma.followUp.count({ where: { ...followWhere, dueAt: { gte: start, lt: end } } }) : null,
    canReadFollowUps ? prisma.followUp.count({ where: { ...followWhere, dueAt: { lt: now } } }) : null,
    prisma.staffTask.count({ where: taskWhere }),
    prisma.staffTask.count({ where: { ...taskWhere, dueDate: { lt: today } } }),
    prisma.dailyLog.count({ where: { ...logWhere, workDate: today } }),
    prisma.dailyLog.count({ where: { ...logWhere, status: "PENDING_APPROVAL" } }),
    prisma.dailyLog.count({ where: { ...logWhere, status: "BLOCKED" } }),
    canReadFollowUps ? prisma.followUp.findMany({ where: { ...followWhere, dueAt: { lt: now } }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 10,
      select: { id: true, title: true, dueAt: true, status: true, type: true, purpose: true, assignedTo: { select: { name: true } } } }) : [],
    canReadFollowUps ? prisma.followUp.findMany({ where: { ...followWhere, dueAt: { gte: now, lt: week } }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 10,
      select: { id: true, title: true, dueAt: true, status: true, type: true, purpose: true, assignedTo: { select: { name: true } } } }) : [],
    prisma.staffTask.findMany({ where: taskWhere, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }], take: 20,
      select: { id: true, title: true, dueDate: true, status: true, priority: true, assignee: { select: { name: true } } } }),
    prisma.dailyLog.findMany({ where: { ...logWhere, OR: [{ workDate: { gte: lastWeek, lte: today } }, { status: { not: "COMPLETED" } }] },
      orderBy: [{ workDate: "desc" }, { createdAt: "desc" }, { id: "asc" }], take: 20,
      select: { id: true, title: true, workDate: true, status: true, minutes: true, pendingWork: true, blockers: true, nextPlan: true, author: { select: { name: true } } } }),
  ]);
  return {
    generatedAt: now.toISOString(), today, timezone: "Asia/Kolkata", scope: "Your account and the reporting team you are allowed to view",
    counts: { followUpToday, followUpOverdue, taskPending, taskOverdue, logToday, logPendingApproval, logBlocked },
    records: {
      overdueFollowUps: followUps.map(row => ({ ...row, title: row.title.slice(0, 250) })),
      upcomingFollowUps: upcomingFollowUps.map(row => ({ ...row, title: row.title.slice(0, 250) })),
      pendingTasks: tasks.map(row => ({ ...row, title: row.title.slice(0, 250) })),
      dailyLogs: logs.map(row => ({ ...row, title: row.title.slice(0, 250), pendingWork: row.pendingWork.slice(0, 500), blockers: row.blockers.slice(0, 500), nextPlan: row.nextPlan.slice(0, 500) })),
    },
    limits: "Counts cover all accessible records matching each label. Today's follow-ups and overdue follow-ups can overlap. Lists are samples: up to 10 oldest overdue follow-ups, 10 upcoming follow-ups in the next 7 days, 20 earliest-due pending tasks, and 20 latest work-date logs (last 7 days or unfinished). Future-dated unfinished logs may be included. Completed tasks and completed follow-ups are not listed. Do not infer that unlisted records do not exist.",
  };
}

export type AiWorkContext = Awaited<ReturnType<typeof aiWorkContext>>;
