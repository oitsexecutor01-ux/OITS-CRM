"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";
import { RecordDataStatus } from "./RecordDataStatus";
import { followUpTypeLabel, followUpPurposeLabel } from "@/lib/follow-up-details";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { CALENDAR_TYPES, monthDays, shiftMonth, type CalendarEvent, type CalendarPerson } from "@/lib/dashboard-calendar";
import { formatIstTime, getIstDateKey } from "@/lib/timezone";
import { ORG_LABELS } from "@/lib/organization";
import { ROLE_LABELS } from "@/lib/rbac";
import { Modal } from "@/components/Modal";
import { WorkflowEventControls } from "@/components/WorkflowEventControls";
import { WORKFLOW_CHANGED, WORKFLOW_LABELS, FOLLOW_UP_SOURCE_LABELS, type WorkflowStep } from "@/lib/workflow-calendar";
import { StaffTaskDetail } from "@/components/StaffTaskDetail";

const control = "inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const dateLabel = (date: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", weekday: "short" }).format(new Date(`${date}T00:00:00Z`));
const personLabel = (person: CalendarPerson) => `${person.name} · ${person.orgRole ? ORG_LABELS[person.orgRole] : ROLE_LABELS[person.role]}`;
function timing(event: CalendarEvent) {
  return event.startsAt ? `${formatIstTime(event.startsAt)}${event.endsAt ? ` – ${formatIstTime(event.endsAt)}` : ""}` : event.hasDueDate ? "Due today" : "Assigned today · No due date";
}

