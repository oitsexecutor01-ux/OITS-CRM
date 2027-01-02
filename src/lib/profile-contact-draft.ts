import { profileContactSchema, profileContactKey, MAX_PROFILE_CONTACTS, type ProfileContact } from "./profile-contact";
import type { ScanValues } from "./form-scan";

let draftCounter = 0;

export type ContactDraft = { id: string; name: string; jobTitle: string; phone: string; whatsappNumber: string; email: string; extraPhones: string[]; extraWhatsapps: string[]; extraEmails: string[] };
export function newContactDraft(): ContactDraft {
  return { id: globalThis.crypto?.randomUUID?.() || `contact-${Date.now()}-${++draftCounter}`, name: "", jobTitle: "", phone: "", whatsappNumber: "", email: "", extraPhones: [], extraWhatsapps: [], extraEmails: [] };
}
export function hasContactDetails(contact: ContactDraft) {
  return [contact.name, contact.jobTitle, contact.phone, contact.whatsappNumber, contact.email, ...contact.extraPhones, ...contact.extraWhatsapps, ...contact.extraEmails].some(value => value.trim());
}
export function removeContactDraft(contacts: ContactDraft[], primaryId: string, id: string) {
  const remaining = contacts.filter(contact => contact.id !== id);
  return { contacts: remaining, primaryId: primaryId === id ? (remaining.find(hasContactDetails) || remaining[0])?.id || "" : primaryId };
}
export function applyContactScan(contacts: ContactDraft[], id: string, scan: ScanValues): ContactDraft[] {
  return contacts.map(contact => contact.id === id ? {
    ...contact,
    name: scan.contactName ?? contact.name, jobTitle: scan.jobTitle ?? contact.jobTitle,
    phone: scan.phone ?? contact.phone, whatsappNumber: scan.whatsappNumber ?? contact.whatsappNumber, email: scan.email ?? contact.email,
  } : contact);
}
export function prepareProfileContacts(contacts: ContactDraft[], primaryId: string): { contacts: ProfileContact[]; primaryContactIndex?: number } {
  const filled = contacts.filter(hasContactDetails);
  if (filled.length > MAX_PROFILE_CONTACTS) throw new Error(`Add up to ${MAX_PROFILE_CONTACTS} contacts per entry.`);
  if (!filled.length) return { contacts: [] };
  const primaryContactIndex = filled.findIndex(contact => contact.id === primaryId);
  if (primaryContactIndex === -1) throw new Error("Choose a primary contact with details before continuing.");
  const keys = new Set<string>();
  const parsed = filled.map((contact, index) => {
    const extraPhones = contact.extraPhones.map(phone => phone.trim()).filter(Boolean);
    const extraWhatsapps = contact.extraWhatsapps.map(phone => phone.trim()).filter(Boolean);
    const extraEmails = contact.extraEmails.map(email => email.trim()).filter(Boolean);
    const result = profileContactSchema.safeParse({ ...(extraEmails.length ? { extraEmails } : {}), ...(extraWhatsapps.length ? { extraWhatsapps } : {}), ...(extraPhones.length ? { extraPhones } : {}), name: contact.name, jobTitle: contact.jobTitle || null, phone: contact.phone || null, whatsappNumber: contact.whatsappNumber || null, email: contact.email || null });
    if (!result.success) throw new Error(`Contact ${index + 1}: ${result.error.issues[0].message}`);
    const key = profileContactKey(result.data);
    if (keys.has(key)) throw new Error(`Contact ${index + 1} repeats another contact. Remove the duplicate block.`);
    keys.add(key);
    return result.data;
  });
  return { contacts: parsed, primaryContactIndex };
}
