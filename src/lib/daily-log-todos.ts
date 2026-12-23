import { z } from "zod";
import { logDateSchema } from "./daily-logs";
import { nextWorkDate } from "./attendance-review";

export const reminderTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid time (HH:mm).")
  .nullable()
  .optional();

export interface DailyLogTodoItem {
  id: string;
  text: string;
  originalDate: string; // YYYY-MM-DD when created
  dueDate: string; // YYYY-MM-DD (can be explicitly shifted forward)
  reminderTime?: string | null; // Optional HH:mm in IST
  done: boolean;
  completedAt: string | null;
  completedDate: string | null; // YYYY-MM-DD in IST when marked done
  logId: string | null;
  logTitle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DailyLogTodoView extends DailyLogTodoItem {
  ownerId: string;
  ownerName: string;
  isShifted: boolean;
  shiftedFromDate: string | null;
}

export function dailyLogTodosNoteId(userId: string): string {
  return `daily-log-todos:${userId}`;
}

export const todoInputItemSchema = z.union([
  z.string().trim().min(1, "Enter a to-do item.").max(280, "Keep each to-do under 280 characters."),
  z.object({
    text: z.string().trim().min(1, "Enter a to-do item.").max(280, "Keep each to-do under 280 characters."),
    reminderTime: reminderTimeSchema,
  }),
]);

export const addTodosSchema = z.object({
  workDate: logDateSchema,
  items: z.array(todoInputItemSchema).min(1, "Add at least one to-do item.").max(50),
  logId: z.string().trim().max(128).nullable().optional(),
  logTitle: z.string().trim().max(200).nullable().optional(),
});

export const patchTodoSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle"),
    todoId: z.string().min(1),
    ownerId: z.string().min(1).optional(),
    date: logDateSchema,
    done: z.boolean(),
  }),
  z.object({
    action: z.literal("shift"),
    todoId: z.string().min(1),
    ownerId: z.string().min(1).optional(),
    fromDate: logDateSchema,
  }),
  z.object({
    action: z.literal("reminder"),
    todoId: z.string().min(1),
    ownerId: z.string().min(1).optional(),
    date: logDateSchema,
    reminderTime: reminderTimeSchema,
  }),
  z.object({
    action: z.literal("delete"),
    todoId: z.string().min(1),
    ownerId: z.string().min(1).optional(),
  }),
]);

export function formatReminderTime(time: string | null | undefined): string {
  if (!time) return "";
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return time;
  const h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${m} ${suffix}`;
}

export function parseDailyLogTodos(raw: string | null | undefined): DailyLogTodoItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DailyLogTodoItem =>
        !!item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.text === "string" &&
        typeof item.originalDate === "string" &&
        typeof item.dueDate === "string" &&
        typeof item.done === "boolean",
    );
  } catch {
    return [];
  }
}

export function serializeDailyLogTodos(items: DailyLogTodoItem[]): string {
  // Keep latest 500 items so the note stays compact
  const trimmed = items.length > 500 ? items.slice(items.length - 500) : items;
  return JSON.stringify(trimmed);
}

/**
 * Returns todos visible for a specific `viewDate` (YYYY-MM-DD):
 * - Unfinished items created/due on or before `viewDate` (automatically shifted to next day until finished!)
 * - Items completed on `viewDate`
 * - Items originally created on `viewDate` (even if completed earlier or shifted forward)
 */
export function selectTodosForDate(
  items: DailyLogTodoItem[],
  viewDate: string,
  ownerId: string,
  ownerName: string,
): DailyLogTodoView[] {
  const out: DailyLogTodoView[] = [];
  for (const item of items) {
    const unfinishedAndDue = !item.done && item.dueDate <= viewDate;
    const completedThisDay = item.done && item.completedDate === viewDate;
    const createdThisDay = item.originalDate === viewDate;

    if (!unfinishedAndDue && !completedThisDay && !createdThisDay) continue;

    // If explicitly shifted past viewDate, don't show as pending on viewDate unless it was created on viewDate
    const isShifted = !item.done && item.originalDate < viewDate && item.dueDate <= viewDate;
    const shiftedFromDate = isShifted ? item.originalDate : null;

    out.push({
      ...item,
      reminderTime: item.reminderTime ?? null,
      ownerId,
      ownerName,
      isShifted,
      shiftedFromDate,
    });
  }

  // Pending first, then shifted/older first within pending, completed last
  out.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.isShifted !== b.isShifted) return a.isShifted ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });

  return out;
}

export function shiftTodoToNextDay(item: DailyLogTodoItem, fromDate: string): DailyLogTodoItem {
  const base = item.dueDate > fromDate ? item.dueDate : fromDate;
  return {
    ...item,
    dueDate: nextWorkDate(base),
    done: false,
    completedAt: null,
    completedDate: null,
    updatedAt: new Date().toISOString(),
  };
}
