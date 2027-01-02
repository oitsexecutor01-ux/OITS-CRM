import type { Prisma } from "@prisma/client";
import { z } from "zod";

export const MAX_EXTRA_PHONES = 5;
export const profileContactSchema = z.object({
  name: z.string().trim().min(2, "Contact name is required when adding contact details").max(120),
  jobTitle: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  whatsappNumber: z.string().trim().max(40).optional().nullable(),
  // Kept in the saved profile JSON; the Contact table has one phone column.
  extraPhones: z.array(z.string().trim().max(40)).max(MAX_EXTRA_PHONES, `Add up to ${MAX_EXTRA_PHONES} additional numbers`).optional(),
  extraWhatsapps: z.array(z.string().trim().max(40)).max(MAX_EXTRA_PHONES, `Add up to ${MAX_EXTRA_PHONES} additional WhatsApp numbers`).optional(),
  extraEmails: z.array(z.string().trim().email("Enter a valid additional email")).max(MAX_EXTRA_PHONES, `Add up to ${MAX_EXTRA_PHONES} additional emails`).optional(),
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

export const MAX_PROFILE_CONTACTS = 20;
export type ProfilePeople = {
  contacts?: ProfileContact[];
  contact?: ProfileContact | null;
  primaryContactIndex?: number;
};
export function profileContacts(profile: ProfilePeople): ProfileContact[] {
  return profile.contacts ?? (profile.contact ? [profile.contact] : []);
}
export function primaryProfileContact(profile: ProfilePeople): ProfileContact | null {
  return profileContacts(profile)[profile.primaryContactIndex ?? 0] ?? null;
}
// Leads and enquiries store this profile as unvalidated JSON, including older shapes.
export function savedExtraPhones(profile: unknown, kind: "extraPhones" | "extraWhatsapps" | "extraEmails" = "extraPhones"): string[] {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return [];
  const saved = profile as Record<string, unknown>;
  const people = Array.isArray(saved.contacts) ? saved.contacts : [saved.contact];
  const person = people[typeof saved.primaryContactIndex === "number" ? saved.primaryContactIndex : 0];
  const phones = person && typeof person === "object" ? (person as Record<string, unknown>)[kind] : null;
  return Array.isArray(phones) ? phones.filter((phone): phone is string => typeof phone === "string" && Boolean(phone.trim())) : [];
}
export function profileContactKey(contact: ProfileContact) {
  const digits = (value?: string | null) => {
    const number = (value || "").replace(/\D/g, "");
    return /^[6-9]\d{9}$/.test(number) ? `91${number}` : number;
  };
  return [contact.name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase(), contact.email?.trim().toLocaleLowerCase() || "", digits(contact.phone), digits(contact.whatsappNumber)].join("|");
}
export async function saveProfileContacts(tx: Prisma.TransactionClient, companyId: string, profile: ProfilePeople) {
  const saved = [];
  for (const contact of profileContacts(profile)) saved.push((await saveProfileContact(tx, companyId, contact))!);
  let primary = saved[profile.primaryContactIndex ?? 0] ?? null;
  // Only an explicit multiple-contact form changes the company's primary flag.
  // Promotion of an older Data record must not reset a later company edit.
  if (profile.contacts !== undefined && primary) {
    await tx.contact.updateMany({ where: { companyId, isPrimary: true }, data: { isPrimary: false } });
    primary = await tx.contact.update({ where: { id: primary.id, companyId }, data: { isPrimary: true } });
  }
  return { contacts: saved, primary };
}
