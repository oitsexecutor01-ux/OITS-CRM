"use client";

import { useRef, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Modal } from "./Modal";
import { ProfileContactsForm } from "./ProfileContactsForm";
import { newContactDraft, prepareProfileContacts } from "@/lib/profile-contact-draft";
import { profileContacts, type ProfilePeople } from "@/lib/profile-contact";

type EditableData = {
  id: string;
  company: { name: string; industry: string | null; city: string | null; website?: string | null };
  payload: ProfilePeople & { service?: string; quotedAmount?: number | null; acceptedQuoteRef?: string | null; agreedScope?: string | null; preservedNotes?: string | null };
};

export function DataRecordActions({ record, onChanged }: { record: EditableData; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deleting = useRef(false);
  async function remove() {
    if (deleting.current || !window.confirm(`Delete Data record for "${record.company.name}"?\n\nThis permanently removes this Data entry and its campaign selections. Company, contacts and any linked Lead will be kept.`)) return;
    deleting.current = true; setBusy(true); setError("");
    try {
      const res = await fetch(`/api/data/${encodeURIComponent(record.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to delete Data.");
      onChanged();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to delete Data."); }
    finally { deleting.current = false; setBusy(false); }
  }
  return <>
    <button type="button" disabled={busy || editing} onClick={() => { setError(""); setEditing(true); }} aria-label={`Edit Data for ${record.company.name}`} className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"><Pencil className="h-3.5 w-3.5" />Edit</button>
    <button type="button" disabled={busy || editing} onClick={() => void remove()} aria-label={`Delete Data for ${record.company.name}`} className="col-span-full inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 sm:col-span-1"><Trash2 className="h-3.5 w-3.5" />{busy ? "Deleting…" : "Delete"}</button>
    {error && <p role="alert" className="w-full whitespace-normal text-xs text-rose-700">{error}</p>}
    {editing && <DataEditForm record={record} onClose={() => setEditing(false)} onSaved={onChanged} />}
  </>;
}

function DataEditForm({ record, onClose, onSaved }: { record: EditableData; onClose: () => void; onSaved: () => void }) {
  const [contacts, setContacts] = useState(() => profileContacts(record.payload).map(person => ({ ...newContactDraft(), ...Object.fromEntries(Object.entries(person).map(([key, value]) => [key, value || ""])) })));
  const [primaryId, setPrimaryId] = useState(() => contacts[record.payload.primaryContactIndex ?? 0]?.id || "");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const field = "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      const people = prepareProfileContacts(contacts, primaryId);
      const res = await fetch(`/api/data/${encodeURIComponent(record.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        companyName: form.get("companyName"), industry: form.get("industry"), city: form.get("city"), website: form.get("website"),
        service: form.get("service"), quotedAmount: form.get("quotedAmount") === "" ? null : Number(form.get("quotedAmount")),
        acceptedQuoteRef: form.get("acceptedQuoteRef"), agreedScope: form.get("agreedScope"), preservedNotes: form.get("preservedNotes"), ...people,
      }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to update Data.");
      onClose(); onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update Data."); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <Modal open onClose={() => { if (!busy) onClose(); }} title="Edit Data" subtitle={record.company.name} maxWidth="2xl">
    <form onSubmit={save} className="space-y-4 whitespace-normal">
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <fieldset disabled={busy} className="space-y-4">
        <label className="block text-xs font-semibold text-slate-700">Company name *<input name="companyName" defaultValue={record.company.name} required minLength={2} maxLength={160} className={field} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">Industry<input name="industry" defaultValue={record.company.industry || ""} maxLength={100} className={field} /></label>
          <label className="block text-xs font-semibold text-slate-700">City<input name="city" defaultValue={record.company.city || ""} maxLength={100} className={field} /></label>
        </div>
        <label className="block text-xs font-semibold text-slate-700">Website<input name="website" defaultValue={record.company.website || ""} className={field} /></label>
        <p className="text-xs text-slate-500">Company details are shared with other records for this company.</p>
        <ProfileContactsForm allowExtraPhones contacts={contacts} primaryId={primaryId} onChange={setContacts} onPrimaryChange={setPrimaryId} />
        <label className="block text-xs font-semibold text-slate-700">Service *<textarea name="service" defaultValue={record.payload.service || ""} required minLength={2} rows={2} className={field} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">Quoted amount<input name="quotedAmount" type="number" min={0} step="any" defaultValue={record.payload.quotedAmount ?? ""} className={field} /></label>
          <label className="block text-xs font-semibold text-slate-700">Quote reference<input name="acceptedQuoteRef" defaultValue={record.payload.acceptedQuoteRef || ""} maxLength={120} className={field} /></label>
        </div>
        <label className="block text-xs font-semibold text-slate-700">Agreed scope<textarea name="agreedScope" defaultValue={record.payload.agreedScope || ""} maxLength={4000} rows={2} className={field} /></label>
        <label className="block text-xs font-semibold text-slate-700">Notes<textarea name="preservedNotes" defaultValue={record.payload.preservedNotes || ""} maxLength={2000} rows={2} className={field} /></label>
      </fieldset>
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={busy} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save changes"}</button></div>
    </form>
  </Modal>;
}
