import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { teamUserSelect } from "@/lib/org-access";
import { followUpReassignmentMembers } from "@/lib/follow-up-assignment";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { hasUserPermission } from "@/lib/rbac";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { dailyLogTime, formatDailyLogTime } from "@/lib/daily-log-time";
import { logDateSchema } from "@/lib/daily-logs";
import { crmReadScopes, dailyLogAuthorScope } from "@/lib/org-access";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { campaignModel } from "@/lib/campaign-access";
import type { Prisma } from "@prisma/client";
import { calendarMonthRange, eventDay, type CalendarEvent } from "@/lib/dashboard-calendar";
import { getIstDateKey } from "@/lib/timezone";

const person = { name: true, role: true, orgRole: true, roleTitle: true } as const;
export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const month = z.string().regex(/^(20\d{2})-(0[1-9]|1[0-2])$/, "Choose a valid calendar month.")
      .parse(new URL(request.url).searchParams.get("month") ?? getIstDateKey().slice(0, 7));
    const stepQuery = new URL(request.url).searchParams.get("step");
    const step = stepQuery ? z.enum(WORKFLOW_STEPS).parse(stepQuery) : undefined;
    const range = calendarMonthRange(month);
    const scope = await crmReadScopes(user);
    const campaignQuery = new URL(request.url).searchParams.get("campaignId");
    const campaignId = campaignQuery === null ? undefined : z.string().min(1).max(128).parse(campaignQuery);
    let campaignFilter: Prisma.FollowUpWhereInput | undefined;
    if (campaignId) {
      if (!hasUserPermission(user, "leads:read")) throw new ApiError("You cannot view campaign records.", 403);
      const campaign = await campaignModel().findFirst({ where: { id: campaignId, ownerId: scope.ownerIds } });
      if (!campaign) throw new ApiError("Campaign not found.", 404);
      const records = await prisma.dataRecord.findMany({
        where: { campaigns: { some: { campaignId } }, ownerId: scope.ownerIds, company: scope.sheetCompany },
        select: { id: true, leadId: true },
      });
      const dataIds = records.map(record => record.id);
      const leadIds = records.flatMap(record => record.leadId ? [record.leadId] : []);
      campaignFilter = { OR: [
        { workflowOriginStep: "CAMPAIGNS", workflowOriginRecordId: campaignId },
        { workflowStep: "DATA", workflowRecordId: { in: dataIds } },
        { workflowStep: "LEADS", workflowRecordId: { in: leadIds } },
        { workflowOriginStep: "DATA", workflowOriginRecordId: { in: dataIds } },
        { workflowOriginStep: "LEADS", workflowOriginRecordId: { in: leadIds } },
      ] };
    }
    const logDay = !step && !campaignId && new URL(request.url).searchParams.get("logDay");
    const workDate = logDay ? logDateSchema.parse(logDay) : null;
    if (workDate && !workDate.startsWith(month + "-")) throw new ApiError("Choose a date in this month.");
    const [logs, followUps, tasks] = await Promise.all([
      workDate ? prisma.dailyLog.findMany({
        where: { workDate, author: await dailyLogAuthorScope(user) },
        select: {
          id: true, title: true, workDate: true, project: true, details: true, status: true,
          startedAt: true, updatedAt: true, minutes: true, author: { select: person },
          history: { where: { toStatus: "COMPLETED", fromStatus: { not: "COMPLETED" } },
            orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, fromStatus: true, toStatus: true } },
        },
      }) : Promise.resolve([]),
      prisma.followUp.findMany({
        where: { AND: [scope.followUp, ...(campaignFilter ? [campaignFilter] : step ? [{ workflowStep: step }] : []), { dueAt: { gte: range.start, lt: range.end } }] },
        select: { expectedClosingDate: true, type: true, purpose: true, purposeOther: true, location: true, endsAt: true, workflowStep: true, workflowRecordId: true, workflowOriginStep: true, updatedAt: true, contact: { select: { name: true } }, assignedToId: true, id: true, title: true, dueAt: true, status: true, notes: true, company: { select: { name: true } }, assignedTo: { select: person }, createdBy: { select: person } },
      }),
      step || campaignId ? Promise.resolve([]) : prisma.staffTask.findMany({
        where: { AND: [scope.task, { OR: [
          { dueDate: { gte: range.first, lt: range.next } },
          { dueDate: null, createdAt: { gte: range.start, lt: range.end } },
        ] }] },
        select: { id: true, title: true, dueDate: true, createdAt: true, status: true, description: true, project: true, assignee: { select: person }, createdBy: { select: person } },
      }),
    ]);
    const members = await prisma.user.findMany({ where: { archivedAt: null }, select: teamUserSelect });
    const actor = user;
    function metadata(row: { workflowStep?: string | null; workflowRecordId?: string | null; workflowOriginStep?: string | null; updatedAt?: Date; contact?: { name: string } | null }, owner: string) {
      const canManage = hasUserPermission(actor, "followups:write") && canManageScheduledWork(actor, owner, members);
      return { workflowStep: row.workflowStep, workflowRecordId: row.workflowRecordId, workflowOriginStep: row.workflowOriginStep,
        version: row.updatedAt?.toISOString(), contactName: row.contact?.name, assignedToId: owner, canManage,
        reassignMembers: canManage ? followUpReassignmentMembers(actor, owner, members).map(member => ({ id: member.id, name: member.name })) : [] };
    }
    const events: CalendarEvent[] = [
      ...logs.map(row => {
        const { completedAt, totalSpentSeconds } = dailyLogTime(row);
        const startsAt = row.startedAt && eventDay(row.startedAt) === row.workDate ? row.startedAt.toISOString() : null;
        return {
          id: row.id, kind: "log" as const, title: row.title, date: row.workDate, startsAt,
          endsAt: startsAt && completedAt && eventDay(new Date(completedAt)) === row.workDate ? completedAt : undefined,
          status: row.status, description: row.details, assignedTo: row.author, createdBy: row.author,
          context: [row.project, totalSpentSeconds ? "Time spent " + formatDailyLogTime(totalSpentSeconds) : ""].filter(Boolean).join(" · "),
        };
      }),
      ...followUps.map(row => ({ ...metadata(row, row.assignedToId), id: row.id, kind: "followUp" as const, expectedClosingDate: row.expectedClosingDate, followUpType: row.type, purpose: row.purpose, purposeOther: row.purposeOther, location: row.location, endsAt: row.endsAt?.toISOString(), title: row.title, date: eventDay(row.dueAt), startsAt: row.dueAt.toISOString(), status: row.status, description: row.notes, context: row.company.name, assignedTo: row.assignedTo, createdBy: row.createdBy })),
      ...tasks.map(row => ({ id: row.id, kind: "task" as const, title: row.title, date: row.dueDate ?? eventDay(row.createdAt), startsAt: null, status: row.status, description: row.description, context: row.project, assignedTo: row.assignee, createdBy: row.createdBy, hasDueDate: !!row.dueDate })),
    ];
    events.sort((a, b) => a.date.localeCompare(b.date) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.title.localeCompare(b.title));
    return NextResponse.json({ month, events }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
