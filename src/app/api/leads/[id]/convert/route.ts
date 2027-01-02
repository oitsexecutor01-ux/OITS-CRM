import { retryTransactionConflict } from "@/lib/retry-transaction-conflict";
import { withRealtime } from "@/lib/realtime/publish";
import { moveWorkflowWork } from "@/lib/workflow-work";
import { saveProfileContact, primaryProfileContact } from "@/lib/profile-contact";
import { crmReadScopes } from "@/lib/org-access";
import { assertWorkOwner, assertScopedAssignment, assertLinkedWork } from "@/lib/work-access";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { convertLeadSchema, normalizeCompanyName } from "@/lib/validators";
import { savedSalesProfile } from "@/lib/sales-flow";
import { savedProfileLocation } from "@/lib/sales-flow-client";
import { ApiError, handleApiError } from "@/lib/api-helpers";

async function POSTHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("leads:convert");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = convertLeadSchema.parse(body);

    const result = await retryTransactionConflict(() => prisma.$transaction(async (tx) => {
      const scope = await crmReadScopes(user, tx);
      const lead = await tx.lead.findUnique({ where: { id, AND: [scope.lead] }, include: { activities: true } });
      if (!lead) throw new ApiError("Lead not found.", 404);
      assertWorkOwner(user, lead.assignedStaffId);
      await assertScopedAssignment(user, parsed.ownerId, lead.assignedStaffId, tx);
      if (lead.status === "CONVERTED" || lead.convertedEnquiryId) throw new ApiError("This lead has already been converted.", 409);
      // Prevent duplicate company creation by matching normalizedName or explicit existingCompanyId
      const nameKey = normalizeCompanyName(lead.companyName);
      const normalized = user.orgRole ? `sheet:${user.id}:${nameKey}` : nameKey;
      let company = parsed.existingCompanyId
        ? await tx.company.findUnique({ where: { id: parsed.existingCompanyId } })
        : lead.companyId ? await tx.company.findUnique({ where: { id: lead.companyId, AND: [scope.sheetCompany] } })
          : await tx.company.findFirst({ where: { normalizedName: normalized } });

      if (lead.companyId && !parsed.existingCompanyId && !company) throw new ApiError("The linked company is unavailable. Refresh the lead before converting.", 404);

      if (parsed.existingCompanyId && !company) throw new ApiError("Selected company not found.", 404);

      if (!company) {
        const location = savedProfileLocation(lead.profile);
        company = await tx.company.create({
          data: {
            name: lead.companyName,
            normalizedName: normalized,
            sheetOwnerId: user.orgRole ? user.id : null,
            industry: lead.industry,
            city: lead.city,
            ...(location ? { ...location, locationUpdatedById: user.id, locationUpdatedAt: new Date() } : {}),
            source: lead.source,
            assignedStaffId: parsed.ownerId || lead.assignedStaffId || user.id,
            tags: ["Lead Converted"],
          },
        });
      }

      await assertLinkedWork(tx, user, { companyId: company.id, leadId: lead.id });

      // A scanned profile identifies its selected person; a shared phone number
      // must not substitute another primary/branch contact during conversion.
      const profile = savedSalesProfile(lead.profile);
      let contact = parsed.contactId ? await tx.contact.findUnique({ where: { id: parsed.contactId, companyId: company.id } }) : profile && primaryProfileContact(profile) ? await saveProfileContact(tx, company.id, {
        name: lead.contactName, jobTitle: lead.jobTitle, email: lead.email,
        phone: lead.phone, whatsappNumber: lead.whatsappNumber,
      }) : await tx.contact.findFirst({
        where: {
          companyId: company.id,
          OR: [
            ...(lead.email ? [{ email: lead.email }] : []),
            ...(lead.phone ? [{ phone: lead.phone }] : []),
            { name: { equals: lead.contactName, mode: "insensitive" } },
          ],
        },
      });

      if (parsed.contactId && !contact) throw new ApiError("Contact must belong to the selected company.");

      if (!contact) {
        const existingContactsCount = await tx.contact.count({
          where: { companyId: company.id },
        });
        contact = await tx.contact.create({
          data: {
            companyId: company.id,
            name: lead.contactName,
            jobTitle: lead.jobTitle,
            email: lead.email,
            phone: lead.phone,
            whatsappNumber: lead.whatsappNumber,
            preferredChannel: lead.whatsappNumber ? "WHATSAPP" : "PHONE",
            consentStatus: "PENDING",
            isPrimary: existingContactsCount === 0,
          },
        });
      }

      const enquiry = await tx.enquiry.create({
        data: {
          title: parsed.title,
          service: parsed.service,
          requirement: parsed.requirement,
          quotedAmount: parsed.quotedAmount ?? null,
          currency: parsed.currency,
          stage: "NEW",
          expectedDecisionDate: parsed.expectedDecisionDate
            ? new Date(parsed.expectedDecisionDate)
            : null,
          notes: lead.notes || profile?.preservedNotes,
          profile: lead.profile as Prisma.InputJsonObject,
          companyId: company.id,
          contactId: contact.id,
          ownerId: parsed.ownerId || lead.assignedStaffId || user.id,
        },
      });

      await moveWorkflowWork(tx, "LEADS", lead.id, "ENQUIRY", enquiry.id, company.id);

      // Preserve lead outreach activities on the new enquiry & company
      if (lead.activities.length > 0) {
        await tx.activity.updateMany({
          where: { leadId: lead.id },
          data: {
            companyId: company.id,
            contactId: contact.id,
            enquiryId: enquiry.id,
          },
        });
      }

      await tx.activity.create({
        data: {
          type: "STAGE_CHANGE",
          summary: `Lead "${lead.companyName}" converted to enquiry "${enquiry.title}".`,
          outcome: "Created enquiry in stage NEW",
          fromStage: lead.status,
          toStage: "NEW",
          staffId: user.id,
          companyId: company.id,
          contactId: contact.id,
          leadId: lead.id,
          enquiryId: enquiry.id,
        },
      });

      const updatedLead = await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: "CONVERTED",
          companyId: company.id,
          convertedEnquiryId: enquiry.id,
          convertedAt: new Date(),
        },
      });

      return { lead: updatedLead, enquiry, company, contact };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 }));

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("leads", POSTHandler);
