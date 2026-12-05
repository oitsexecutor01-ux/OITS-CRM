import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import { ApiError } from "./api-helpers";
import { canEditWork, canManageAllWork, type WorkUser } from "./work-permissions";

export function assertWorkOwner(user: WorkUser, assignedId: string | null | undefined) {
  if (!canEditWork(user, assignedId)) {
    throw new ApiError("This work is read-only. Only the assigned staff, Admin or Sales Manager can update it.", 403);
  }
}

export function assertAssignment(user: WorkUser, nextId: string | null | undefined, currentId: string | null | undefined = user.id) {
  if (nextId !== undefined && (nextId || null) !== (currentId || null) && !canManageAllWork(user)) {
    throw new ApiError("Only Admin or Sales Manager can assign or reassign work to another staff member.", 403);
  }
}

export async function assertScopedAssignment(
  user: WorkUser, nextId: string | null | undefined, currentId: string | null | undefined = user.id,
  db: Prisma.TransactionClient = prisma,
) {
  assertAssignment(user, nextId, currentId);
  if (!nextId || nextId === currentId || nextId === user.id) return;
  const scope = await crmReadScopes(user, db);
  const assignee = await db.user.findUnique({
    where: { id: nextId, AND: [{ id: scope.ownerIds }], isActive: true },
    select: { id: true },
  });
  if (!assignee) throw new ApiError("Choose an active staff member in your reporting team.", 403);
}

// Check the most specific work record; company ownership must not override enquiry ownership.
export async function assertLinkedWork(tx: Prisma.TransactionClient, user: WorkUser, links: {
  leadId?: string | null; enquiryId?: string | null; companyId?: string | null;
  contactId?: string | null; clientId?: string | null; quotationId?: string | null;
}) {
  const scope = await crmReadScopes(user, tx);
  const companyScope = links.leadId || links.enquiryId || links.clientId || links.quotationId
    ? scope.sheetCompany : scope.company;
  const company = links.companyId ? await tx.company.findUnique({
    where: { id: links.companyId, AND: [companyScope] },
  }) : null;
  const contact = links.contactId ? await tx.contact.findUnique({
    where: { id: links.contactId, company: companyScope },
  }) : null;
  const client = links.clientId ? await tx.client.findUnique({
    where: { id: links.clientId, AND: [scope.client] },
  }) : null;
  const lead = links.leadId ? await tx.lead.findUnique({
    where: { id: links.leadId, AND: [scope.lead] },
  }) : null;
  const enquiry = links.enquiryId ? await tx.enquiry.findUnique({
    where: { id: links.enquiryId, AND: [scope.enquiry] },
  }) : null;
  const quotation = links.quotationId ? await tx.quotation.findUnique({
    where: { id: links.quotationId, AND: [scope.quotation] },
  }) : null;
  if (links.companyId && !company) throw new ApiError("Company not found.", 404);
  if (links.contactId && !contact) throw new ApiError("Contact not found.", 404);
  if (links.clientId && !client) throw new ApiError("Client not found.", 404);
  if (links.leadId && !lead) throw new ApiError("Lead not found.", 404);
  if (links.enquiryId && !enquiry) throw new ApiError("Enquiry not found.", 404);
  if (links.quotationId && !quotation) throw new ApiError("Quotation not found.", 404);
  const companyIds = new Set([
    links.companyId, contact?.companyId, client?.companyId,
    lead?.companyId, enquiry?.companyId, quotation?.companyId,
  ].filter(Boolean));
  if (companyIds.size > 1) {
    throw new ApiError("Linked records must belong to the same company.");
  }
  if (links.enquiryId && quotation?.enquiryId && quotation.enquiryId !== links.enquiryId) {
    throw new ApiError("Quotation must belong to the selected enquiry.");
  }
  if (canManageAllWork(user)) return;
  if (lead) assertWorkOwner(user, lead.assignedStaffId);
  if (enquiry) assertWorkOwner(user, enquiry.ownerId);
  if (quotation) assertWorkOwner(user, quotation.createdById);
  if (client?.convertedById) assertWorkOwner(user, client.convertedById);
  if (client && !client.convertedById) await assertLinkedWork(tx, user, { companyId: client.companyId });
  if (!client && !lead && !enquiry && !quotation) {
    if (contact) await assertLinkedWork(tx, user, { companyId: contact.companyId });
    if (company) assertWorkOwner(user, company.assignedStaffId ?? company.sheetOwnerId);
  }
}
