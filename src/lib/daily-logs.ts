import { z } from "zod";
import type { UserRole } from "@prisma/client";

export const DAILY_LOG_STATUSES = {
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  BLOCKED: "Blocked",
} as const;

export const logDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid work date.").refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value && value >= "2000-01-01";
}, "Choose a valid work date from year 2000 onward.");

export const dailyLogSchema = z.object({
  workDate: logDateSchema,
  title: z.string().trim().min(1, "Enter a work title.").max(200),
  project: z.string().trim().max(200).default(""),
  details: z.string().trim().min(1, "Enter your work details.").max(10000),
  status: z.enum(["IN_PROGRESS", "COMPLETED", "BLOCKED"]),
  minutes: z.number().int().min(0).max(1440),
  pendingWork: z.string().trim().max(5000).default(""),
  blockers: z.string().trim().max(5000).default(""),
  nextPlan: z.string().trim().max(5000).default(""),
}).strict();

export const updateDailyLogSchema = dailyLogSchema.extend({ version: z.number().int().positive() });

export function canManageDailyLog(role: UserRole, userId: string, authorId: string) {
  return userId === authorId || role === "FOUNDER_ADMIN" || role === "SALES_MANAGER";
}
