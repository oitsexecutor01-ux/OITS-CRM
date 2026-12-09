import { withRealtime } from "@/lib/realtime/publish";
import { followUpDetailsSchema, validateFollowUpPurpose } from "@/lib/follow-up-details";
import { followUpDetailsData } from "@/lib/follow-up-details-server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { workflowContext } from "@/lib/workflow-work";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { hasUserPermission } from "@/lib/rbac";
import { parseIstDateTime } from "@/lib/timezone";
import { campaignModel } from "@/lib/campaign-access";
import { crmReadScopes } from "@/lib/org-access";
import { normalizeCompanyName } from "@/lib/validators";

const schema = z.object({
  ...followUpDetailsSchema.shape,
  step: z.enum(WORKFLOW_STEPS), recordId: z.string().min(1), kind: z.literal("followUp").default("followUp"),
  title: z.string().trim().min(2).max(180), notes: z.string().trim().max(2000).default(""),
  startsAt: z.string().min(1),
  campaignId: z.string().min(1).max(128).optional(),
  assignedToId: z.string().min(1), contactId: z.string().optional().nullable(),
  reminderMinutesBefore: z.coerce.number().int().min(0).max(10080).default(5),
}).superRefine(validateFollowUpPurpose);
async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = schema.parse(await request.json());
    if (!hasUserPermission(user, "followups:write")) throw new ApiError("You cannot schedule this work.", 403);
    const startsAt = parseIstDateTime(input.startsAt);
    if (Number.isNaN(startsAt.getTime())) throw new ApiError("Choose a valid follow-up time.");
    const details = followUpDetailsData(input, startsAt);
    const record = await prisma.$transaction(async tx => {
      const context = await workflowContext(tx, user, input.step, input.recordId);
      if (!context.canManage || !context.assignees.some(member => member.id === input.assignedToId)) throw new ApiError("Choose an active member in your reporting team.", 403);
      if (input.contactId && !context.contacts.some(contact => contact.id === input.contactId)) throw new ApiError("Choose a contact from this company.");
      if (input.campaignId) {
        if (!["DATA", "LEADS"].includes(input.step)) throw new ApiError("Campaign scheduling requires a Data or Lead record.");
        const scope = await crmReadScopes(user, tx);
        const campaign = await campaignModel(tx).findFirst({ where: { id: input.campaignId, ownerId: scope.ownerIds } });
        if (!campaign) throw new ApiError("Campaign not found.", 404);
        const member = await tx.dataRecord.findFirst({ where: {
          ...(input.step === "DATA" ? { id: input.recordId } : { leadId: input.recordId }),
          campaigns: { some: { campaignId: input.campaignId } }, ownerId: scope.ownerIds, company: scope.sheetCompany,
        }, select: { id: true } });
        if (!member) throw new ApiError("This record is not available in the selected campaign.", 404);
      }
      let companyId = context.companyId;
      if (!companyId) {
        // Standalone leads get a scoped company before their first scheduled work.
        const normalizedName = `sheet:${context.ownerId}:${normalizeCompanyName(context.name)}`;
        const company = await tx.company.upsert({ where: { organizationId_normalizedName: { organizationId: user.organizationId, normalizedName } }, update: {}, create: {
          name: context.name, normalizedName, sheetOwnerId: context.ownerId, assignedStaffId: context.ownerId, source: "Lead",
        } });
        companyId = company.id;
        await tx.lead.update({ where: { id: input.recordId }, data: { companyId } });
      }
      const common = { title: input.title, companyId, enquiryId: context.enquiryId,
        contactId: input.contactId === undefined ? context.contactId : input.contactId || null, createdById: user.id, reminderMinutesBefore: input.reminderMinutesBefore,
        workflowStep: input.step, workflowRecordId: input.recordId, workflowOriginStep: input.campaignId ? "CAMPAIGNS" : input.step, workflowOriginRecordId: input.campaignId || input.recordId };
      const record = await tx.followUp.create({ data: { ...common, ...details, dueAt: startsAt, notes: input.notes || null, assignedToId: input.assignedToId } });
      await tx.reminder.create({ data: {
        title: `Follow-up: ${input.title}`, message: context.name,
        remindAt: new Date(startsAt.getTime() - input.reminderMinutesBefore * 60000), minutesBefore: input.reminderMinutesBefore,
        userId: input.assignedToId, targetType: "FOLLOW_UP",
        followUpId: record.id,
      } });
      return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 });
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("follow-ups", POSTHandler);
