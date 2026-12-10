import { retryTransactionConflict } from "@/lib/retry-transaction-conflict";
import { withRealtime } from "@/lib/realtime/publish";
import { moveWorkflowWork } from "@/lib/workflow-work";
import { saveProfileContact, primaryProfileContact } from "@/lib/profile-contact";
import { savedSalesProfile } from "@/lib/sales-flow-client";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { crmReadScopes } from "@/lib/org-access";
import { canManageDataRecord } from "@/lib/work-permissions";
import { ApiError, handleApiError } from "@/lib/api-helpers";

async function POSTHandler(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    const lead = await retryTransactionConflict(() => prisma.$transaction(async (tx) => {
      const scope = await crmReadScopes(user, tx);
      const record = await tx.dataRecord.findFirst({
        where: { id, ownerId: scope.ownerIds, company: scope.sheetCompany },
        include: { company: { include: { contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 } } } },
      });
      if (!record) throw new ApiError("Data record not found.", 404);
      if (!canManageDataRecord(user, record.ownerId, scope.ownerIds?.in)) throw new ApiError("You cannot manage this Data record.", 403);
      if (record.leadId) {
        const existing = await tx.lead.findFirst({ where: { id: record.leadId, AND: [scope.lead] } });
        if (!existing) throw new ApiError("The linked lead is outside your team.", 403);
        return existing;
      }
      const profile = savedSalesProfile(record.payload);
      const selectedContact = profile ? primaryProfileContact(profile) : null;
      const contact = selectedContact ? await saveProfileContact(tx, record.companyId, selectedContact) : record.company.contacts[0];
      const lead = await tx.lead.create({ data: {
        companyName: record.company.name, companyId: record.companyId,
        contactName: contact?.name || record.company.name,
        jobTitle: contact?.jobTitle, phone: contact?.phone, email: contact?.email,
        whatsappNumber: contact?.whatsappNumber,
        city: record.company.city, industry: record.company.industry,
        source: "Data", status: "NEW", assignedStaffId: record.ownerId,
        profile: record.payload as Prisma.InputJsonObject,
      } });
      await moveWorkflowWork(tx, "DATA", record.id, "LEADS", lead.id, record.companyId);
      await tx.dataRecord.update({ where: { id }, data: { leadId: lead.id } });
      await tx.activity.create({ data: {
        type: "STAGE_CHANGE", summary: "Data moved to Leads — New.", fromStage: "DATA", toStage: "NEW",
        staffId: user.id, companyId: record.companyId, leadId: lead.id,
      } });
      return lead;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 }));
    return NextResponse.json({ lead });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("data", POSTHandler);
