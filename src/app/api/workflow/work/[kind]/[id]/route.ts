import { withRealtime } from "@/lib/realtime/publish";
import { notifyFollowUpReassignment } from "@/lib/follow-up-chat-server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { crmReadScopes, teamUserSelect } from "@/lib/org-access";
import { followUpReassignmentMembers } from "@/lib/follow-up-assignment";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { hasUserPermission } from "@/lib/rbac";
import { parseIstDateTime } from "@/lib/timezone";

const schema = z.object({
  action: z.enum(["REASSIGN", "COMPLETE", "CANCEL", "RESCHEDULE"]), version: z.string().datetime(),
  assignedToId: z.string().min(1).optional(), startsAt: z.string().optional(), endsAt: z.string().optional(),
});
async function PATCHHandler(request: Request, context: { params: Promise<{ kind: string; id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { id, kind: value } = await context.params;
    z.literal("followUp").parse(value);
    if (!hasUserPermission(user, "followups:write")) throw new ApiError("You cannot update this work.", 403);
    const input = schema.parse(await request.json());
    await prisma.$transaction(async tx => {
      const scope = await crmReadScopes(user, tx);
      const record = await tx.followUp.findFirst({ where: { id, AND: [scope.followUp] } });
      if (!record) throw new ApiError("Work record not found.", 404);
      const currentOwner = record.assignedToId;
      const members = await tx.user.findMany({ where: { archivedAt: null }, select: teamUserSelect });
      if (!canManageScheduledWork(user, currentOwner, members)) throw new ApiError("Only the assigned member and reporting superiors can update this work.", 403);
      if (record.updatedAt.toISOString() !== input.version) throw new ApiError("This record changed. Refresh the calendar and try again.", 409);
      if (!["PENDING", "SNOOZED", "SCHEDULED"].includes(record.status)) throw new ApiError("This work is already closed.", 409);
      const previousTime = record.dueAt;
      let time = previousTime;
      let end = record.endsAt;
      let owner = currentOwner;
      const closed = input.action === "COMPLETE" || input.action === "CANCEL";
      if (input.action === "REASSIGN") {
        if (!input.assignedToId || !followUpReassignmentMembers(user, currentOwner, members).some(member => member.id === input.assignedToId)) throw new ApiError("Choose an active reporting-team member or same-level colleague in your department.", 403);
        owner = input.assignedToId;
      }
      if (input.action === "RESCHEDULE") {
        if (!input.startsAt) throw new ApiError("Choose a date and time.");
        time = parseIstDateTime(input.startsAt);
        if (Number.isNaN(time.getTime())) throw new ApiError("Choose a valid date and time.");
        if (end || input.endsAt) {
          end = input.endsAt ? parseIstDateTime(input.endsAt) : new Date(time.getTime() + (end ? end.getTime() - previousTime.getTime() : 30 * 60000));
          if (Number.isNaN(end.getTime()) || end <= time) throw new ApiError("End time must be after start time.");
        }
      }
      const where = { id, updatedAt: record.updatedAt };
      const status = input.action === "COMPLETE" ? "COMPLETED" : input.action === "CANCEL" ? "CANCELLED" : "PENDING";
      const changed = await tx.followUp.updateMany({ where, data: { assignedToId: owner, dueAt: time, endsAt: end, status, completedAt: closed ? new Date() : null, snoozedUntil: null } });
      if (!changed.count) throw new ApiError("This record changed. Refresh and try again.", 409);
      const reminderWhere = { followUpId: id };
      if (closed) {
        await tx.reminder.updateMany({ where: reminderWhere, data: { status: "COMPLETED", completedAt: new Date() } });
      } else {
        const data = { userId: owner, remindAt: new Date(time.getTime() - record.reminderMinutesBefore * 60000), minutesBefore: record.reminderMinutesBefore,
          status: "PENDING" as const, deliveredAt: null, completedAt: null, snoozedUntil: null };
        const reminders = await tx.reminder.updateMany({ where: reminderWhere, data });
        if (!reminders.count) await tx.reminder.create({ data: { ...data, ...reminderWhere, title: record.title, targetType: "FOLLOW_UP" } });
      }
      await notifyFollowUpReassignment(tx, {
        id, title: record.title, companyId: record.companyId, fromId: currentOwner, toId: owner,
        actorName: user.name, startsAt: time, version: record.updatedAt, sourceStep: record.workflowOriginStep || record.workflowStep,
      });
      await tx.activity.create({ data: {
        type: "NOTE", summary: `${input.action === "REASSIGN" ? `Reassigned from ${members.find(member => member.id === currentOwner)?.name || currentOwner} to ${members.find(member => member.id === owner)?.name || owner}` : input.action.toLowerCase()}: ${record.title}`,
        staffId: user.id, companyId: record.companyId, enquiryId: record.enquiryId,
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 });
    return NextResponse.json({ success: true });
  } catch (error) { return handleApiError(error); }
}

export const PATCH = withRealtime("follow-ups", PATCHHandler);
