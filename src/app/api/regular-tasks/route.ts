import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import { attendanceDate } from "@/lib/attendance";
import { logDateSchema } from "@/lib/daily-logs";
import { isLeadership } from "@/lib/organization";
import { accessibleOwnerIds } from "@/lib/org-access";
import {
  createRegularTaskSchema,
  daysForSchedule,
  isRoutineScheduledOnDate,
  parseRegularTaskLogs,
  parseRegularTasks,
  patchRegularTaskSchema,
  regularTaskLogsNoteId,
  regularTasksNoteId,
  serializeRegularTaskLogs,
  type RegularTaskCompletion,
  type RegularTaskEntryView,
  type RegularTaskTemplate,
} from "@/lib/regular-tasks";

async function resolveHierarchy(user: Awaited<ReturnType<typeof requireAuth>>["user"]) {
  if (!user) {
    return {
      orgId: "legacy-sivan-films",
      leadership: false,
      visibleIds: [] as string[],
      subordinateIds: [] as string[],
      users: [] as Array<{ id: string; name: string; role: string; orgRole: string | null; roleTitle: string | null }>,
    };
  }
  const orgId = user.organizationId ?? "legacy-sivan-films";
  const leadership = isLeadership(user);
  const allOrgUsers = await prisma.user.findMany({
    where: { isActive: true, organizationId: orgId },
    select: { id: true, name: true, role: true, orgRole: true, roleTitle: true },
    orderBy: { name: "asc" },
  });

  if (leadership) {
    const allIds = allOrgUsers.map((u) => u.id);
    return {
      orgId,
      leadership: true,
      visibleIds: allIds,
      subordinateIds: allIds,
      users: allOrgUsers,
    };
  }

  const accessible = await accessibleOwnerIds(user);
  const accessibleSet = new Set([...accessible, user.id]);
  const visibleIds = allOrgUsers.filter((u) => accessibleSet.has(u.id)).map((u) => u.id);
  const subordinateIds = visibleIds.filter((id) => id !== user.id);

  return {
    orgId,
    leadership: false,
    visibleIds,
    subordinateIds,
    users: allOrgUsers,
  };
}

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const today = attendanceDate();
    const date = logDateSchema.parse(searchParams.get("date") ?? today);

    const { orgId, leadership, visibleIds, subordinateIds, users } = await resolveHierarchy(user);
    const visibleSet = new Set(visibleIds);
    const canCreate = leadership || subordinateIds.length > 0;
    const assignableStaff = users
      .filter((u) => (leadership ? true : subordinateIds.includes(u.id) || (canCreate && u.id === user.id)))
      .map((u) => ({
        id: u.id,
        name: u.name,
        role: u.roleTitle || u.orgRole || u.role,
        isSelf: u.id === user.id,
      }));

    const userNameMap = new Map(users.map((u) => [u.id, u.name]));

    const tplNote = await prisma.personalNote.findUnique({
      where: { id: regularTasksNoteId(orgId) },
      select: { content: true },
    });
    const allTemplates = parseRegularTasks(tplNote?.content);

    // Templates visible to this user:
    // - Leadership sees all
    // - Reporter sees templates assigned to them OR anyone under them OR created by them
    // - Regular staff sees only templates assigned to them
    const visibleTemplates = allTemplates.filter((t) => {
      if (leadership) return true;
      return visibleSet.has(t.assigneeId) || t.createdById === user.id;
    });

    const assigneeIds = Array.from(new Set(visibleTemplates.map((t) => t.assigneeId)));
    const logNoteIds = assigneeIds.map((id) => regularTaskLogsNoteId(id));
    const logNotes = logNoteIds.length
      ? await prisma.personalNote.findMany({
          where: { id: { in: logNoteIds } },
          select: { ownerId: true, content: true },
        })
      : [];

    const logsByUser = new Map<string, RegularTaskCompletion[]>();
    for (const n of logNotes) {
      logsByUser.set(n.ownerId, parseRegularTaskLogs(n.content));
    }

    const entries: RegularTaskEntryView[] = [];
    for (const tpl of visibleTemplates) {
      const userLogs = logsByUser.get(tpl.assigneeId) ?? [];
      const doneForDate = userLogs.find(
        (l) => l.routineId === tpl.id && l.workDate === date && l.status === "COMPLETED",
      );

      const scheduledToday = isRoutineScheduledOnDate(tpl, date);
      // If carryForward is true and template is active, show even if not scheduled on this exact weekday
      // as long as startDate <= date and not completed earlier today.
      const showCarry = tpl.isActive && tpl.carryForward && (!tpl.startDate || date >= tpl.startDate);
      if (!scheduledToday && !showCarry && !doneForDate) continue;

      const status: RegularTaskEntryView["status"] = doneForDate
        ? "COMPLETED"
        : date < today
          ? "MISSED"
          : "PENDING";

      const canManage = leadership || tpl.createdById === user.id || subordinateIds.includes(tpl.assigneeId);

      entries.push({
        routineId: tpl.id,
        workDate: date,
        title: tpl.title,
        description: tpl.description,
        project: tpl.project,
        assigneeId: tpl.assigneeId,
        assigneeName: userNameMap.get(tpl.assigneeId) ?? "Staff",
        createdById: tpl.createdById,
        createdByName: userNameMap.get(tpl.createdById) ?? "Manager",
        schedule: tpl.schedule,
        daysOfWeek: tpl.daysOfWeek,
        dueTime: tpl.dueTime ?? null,
        carryForward: !!tpl.carryForward,
        status,
        note: doneForDate?.note ?? "",
        completedAt: doneForDate?.completedAt ?? null,
        isOwn: tpl.assigneeId === user.id,
        canManage,
      });
    }

    // Sort: pending/missed first, then by dueTime, then assignee name
    entries.sort((a, b) => {
      if ((a.status === "COMPLETED") !== (b.status === "COMPLETED")) {
        return a.status === "COMPLETED" ? 1 : -1;
      }
      if (a.dueTime && b.dueTime && a.dueTime !== b.dueTime) {
        return a.dueTime.localeCompare(b.dueTime);
      }
      return a.assigneeName.localeCompare(b.assigneeName) || a.title.localeCompare(b.title);
    });

    const templatesView = visibleTemplates.map((t) => ({
      ...t,
      assigneeName: userNameMap.get(t.assigneeId) ?? "Staff",
      createdByName: userNameMap.get(t.createdById) ?? "Manager",
      canManage: leadership || t.createdById === user.id || subordinateIds.includes(t.assigneeId),
    }));

    const summary = {
      total: entries.length,
      completed: entries.filter((e) => e.status === "COMPLETED").length,
      pending: entries.filter((e) => e.status === "PENDING").length,
      missed: entries.filter((e) => e.status === "MISSED").length,
      activeTemplates: visibleTemplates.filter((t) => t.isActive).length,
    };

    return NextResponse.json(
      {
        date,
        today,
        currentUserId: user.id,
        canCreate,
        isLeadership: leadership,
        assignableStaff,
        summary,
        entries,
        templates: templatesView,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    const input = createRegularTaskSchema.parse(await request.json());
    const { orgId, leadership, subordinateIds } = await resolveHierarchy(user);

    if (!leadership && subordinateIds.length === 0) {
      throw new ApiError("You do not have staff reporting under you to assign routine tasks.", 403);
    }

    const allowedAssignees = new Set(
      leadership
        ? (
            await prisma.user.findMany({
              where: { isActive: true, organizationId: orgId },
              select: { id: true },
            })
          ).map((u) => u.id)
        : [...subordinateIds, user.id],
    );

    const uniqueAssignees = Array.from(new Set(input.assigneeIds));
    for (const id of uniqueAssignees) {
      if (!allowedAssignees.has(id)) {
        throw new ApiError("You can only assign routine tasks to staff reporting under you.", 403);
      }
    }

    const noteId = regularTasksNoteId(orgId);
    const existing = await prisma.personalNote.findUnique({
      where: { id: noteId },
      select: { content: true },
    });
    const current = parseRegularTasks(existing?.content);
    const now = new Date().toISOString();
    const startDate = input.startDate ?? attendanceDate();
    const days = daysForSchedule(input.schedule, input.daysOfWeek);

    const created: RegularTaskTemplate[] = uniqueAssignees.map((assigneeId) => ({
      id: randomUUID(),
      title: input.title,
      description: input.description,
      project: input.project,
      assigneeId,
      createdById: user.id,
      schedule: input.schedule,
      daysOfWeek: days,
      dueTime: input.dueTime || null,
      carryForward: input.carryForward,
      isActive: true,
      startDate,
      createdAt: now,
      updatedAt: now,
    }));

    const content = JSON.stringify([...current, ...created]);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      update: { content, title: "Regular Routine Tasks" },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Regular Routine Tasks",
        content,
      },
    });

    return NextResponse.json({ created, count: created.length }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

async function PATCHHandler(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    const input = patchRegularTaskSchema.parse(await request.json());
    const { orgId, leadership, subordinateIds } = await resolveHierarchy(user);

    const tplNoteId = regularTasksNoteId(orgId);
    const tplNote = await prisma.personalNote.findUnique({
      where: { id: tplNoteId },
      select: { content: true },
    });
    const templates = parseRegularTasks(tplNote?.content);
    const tpl = templates.find((t) => t.id === input.routineId);
    if (!tpl) throw new ApiError("Routine task not found.", 404);

    if (input.action === "complete" || input.action === "reopen") {
      const canAct =
        user.id === input.assigneeId ||
        leadership ||
        tpl.createdById === user.id ||
        subordinateIds.includes(input.assigneeId);
      if (!canAct) throw new ApiError("You cannot update this routine task.", 403);

      const logNoteId = regularTaskLogsNoteId(input.assigneeId);
      const logNote = await prisma.personalNote.findUnique({
        where: { id: logNoteId },
        select: { content: true },
      });
      const logs = parseRegularTaskLogs(logNote?.content);
      const filtered = logs.filter(
        (l) => !(l.routineId === input.routineId && l.workDate === input.workDate),
      );

      if (input.action === "complete") {
        filtered.push({
          routineId: input.routineId,
          workDate: input.workDate,
          status: "COMPLETED",
          note: input.note,
          completedAt: new Date().toISOString(),
          completedById: user.id,
        });
      }

      const content = serializeRegularTaskLogs(filtered);
      await prisma.personalNote.upsert({
        where: { id: logNoteId },
        update: { content, title: "Regular Task Completions" },
        create: {
          id: logNoteId,
          organizationId: orgId,
          ownerId: input.assigneeId,
          title: "Regular Task Completions",
          content,
        },
      });

      return NextResponse.json({ success: true });
    }

    // Template management actions (toggleActive / delete / update)
    const canManage = leadership || tpl.createdById === user.id || subordinateIds.includes(tpl.assigneeId);
    if (!canManage) {
      throw new ApiError("Only the reporter or admin can modify this routine task.", 403);
    }

    const now = new Date().toISOString();
    let updatedTemplates: RegularTaskTemplate[];

    if (input.action === "toggleActive") {
      updatedTemplates = templates.map((t) =>
        t.id === input.routineId ? { ...t, isActive: !t.isActive, updatedAt: now } : t,
      );
    } else if (input.action === "delete") {
      updatedTemplates = templates.filter((t) => t.id !== input.routineId);
    } else {
      const days = daysForSchedule(input.schedule, input.daysOfWeek);
      updatedTemplates = templates.map((t) =>
        t.id === input.routineId
          ? {
              ...t,
              title: input.title,
              description: input.description,
              project: input.project,
              schedule: input.schedule,
              daysOfWeek: days,
              dueTime: input.dueTime || null,
              carryForward: input.carryForward,
              updatedAt: now,
            }
          : t,
      );
    }

    await prisma.personalNote.update({
      where: { id: tplNoteId },
      data: { content: JSON.stringify(updatedTemplates) },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("tasks", POSTHandler);
export const PATCH = withRealtime("tasks", PATCHHandler);
