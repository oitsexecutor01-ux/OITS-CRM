import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { crmReadScopes, teamUserSelect } from "@/lib/org-access";
import { appointmentAssignees } from "@/lib/appointment-assignment";

const schema = z.object({ assignedStaffId: z.string().trim().min(1), currentStaffId: z.string().trim().min(1) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("appointments:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    const input = schema.parse(await request.json());
    await prisma.$transaction(async tx => {
      const scope = await crmReadScopes(user, tx);
      const appointment = await tx.appointment.findFirst({ where: { id, AND: [scope.appointment] }, include: { company: { select: { name: true } } } });
      if (!appointment) throw new ApiError("Appointment not found.", 404);
      if (appointment.status !== "SCHEDULED" || appointment.assignedStaffId !== input.currentStaffId) {
        throw new ApiError("Appointment changed. Refresh and try again.", 409);
      }
      const members = await tx.user.findMany({ where: { archivedAt: null }, select: teamUserSelect });
      if (!appointmentAssignees(user, appointment.assignedStaffId, members).some(member => member.id === input.assignedStaffId)) {
        throw new ApiError("Choose an active member below you in your reporting team.", 403);
      }
      const changed = await tx.appointment.updateMany({
        where: { id, assignedStaffId: input.currentStaffId, status: "SCHEDULED", updatedAt: appointment.updatedAt },
        data: { assignedStaffId: input.assignedStaffId },
      });
      if (!changed.count) throw new ApiError("Appointment changed. Refresh and try again.", 409);
      const reminder = {
        userId: input.assignedStaffId,
        remindAt: new Date(appointment.startsAt.getTime() - appointment.reminderMinutesBefore * 60000),
        minutesBefore: appointment.reminderMinutesBefore,
        status: "PENDING" as const, deliveredAt: null, completedAt: null, snoozedUntil: null,
      };
      const updated = await tx.reminder.updateMany({ where: { appointmentId: id }, data: reminder });
      if (!updated.count) await tx.reminder.create({ data: {
        ...reminder, appointmentId: id, targetType: "APPOINTMENT",
        title: `${appointment.type === "CALL" ? "Call" : "Meeting"}: ${appointment.title}`,
        message: appointment.company.name,
      } });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
