import { z } from "zod";
import { isLeadership, isLowerRole, type OrgAccount } from "./organization";

// The caller must first resolve the log through dailyLogAuthorScope.
export function canReviewDailyLog(user: OrgAccount, author: OrgAccount) {
  if (user.id === author.id || isLeadership(author)) return false;
  if (isLeadership(user)) return true;
  if (user.roleTitle) return !!user.permissions?.includes("logs:write");
  return author.orgRole ? isLowerRole(user, author.orgRole) : user.role === "SALES_MANAGER";
}

export const DAILY_LOG_STATUSES = {
  PENDING_APPROVAL: "Pending approval",
  CHANGES_REQUESTED: "Changes requested",
  APPROVED: "Approved — ready to start",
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
  status: z.enum(["PENDING_APPROVAL", "CHANGES_REQUESTED", "APPROVED", "IN_PROGRESS", "COMPLETED", "BLOCKED"]),
  minutes: z.number().int().min(0).max(1440),
  pendingWork: z.string().trim().max(5000).default(""),
  blockers: z.string().trim().max(5000).default(""),
  nextPlan: z.string().trim().max(5000).default(""),
}).strict();

export const updateDailyLogSchema = dailyLogSchema.extend({ version: z.number().int().positive() });

// A submission is a plan, not a progress update. The server supplies its
// initial state so a stale form cannot start or complete unapproved work.
export const submitDailyLogSchema = dailyLogSchema.omit({ status: true }).extend({
  status: z.literal("PENDING_APPROVAL").default("PENDING_APPROVAL"),
});

export const dailyLogActionSchema = z.object({
  action: z.enum(["APPROVE", "RETURN", "START"]),
  version: z.number().int().positive(),
  remark: z.string().trim().max(5000).default(""),
}).strict().refine(input => input.action !== "RETURN" || !!input.remark, "Enter a remark explaining the required changes.");

export const dailyLogInclude = {
  author: { select: { id: true, name: true, role: true, orgRole: true, roleTitle: true, isOwner: true } },
  updatedBy: { select: { id: true, name: true } },
  history: { orderBy: { createdAt: "asc" as const }, include: { actor: { select: { id: true, name: true } } } },
};
