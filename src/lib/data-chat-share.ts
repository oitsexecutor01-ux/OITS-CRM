import { profileContactSchema } from "./profile-contact";

type SharedData = {
  id: string;
  company: { name: string; industry?: string | null; website?: string | null; address?: string | null; city?: string | null; state?: string | null; postalCode?: string | null; country?: string | null };
  payload: unknown;
};

/** Only saved, explicitly selected fields are shared; arbitrary payload keys stay private. */
export function dataChatShareBody(record: SharedData) {
  const payload = record.payload && typeof record.payload === "object" && !Array.isArray(record.payload)
    ? record.payload as Record<string, unknown> : {};
  const lines = ["Shared Data", `Record: ${record.id}`, `Company: ${record.company.name.slice(0, 160)}`];
  function add(label: string, value: unknown, limit = 300) {
    if (typeof value === "string" && value.trim()) lines.push(`${label}: ${value.trim().slice(0, limit)}`);
    else if (typeof value === "number" && Number.isFinite(value)) lines.push(`${label}: ${value}`);
  }
  add("Industry", record.company.industry);
  add("Website", record.company.website);
  add("Location", [record.company.address, record.company.city, record.company.state, record.company.postalCode, record.company.country].filter(Boolean).join(", "));
  const contacts = Array.isArray(payload.contacts) ? payload.contacts : payload.contact ? [payload.contact] : [];
  const primary = typeof payload.primaryContactIndex === "number" ? payload.primaryContactIndex : 0;
  const ordered = [contacts[primary], ...contacts.filter((_, index) => index !== primary)].filter(Boolean);
  for (const [index, value] of ordered.slice(0, 3).entries()) {
    const result = profileContactSchema.safeParse(value);
    if (!result.success) continue;
    const person = result.data;
    add(index === 0 ? "Contact" : `Contact ${index + 1}`, person.name, 120);
    add("Role", person.jobTitle, 120);
    add("Phone", person.phone, 40);
    add("Additional numbers", person.extraPhones?.join(", "), 220);
    add("WhatsApp", person.whatsappNumber, 40);
    add("Additional WhatsApp", person.extraWhatsapps?.join(", "), 220);
    add("Email", person.email, 160);
    add("Additional emails", person.extraEmails?.join(", "), 400);
  }
  if (contacts.length > 3) lines.push(`Additional contacts: ${contacts.length - 3}`);
  add("Service", payload.service, 400);
  add("Quote amount", payload.quotedAmount);
  add("Quote reference", payload.acceptedQuoteRef, 120);
  add("Status", payload.status, 40);
  add("Remark", payload.remark, 500);
  add("Scope", payload.agreedScope, 300);
  return lines.join("\n").slice(0, 4000);
}
