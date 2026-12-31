import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import { attendanceDate } from "@/lib/attendance";
import { logDateSchema } from "@/lib/daily-logs";
import { isLeadership } from "@/lib/organization";
import { getOnLeaveUserIds } from "@/lib/leave-requests-server";
import { accessibleOwnerIds } from "@/lib/org-access";
import {
  createRegularTaskSchema,
  daysForSchedule,
  isRoutineScheduledOnDate,
  parseRegularTaskLogs,
  parseRegularTaskSavedTemplates,
  parseRegularTasks,
  patchRegularTaskSchema,
  regularTaskLogsNoteId,
  regularTaskSavedTemplatesNoteId,
  regularTasksNoteId,
  saveRegularTaskTemplateSchema,
  serializeRegularTaskLogs,
  type RegularTaskCompletion,
  type RegularTaskEntryView,
  type RegularTaskSavedTemplate,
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
    const onLeaveIds = await getOnLeaveUserIds(orgId, date);
    const visibleSet = new Set(visibleIds);
    const canCreate = leadership || subordinateIds.length > 0;
    const assignableStaff = users
      .filter((u) => (leadership ? true : subordinateIds.includes(u.id) || (canCreate && u.id === user.id)))
      .map((u) => ({
        id: u.id,
        name: u.name,
        role: u.roleTitle || u.orgRole || u.role,
        isSelf: u.id === user.id,
        onLeave: onLeaveIds.has(u.id),
      }));

    const userNameMap = new Map(users.map((u) => [u.id, u.name]));

    const [tplNote, savedTemplateNote] = await Promise.all([
      prisma.personalNote.findUnique({
        where: { id: regularTasksNoteId(orgId) },
        select: { content: true },
      }),
      canCreate
        ? prisma.personalNote.findUnique({
            where: { id: regularTaskSavedTemplatesNoteId(orgId) },
            select: { content: true },
          })
        : Promise.resolve(null),
    ]);
    const allTemplates = parseRegularTasks(tplNote?.content);
    const savedTemplates = parseRegularTaskSavedTemplates(savedTemplateNote?.content);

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
      // Custom-day schedules (e.g. Friday-only or Monday-only) strictly show only on their selected days.
      const showCarry =
        tpl.isActive &&
        tpl.carryForward &&
        tpl.schedule !== "CUSTOM" &&
        (!tpl.startDate || date >= tpl.startDate);
      if (!scheduledToday && !showCarry && !doneForDate) continue;

      const status: RegularTaskEntryView["status"] = doneForDate
        ? "COMPLETED"
        : onLeaveIds.has(tpl.assigneeId)
          ? "ON_LEAVE"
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
        savedTemplates,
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

    const body: unknown = await request.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "action" in body &&
      body.action === "saveTemplate"
    ) {
      const input = saveRegularTaskTemplateSchema.parse(body);
      const { orgId, leadership, subordinateIds } = await resolveHierarchy(user);
      if (!leadership && subordinateIds.length === 0) {
        throw new ApiError("You do not have staff reporting under you to create routine task templates.", 403);
      }

      const noteId = regularTaskSavedTemplatesNoteId(orgId);
      const existing = await prisma.personalNote.findUnique({
        where: { id: noteId },
        select: { content: true },
      });
      const current = parseRegularTaskSavedTemplates(existing?.content);
      if (current.some((template) => template.name.toLowerCase() === input.name.toLowerCase())) {
        throw new ApiError("A template with this name already exists.", 409);
      }

      const savedTemplate: RegularTaskSavedTemplate = {
        id: randomUUID(),
        name: input.name,
        tasks: input.tasks.map((task) => ({ ...task, dueTime: task.dueTime ?? null })),
        schedule: input.schedule,
        daysOfWeek: daysForSchedule(input.schedule, input.daysOfWeek),
        carryForward: input.carryForward,
        createdById: user.id,
        createdAt: new Date().toISOString(),
      };
      const content = JSON.stringify([...current, savedTemplate]);
      await prisma.personalNote.upsert({
        where: { id: noteId },
        update: { content, title: "Saved Regular Task Templates" },
        create: {
          id: noteId,
          organizationId: orgId,
          ownerId: user.id,
          title: "Saved Regular Task Templates",
          content,
        },
      });
      return NextResponse.json({ template: savedTemplate }, { status: 201 });
    }

    const input = createRegularTaskSchema.parse(body);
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
    let savedTemplate: RegularTaskSavedTemplate | null = null;
    let savedTemplateNoteId: string | null = null;
    let savedTemplatesContent = "";
    if (input.saveAsTemplate) {
      const templateName = input.templateName;
      if (!templateName) throw new ApiError("Enter a template name.");
      savedTemplateNoteId = regularTaskSavedTemplatesNoteId(orgId);
      const savedNote = await prisma.personalNote.findUnique({
        where: { id: savedTemplateNoteId },
        select: { content: true },
      });
      const savedTemplates = parseRegularTaskSavedTemplates(savedNote?.content);
      if (savedTemplates.some((template) => template.name.toLowerCase() === templateName.toLowerCase())) {
        throw new ApiError("A template with this name already exists.", 409);
      }
      savedTemplate = {
        id: randomUUID(),
        name: templateName,
        tasks: input.tasks.map((task) => ({ ...task, dueTime: task.dueTime ?? null })),
        schedule: input.schedule,
        daysOfWeek: days,
        carryForward: input.carryForward,
        createdById: user.id,
        createdAt: now,
      };
      savedTemplatesContent = JSON.stringify([...savedTemplates, savedTemplate]);
    }

    const created: RegularTaskTemplate[] = input.tasks.flatMap((task) =>
      uniqueAssignees.map((assigneeId) => ({
        id: randomUUID(),
        title: task.title,
        description: task.description,
        project: task.project,
        assigneeId,
        createdById: user.id,
        schedule: input.schedule,
        daysOfWeek: days,
        dueTime: task.dueTime || null,
        carryForward: input.carryForward,
        isActive: true,
        startDate,
        createdAt: now,
        updatedAt: now,
      })),
    );

    const content = JSON.stringify([...current, ...created]);
    await prisma.$transaction(async (tx) => {
      await tx.personalNote.upsert({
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
      if (savedTemplate && savedTemplateNoteId) {
        await tx.personalNote.upsert({
          where: { id: savedTemplateNoteId },
          update: { content: savedTemplatesContent, title: "Saved Regular Task Templates" },
          create: {
            id: savedTemplateNoteId,
            organizationId: orgId,
            ownerId: user.id,
            title: "Saved Regular Task Templates",
            content: savedTemplatesContent,
          },
        });
      }
    });

    return NextResponse.json({ created, count: created.length, savedTemplate }, { status: 201 });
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
          title: tpl.title,
          project: tpl.project,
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
