"use client";
import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Modal } from "./Modal";
import { FollowUpDetailsFields, followUpDetailsDraft } from "./FollowUpDetailsFields";
import { WORKFLOW_CHANGED } from "@/lib/workflow-calendar";

type Item = { id: string; title: string; notes?: string | null; type?: string; purpose?: string; purposeOther?: string | null; location?: string | null; endsAt?: string | null; expectedClosingDate?: string | null };
export function FollowUpEditButton({ item, onSaved }: { item: Item; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700"><Pencil className="h-3.5 w-3.5" />Edit</button>
    {open && <EditForm item={item} onClose={() => setOpen(false)} onSaved={onSaved} />}
  </>;
}
function EditForm({ item, onClose, onSaved }: { item: Item; onClose: () => void; onSaved: () => void }) {
  const [details, setDetails] = useState(() => followUpDetailsDraft(item));
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.notes || "");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      const res = await fetch(`/api/follow-ups/${encodeURIComponent(item.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "EDIT", title, notes, ...details }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to save follow-up.");
      window.dispatchEvent(new Event(WORKFLOW_CHANGED)); onSaved(); onClose();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save follow-up."); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <Modal open onClose={() => { if (!busy) onClose(); }} title="Edit follow-up">
    <form onSubmit={save} className="space-y-4">
      <fieldset disabled={busy} className="space-y-4">
        <label className="block text-xs font-semibold">Title *<input value={title} onChange={event => setTitle(event.target.value)} required minLength={2} maxLength={180} className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-sm" /></label>
        <FollowUpDetailsFields value={details} onChange={setDetails} />
        <label className="block text-xs font-semibold">Notes<textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={2000} rows={3} className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-sm" /></label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button><button disabled={busy} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">{busy ? "Saving…" : "Save changes"}</button></div>
    </form>
  </Modal>;
}
