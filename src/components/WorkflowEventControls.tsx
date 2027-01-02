"use client";
import { useState } from "react";
import type { CalendarEvent } from "@/lib/dashboard-calendar";
import { toIstDateTimeInput } from "@/lib/timezone";
import { celebrate } from "@/lib/celebrate";
import { WORKFLOW_CHANGED } from "@/lib/workflow-calendar";

export function WorkflowEventControls({ event, onUpdated }: { event: CalendarEvent; onUpdated: () => void }) {
  const [assignee, setAssignee] = useState("");
  const [startsAt, setStartsAt] = useState(event.startsAt ? toIstDateTimeInput(event.startsAt) : "");
  const [endsAt, setEndsAt] = useState(event.endsAt ? toIstDateTimeInput(event.endsAt) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!event.canManage || !event.version || !["PENDING", "SNOOZED", "SCHEDULED"].includes(event.status) || event.kind === "task") return null;
  async function update(action: string) {
    if (saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/workflow/work/${event.kind}/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, version: event.version, assignedToId: assignee || undefined, startsAt, endsAt: endsAt || undefined }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update work.");
      if (action === "COMPLETE" && event.kind === "followUp") celebrate("follow-up");
      window.dispatchEvent(new Event(WORKFLOW_CHANGED)); onUpdated();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update work."); }
    finally { setSaving(false); }
  }
  const field = "min-w-0 rounded-lg border border-slate-200 bg-white p-2 text-sm";
  return <div className="space-y-4 border-t border-slate-100 pt-4">
    {!!event.reassignMembers?.length && <div className="flex flex-wrap gap-2">
      <select aria-label="Reassign to team member" value={assignee} onChange={e => setAssignee(e.target.value)} disabled={saving} className={`${field} flex-1`}>
        <option value="">Select team member</option>{event.reassignMembers.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select>
      <button disabled={saving || !assignee} onClick={() => { void update("REASSIGN"); }} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Reassign</button>
    </div>}
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">{event.kind === "followUp" ? "Due time (IST)" : "Start (IST)"}<input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} disabled={saving} className={field} /></label>
      {event.kind === "followUp" && !!event.endsAt && <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">End (IST)<input type="datetime-local" value={endsAt} onChange={e => setEndsAt(e.target.value)} disabled={saving} className={field} /></label>}
      <button disabled={saving || !startsAt} onClick={() => { void update("RESCHEDULE"); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-50">Reschedule</button>
    </div>
    <div className="flex gap-2">
      <button disabled={saving} onClick={() => { void update("COMPLETE"); }} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Complete</button>
      {event.kind === "followUp" && <button disabled={saving} onClick={() => { void update("CANCEL"); }} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 disabled:opacity-50">Cancel follow-up</button>}
    </div>
    {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
  </div>;
}
