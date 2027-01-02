"use client";
import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FormScanner } from "./FormScanner";
import { CONTACT_SCAN_FIELDS } from "@/lib/form-scan";
import { MAX_EXTRA_PHONES, MAX_PROFILE_CONTACTS } from "@/lib/profile-contact";
import { applyContactScan, hasContactDetails, newContactDraft, removeContactDraft, type ContactDraft } from "@/lib/profile-contact-draft";

export function ProfileContactsForm({ contacts, primaryId, onChange, onPrimaryChange, allowExtraPhones = false }: {
  contacts: ContactDraft[]; primaryId: string;
  onChange: (contacts: ContactDraft[]) => void; onPrimaryChange: (id: string) => void;
  // Only for forms whose record keeps the whole profile; contacts have one phone column.
  allowExtraPhones?: boolean;
}) {
  const groupId = useId();
  const fieldClass = "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal";
  const update = (id: string, key: keyof Omit<ContactDraft, "id" | "extraPhones" | "extraWhatsapps" | "extraEmails">, value: string) => onChange(contacts.map(contact => contact.id === id ? { ...contact, [key]: value } : contact));
  const updateExtras = (id: string, kind: "extraPhones" | "extraWhatsapps" | "extraEmails", values: string[]) => onChange(contacts.map(contact => contact.id === id ? { ...contact, [kind]: values } : contact));
  return <section className="space-y-3">
    <div><h3 className="text-sm font-semibold text-slate-900">People at the company</h3><p className="text-xs text-slate-500">Add decision-makers and points of contact. Choose one primary contact for the Lead.</p></div>
    {contacts.map((contact, index) => <fieldset key={contact.id} className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
      <legend className="px-1 text-xs font-bold text-slate-600">Contact {String(index + 1).padStart(2, "0")}</legend>
      <div className="flex items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-700"><input type="radio" name={`primary-contact-${groupId}`} checked={primaryId === contact.id} onChange={() => onPrimaryChange(contact.id)} />Primary contact</label>
        <button type="button" onClick={() => { const next = removeContactDraft(contacts, primaryId, contact.id); onChange(next.contacts); onPrimaryChange(next.primaryId); }} className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600" aria-label={`Remove contact ${index + 1}`}><Trash2 size={13} />Remove</button>
      </div>
      <FormScanner fields={CONTACT_SCAN_FIELDS} values={{ contactName: contact.name, jobTitle: contact.jobTitle, phone: contact.phone, whatsappNumber: contact.whatsappNumber, email: contact.email }} onApply={scan => onChange(applyContactScan(contacts, contact.id, scan))} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-700">Full name{hasContactDetails(contact) ? " *" : ""}<input value={contact.name} required={hasContactDetails(contact)} minLength={2} maxLength={120} onChange={e => update(contact.id, "name", e.target.value)} className={fieldClass} /></label>
        <label className="text-xs font-semibold text-slate-700">Designation / responsibility<input value={contact.jobTitle} maxLength={120} onChange={e => update(contact.id, "jobTitle", e.target.value)} className={fieldClass} /></label>
        <label className="text-xs font-semibold text-slate-700">Phone with country code<input type="tel" value={contact.phone} maxLength={40} placeholder="+91 98765 43210" onChange={e => update(contact.id, "phone", e.target.value)} className={fieldClass} /></label>
        <label className="text-xs font-semibold text-slate-700">WhatsApp<input type="tel" value={contact.whatsappNumber} maxLength={40} onChange={e => update(contact.id, "whatsappNumber", e.target.value)} className={fieldClass} /></label>
        {allowExtraPhones && ([["extraPhones", "Mobile number", "Add additional number"], ["extraWhatsapps", "WhatsApp number", "Add WhatsApp number"], ["extraEmails", "Email", "Add additional email"]] as const).map(([kind, label, addLabel]) => <div key={kind} className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
          {contact[kind].map((phone, position) => <div key={position} className="relative">
            <label className="text-xs font-semibold text-slate-700">{label} {position + 2}<input type={kind === "extraEmails" ? "email" : "tel"} value={phone} maxLength={kind === "extraEmails" ? 254 : 40} onChange={e => updateExtras(contact.id, kind, contact[kind].map((value, i) => i === position ? e.target.value : value))} className={fieldClass} /></label>
            <button type="button" aria-label={`Remove ${label} ${position + 2}`} onClick={() => updateExtras(contact.id, kind, contact[kind].filter((_, i) => i !== position))} className="absolute right-0 top-0 inline-flex items-center gap-1 text-xs font-semibold text-rose-600"><Trash2 size={13} />Remove</button>
          </div>)}
          {contact[kind].length < MAX_EXTRA_PHONES && <button type="button" onClick={() => updateExtras(contact.id, kind, [...contact[kind], ""])} className="inline-flex items-center gap-1 justify-self-start text-xs font-semibold text-indigo-600 sm:col-span-2"><Plus size={13} />{addLabel}</button>}
        </div>)}
        <label className="text-xs font-semibold text-slate-700 sm:col-span-2">Contact email<input type="email" value={contact.email} maxLength={254} onChange={e => update(contact.id, "email", e.target.value)} className={fieldClass} /></label>
      </div>
    </fieldset>)}
    <button type="button" disabled={contacts.length >= MAX_PROFILE_CONTACTS} onClick={() => { const next = newContactDraft(); onChange([...contacts, next]); if (!primaryId) onPrimaryChange(next.id); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Plus size={15} />Add another contact</button>
    {!contacts.length && <p className="text-xs text-slate-500">No contacts added. You can add them before saving or later from Contacts.</p>}
  </section>;
}
