"use client";

import { useState, type FormEvent } from "react";
import { Modal } from "./Modal";

export function CalendarEntryForm({ date, onClose, onSaved }: {
  date: string; onClose: () => void; onSaved: (date: string, id: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const input = Object.fromEntries(new FormData(event.currentTarget));
    if (!String(input.title).trim()) return setError("Enter an event title.");
    if (input.end <= input.start) return setError("End time must be after start time.");
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/dashboard/calendar/entries", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Unable to save event.");
      onSaved(String(input.date), (await response.json()).id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save event.");
      setSaving(false);
    }
  }
  const field = "mt-1 block w-full min-w-0 rounded-lg border border-slate-200 bg-white p-2 text-base";
  return <Modal open title="Add event" onClose={() => { if (!saving) onClose(); }}>
    <form onSubmit={save} className="space-y-4 text-sm">
      <p className="text-slate-500">Your reporting managers and company leadership can see this event and its notes. All times are in IST.</p>
      <label className="block">Title<input className={field} name="title" required maxLength={200} /></label>
      <label className="block">Date<input className={field} type="date" name="date" required defaultValue={date} min="2000-01-01" max="2099-12-31" /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0">Start time<input className={field} type="time" name="start" required /></label>
        <label className="min-w-0">End time<input className={field} type="time" name="end" required /></label>
      </div>
      <label className="block">Notes (optional)<textarea className={field} name="description" maxLength={2000} /></label>
      {error && <p role="alert" className="text-rose-600">{error}</p>}
      <button disabled={saving} className="w-full rounded-xl bg-primary p-3 font-semibold text-primary-foreground">{saving ? "Saving…" : "Save event"}</button>
    </form>
  </Modal>;
}
