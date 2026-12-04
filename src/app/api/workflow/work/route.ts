import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { workflowContext } from "@/lib/workflow-work";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { hasPermission } from "@/lib/rbac";
import { parseIstDateTime } from "@/lib/timezone";
import { normalizeCompanyName } from "@/lib/validators";

const schema = z.object({
  step: z.enum(WORKFLOW_STEPS), recordId: z.string().min(1), kind: z.enum(["followUp", "appointment"]),
  title: z.string().trim().min(2).max(180), notes: z.string().trim().max(2000).default(""),
  startsAt: z.string().min(1), endsAt: z.string().optional(), type: z.enum(["CALL", "MEETING"]).default("MEETING"),
  assignedToId: z.string().min(1), contactId: z.string().optional().nullable(), location: z.string().trim().max(300).optional(),
  reminderMinutesBefore: z.coerce.number().int().min(0).max(10080).default(5),
});
export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = schema.parse(await request.json());
    if (!hasPermission(user.role, input.kind === "followUp" ? "followups:write" : "appointments:write")) throw new ApiError("You cannot schedule this work.", 403);
    const startsAt = parseIstDateTime(input.startsAt);
    const endsAt = input.endsAt ? parseIstDateTime(input.endsAt) : new Date(startsAt.getTime() + 30 * 60000);
    if (Number.isNaN(startsAt.getTime()) || (input.kind === "appointment" && (Number.isNaN(endsAt.getTime()) || endsAt <= startsAt))) throw new ApiError("Choose valid start and end times.");
    const record = await prisma.$transaction(async tx => {
      const context = await workflowContext(tx, user, input.step, input.recordId);
      if (!context.canManage || !context.assignees.some(member => member.id === input.assignedToId)) throw new ApiError("Choose an active member in your reporting team.", 403);
      if (input.contactId && !context.contacts.some(contact => contact.id === input.contactId)) throw new ApiError("Choose a contact from this company.");
      let companyId = context.companyId;
      if (!companyId) {
        // Standalone leads get a scoped company before their first scheduled work.
        const normalizedName = `sheet:${context.ownerId}:${normalizeCompanyName(context.name)}`;
        const company = await tx.company.upsert({ where: { normalizedName }, update: {}, create: {
          name: context.name, normalizedName, sheetOwnerId: context.ownerId, assignedStaffId: context.ownerId, source: "Lead",
        } });
        companyId = company.id;
        await tx.lead.update({ where: { id: input.recordId }, data: { companyId } });
      }
      const common = { title: input.title, companyId, enquiryId: context.enquiryId,
        contactId: input.contactId === undefined ? context.contactId : input.contactId || null, createdById: user.id, reminderMinutesBefore: input.reminderMinutesBefore,
        workflowStep: input.step, workflowRecordId: input.recordId, workflowOriginStep: input.step, workflowOriginRecordId: input.recordId };
      const record = input.kind === "followUp"
        ? await tx.followUp.create({ data: { ...common, dueAt: startsAt, notes: input.notes || null, assignedToId: input.assignedToId } })
        : await tx.appointment.create({ data: { ...common, startsAt, endsAt, type: input.type, description: input.notes || null, location: input.location || null, assignedStaffId: input.assignedToId } });
      await tx.reminder.create({ data: {
        title: `${input.kind === "followUp" ? "Follow-up" : "Appointment"}: ${input.title}`, message: context.name,
        remindAt: new Date(startsAt.getTime() - input.reminderMinutesBefore * 60000), minutesBefore: input.reminderMinutesBefore,
        userId: input.assignedToId, targetType: input.kind === "followUp" ? "FOLLOW_UP" : "APPOINTMENT",
        ...(input.kind === "followUp" ? { followUpId: record.id } : { appointmentId: record.id }),
      } });
      return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 });
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}
