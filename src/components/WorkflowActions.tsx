"use client";
import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { hasPermission } from "@/lib/rbac";
import { toIstDateTimeInput } from "@/lib/timezone";
import { WORKFLOW_CHANGED, WORKFLOW_LABELS, type WorkflowStep } from "@/lib/workflow-calendar";

type Context = { name: string; ownerId: string; canManage: boolean; contactId: string | null; contacts: { id: string; name: string; jobTitle: string | null }[]; assignees: { id: string; name: string }[] };
export function WorkflowActions({ step, recordId }: { step: WorkflowStep; recordId: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<Context | null>(null);
  const [kind, setKind] = useState<"followUp" | "appointment">("followUp");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [location, setLocation] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [type, setType] = useState("MEETING");
  const [contactId, setContactId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [minutes, setMinutes] = useState(5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canFollowUp = !!user && hasPermission(user.role, "followups:write");
  const canAppointment = !!user && hasPermission(user.role, "appointments:write");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/workflow/context?${new URLSearchParams({ step, id: recordId })}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to load record."); return data as Context; })
      .then(data => { if (!controller.signal.aborted) { setContext(data); setAssignedToId(data.ownerId); setContactId(data.contactId || data.contacts[0]?.id || ""); } })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [open, step, recordId]);
  if (!canFollowUp && !canAppointment) return null;
  function show() {
    setContext(null); setError(""); setTitle(""); setNotes(""); setLocation(""); setMinutes(5); setType("MEETING");
    const start = new Date(Date.now() + 3600000);
    setStartsAt(toIstDateTimeInput(start)); setEndsAt(toIstDateTimeInput(new Date(+start + 1800000)));
    setKind(canFollowUp ? "followUp" : "appointment"); setOpen(true);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/workflow/work", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, recordId, kind, title, notes, location, startsAt, endsAt, type, contactId: contactId || null, assignedToId, reminderMinutesBefore: minutes }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to save.");
      setOpen(false); window.dispatchEvent(new Event(WORKFLOW_CHANGED));
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save."); }
    finally { setSaving(false); }
  }
  const field = "mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
  return <>
    <button type="button" aria-label={`Schedule follow-up or appointment for ${WORKFLOW_LABELS[step]} record`} title="Follow-up / Appointment" onClick={show}
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-indigo-50"><CalendarPlus className="h-3.5 w-3.5" /> Schedule</button>
    <Modal open={open} onClose={() => { if (!saving) setOpen(false); }} title={`${WORKFLOW_LABELS[step]} · Follow-up / Appointment`} subtitle={context?.name}>
      {!context ? <p className="text-sm text-slate-500">{error || "Loading record…"}</p> : !context.canManage ? <p className="text-sm text-slate-500">Only the record owner and their reporting superiors can schedule work.</p> :
        <form onSubmit={submit} className="space-y-4">
          <div className="flex gap-2">{canFollowUp && <button type="button" onClick={() => setKind("followUp")} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${kind === "followUp" ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200"}`}>Follow-up</button>}{canAppointment && <button type="button" onClick={() => setKind("appointment")} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${kind === "appointment" ? "border-green-300 bg-green-50 text-green-700" : "border-slate-200"}`}>Appointment</button>}</div>
          <label className="block text-xs font-semibold">Title<input required minLength={2} maxLength={180} value={title} onChange={e => setTitle(e.target.value)} className={field} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold">Contact<select value={contactId} onChange={e => setContactId(e.target.value)} className={field}><option value="">Company-level</option>{context.contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}{contact.jobTitle ? ` · ${contact.jobTitle}` : ""}</option>)}</select></label>
            <label className="block text-xs font-semibold">Assigned member<select required value={assignedToId} onChange={e => setAssignedToId(e.target.value)} className={field}><option value="">Select member</option>{context.assignees.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
            <label className="block text-xs font-semibold">{kind === "followUp" ? "Due time (IST)" : "Start (IST)"}<input type="datetime-local" required value={startsAt} onChange={e => setStartsAt(e.target.value)} className={field} /></label>
            {kind === "appointment" && <label className="block text-xs font-semibold">End (IST)<input type="datetime-local" required value={endsAt} onChange={e => setEndsAt(e.target.value)} className={field} /></label>}
          </div>
          {kind === "appointment" && <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold">Type<select value={type} onChange={e => setType(e.target.value)} className={field}><option value="MEETING">Meeting</option><option value="CALL">Call</option></select></label><label className="block text-xs font-semibold">Meeting location<input maxLength={300} value={location} onChange={e => setLocation(e.target.value)} className={field} /></label></div>}
          <label className="block text-xs font-semibold">Reminder<select value={minutes} onChange={e => setMinutes(Number(e.target.value))} className={field}>{[0, 5, 15, 30, 60, 1440].map(value => <option key={value} value={value}>{value === 0 ? "At scheduled time" : `${value} minutes before`}</option>)}</select></label>
          <label className="block text-xs font-semibold">Notes<textarea rows={3} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} className={field} /></label>
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button><button disabled={saving} type="submit" className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : kind === "followUp" ? "Save Follow-up" : "Schedule Appointment"}</button></div>
        </form>}
    </Modal>
  </>;
}
