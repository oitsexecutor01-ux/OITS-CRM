import { z } from "zod";
import { logDateSchema } from "./daily-logs";
import { reminderTimeSchema } from "./daily-log-todos";

export type RoutineSchedule = "DAILY" | "MON_SAT" | "MON_FRI" | "CUSTOM";

export interface RegularTaskTemplate {
  id: string;
  title: string;
  description: string;
  project: string;
  assigneeId: string;
  createdById: string;
  schedule: RoutineSchedule;
  daysOfWeek: number[]; // 0=Sun..6=Sat
  dueTime: string | null; // Optional HH:mm IST
  carryForward: boolean;
  isActive: boolean;
  startDate: string; // YYYY-MM-DD (first date this routine applies)
  createdAt: string;
  updatedAt: string;
}

export interface RegularTaskCompletion {
  routineId: string;
  workDate: string; // YYYY-MM-DD
  status: "COMPLETED";
  title?: string;
  project?: string;
  note: string;
  completedAt: string;
  completedById: string;
}

export interface RegularTaskSavedTemplate {
  id: string;
  name: string;
  tasks: Array<{
    title: string;
    dueTime: string | null;
    description: string;
    project: string;
  }>;
  schedule: RoutineSchedule;
  daysOfWeek: number[];
  carryForward: boolean;
  createdById: string;
  createdAt: string;
}

export function regularTaskCompletionsForDate(
  staffLogs: ReadonlyArray<{ ownerId: string; logs: RegularTaskCompletion[] }>,
  workDate: string,
): Array<RegularTaskCompletion & { ownerId: string }> {
  return staffLogs.flatMap(({ ownerId, logs }) =>
    logs
      .filter((completion) => completion.workDate === workDate && completion.status === "COMPLETED")
      .map((completion) => ({ ...completion, ownerId })),
  );
}

export interface RegularTaskEntryView {
  routineId: string;
  workDate: string;
  title: string;
  description: string;
  project: string;
  assigneeId: string;
  assigneeName: string;
  createdById: string;
  createdByName: string;
  schedule: RoutineSchedule;
  daysOfWeek: number[];
  dueTime: string | null;
  carryForward: boolean;
  status: "COMPLETED" | "PENDING" | "MISSED" | "ON_LEAVE";
  note: string;
  completedAt: string | null;
  isOwn: boolean;
  canManage: boolean;
}

export function regularTasksNoteId(orgId: string): string {
  return `regular-tasks:${orgId}`;
}

export function regularTaskLogsNoteId(userId: string): string {
  return `regular-task-logs:${userId}`;
}

export function regularTaskSavedTemplatesNoteId(orgId: string): string {
  return `regular-task-saved-templates:${orgId}`;
}

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const SCHEDULE_LABELS: Record<RoutineSchedule, string> = {
  DAILY: "Daily",
  MON_SAT: "Mon – Sat",
  MON_FRI: "Mon – Fri",
  CUSTOM: "Custom days",
};