export function DashboardCalendar({ step, campaignId }: { step?: WorkflowStep; campaignId?: string } = {}) {
  const scoped = !!step || !!campaignId;
  const calendarLabel = campaignId ? "Campaign" : step ? WORKFLOW_LABELS[step] : "Team";
  const today = getIstDateKey();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useLiveRefresh(["tasks", "follow-ups", "reminders", "team"], () => setRefresh(value => value + 1));
  const [filters, setFilters] = useState({ followUp: true, task: !scoped });
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetch(`/api/dashboard/calendar?${new URLSearchParams({ month, ...(campaignId ? { campaignId } : step ? { step } : {}) })}`, { cache: "no-store", signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to load calendar."); return data; })
      .then(data => { if (active) { setEvents(data.events); setError(""); } })
      .catch(err => { if (active) { setError(err.message || "Unable to load calendar."); setEvents([]); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [month, refresh, step, campaignId]);
  useEffect(() => {
    const changed = () => { setLoading(true); setSelected(null); setRefresh(value => value + 1); };
    window.addEventListener(WORKFLOW_CHANGED, changed);
    return () => window.removeEventListener(WORKFLOW_CHANGED, changed);
  }, []);
  function changeMonth(value: string) {
    if (value === month) { setDay(value === today.slice(0, 7) ? today : `${value}-01`); return; }
    setLoading(true); setEvents([]); setSelected(null); setMonth(value); setDay(value === today.slice(0, 7) ? today : `${value}-01`);
  }
  function reload() { setLoading(true); setSelected(null); setRefresh(value => value + 1); }
  const visible = events.filter(event => filters[event.kind] && (!scoped || event.kind !== "task"));
  const daily = visible.filter(event => event.date === day);
  const grouped = new Map<string, CalendarEvent[]>();
  for (const event of visible) grouped.set(event.date, [...(grouped.get(event.date) || []), event]);
  return <section aria-label={`${calendarLabel} calendar`} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
      <div><h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><CalendarDays size={19} className="text-indigo-600" />{calendarLabel} Calendar</h2><p className="mt-1 text-xs text-slate-500">{scoped ? "Follow-ups · IST" : "Follow-ups & assigned work · IST"}</p></div>
      <div className="grid w-full grid-cols-[auto_2rem_minmax(0,1fr)_2rem_2rem] items-center gap-1 sm:flex sm:w-auto sm:flex-wrap sm:gap-2 [&>button]:min-h-9 [&>button]:px-1.5 sm:[&>button]:px-3">
        <button type="button" className={control} onClick={() => changeMonth(today.slice(0, 7))}>Today</button>
        <button type="button" aria-label="Previous month" className={control} disabled={month === "2000-01"} onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></button>
        <label className="sr-only" htmlFor="dashboard-calendar-month">Calendar month</label><input id="dashboard-calendar-month" type="month" min="2000-01" max="2099-12" value={month} onChange={e => { if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(e.target.value)) changeMonth(e.target.value); }} className={`${control} min-h-9 min-w-0 w-full px-1.5 sm:max-w-40 sm:px-3`} />
        <button type="button" aria-label="Next month" className={control} disabled={month === "2099-12"} onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></button>
        <button type="button" aria-label="Refresh calendar" disabled={loading} className={control} onClick={reload}><RefreshCw size={15} /></button>
      </div>
    </div>
    <div className="flex flex-wrap gap-2 px-4 py-3 sm:px-5">{Object.entries(CALENDAR_TYPES).filter(([key]) => !scoped || key !== "task").map(([key, type]) => {
      const kind = key as CalendarEvent["kind"];
      return <button type="button" key={kind} aria-pressed={filters[kind]} onClick={() => setFilters(value => ({ ...value, [kind]: !value[kind] }))} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${filters[kind] ? type.style : "border-slate-200 bg-white text-slate-400"}`}><span className={`h-2 w-2 rounded-full ${type.dot}`} />{type.label}<span>{events.filter(event => event.kind === kind).length}</span></button>;
    })}</div>
    {error && <p role="alert" className="mx-4 mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" onClick={reload} className="font-semibold underline">Retry</button></p>}
    <div className="grid border-t border-slate-100 xl:grid-cols-[minmax(0,1fr)_320px]" aria-busy={loading}>
      <div className="min-w-0 p-3 sm:p-5">
        <div className="grid grid-cols-7 pb-2 text-center text-[11px] font-semibold uppercase text-slate-400">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(name => <div key={name}>{name}</div>)}</div>
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200">{monthDays(month).map((date, index) => {
          const items = date ? grouped.get(date) || [] : [];
          return date ? <div key={date} className={`min-h-16 min-w-0 p-1 sm:min-h-28 sm:p-2 ${day === date ? "bg-indigo-50 ring-2 ring-inset ring-indigo-400" : "bg-white"}`}>
            <button type="button" aria-label={`${dateLabel(date)}, ${items.length} events`} aria-pressed={day === date} onClick={() => setDay(date)} className="block w-full text-left"><span className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${date === today ? "bg-indigo-600 text-white" : "text-slate-700"}`}>{Number(date.slice(-2))}</span><span className="sr-only">Select day</span></button>
            <div className="mt-1 hidden space-y-1 sm:block">{items.slice(0, 2).map(event => <button type="button" key={`${event.kind}-${event.id}`} title={`${CALENDAR_TYPES[event.kind].singular}: ${event.title}`} onClick={() => { setDay(date); setSelected(event); }} className={`block w-full truncate rounded border px-1.5 py-1 text-left text-[10px] font-medium ${CALENDAR_TYPES[event.kind].style}`}>{event.startsAt ? `${formatIstTime(event.startsAt)} · ` : ""}{event.title}</button>)}{items.length > 2 && <button type="button" onClick={() => setDay(date)} className="text-[10px] font-semibold text-indigo-700">+{items.length - 2} more</button>}</div>
            <div className="mt-1 flex flex-wrap gap-1 sm:hidden">{Object.entries(CALENDAR_TYPES).filter(([kind]) => items.some(event => event.kind === kind)).map(([kind, type]) => <span key={kind} className={`h-1.5 w-1.5 rounded-full ${type.dot}`} />)}{items.length > 0 && <span className="text-[9px] text-slate-500">{items.length}</span>}</div>
          </div> : <div key={`blank-${index}`} className="min-h-16 bg-slate-50 sm:min-h-28" />;
        })}</div>
        <p role="status" className="mt-3 text-xs text-slate-500">{loading ? "Loading calendar…" : `${visible.length} events this month. Select a date to view all events.`}</p>
      </div>
      <div className="max-h-[650px] overflow-y-auto border-t border-slate-100 bg-slate-50/60 p-4 xl:border-l xl:border-t-0 sm:p-5">
        <h3 className="text-sm font-bold text-slate-900">{dateLabel(day)}</h3><p className="mt-1 text-xs text-slate-500">{daily.length} events · India Standard Time</p>
        {loading ? <p className="mt-6 text-sm text-slate-400">Loading events…</p> : daily.length ? <div className="mt-4 space-y-3">{daily.map(event => <button type="button" key={`${event.kind}-${event.id}`} onClick={() => setSelected(event)} className={`block w-full rounded-xl border p-3 text-left ${CALENDAR_TYPES[event.kind].style}`}><p className="text-[10px] font-bold uppercase tracking-wide">{CALENDAR_TYPES[event.kind].singular} · {event.status.replaceAll("_", " ")}</p><h4 className="mt-1 break-words text-sm font-semibold">{event.title}</h4><RecordDataStatus step={event.workflowStep} recordId={event.workflowRecordId} /><p className="mt-2 text-xs">{timing(event)}</p><p className="mt-1 text-xs">To: {event.assignedTo.name}</p><p className="mt-1 text-xs">By: {personLabel(event.createdBy)}</p></button>)}</div> : <p className="mt-6 rounded-xl border border-dashed border-slate-200 p-5 text-sm text-slate-500">No events for this date.</p>}
      </div>
    </div>
    <Modal open={!!selected} onClose={() => setSelected(null)} title={selected ? CALENDAR_TYPES[selected.kind].singular : "Event details"} maxWidth="2xl">
      {selected?.kind === "task" ? <StaffTaskDetail key={selected.id} id={selected.id} onClose={() => setSelected(null)} onUpdated={reload} /> : selected && <div className="space-y-4 text-sm">
        <h3 className="text-lg font-semibold text-slate-900">{selected.title}</h3><RecordDataStatus step={selected.workflowStep} recordId={selected.workflowRecordId} /><p className={`inline-block rounded-lg border px-3 py-1 text-xs font-semibold ${CALENDAR_TYPES[selected.kind].style}`}>{selected.status.replaceAll("_", " ")}</p>
        {selected.kind === "followUp" && <p>Type: {followUpTypeLabel(selected.followUpType)} · Purpose: {followUpPurposeLabel(selected.purpose, selected.purposeOther)}</p>}
        <p>{dateLabel(selected.date)} · {timing(selected)} IST</p>
        {selected.context && <p className="font-medium text-indigo-700">{selected.context}</p>}
        {selected.expectedClosingDate && <p>Expected Closing Date: {dateLabel(selected.expectedClosingDate)}</p>}
        {selected.contactName && <p>Contact: {selected.contactName}</p>}
        {selected.workflowOriginStep && <p className="text-xs text-slate-500">Created in: {FOLLOW_UP_SOURCE_LABELS[selected.workflowOriginStep] || selected.workflowOriginStep}</p>}
        {selected.location && <p>Location: {selected.location}</p>}
        <p>Assigned to: {personLabel(selected.assignedTo)}</p><p>Assigned by: {personLabel(selected.createdBy)}</p>
        {selected.description && <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4">{selected.description}</p>}
        <WorkflowEventControls key={`${selected.kind}-${selected.id}-${selected.version}`} event={selected} onUpdated={reload} />
        <Link href={`/follow-ups?view=ALL${step ? `&step=${step}` : ""}`} className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white">Manage {CALENDAR_TYPES[selected.kind].label} →</Link>
      </div>}
    </Modal>
  </section>;
}
