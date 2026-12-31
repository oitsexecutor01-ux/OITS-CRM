import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { createTaskSchema, taskStatusSchema } from "@/lib/staff-tasks";

import { logDateSchema } from "@/lib/daily-logs";
import { attendanceMonthSchema } from "@/lib/attendance";
import { calendarMonthRange, countCalendarDates, countCalendarStatuses, eventDay } from "@/lib/dashboard-calendar";

import { canAssignPrivateTask } from "@/lib/organization";
import { getOnLeaveUserIds } from "@/lib/leave-requests-server";
import { crmReadScopes, orgNodeSelect } from "@/lib/org-access";

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const params = new URL(request.url).searchParams;
    const page = z.coerce.number().int().min(1).max(100000).parse(params.get("page") ?? 1);
    const status = params.get("status") ? taskStatusSchema.parse(params.get("status")) : undefined;
    const search = z.string().max(200).parse(params.get("search") ?? "").trim();
    const assigneeId = params.get("assigneeId");
    const day = params.get("date") ? logDateSchema.parse(params.get("date")) : undefined;
    const calendar = params.get("calendar") === "true";
    const month = calendar ? calendarMonthRange(attendanceMonthSchema.parse(params.get("month"))) : undefined;
    // Undated tasks belong to the day they were assigned, using the CRM's IST day.
    const start = day ? new Date(`${day}T00:00:00+05:30`) : undefined;
    const dateFilter: Prisma.StaffTaskWhereInput[] = month ? [{ OR: [
      { dueDate: { gte: month.first, lt: month.next } },
      { dueDate: null, createdAt: { gte: month.start, lt: month.end } },
    ] }] : day && start ? [{ OR: [
      { dueDate: day },
      { dueDate: { startsWith: `${day} ` } },
      { dueDate: null, createdAt: { gte: start, lt: new Date(start.getTime() + 86400000) } },
    ] }] : [];
    const scope = await crmReadScopes(user);
    const where: Prisma.StaffTaskWhereInput = {
      AND: [scope.task, ...dateFilter],
      ...(assigneeId ? { assigneeId } : {}),
      ...(params.get("view") === "assigned" ? { createdById: user.id } : params.get("view") === "mine" ? { assigneeId: user.id } : {}),
      ...(status ? { status } : {}),
      ...(search ? { OR: ["title", "description", "project"].map((key) => ({ [key]: { contains: search, mode: "insensitive" } })) } : {}),
    };
    if (calendar) {
      const tasks = await prisma.staffTask.findMany({ where, select: { dueDate: true, createdAt: true, status: true } });
      const rows = tasks.map(task => ({ date: (task.dueDate ? task.dueDate.slice(0, 10) : null) ?? eventDay(task.createdAt), status: task.status }));
      return NextResponse.json({ counts: countCalendarDates(rows.map(row => row.date)), statusCounts: countCalendarStatuses(rows) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const [tasks, total, members, onLeaveIds] = await Promise.all([
      prisma.staffTask.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 25, take: 25,
        include: { createdBy: { select: { id: true, name: true, role: true, orgRole: true, roleTitle: true } }, assignee: { select: { id: true, name: true } }, _count: { select: { updates: true } } } }),
      prisma.staffTask.count({ where }),
      prisma.user.findMany({ where: { isActive: true, archivedAt: null, id: scope.ownerIds }, select: { ...orgNodeSelect, name: true }, orderBy: { name: "asc" } }),
      getOnLeaveUserIds(user.organizationId),
    ]);
    return NextResponse.json({ tasks, total, page, pageSize: 25, members: members.filter(member => canAssignPrivateTask(user, member, scope.ownerIds?.in)).map(({ id, name, role, orgRole, roleTitle }) => ({ id, name, role, orgRole, roleTitle, onLeave: onLeaveIds.has(id) })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

async function POSTHandler(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const input = createTaskSchema.parse(await request.json());
    const scope = await crmReadScopes(user);
    const assignee = await prisma.user.findUnique({ where: { id: input.assigneeId, archivedAt: null }, select: orgNodeSelect });
    if (!assignee || !canAssignPrivateTask(user, assignee, scope.ownerIds?.in)) throw new ApiError("Choose an active member below your level in your reporting team.", 403);
    const task = await prisma.staffTask.create({ data: { ...input, createdById: user.id }, include: { assignee: { select: { id: true, name: true } } } });
    return NextResponse.json({ task }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("tasks", POSTHandler);
