import { z } from "zod";
import type { UserRole } from "@prisma/client";
import { logDateSchema } from "./daily-logs";

export const TASK_STATUSES = { VIEWED: "Viewed", IN_PROGRESS: "In progress", COMPLETED: "Completed", BLOCKED: "Blocked" } as const;
export const TASK_PRIORITIES = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" } as const;
export const taskStatusSchema = z.enum(["VIEWED", "IN_PROGRESS", "COMPLETED", "BLOCKED"]);
export const taskDueDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/, "Use YYYY-MM-DD or YYYY-MM-DD HH:MM format.").refine((value) => {
  const [date, time] = value.split(" ");
  return logDateSchema.safeParse(date).success && (time === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(time));
}, "Choose a valid due date and time.");
export const createTaskSchema = z.object({
  title: z.string().trim().min(1, "Enter a task title.").max(200),
  description: z.string().trim().min(1, "Enter the work instructions.").max(10000),
  project: z.string().trim().max(200).default(""),
  assigneeId: z.string().trim().min(1, "Choose a staff member.").max(100),
  dueDate: taskDueDateSchema.nullable().default(null),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
}).strict();
export const taskUpdateSchema = z.object({
  version: z.number().int().positive(),
  status: taskStatusSchema,
  details: z.string().trim().min(1, "Describe your work update.").max(10000),
  minutes: z.number().int().min(0).max(1440),
  blockers: z.string().trim().max(5000).default(""),
  nextPlan: z.string().trim().max(5000).default(""),
}).strict();
export function taskVisibility(user: { id: string; role: UserRole }) {
  return { OR: [{ assigneeId: user.id }, { createdById: user.id }] };
}
