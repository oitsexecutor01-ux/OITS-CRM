import { z } from "zod";

const itemSchema = z.object({
  kind: z.enum(["task", "log", "reminder"]),
  id: z.string().min(1).max(100),
  version: z.union([z.number().int().positive(), z.string().datetime()]),
  decision: z.enum(["FINISHED", "PENDING", "CARRY_FORWARD"]),
  reason: z.string().trim().max(2000).default(""),
  blockers: z.string().trim().max(2000).default(""),
}).strict();

export const checkoutReviewSchema = z.object({
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: z.array(itemSchema).max(500),
  tomorrowPriority: z.string().trim().max(1000).default(""),
}).strict().refine(review => new Set(review.items.map(item => `${item.kind}:${item.id}`)).size === review.items.length, "Each work item may be reviewed only once.");

export type CheckoutReview = z.infer<typeof checkoutReviewSchema>;
export type CheckoutItem = CheckoutReview["items"][number];

export function canFinishDailyLog(status: string) {
  return status === "IN_PROGRESS" || status === "BLOCKED";
}

export function nextWorkDate(date: string) {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
}

export function priorityNoteId(userId: string, date: string) {
  return `attendance-priority:${userId}:${date}`;
}
