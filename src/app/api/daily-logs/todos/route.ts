import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import { attendanceDate } from "@/lib/attendance";
import { logDateSchema } from "@/lib/daily-logs";
import { dailyLogAuthorScope } from "@/lib/org-access";
import {
  addTodosSchema,
  dailyLogTodosNoteId,
  parseDailyLogTodos,
  patchTodoSchema,
  selectTodosForDate,
  serializeDailyLogTodos,
  shiftTodoToNextDay,
  type DailyLogTodoItem,
  type DailyLogTodoView,
} from "@/lib/daily-log-todos";

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const date = logDateSchema.parse(searchParams.get("date") ?? attendanceDate());
    const onlyMine = searchParams.get("mine") === "true";

    const users = onlyMine
      ? [{ id: user.id, name: user.name }]
      : await prisma.user.findMany({
          where: await dailyLogAuthorScope(user),
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        });

    const noteIds = users.map((u) => dailyLogTodosNoteId(u.id));
    const notes = noteIds.length
      ? await prisma.personalNote.findMany({
          where: { id: { in: noteIds } },
          select: { ownerId: true, content: true },
        })
      : [];

    const noteMap = new Map(notes.map((n) => [n.ownerId, n.content]));
    const todos: DailyLogTodoView[] = [];
    for (const u of users) {
      const items = parseDailyLogTodos(noteMap.get(u.id));
      todos.push(...selectTodosForDate(items, date, u.id, u.name));
    }

    return NextResponse.json(
      { date, todos },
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

    const input = addTodosSchema.parse(await request.json());
    const orgId = user.organizationId ?? "legacy-sivan-films";
    const noteId = dailyLogTodosNoteId(user.id);
    const now = new Date().toISOString();

    const existing = await prisma.personalNote.findUnique({
      where: { id: noteId },
      select: { content: true },
    });
    const current = parseDailyLogTodos(existing?.content);

    const created: DailyLogTodoItem[] = input.items.map((entry) => {
      const text = typeof entry === "string" ? entry : entry.text;
      const reminderTime = typeof entry === "string" ? null : entry.reminderTime || null;
      return {
        id: randomUUID(),
        text,
        originalDate: input.workDate,
        dueDate: input.workDate,
        reminderTime,
        done: false,
        completedAt: null,
        completedDate: null,
        logId: input.logId ?? null,
        logTitle: input.logTitle ?? null,
        createdAt: now,
        updatedAt: now,
      };
    });

    const nextItems = [...current, ...created];
    const content = serializeDailyLogTodos(nextItems);

    await prisma.personalNote.upsert({
      where: { id: noteId },
      update: { content, title: "Daily Log To-Dos" },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Daily Log To-Dos",
        content,
      },
    });

    const todos: DailyLogTodoView[] = selectTodosForDate(nextItems, input.workDate, user.id, user.name);
    return NextResponse.json({ created, todos }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

async function PATCHHandler(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    const input = patchTodoSchema.parse(await request.json());
    const targetOwnerId = input.ownerId ?? user.id;

    if (targetOwnerId !== user.id) {
      const scope = await dailyLogAuthorScope(user);
      const allowed = await prisma.user.findFirst({
        where: { AND: [scope, { id: targetOwnerId }] },
        select: { id: true },
      });
      if (!allowed) throw new ApiError("You cannot update this to-do.", 403);
    }

    const noteId = dailyLogTodosNoteId(targetOwnerId);
    const existing = await prisma.personalNote.findUnique({
      where: { id: noteId },
      select: { content: true, owner: { select: { name: true } } },
    });
    if (!existing) throw new ApiError("To-do not found.", 404);

    const items = parseDailyLogTodos(existing.content);
    const idx = items.findIndex((i) => i.id === input.todoId);
    if (idx === -1) throw new ApiError("To-do not found.", 404);

    const now = new Date().toISOString();
    let updatedItems: DailyLogTodoItem[];

    if (input.action === "toggle") {
      updatedItems = items.map((item, i) =>
        i === idx
          ? {
              ...item,
              done: input.done,
              completedAt: input.done ? now : null,
              completedDate: input.done ? input.date : null,
              updatedAt: now,
            }
          : item,
      );
    } else if (input.action === "shift") {
      updatedItems = items.map((item, i) =>
        i === idx ? shiftTodoToNextDay(item, input.fromDate) : item,
      );
    } else if (input.action === "reminder") {
      updatedItems = items.map((item, i) =>
        i === idx
          ? {
              ...item,
              reminderTime: input.reminderTime || null,
              updatedAt: now,
            }
          : item,
      );
    } else {
      updatedItems = items.filter((_, i) => i !== idx);
    }

    const content = serializeDailyLogTodos(updatedItems);
    await prisma.personalNote.update({
      where: { id: noteId },
      data: { content },
    });

    const viewDate =
      input.action === "toggle" || input.action === "reminder"
        ? input.date
        : input.action === "shift"
          ? input.fromDate
          : attendanceDate();
    const todos = selectTodosForDate(updatedItems, viewDate, targetOwnerId, existing.owner.name);
    return NextResponse.json({ success: true, todos });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("daily-logs", POSTHandler);
export const PATCH = withRealtime("daily-logs", PATCHHandler);
