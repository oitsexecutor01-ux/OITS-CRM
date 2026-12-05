import { followUpDetailsSchema, validateFollowUpPurpose } from "@/lib/follow-up-details";
import { followUpDetailsData } from "@/lib/follow-up-details-server";
import { crmReadScopes } from "@/lib/org-access";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { orgNodeSelect } from "@/lib/org-access";
import { ApiError } from "@/lib/api-helpers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { followUpActionSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { parseIstDateTime } from "@/lib/timezone";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("followups:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = followUpActionSchema.parse(body);

    const scope = await crmReadScopes(user);
    const where = { id, AND: [scope.followUp] };
    const existing = await prisma.followUp.findUnique({
      where,
      include: { company: true, enquiry: { where: scope.enquiry } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Follow-up not found." }, { status: 404 });
    }

    if (!canManageScheduledWork(user, existing.assignedToId, await prisma.user.findMany({ select: orgNodeSelect }))) throw new ApiError("This work is read-only.", 403);

    if (["COMPLETED", "CANCELLED", "NO_SHOW"].includes(existing.status) && parsed.action !== "EDIT") throw new ApiError("This follow-up is already closed.", 409);
    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.action === "EDIT") {
        const merged = followUpDetailsSchema.superRefine(validateFollowUpPurpose).parse({ ...existing, endsAt: existing.endsAt?.toISOString() ?? null, ...parsed });
        const details = followUpDetailsData(merged, existing.dueAt);
        return tx.followUp.update({ where: { ...where, assignedToId: existing.assignedToId }, data: {
          ...details, ...(parsed.title !== undefined ? { title: parsed.title } : {}), ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
        } });
      }
      if (parsed.action === "CANCEL") {
        const result = await tx.followUp.update({ where: { ...where, assignedToId: existing.assignedToId }, data: { status: "CANCELLED", snoozedUntil: null } });
        await tx.reminder.updateMany({ where: { followUpId: id }, data: { status: "COMPLETED", completedAt: new Date() } });
        return result;
      }
      if (parsed.action === "COMPLETE") {
        const result = await tx.followUp.update({
          where: { ...where, assignedToId: existing.assignedToId },
          data: {
            status: "COMPLETED",
            completedAt: new Date(),
          },
        });

        await tx.reminder.updateMany({
          where: { followUpId: id, status: { in: ["PENDING", "SNOOZED", "DELIVERED"] } },
          data: { status: "COMPLETED", completedAt: new Date() },
        });

        await tx.activity.create({
          data: {
            type: "NOTE",
            summary: `Completed follow-up: "${existing.title}"`,
            outcome: parsed.outcomeNote || "Follow-up completed",
            staffId: user.id,
            companyId: existing.companyId,
            enquiryId: existing.enquiryId,
          },
        });

        return result;
      }

      if (parsed.action === "SNOOZE") {
        const snoozeMins = parsed.snoozeMinutes ?? 30;
        const nextTime = new Date(Date.now() + snoozeMins * 60 * 1000);
        const minsBefore = parsed.reminderMinutesBefore ?? existing.reminderMinutesBefore;
        const remindAt = new Date(nextTime.getTime() - minsBefore * 60 * 1000);

        const result = await tx.followUp.update({
          where: { ...where, assignedToId: existing.assignedToId },
          data: {
            status: "SNOOZED",
            snoozedUntil: nextTime,
            dueAt: nextTime,
            ...(existing.endsAt ? { endsAt: new Date(nextTime.getTime() + existing.endsAt.getTime() - existing.dueAt.getTime()) } : {}),
            completedAt: null,
            reminderMinutesBefore: minsBefore,
          },
        });

        await tx.reminder.updateMany({
          where: { followUpId: id, status: { in: ["PENDING", "DELIVERED", "SNOOZED"] } },
          data: {
            status: "PENDING",
            remindAt: remindAt > new Date() ? remindAt : nextTime,
            snoozedUntil: nextTime,
            deliveredAt: null,
            minutesBefore: minsBefore,
          },
        });

        return result;
      }

      // RESCHEDULE
      if (!parsed.newDueAt) {
        throw new Error("NEW_DUE_AT_REQUIRED");
      }
      const newDueAt = parseIstDateTime(parsed.newDueAt);
      if (Number.isNaN(newDueAt.getTime())) {
        throw new Error("INVALID_DUE_AT");
      }
      const minsBefore = parsed.reminderMinutesBefore ?? existing.reminderMinutesBefore;
      const remindAt = new Date(newDueAt.getTime() - minsBefore * 60 * 1000);

      const result = await tx.followUp.update({
        where: { ...where, assignedToId: existing.assignedToId },
        data: {
          ...(existing.endsAt ? { endsAt: new Date(newDueAt.getTime() + existing.endsAt.getTime() - existing.dueAt.getTime()) } : {}),
          status: "PENDING",
          dueAt: newDueAt,
          snoozedUntil: null,
          reminderMinutesBefore: minsBefore,
          completedAt: null,
        },
      });

      const activeReminder = await tx.reminder.findFirst({
        where: { followUpId: id, status: { not: "COMPLETED" } },
      });

      if (activeReminder) {
        await tx.reminder.update({
          where: { id: activeReminder.id },
          data: {
            status: "PENDING",
            remindAt,
            minutesBefore: minsBefore,
            deliveredAt: null,
            snoozedUntil: null,
          },
        });
      } else {
        await tx.reminder.create({
          data: {
            title: `Follow-up: ${existing.title}`,
            message: existing.enquiry
              ? `${existing.company.name} — ${existing.enquiry.title}`
              : existing.company.name,
            remindAt,
            minutesBefore: minsBefore,
            targetType: "FOLLOW_UP",
            followUpId: id,
            userId: existing.assignedToId,
          },
        });
      }

      return result;
    });

    return NextResponse.json({ followUp: updated });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "NEW_DUE_AT_REQUIRED") {
        return NextResponse.json({ error: "New due date/time is required." }, { status: 400 });
      }
      if (error.message === "INVALID_DUE_AT") {
        return NextResponse.json({ error: "Invalid due date/time." }, { status: 400 });
      }
    }
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("followups:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await prisma.followUp.delete({ where: { id, AND: [(await crmReadScopes(user)).followUp] } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
