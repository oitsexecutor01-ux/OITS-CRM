import type { Prisma } from "@prisma/client";
import { z } from "zod";

export const profileContactSchema = z.object({
  name: z.string().trim().min(2, "Contact name is required when adding contact details").max(120),
  jobTitle: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  whatsappNumber: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email("Enter a valid contact email").or(z.literal("")).optional().nullable(),
});
export type ProfileContact = z.infer<typeof profileContactSchema>;

// Existing records are reused without replacing their consent or contact details.
export async function saveProfileContact(tx: Prisma.TransactionClient, companyId: string, contact?: ProfileContact | null) {
  if (!contact) return null;
  const existing = await tx.contact.findFirst({ where: {
    companyId, branchId: null, name: { equals: contact.name, mode: "insensitive" },
    ...(contact.email ? { email: { equals: contact.email, mode: "insensitive" } } : contact.phone ? { phone: contact.phone } : {}),
  } });
  if (existing) return existing;
  const count = await tx.contact.count({ where: { companyId } });
  return tx.contact.create({ data: {
    companyId, name: contact.name, jobTitle: contact.jobTitle || null,
    phone: contact.phone || null, whatsappNumber: contact.whatsappNumber || null, email: contact.email || null,
    preferredChannel: contact.whatsappNumber ? "WHATSAPP" : "PHONE", consentStatus: "PENDING", isPrimary: count === 0,
  } });
}
