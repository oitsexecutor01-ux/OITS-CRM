import type { Prisma } from "@prisma/client";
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

// Check the most specific work record; company ownership must not override enquiry ownership.
export async function assertLinkedWork(tx: Prisma.TransactionClient, user: WorkUser, links: {
  leadId?: string | null; enquiryId?: string | null; companyId?: string | null;
  contactId?: string | null; clientId?: string | null;
}) {
  if (canManageAllWork(user)) return;
  if (links.leadId) {
    const lead = await tx.lead.findUnique({ where: { id: links.leadId } });
    if (!lead) throw new ApiError("Lead not found.", 404);
    assertWorkOwner(user, lead.assignedStaffId);
  }
  if (links.enquiryId) {
    const enquiry = await tx.enquiry.findUnique({ where: { id: links.enquiryId } });
    if (!enquiry) throw new ApiError("Enquiry not found.", 404);
    assertWorkOwner(user, enquiry.ownerId);
  }
  if (links.clientId) {
    const client = await tx.client.findUnique({ where: { id: links.clientId } });
    if (!client) throw new ApiError("Client not found.", 404);
    await assertLinkedWork(tx, user, { enquiryId: client.sourceEnquiryId, companyId: client.companyId });
  }
  if (!links.enquiryId && !links.leadId && !links.clientId) {
    let companyId = links.companyId;
    if (links.contactId) {
      const contact = await tx.contact.findUnique({ where: { id: links.contactId } });
      if (!contact) throw new ApiError("Contact not found.", 404);
      await assertLinkedWork(tx, user, { companyId: contact.companyId });
      companyId = links.companyId;
    }
    if (companyId) {
      const company = await tx.company.findUnique({ where: { id: companyId } });
      if (!company) throw new ApiError("Company not found.", 404);
      assertWorkOwner(user, company.assignedStaffId);
    }
  }
}
