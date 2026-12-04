import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { teamUserSelect } from "@/lib/org-access";
import { appointmentAssignees } from "@/lib/appointment-assignment";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { hasPermission } from "@/lib/rbac";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { crmReadScopes } from "@/lib/org-access";
import { handleApiError } from "@/lib/api-helpers";
import { calendarMonthRange, eventDay, type CalendarEvent } from "@/lib/dashboard-calendar";
import { getIstDateKey } from "@/lib/timezone";

const person = { name: true, role: true, orgRole: true } as const;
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
    const [followUps, appointments, tasks] = await Promise.all([
      prisma.followUp.findMany({
        where: { AND: [scope.followUp, ...(step ? [{ workflowStep: step }] : []), { dueAt: { gte: range.start, lt: range.end } }] },
        select: { workflowStep: true, workflowRecordId: true, workflowOriginStep: true, updatedAt: true, contact: { select: { name: true } }, assignedToId: true, id: true, title: true, dueAt: true, status: true, notes: true, company: { select: { name: true } }, assignedTo: { select: person }, createdBy: { select: person } },
      }),
      prisma.appointment.findMany({
        where: { AND: [scope.appointment, ...(step ? [{ workflowStep: step }] : []), { startsAt: { gte: range.start, lt: range.end } }] },
        select: { workflowStep: true, workflowRecordId: true, workflowOriginStep: true, updatedAt: true, contact: { select: { name: true } }, assignedStaffId: true, id: true, title: true, startsAt: true, endsAt: true, status: true, description: true, location: true, company: { select: { name: true } }, assignedStaff: { select: person }, createdBy: { select: person } },
      }),
      step ? Promise.resolve([]) : prisma.staffTask.findMany({
        where: { AND: [scope.task, { OR: [
          { dueDate: { gte: range.first, lt: range.next } },
          { dueDate: null, createdAt: { gte: range.start, lt: range.end } },
        ] }] },
        select: { id: true, title: true, dueDate: true, createdAt: true, status: true, description: true, project: true, assignee: { select: person }, createdBy: { select: person } },
      }),
    ]);
    const members = await prisma.user.findMany({ where: { archivedAt: null }, select: teamUserSelect });
    const actor = user;
    function metadata(row: { workflowStep?: string | null; workflowRecordId?: string | null; workflowOriginStep?: string | null; updatedAt?: Date; contact?: { name: string } | null }, owner: string, kind: "followUp" | "appointment") {
      const canManage = hasPermission(actor.role, kind === "followUp" ? "followups:write" : "appointments:write") && canManageScheduledWork(actor, owner, members);
      return { workflowStep: row.workflowStep, workflowRecordId: row.workflowRecordId, workflowOriginStep: row.workflowOriginStep,
        version: row.updatedAt?.toISOString(), contactName: row.contact?.name, assignedToId: owner, canManage,
        reassignMembers: canManage ? appointmentAssignees(actor, owner, members).map(member => ({ id: member.id, name: member.name })) : [] };
    }
    const events: CalendarEvent[] = [
      ...followUps.map(row => ({ ...metadata(row, row.assignedToId, "followUp"), id: row.id, kind: "followUp" as const, title: row.title, date: eventDay(row.dueAt), startsAt: row.dueAt.toISOString(), status: row.status, description: row.notes, context: row.company.name, assignedTo: row.assignedTo, createdBy: row.createdBy })),
      ...appointments.map(row => ({ ...metadata(row, row.assignedStaffId, "appointment"), id: row.id, kind: "appointment" as const, title: row.title, date: eventDay(row.startsAt), startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), status: row.status, description: row.description, context: row.company.name, location: row.location, assignedTo: row.assignedStaff, createdBy: row.createdBy })),
      ...tasks.map(row => ({ id: row.id, kind: "task" as const, title: row.title, date: row.dueDate ?? eventDay(row.createdAt), startsAt: null, status: row.status, description: row.description, context: row.project, assignedTo: row.assignee, createdBy: row.createdBy, hasDueDate: !!row.dueDate })),
    ];
    events.sort((a, b) => a.date.localeCompare(b.date) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.title.localeCompare(b.title));
    return NextResponse.json({ month, events }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
