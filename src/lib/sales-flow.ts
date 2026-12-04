import { moveWorkflowWork } from "@/lib/workflow-work";
import type { Enquiry, Prisma } from "@prisma/client";

export { savedSalesProfile } from "./sales-flow-client";

// One repeat lead per enquiry; repeated requests and stage toggles reuse it.
export async function ensureRepeatLead(tx: Prisma.TransactionClient, enquiry: Enquiry, staffId: string) {
  const previous = await tx.lead.findUnique({ where: { repeatFromId: enquiry.id } });
  if (previous) {
    await moveWorkflowWork(tx, "ENQUIRY", enquiry.id, "LEADS", previous.id, previous.companyId || undefined);
    return previous;
  }
  const company = await tx.company.findUniqueOrThrow({ where: { id: enquiry.companyId } });
  const contact = enquiry.contactId ? await tx.contact.findUnique({ where: { id: enquiry.contactId } }) : await tx.contact.findFirst({
    where: { companyId: company.id }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const lead = await tx.lead.create({ data: {
    companyId: company.id, companyName: company.name, contactName: contact?.name || company.name,
    jobTitle: contact?.jobTitle, email: contact?.email, phone: contact?.phone, whatsappNumber: contact?.whatsappNumber,
    industry: company.industry, city: company.city, source: "Repeat", status: "NEW",
    assignedStaffId: enquiry.ownerId || staffId, repeatFromId: enquiry.id,
    notes: enquiry.notes, profile: { ...(enquiry.profile as Prisma.InputJsonObject), service: enquiry.service, agreedScope: enquiry.requirement, quotedAmount: enquiry.quotedAmount === null ? null : Number(enquiry.quotedAmount) },
  } });
  await moveWorkflowWork(tx, "ENQUIRY", enquiry.id, "LEADS", lead.id, company.id);
  await tx.activity.create({ data: {
    type: "STAGE_CHANGE", summary: `Repeat enquiry "${enquiry.title}" returned to Leads — New.`,
    fromStage: "REPEAT", toStage: "NEW", staffId, companyId: company.id, enquiryId: enquiry.id,
  } });
  await tx.activity.create({ data: {
    type: "STAGE_CHANGE", summary: `New repeat lead from enquiry "${enquiry.title}".`,
    fromStage: "REPEAT", toStage: "NEW", staffId, companyId: company.id, leadId: lead.id,
  } });
  return lead;
}
