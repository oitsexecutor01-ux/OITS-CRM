"use client";
import { FollowUpDetailsFields, followUpDetailsDraft } from "./FollowUpDetailsFields";
import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { toIstDateTimeInput } from "@/lib/timezone";
import { WORKFLOW_CHANGED, WORKFLOW_LABELS, type WorkflowStep } from "@/lib/workflow-calendar";

type Context = { name: string; ownerId: string; canManage: boolean; contactId: string | null; contacts: { id: string; name: string; jobTitle: string | null }[]; assignees: { id: string; name: string }[] };
export function WorkflowActions({ step, recordId, campaignId }: { step: WorkflowStep; recordId: string; campaignId?: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<Context | null>(null);
  const [details, setDetails] = useState(() => followUpDetailsDraft());
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [contactId, setContactId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [minutes, setMinutes] = useState(5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canFollowUp = !!user && hasUserPermission(user, "followups:write");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/workflow/context?${new URLSearchParams({ step, id: recordId })}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to load record."); return data as Context; })
      .then(data => { if (!controller.signal.aborted) { setContext(data); setAssignedToId(data.ownerId); setContactId(data.contactId || data.contacts[0]?.id || ""); } })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [open, step, recordId]);
  if (!canFollowUp) return null;
  function show() {
    setContext(null); setError(""); setTitle(""); setNotes(""); setMinutes(5); setDetails(followUpDetailsDraft());
    const start = new Date(Date.now() + 3600000);
    setStartsAt(toIstDateTimeInput(start));
    setOpen(true);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (saving) return;
    if (details.endsAt && details.endsAt <= startsAt) {
      setError("End time must be after the start time.");
      return;
    }
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/workflow/work", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, recordId, ...(campaignId ? { campaignId } : {}), kind: "followUp", title, notes, startsAt, ...details, contactId: contactId || null, assignedToId, reminderMinutesBefore: minutes }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to save.");
      setOpen(false); window.dispatchEvent(new Event(WORKFLOW_CHANGED));
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save."); }
    finally { setSaving(false); }
  }
  const field = "mt-1 block min-w-0 max-w-full w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
  return <>
    <button type="button" aria-label={`Schedule follow-up for ${WORKFLOW_LABELS[step]} record`} title="Schedule follow-up" onClick={show}
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-indigo-50"><CalendarPlus className="h-3.5 w-3.5" /> Schedule</button>
    <Modal open={open} onClose={() => { if (!saving) setOpen(false); }} title={`${campaignId ? "Campaigns" : WORKFLOW_LABELS[step]} · Follow-up`} subtitle={context?.name} maxWidth="2xl">
      {!context ? <p className="text-sm text-slate-500">{error || "Loading record…"}</p> : !context.canManage ? <p className="text-sm text-slate-500">Only the record owner and their reporting superiors can schedule work.</p> :
        <form onSubmit={submit} className="min-w-0 space-y-4 whitespace-normal text-left">
          <label className="flex min-w-0 flex-col text-xs font-semibold leading-5">Title<input required minLength={2} maxLength={180} value={title} onChange={e => setTitle(e.target.value)} className={field} /></label>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col text-xs font-semibold leading-5">Contact<select value={contactId} onChange={e => setContactId(e.target.value)} className={field}><option value="">Company-level</option>{context.contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}{contact.jobTitle ? ` · ${contact.jobTitle}` : ""}</option>)}</select></label>
            <label className="flex min-w-0 flex-col text-xs font-semibold leading-5">Assigned member<select required value={assignedToId} onChange={e => setAssignedToId(e.target.value)} className={field}><option value="">Select member</option>{context.assignees.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
          </div>
          <FollowUpDetailsFields value={details} onChange={setDetails} startTime={{ value: startsAt, onChange: setStartsAt }} />
          <label className="flex min-w-0 flex-col text-xs font-semibold leading-5">Reminder<select value={minutes} onChange={e => setMinutes(Number(e.target.value))} className={field}>{[0, 5, 15, 30, 60, 1440].map(value => <option key={value} value={value}>{value === 0 ? "At scheduled time" : `${value} minutes before`}</option>)}</select></label>
          <label className="flex min-w-0 flex-col text-xs font-semibold leading-5">Notes<textarea rows={3} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} className={field} /></label>
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button><button disabled={saving} type="submit" className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Follow-up"}</button></div>
        </form>}
    </Modal>
  </>;
}
