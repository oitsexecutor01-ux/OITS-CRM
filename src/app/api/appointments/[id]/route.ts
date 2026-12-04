import { crmReadScopes } from "@/lib/org-access";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { orgNodeSelect } from "@/lib/org-access";
import { ApiError } from "@/lib/api-helpers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { appointmentPatchSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { parseIstDateTime } from "@/lib/timezone";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("appointments:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = appointmentPatchSchema.parse(body);

    const scope = await crmReadScopes(user);
    const where = { id, AND: [scope.appointment] };
    const existing = await prisma.appointment.findUnique({ where });
    if (!existing) {
      return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
    }

    if (!canManageScheduledWork(user, existing.assignedStaffId, await prisma.user.findMany({ select: orgNodeSelect }))) throw new ApiError("This work is read-only.", 403);

    const startsAt = parsed.startsAt ? parseIstDateTime(parsed.startsAt) : existing.startsAt;
    const endsAt = parsed.endsAt ? parseIstDateTime(parsed.endsAt) : existing.endsAt;
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
      return NextResponse.json({ error: "End time must be after a valid start time." }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const data: Record<string, unknown> = {};
      if (parsed.title !== undefined) data.title = parsed.title;
      if (parsed.type !== undefined) data.type = parsed.type;
      if (parsed.description !== undefined) data.description = parsed.description || null;
      if (parsed.location !== undefined) data.location = parsed.location || null;
      if (parsed.status !== undefined) data.status = parsed.status;
      if (parsed.contactTimezone !== undefined) data.contactTimezone = parsed.contactTimezone || null;
      if (parsed.reminderMinutesBefore !== undefined) {
        data.reminderMinutesBefore = parsed.reminderMinutesBefore;
      }
      if (parsed.startsAt) data.startsAt = parseIstDateTime(parsed.startsAt);
      if (parsed.endsAt) data.endsAt = parseIstDateTime(parsed.endsAt);

      const appt = await tx.appointment.update({
        where: { ...where, assignedStaffId: existing.assignedStaffId },
        data,
        include: {
          company: { select: { id: true, name: true } },
          enquiry: { where: scope.enquiry, select: { id: true, title: true } },
          assignedStaff: { select: { id: true, name: true } },
        },
      });

      if (appt.status !== "SCHEDULED") {
        await tx.reminder.updateMany({
          where: { appointmentId: id, status: { not: "COMPLETED" } },
          data: { status: "COMPLETED", completedAt: new Date() },
        });

        if (parsed.status === "COMPLETED" && existing.status !== "COMPLETED") await tx.activity.create({
          data: {
            type: appt.type === "CALL" ? "CALL" : "MEETING",
            summary: `Completed ${appt.type.toLowerCase()}: "${appt.title}"`,
            outcome: appt.description || "Appointment completed",
            staffId: user.id,
            companyId: appt.companyId,
            contactId: appt.contactId,
            enquiryId: appt.enquiryId,
          },
        });
      } else if (parsed.startsAt || parsed.reminderMinutesBefore !== undefined || parsed.status === "SCHEDULED") {
        const remindAt = new Date(
          appt.startsAt.getTime() - appt.reminderMinutesBefore * 60 * 1000
        );
        const reminders = await tx.reminder.updateMany({
          where: { appointmentId: id },
          data: { remindAt, minutesBefore: appt.reminderMinutesBefore, status: "PENDING", deliveredAt: null, completedAt: null, snoozedUntil: null },
        });
        if (reminders.count === 0) await tx.reminder.create({
          data: {
            title: `${appt.type === "CALL" ? "Call" : "Meeting"}: ${appt.title}`,
            message: appt.company.name,
            targetType: "APPOINTMENT",
            appointmentId: id,
            userId: appt.assignedStaffId,
            remindAt,
            minutesBefore: appt.reminderMinutesBefore,
            status: "PENDING",
            deliveredAt: null,
          },
        });
      }

      return appt;
    });

    return NextResponse.json({ appointment: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("appointments:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await prisma.appointment.delete({ where: { id, AND: [(await crmReadScopes(user)).appointment] } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
