"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";
import { RecordDataStatus } from "./RecordDataStatus";
import { followUpTypeLabel, followUpPurposeLabel } from "@/lib/follow-up-details";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { CALENDAR_TYPES, monthDays, shiftMonth, type CalendarEvent, type CalendarPerson } from "@/lib/dashboard-calendar";
import { formatIstTime, getIstDateKey } from "@/lib/timezone";
import { roleDisplayName } from "@/lib/organization";
import { CalendarEntryForm } from "./CalendarEntryForm";
import { Modal } from "@/components/Modal";
import { WorkflowEventControls } from "@/components/WorkflowEventControls";
import { WORKFLOW_CHANGED, WORKFLOW_LABELS, FOLLOW_UP_SOURCE_LABELS, type WorkflowStep } from "@/lib/workflow-calendar";
import { StaffTaskDetail } from "@/components/StaffTaskDetail";

const control = "inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const dateLabel = (date: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", weekday: "short" }).format(new Date(`${date}T00:00:00Z`));
const personLabel = (person: CalendarPerson) => `${person.name} · ${roleDisplayName(person)}`;
function timing(event: CalendarEvent) {
  if (event.kind === "log" && !event.startsAt) return "No time set";
  return event.startsAt ? `${formatIstTime(event.startsAt)}${event.endsAt ? ` – ${formatIstTime(event.endsAt)}` : ""}` : event.hasDueDate ? "Due on this date" : "Assigned · No due date";
}

