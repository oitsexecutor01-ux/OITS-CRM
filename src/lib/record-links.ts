import type { Prisma } from "@prisma/client";
import { ApiError } from "./api-helpers";

export async function validateCompanyLinks(
  tx: Prisma.TransactionClient,
  links: { companyId: string; contactId?: string | null; enquiryId?: string | null; quotationId?: string | null }
) {
  if (links.contactId) {
    const contact = await tx.contact.findUnique({ where: { id: links.contactId } });
    if (!contact || contact.companyId !== links.companyId) {
      throw new ApiError("Contact must belong to the selected company.");
    }
  }
  if (links.enquiryId) {
    const enquiry = await tx.enquiry.findUnique({ where: { id: links.enquiryId } });
    if (!enquiry || enquiry.companyId !== links.companyId) {
      throw new ApiError("Enquiry must belong to the selected company.");
    }
  }
  if (links.quotationId) {
    const quotation = await tx.quotation.findUnique({ where: { id: links.quotationId } });
    if (!quotation || quotation.companyId !== links.companyId ||
      (links.enquiryId && quotation.enquiryId !== links.enquiryId)) {
      throw new ApiError("Quotation must belong to the selected company and enquiry.");
    }
  }
}
