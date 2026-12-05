"use client";
import { FOLLOW_UP_TYPES, FOLLOW_UP_PURPOSES } from "@/lib/follow-up-details";
import { toIstDateTimeInput } from "@/lib/timezone";

export type FollowUpDetailsDraft = { type: string; purpose: string; purposeOther: string; location: string; endsAt: string };
export function followUpDetailsDraft(value: { type?: string; purpose?: string; purposeOther?: string | null; location?: string | null; endsAt?: string | null } = {}): FollowUpDetailsDraft {
  return { type: value.type || "CASUAL", purpose: value.purpose || "FOLLOW_UP", purposeOther: value.purposeOther || "", location: value.location || "", endsAt: value.endsAt ? toIstDateTimeInput(value.endsAt) : "" };
}
export function FollowUpDetailsFields({ value, onChange }: { value: FollowUpDetailsDraft; onChange: (value: FollowUpDetailsDraft) => void }) {
  const field = "mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-xs font-semibold text-slate-700">Type *<select aria-label="Follow-up type" value={value.type} onChange={event => onChange({ ...value, type: event.target.value })} className={field}>{FOLLOW_UP_TYPES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="block text-xs font-semibold text-slate-700">Purpose *<select aria-label="Follow-up purpose" value={value.purpose} onChange={event => onChange({ ...value, purpose: event.target.value })} className={field}>{FOLLOW_UP_PURPOSES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    </div>
    {value.purpose === "OTHER" && <label className="block text-xs font-semibold text-slate-700">Enter purpose *<input aria-label="Other follow-up purpose" value={value.purposeOther} onChange={event => onChange({ ...value, purposeOther: event.target.value })} required maxLength={300} className={field} /></label>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-xs font-semibold text-slate-700">Location / meeting link<input value={value.location} onChange={event => onChange({ ...value, location: event.target.value })} maxLength={300} className={field} /></label>
      <label className="block text-xs font-semibold text-slate-700">End time (IST, optional)<input type="datetime-local" value={value.endsAt} onChange={event => onChange({ ...value, endsAt: event.target.value })} className={field} /></label>
    </div>
  </div>;
}