export function DashboardCalendar({ step, campaignId, dayView: initialDayView = false, allowViewSwitch = false }: { dayView?: boolean; allowViewSwitch?: boolean; step?: WorkflowStep; campaignId?: string } = {}) {
  const scoped = !!step || !!campaignId;
  const calendarLabel = campaignId ? "Campaign" : step ? WORKFLOW_LABELS[step] : "Team";
  const today = getIstDateKey();
  const [viewMode, setViewMode] = useState<"daily" | "monthly">(initialDayView ? "daily" : "monthly");
  const dayView = allowViewSwitch ? viewMode === "daily" : initialDayView;
  const [chosenMonth, setMonth] = useState(today.slice(0, 7));
  const [agenda, setAgenda] = useState(true);
  const [picked, setPicked] = useState("");
  const date = picked || today;
  const [savedId, setSavedId] = useState("");
  const [adding, setAdding] = useState(false);
  const [personal, setPersonal] = useState<CalendarEvent[]>([]);
  const [entryError, setEntryError] = useState("");
  const [revision, setRevision] = useState(0);
  const month = dayView ? date.slice(0, 7) : chosenMonth;
  const [day, setDay] = useState(today);
  function switchView(next: "daily" | "monthly") {
    if (next === viewMode) return;
    setSelected(null);
    if (next === "monthly") {
      setMonth(date.slice(0, 7));
      setDay(date);
    } else {
      setPicked(day === today ? "" : day);
    }
    setLoading(true);
    setViewMode(next);
  }
  const viewSwitch = allowViewSwitch ? (
    <div role="group" aria-label="Calendar view" className="inline-flex rounded-xl bg-slate-100 p-1">
      {([
        ["daily", "Daily"],
        ["monthly", "Monthly"],
      ] as const).map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          aria-pressed={viewMode === mode}
          onClick={() => switchView(mode)}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${viewMode === mode ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
        >
          {label}
        </button>
      ))}
    </div>
  ) : null;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const logDay = dayView ? date : "";
  useLiveRefresh(["daily-logs", "tasks", "follow-ups", "reminders", "team"], () => setRefresh(value => value + 1));
  const [filters, setFilters] = useState({ followUp: true, task: !scoped, log: dayView, personal: dayView });
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  useEffect(() => {
    if (!dayView) return;
    const controller = new AbortController();
    fetch("/api/dashboard/calendar/entries?date=" + date, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(response.status === 503 ? data.error : "Could not load team events.");
        if (!controller.signal.aborted) { setPersonal(data.events); setEntryError(""); }
      })
      .catch(err => { if (!controller.signal.aborted) setEntryError(err instanceof Error && err.name === "Error" ? err.message : "Could not load team events."); });
    return () => controller.abort();
  }, [date, dayView, revision, refresh]);
  function chooseDate(value: string) {
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return;
    setSavedId("");
    setPicked(value === today ? "" : value);
    setSelected(null);
    setEntryError("");
  }
  useEffect(() => {
    if (!dayView || picked) return;
    const midnight = Date.parse(today + "T00:00:00+05:30") + 86400000;
    const timer = setTimeout(() => {
      setSelected(null);
      setRefresh(value => value + 1);
    }, Math.max(0, midnight - Date.now()));
    return () => clearTimeout(timer);
  }, [today, dayView, picked]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetch(`/api/dashboard/calendar?${new URLSearchParams({ month, ...(logDay ? { logDay } : {}), ...(campaignId ? { campaignId } : step ? { step } : {}) })}`, { cache: "no-store", signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to load calendar."); return data; })
      .then(data => { if (active) { setEvents(data.events); setError(""); } })
      .catch(err => { if (active) { setError(err.message || "Unable to load calendar."); setEvents([]); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [month, refresh, step, campaignId, logDay]);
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
  const period = dayView ? [...events, ...personal].filter(event => event.date === date)
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? "")) : events;
  const visible = period.filter(event => filters[event.kind] && (!scoped || event.kind !== "task"));
  const daily = visible.filter(event => event.date === day);
  const grouped = new Map<string, CalendarEvent[]>();
  for (const event of visible) grouped.set(event.date, [...(grouped.get(event.date) || []), event]);
  return <section aria-label={`${calendarLabel} calendar`} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
      {dayView ? <div className="w-full min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">{date === today ? "Today Calendar" : "Day Calendar"}</h1>
            <p className="mt-1 text-xs text-slate-500">{dateLabel(date)} · IST</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewSwitch}
            <button type="button" className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground" onClick={() => setAdding(true)}>+ Add event</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <input type="date" aria-label="Calendar date" value={date} min="2000-01-01" max="2099-12-31" onChange={e => chooseDate(e.target.value)} className={control} />
            <button type="button" className={control} onClick={() => chooseDate(today)}>Today</button>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {["Agenda", "Hourly"].map((label, i) => <button type="button" key={label} aria-pressed={agenda === (i === 0)} onClick={() => setAgenda(i === 0)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold ${agenda === (i === 0) ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{label}</button>)}
          </div>
        </div>
        <WeekStrip date={date} today={today} choose={chooseDate} />
      </div> : <>
      <div><h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><CalendarDays size={19} className="text-indigo-600" />{calendarLabel} Calendar</h2><p className="mt-1 text-xs text-slate-500">{scoped ? "Follow-ups · IST" : "Follow-ups & assigned work · IST"}</p></div>
      <div className="grid w-full grid-cols-[auto_2rem_minmax(0,1fr)_2rem_2rem] items-center gap-1 sm:flex sm:w-auto sm:flex-wrap sm:gap-2 [&>button]:min-h-9 [&>button]:px-1.5 sm:[&>button]:px-3">
        {viewSwitch && <div className="col-span-full mb-1 flex items-center justify-between gap-2 sm:col-span-1 sm:mb-0">{viewSwitch}<button type="button" className="rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground sm:hidden" onClick={() => { setPicked(day === today ? "" : day); setAdding(true); }}>+ Add event</button></div>}
        <button type="button" className={control} onClick={() => changeMonth(today.slice(0, 7))}>Today</button>
        <button type="button" aria-label="Previous month" className={control} disabled={month === "2000-01"} onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></button>
        <label className="sr-only" htmlFor="dashboard-calendar-month">Calendar month</label><input id="dashboard-calendar-month" type="month" min="2000-01" max="2099-12" value={month} onChange={e => { if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(e.target.value)) changeMonth(e.target.value); }} className={`${control} min-h-9 min-w-0 w-full px-1.5 sm:max-w-40 sm:px-3`} />
        <button type="button" aria-label="Next month" className={control} disabled={month === "2099-12"} onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></button>
        <button type="button" aria-label="Refresh calendar" disabled={loading} className={control} onClick={reload}><RefreshCw size={15} /></button>
        {allowViewSwitch && <button type="button" className="hidden rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground sm:inline-flex" onClick={() => { setPicked(day === today ? "" : day); setAdding(true); }}>+ Add event</button>}
      </div>
      </>}
    </div>
    <div className="flex flex-wrap gap-2 px-4 py-3 sm:px-5">{Object.entries(CALENDAR_TYPES).filter(([key]) => (key === "personal" || key === "log") ? dayView : !scoped || key !== "task").map(([key, type]) => {
      const kind = key as CalendarEvent["kind"];
      return <button type="button" key={kind} aria-pressed={filters[kind]} onClick={() => setFilters(value => ({ ...value, [kind]: !value[kind] }))} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${filters[kind] ? type.style : "border-slate-200 bg-white text-slate-400"}`}><span className={`h-2 w-2 rounded-full ${type.dot}`} />{type.label}<span>{period.filter(event => event.kind === kind).length}</span></button>;
    })}</div>
    {error && <p role="alert" className="mx-4 mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" onClick={reload} className="font-semibold underline">Retry</button></p>}
    {adding && <CalendarEntryForm date={dayView ? date : day} onClose={() => setAdding(false)} onSaved={(value, id) => {
      setAdding(false);
      chooseDate(value);
      setMonth(value.slice(0, 7));
      setDay(value);
      setSavedId(id);
      setFilters(old => ({ ...old, personal: true }));
      setRevision(old => old + 1);
    }} />}
    {entryError && <p role="alert" className="px-4 pb-3 text-sm text-rose-600">{entryError} <button className="underline" onClick={() => setRevision(old => old + 1)}>Retry</button></p>}
    {dayView ? (loading ? <p role="status" className="p-5 text-sm">Loading calendar…</p> :
      <DayTimeline agenda={agenda} key={date} date={date} savedId={savedId} events={visible} onSelect={setSelected} />) :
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
    </div>}
    <Modal open={!!selected} onClose={() => setSelected(null)} title={selected ? CALENDAR_TYPES[selected.kind].singular : "Event details"} maxWidth="2xl">
      {selected?.kind === "personal" || selected?.kind === "log" ? <div className="space-y-3 break-words text-sm">
        <h3 className="text-lg font-bold">{selected.title}</h3>
        <p>Created by {personLabel(selected.createdBy)}</p>
        {selected.kind === "log" && <p>{selected.status.replaceAll("_", " ")}{selected.context && " · " + selected.context}</p>}
        <p>{dateLabel(selected.date)} · {timing(selected)} IST</p>
        <p className="whitespace-pre-wrap">{selected.description}</p>
      </div> : selected?.kind === "task" ? <StaffTaskDetail key={selected.id} id={selected.id} onClose={() => setSelected(null)} onUpdated={reload} /> : selected && <div className="space-y-4 text-sm">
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

function DayTimeline({ agenda, date, savedId, events, onSelect }: {
  agenda: boolean;
  savedId: string;
  date: string;
  events: CalendarEvent[];
  onSelect: (event: CalendarEvent) => void;
}) {
  const start = Date.parse(date + "T00:00:00+05:30");
  const [now, setNow] = useState(() => Date.now());
  const viewport = useRef<HTMLDivElement>(null);
  const savedCard = useRef<HTMLButtonElement>(null);
  const hasSaved = events.some(item => item.kind === "personal" && item.id === savedId);
  const hour = Math.floor((now - start) / 3600000);
  useEffect(() => {
    const container = viewport.current;
    const row = container?.querySelector<HTMLElement>('[aria-current="time"]') ??
      container?.querySelector<HTMLElement>('[data-scheduled="true"]');
    if (container && row) container.scrollTop = row.offsetTop - 70;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [agenda]);
  useEffect(() => {
    if (hasSaved) savedCard.current?.scrollIntoView({ block: "nearest" });
  }, [hasSaved, savedId]);
  const hours = Array.from({ length: 24 }, (): CalendarEvent[] => []);
  const untimed: CalendarEvent[] = [];
  for (const event of events) {
    const index = event.startsAt ? Math.floor((Date.parse(event.startsAt) - start) / 3600000) : -1;
    (hours[index] ?? untimed).push(event);
  }
  function card(event: CalendarEvent) {
    const type = CALENDAR_TYPES[event.kind];
    const active = event.startsAt && event.endsAt && Date.parse(event.startsAt) <= now && Date.parse(event.endsAt) > now;
    return <button ref={event.kind === "personal" && event.id === savedId ? savedCard : undefined} key={event.kind + event.id} type="button" onClick={() => onSelect(event)}
      className={`flex w-full min-w-0 items-center gap-2 rounded-xl border px-3 py-3 text-left transition hover:shadow-md sm:px-4 ${type.style}`}>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span className={`h-2 w-2 rounded-full ${type.dot}`} />{type.singular}
          {active && <span className="rounded-full bg-white px-2 py-0.5">Now</span>}
          <span className="sm:ml-auto">{event.status.replaceAll("_", " ")}</span>
        </span>
        <span className="my-1 block break-words text-sm font-bold sm:text-base">{event.title}</span>
        <span className="block break-words text-xs">{(!agenda || !event.startsAt) && (event.startsAt || event.kind !== "log") && timing(event) + " · "}{event.assignedTo.name}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 opacity-60" />
    </button>;
  }
  const scheduled = events.filter(event => event.startsAt);
  if (!events.length && agenda) return <div className="border-t border-slate-100 px-4 py-14 text-center text-sm text-slate-500">
    <CalendarDays size={28} className="mx-auto mb-3 text-primary" />No events for this selection.
  </div>;
  return <>
    {!!untimed.length && <div className="border-t border-slate-100 px-4 py-4 sm:px-5">
      <h2 className="mb-3 text-xs font-semibold text-slate-500">No time set · {untimed.length}</h2>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{untimed.map(card)}</div>
    </div>}
    {agenda ? scheduled.length > 0 && <div className="border-t border-slate-100 p-4 sm:p-5">
      <h2 className="mb-4 text-xs font-semibold text-slate-500">Schedule · {scheduled.length}</h2>
      {scheduled.map(event => <div key={event.kind + event.id} className="grid grid-cols-[4.5rem_1fr] sm:grid-cols-[6rem_1fr]">
        <div className="pt-2 text-[11px] font-semibold tabular-nums text-slate-900 sm:text-sm">
          {formatIstTime(event.startsAt)}
          {event.endsAt && <span className="mt-1 block font-normal text-slate-500">{formatIstTime(event.endsAt)}</span>}
        </div>
        <div className="relative min-w-0 border-l border-slate-200 pb-4 pl-3 sm:pl-5">
          <span className={`absolute -left-1.5 top-3 h-3 w-3 rounded-full border-2 border-white ${CALENDAR_TYPES[event.kind].dot}`} />
          {card(event)}
        </div>
      </div>)}
    </div> :
    <div ref={viewport} role="region" aria-label="Hourly schedule in IST" tabIndex={0} className="relative max-h-[60dvh] overflow-y-auto">
      {hours.map((items, index) => <div key={index} data-scheduled={!!items.length} aria-current={index === hour ? "time" : undefined}
        className={`grid min-h-16 grid-cols-[4rem_minmax(0,1fr)] border-t border-slate-100 sm:grid-cols-[5rem_minmax(0,1fr)] ${index === hour ? "bg-indigo-50" : ""}`}>
        <div className="pt-3 text-center text-xs font-semibold text-slate-500">
          {index % 12 || 12} {index < 12 ? "AM" : "PM"}
          {index === hour && <span className="mt-1 block text-rose-600">Now</span>}
        </div>
        <div className="space-y-1.5 border-l border-slate-100 p-2">{items.map(card)}</div>
      </div>)}
    </div>}
  </>;
}

function WeekStrip({ date, today, choose }: { date: string; today: string; choose: (value: string) => void }) {
  const selected = new Date(date + "T00:00:00Z");
  const shift = (offset: number) => new Date(selected.getTime() + offset * 86400000).toISOString().slice(0, 10);
  const monday = (selected.getUTCDay() + 6) % 7;
  return <div className="flex items-center gap-1" aria-label="Week navigation">
    <button type="button" aria-label="Previous week" disabled={shift(-7) < "2000-01-01"} onClick={() => choose(shift(-7))} className="py-3 disabled:opacity-30"><ChevronLeft size={16} /></button>
    <div className="grid flex-1 grid-cols-7 gap-0.5 sm:gap-2">
      {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((label, index) => {
        const value = shift(index - monday);
        return <button key={value} type="button" aria-label={dateLabel(value)} aria-pressed={date === value}
          aria-current={value === today ? "date" : undefined} disabled={!value.startsWith("20")} onClick={() => choose(value)}
          className={`rounded-xl py-2 text-center text-[10px] font-medium transition disabled:opacity-30 sm:text-xs ${date === value ? "bg-primary text-primary-foreground" : value === today ? "text-primary ring-1 ring-inset ring-primary" : "text-slate-600 hover:bg-slate-100"}`}>
          {label}<span className="mt-1 block text-base font-bold">{Number(value.slice(-2))}</span>
        </button>;
      })}
    </div>
    <button type="button" aria-label="Next week" disabled={shift(7) > "2099-12-31"} onClick={() => choose(shift(7))} className="py-3 disabled:opacity-30"><ChevronRight size={16} /></button>
  </div>;
}
