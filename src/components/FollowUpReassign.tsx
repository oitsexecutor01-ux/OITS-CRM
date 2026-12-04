"use client";
import { useState } from "react";
import { Modal } from "@/components/Modal";
import { WORKFLOW_CHANGED } from "@/lib/workflow-calendar";

type Item = { id: string; title: string; status: string; updatedAt: string; canManage?: boolean; assignedTo: { id: string; name: string }; reassignMembers?: { id: string; name: string }[] };
export function FollowUpReassign({ item, onUpdated }: { item: Item; onUpdated: () => void }) {
  const [open, setOpen] = useState(false);
  const [assignee, setAssignee] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!item.canManage || !item.reassignMembers?.length || item.status === "COMPLETED") return null;
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/workflow/work/followUp/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "REASSIGN", version: item.updatedAt, assignedToId: assignee }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to reassign.");
      setOpen(false); window.dispatchEvent(new Event(WORKFLOW_CHANGED)); onUpdated();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to reassign."); }
    finally { setSaving(false); }
  }
  return <>
    <button type="button" onClick={() => { setOpen(true); setAssignee(""); setError(""); }} className="rounded-xl border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-600">Reassign</button>
    <Modal open={open} onClose={() => { if (!saving) setOpen(false); }} title="Reassign Follow-up" subtitle={item.title} maxWidth="md">
      <form onSubmit={save} className="space-y-4"><p className="text-sm">Currently assigned to {item.assignedTo.name}</p>
        <label className="block text-xs font-semibold">Assign to<select required disabled={saving} value={assignee} onChange={e => setAssignee(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 p-2"><option value="">Select team member</option>{item.reassignMembers?.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <button type="submit" disabled={!assignee || saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Reassignment"}</button>
      </form>
    </Modal>
  </>;
}