export function daysForSchedule(schedule: RoutineSchedule, customDays?: number[]): number[] {
  switch (schedule) {
    case "DAILY":
      return [0, 1, 2, 3, 4, 5, 6];
    case "MON_SAT":
      return [1, 2, 3, 4, 5, 6];
    case "MON_FRI":
      return [1, 2, 3, 4, 5];
    case "CUSTOM": {
      const cleaned = Array.from(new Set((customDays ?? []).filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b);
      return cleaned.length > 0 ? cleaned : [1, 2, 3, 4, 5, 6];
    }
  }
}

export function formatScheduleLabel(schedule: RoutineSchedule, daysOfWeek: number[]): string {
  if (schedule !== "CUSTOM") return SCHEDULE_LABELS[schedule];
  if (daysOfWeek.length === 7) return "Daily";
  return daysOfWeek.map((d) => DAY_LABELS[d] ?? "").filter(Boolean).join(", ");
}

export function dayOfWeekIst(dateStr: string): number {
  const dt = new Date(`${dateStr}T12:00:00+05:30`);
  return dt.getUTCDay();
}

export function isRoutineScheduledOnDate(
  tpl: RegularTaskTemplate,
  dateStr: string,
): boolean {
  if (!tpl.isActive) return false;
  if (tpl.startDate && dateStr < tpl.startDate) return false;
  const dow = dayOfWeekIst(dateStr);
  const days = tpl.daysOfWeek?.length ? tpl.daysOfWeek : daysForSchedule(tpl.schedule);
  return days.includes(dow);
}

const regularTaskDraftSchema = z.object({
  title: z.string().trim().min(1, "Enter a routine task title.").max(200),
  dueTime: reminderTimeSchema,
  description: z.string().trim().max(2000).default(""),
  project: z.string().trim().max(150).default(""),
});

const regularTaskPlanSchema = z.object({
  tasks: z.array(regularTaskDraftSchema).min(1, "Add at least one routine task.").max(50),
  schedule: z.enum(["DAILY", "MON_SAT", "MON_FRI", "CUSTOM"]).default("DAILY"),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  carryForward: z.boolean().default(false),
});

export const saveRegularTaskTemplateSchema = regularTaskPlanSchema.extend({
  action: z.literal("saveTemplate"),
  name: z.string().trim().min(1, "Enter a template name.").max(100),
});

const createRegularTaskBaseSchema = regularTaskPlanSchema.extend({
  assigneeIds: z.array(z.string().min(1)).min(1, "Select at least one staff member.").max(50),
  startDate: logDateSchema.optional(),
  saveAsTemplate: z.boolean().default(false),
  templateName: z.string().trim().max(100).optional(),
});

export const createRegularTaskSchema = z
  .union([
    createRegularTaskBaseSchema,
    createRegularTaskBaseSchema.omit({ tasks: true }).extend({
      title: regularTaskDraftSchema.shape.title,
      dueTime: regularTaskDraftSchema.shape.dueTime,
      description: regularTaskDraftSchema.shape.description,
      project: regularTaskDraftSchema.shape.project,
    }),
  ])
  .transform((input) => {
    if ("tasks" in input) return input;
    const { title, dueTime, description, project, ...shared } = input;
    return { ...shared, tasks: [{ title, dueTime, description, project }] };
  })
  .refine((input) => !input.saveAsTemplate || !!input.templateName, {
    message: "Enter a template name.",
    path: ["templateName"],
  });

export const patchRegularTaskSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("complete"),
    routineId: z.string().min(1),
    assigneeId: z.string().min(1),
    workDate: logDateSchema,
    note: z.string().trim().max(1000).default(""),
  }),
  z.object({
    action: z.literal("reopen"),
    routineId: z.string().min(1),
    assigneeId: z.string().min(1),
    workDate: logDateSchema,
  }),
  z.object({
    action: z.literal("toggleActive"),
    routineId: z.string().min(1),
  }),
  z.object({
    action: z.literal("delete"),
    routineId: z.string().min(1),
  }),
  z.object({
    action: z.literal("update"),
    routineId: z.string().min(1),
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).default(""),
    project: z.string().trim().max(150).default(""),
    schedule: z.enum(["DAILY", "MON_SAT", "MON_FRI", "CUSTOM"]),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
    dueTime: reminderTimeSchema,
    carryForward: z.boolean().default(false),
  }),
]);

export function parseRegularTasks(raw: string | null | undefined): RegularTaskTemplate[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RegularTaskTemplate =>
        !!item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.assigneeId === "string",
    );
  } catch {
    return [];
  }
}

const storedRegularTaskTemplateSchema = regularTaskPlanSchema.extend({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  createdById: z.string().min(1),
  createdAt: z.string().min(1),
});

export function parseRegularTaskSavedTemplates(raw: string | null | undefined): RegularTaskSavedTemplate[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const result = storedRegularTaskTemplateSchema.safeParse(item);
      if (!result.success) return [];
      return [{
        ...result.data,
        tasks: result.data.tasks.map((task) => ({ ...task, dueTime: task.dueTime ?? null })),
        daysOfWeek: result.data.daysOfWeek?.length
          ? result.data.daysOfWeek
          : daysForSchedule(result.data.schedule),
      }];
    });
  } catch {
    return [];
  }
}

export function parseRegularTaskLogs(raw: string | null | undefined): RegularTaskCompletion[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RegularTaskCompletion =>
        !!item &&
        typeof item === "object" &&
        typeof item.routineId === "string" &&
        typeof item.workDate === "string",
    );
  } catch {
    return [];
  }
}

export function serializeRegularTaskLogs(items: RegularTaskCompletion[]): string {
  const trimmed = items.length > 2000 ? items.slice(items.length - 2000) : items;
  return JSON.stringify(trimmed);
}
