import { z } from "zod";
import type { UserRole } from "@prisma/client";
import { logDateSchema } from "./daily-logs";

export const TASK_STATUSES = { TODO: "To do", IN_PROGRESS: "In progress", BLOCKED: "Blocked", COMPLETED: "Completed" } as const;
export const TASK_PRIORITIES = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" } as const;
export const taskStatusSchema = z.enum(["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"]);
export const createTaskSchema = z.object({
  title: z.string().trim().min(1, "Enter a task title.").max(200),
  description: z.string().trim().min(1, "Enter the work instructions.").max(10000),
  project: z.string().trim().max(200).default(""),
  assigneeId: z.string().trim().min(1, "Choose a staff member.").max(100),
  dueDate: logDateSchema.nullable().default(null),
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
export function isTaskAdmin(role: UserRole) { return role === "FOUNDER_ADMIN"; }
export function taskVisibility(user: { id: string; role: UserRole }) {
  return isTaskAdmin(user.role) ? {} : { assigneeId: user.id };
}
