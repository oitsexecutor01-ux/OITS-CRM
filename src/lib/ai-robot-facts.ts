import type { Prisma } from "@prisma/client";
import { attendanceShiftTimes } from "./attendance";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { prisma } from "./prisma";
import { hasUserPermission } from "./rbac";
import { getIstDateKey } from "./timezone";

const DAY = 86_400_000;
export const QUIET_COMPANY_DAYS = 5;

/** The signed-in person's own work only (never their team's), for the robot's short messages. */
export async function aiRobotFacts(user: OrgAccount, now = new Date()) {
  const scope = await crmReadScopes(user);
  const today = getIstDateKey(now);
  const start = new Date(`${today}T00:00:00+05:30`);
  const end = new Date(start.getTime() + DAY);
  const quietBefore = new Date(now.getTime() - QUIET_COMPANY_DAYS * DAY);
  const ownTasks: Prisma.StaffTaskWhereInput = { AND: [scope.task], assigneeId: user.id };
  const talk: Prisma.ActivityWhereInput = { type: { in: ["CALL", "WHATSAPP", "MEETING"] } };
  const [followUpsToday, tasksPending, tasksCompletedToday, dailyLogsToday, newClientsToday, attendance, quiet] = await Promise.all([
    prisma.followUp.count({ where: { AND: [scope.followUp], assignedToId: user.id, status: { in: ["PENDING", "SNOOZED"] }, dueAt: { gte: start, lt: end } } }),
    prisma.staffTask.count({ where: { ...ownTasks, status: { not: "COMPLETED" } } }),
    prisma.staffTask.count({ where: { ...ownTasks, status: "COMPLETED", updatedAt: { gte: start } } }),
    !user.roleTitle || hasUserPermission(user, "logs:write") ? prisma.dailyLog.count({ where: { authorId: user.id, workDate: today } }) : null,
    prisma.client.count({ where: { AND: [scope.client], convertedById: user.id, convertedAt: { gte: start } } }),
    prisma.attendance.findUnique({ where: { userId_workDate: { userId: user.id, workDate: today } }, select: { checkOutAt: true, shiftStart: true, shiftEnd: true } }),
    // A company this person spoke to in the last month that nobody has spoken to since.
    prisma.activity.findFirst({
      where: {
        AND: [scope.activity, talk], staffId: user.id, occurredAt: { gte: new Date(now.getTime() - 30 * DAY), lte: quietBefore },
        company: { AND: [scope.company], directoryRemovedAt: null, activities: { none: { ...talk, occurredAt: { gt: quietBefore } } } },
      },
      orderBy: { occurredAt: "desc" },
      select: { occurredAt: true, company: { select: { name: true } } },
    }),
  ]);
  return {
    followUpsToday, tasksPending, tasksCompletedToday, dailyLogsToday, newClientsToday,
    checkedOut: !!attendance?.checkOutAt,
    shiftEnd: attendanceShiftTimes(attendance).end,
    quietCompany: quiet?.company ? { name: quiet.company.name.slice(0, 80), days: Math.floor((now.getTime() - quiet.occurredAt.getTime()) / DAY) } : null,
  };
}

export type AiRobotFacts = Awaited<ReturnType<typeof aiRobotFacts>>;
