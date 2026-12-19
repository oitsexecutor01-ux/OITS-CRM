import type { Prisma } from "@prisma/client";
import { ApiError } from "./api-helpers";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { canFinishDailyLog, nextWorkDate, priorityNoteId, type CheckoutReview, type CheckoutItem } from "./attendance-review";

import { hasUserPermission } from "./rbac";

export function canReviewWork(user: OrgAccount, kind: CheckoutItem["kind"]) {
  if (kind === "reminder") return hasUserPermission(user, "reminders:read") && hasUserPermission(user, "reminders:write");
  return !user.roleTitle || (hasUserPermission(user, kind === "task" ? "tasks:read" : "logs:read") &&
    hasUserPermission(user, kind === "task" ? "tasks:write" : "logs:write"));
}

const stale = () => new ApiError("A work item changed or is no longer assigned to you. Refresh the review and try again.", 409);
function append(existing: string | null, added: string, limit = 5000) {
  if (!added) return existing ?? "";
  const combined = [existing, added].filter(Boolean).join("\n");
  if (combined.length > limit) throw new ApiError("A work note would exceed its maximum length. Shorten the checkout note and try again.");
  return combined;
}

export async function saveCheckoutReview(tx: Prisma.TransactionClient, user: OrgAccount, review: CheckoutReview, now: Date) {
  const tomorrow = nextWorkDate(review.workDate);
  const scope = await crmReadScopes(user, tx);
  const taskCreators: string[] = [];
  for (const item of review.items) {
    if (!canReviewWork(user, item.kind)) throw new ApiError("You do not have permission to update this work.", 403);
    const finished = item.decision === "FINISHED";
    const forward = item.decision === "CARRY_FORWARD" ? `Carry forward to ${tomorrow}` : "";
    const note = [item.reason, item.blockers && `Blockers: ${item.blockers}`, forward].filter(Boolean).join("\n");
    if (item.kind === "task") {
      const where = { id: item.id, assigneeId: user.id, AND: [scope.task] };
      const task = await tx.staffTask.findFirst({ where });
      if (!task || task.version !== item.version || task.status === "COMPLETED") throw stale();
      const status = finished ? "COMPLETED" : task.status;
      const changed = await tx.staffTask.updateMany({ where: { ...where, version: task.version }, data: { status, version: { increment: 1 } } });
      if (!changed.count) throw stale();
      await tx.taskUpdate.create({ data: {
        taskId: task.id, authorId: user.id, fromStatus: task.status, status,
        details: item.reason || (finished ? "Finished at attendance checkout." : "Reviewed at attendance checkout."),
        blockers: item.blockers, nextPlan: forward,
      } });
      taskCreators.push(task.createdById);
    } else if (item.kind === "log") {
      const where = { id: item.id, authorId: user.id, workDate: { lte: review.workDate } };
      const log = await tx.dailyLog.findFirst({ where });
      if (!log || log.version !== item.version || log.status === "COMPLETED") throw stale();
      if (finished && !canFinishDailyLog(log.status)) throw new ApiError("Daily Log work must be approved and started before it can be completed.", 409);
      const status = finished ? "COMPLETED" : log.status;
      const changed = await tx.dailyLog.updateMany({ where: { ...where, version: log.version }, data: {
        status, version: { increment: 1 }, updatedById: user.id,
        pendingWork: finished ? "" : append(log.pendingWork, item.reason),
        blockers: append(log.blockers, item.blockers), nextPlan: append(log.nextPlan, forward),
      } });
      if (!changed.count) throw stale();
      const latest = await tx.dailyLog.findUniqueOrThrow({ where: { id: log.id } });
      await tx.dailyLogHistory.create({ data: {
        logId: log.id, actorId: user.id, fromStatus: log.status, toStatus: status, action: "UPDATE",
        remark: note || "Reviewed at attendance checkout.", snapshot: JSON.parse(JSON.stringify(latest)) as Prisma.InputJsonObject,
      } });
    } else {
      const where = { id: item.id, userId: user.id, AND: [scope.reminder] };
      const reminder = await tx.reminder.findFirst({ where });
      if (!reminder || reminder.updatedAt.toISOString() !== item.version || reminder.status === "COMPLETED") throw stale();
      const changed = await tx.reminder.updateMany({ where: { ...where, updatedAt: reminder.updatedAt }, data: {
        ...(finished ? { status: "COMPLETED", completedAt: now } : {}),
        message: note ? append(reminder.message, `Checkout ${review.workDate}:\n${note}`, 20000) : reminder.message,
      } });
      if (!changed.count) throw stale();
    }
  }
  if (review.tomorrowPriority) {
    await tx.personalNote.create({ data: {
      id: priorityNoteId(user.id, tomorrow), ownerId: user.id,
      title: `First priority for ${tomorrow}`, content: review.tomorrowPriority, color: "YELLOW",
    } });
  }
  return taskCreators;
}
