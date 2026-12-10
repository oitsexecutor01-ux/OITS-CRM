"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { monthDays, shiftMonth, type WorkCalendarCounts, type WorkCalendarStatus } from "@/lib/dashboard-calendar";
import { attendanceDate } from "@/lib/attendance";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import type { RealtimeTopic } from "@/lib/realtime/topics";

const topics: Record<string, RealtimeTopic[]> = {
  "daily-logs": ["daily-logs", "team"],
  tasks: ["tasks", "team"],
  reminders: ["reminders", "follow-ups", "team"],
};
const statusStyles: { key: WorkCalendarStatus; label: string; dot: string; badge: string }[] = [
  { key: "completed", label: "Completed", dot: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  { key: "progress", label: "In progress", dot: "bg-blue-500", badge: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200" },
  { key: "next", label: "Next / Pending", dot: "bg-amber-500", badge: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  { key: "blocked", label: "Blocked / Changes requested", dot: "bg-rose-500", badge: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200" },
];
const button = "inline-flex h-9 items-center justify-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40";

export function WorkDateCalendar({ resource, label, date, onChange, filters = "" }: {
  resource: "daily-logs" | "tasks" | "reminders";
  label: string; date: string; onChange: (date: string) => void; filters?: string;
}) {
  const month = date.slice(0, 7);
  const monthId = useId();
  const [result, setResult] = useState<{ query: string; counts: Record<string, number>; statusCounts?: WorkCalendarCounts } | null>(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const params = new URLSearchParams(filters);
  params.delete("date"); params.delete("page");
  params.set("calendar", "true"); params.set("month", month);
  const query = `/api/${resource}?${params}`;
  const load = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++sequence.current;
    try {
      const response = await fetch(query, { cache: "no-store", signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load calendar.");
      if (!signal?.aborted && requestId === sequence.current) { setResult({ query, counts: data.counts, statusCounts: data.statusCounts }); setError(""); }
    } catch (err) {
      if (!signal?.aborted && requestId === sequence.current) setError(err instanceof Error ? err.message : "Unable to load calendar.");
    }
  }, [query, setResult, setError]);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return load(controller.signal); });
    return () => controller.abort();
  }, [load]);
  useLiveRefresh(topics[resource], signal => load(signal));
  const counts = result?.query === query ? result.counts : {};
  const statusCounts = result?.query === query ? result.statusCounts ?? {} : {};
  const colored = resource !== "reminders";
  const today = attendanceDate();
  const changeMonth = (value: string) => onChange(value === today.slice(0, 7) ? today : `${value}-01`);
  return <section aria-label={`${label} calendar`} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
      <div><h2 className="flex items-center gap-2 font-semibold text-foreground"><CalendarDays className="h-5 w-5 text-primary" />{label} Calendar</h2><p className="mt-1 text-xs text-muted-foreground">Counts on each date · Select a day to view {label.toLowerCase()} · IST</p></div>
      <div className="flex max-w-full items-center gap-1.5">
        <button type="button" className={button} onClick={() => onChange(today)}>Today</button>
        <button type="button" className={`${button} px-2`} aria-label="Previous month" disabled={month === "2000-01"} onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronLeft className="h-4 w-4" /></button>
        <label className="sr-only" htmlFor={monthId}>Calendar month</label>
        <input id={monthId} type="month" min="2000-01" max="2099-12" value={month} onChange={event => { if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(event.target.value)) changeMonth(event.target.value); }} className={`${button} min-w-0 w-36 px-1.5`} />
        <button type="button" className={`${button} px-2`} aria-label="Next month" disabled={month === "2099-12"} onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
    {colored && <div className="flex flex-wrap gap-x-4 gap-y-2 px-4 pt-3 text-[11px] text-muted-foreground" aria-label="Calendar status colors">{statusStyles.map(status => <span key={status.key} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${status.dot}`} aria-hidden="true" />{status.label}</span>)}</div>}
    {error && <p role="alert" className="px-4 pt-3 text-sm text-destructive">{error}<button type="button" className="ml-2 underline" onClick={() => void load()}>Retry</button></p>}
    <div className="p-2 sm:p-4">
      <div className="grid grid-cols-7 gap-1">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => <div key={day} className="py-2 text-center text-xs font-semibold text-muted-foreground">{day}</div>)}</div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">{monthDays(month).map((day, index) => day ? <button
        key={day} type="button" onClick={() => onChange(day)} aria-pressed={date === day} aria-current={day === today ? "date" : undefined}
        aria-label={`${day}, ${counts[day] ?? 0} ${label.toLowerCase()}${colored ? statusStyles.filter(status => statusCounts[day]?.[status.key]).map(status => `, ${statusCounts[day][status.key]} ${status.label}`).join("") : ""}`}
        className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-20 ${date === day ? "border-primary bg-accent text-accent-foreground ring-1 ring-primary" : day === today ? "border-primary bg-accent text-accent-foreground" : "border-border bg-background text-foreground hover:bg-muted"}`}
      ><span className="font-semibold">{Number(day.slice(-2))}</span>{colored ? <span className="flex flex-wrap justify-center gap-0.5 sm:gap-1">{statusStyles.map(status => statusCounts[day]?.[status.key] ? <span key={status.key} title={`${status.label}: ${statusCounts[day][status.key]}`} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${status.badge}`}><span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`} />{statusCounts[day][status.key]}</span> : null)}</span> : !!counts[day] && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-foreground">{counts[day]}<span className="hidden sm:inline"> {label.toLowerCase()}</span></span>}</button> : <div key={`blank-${index}`} />)}</div>
    </div>
    <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground" role="status">{new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", weekday: "long" }).format(new Date(`${date}T00:00:00Z`))}{result?.query === query ? ` · ${counts[date] ?? 0} ${label.toLowerCase()}` : " · Loading counts…"}</p>
  </section>;
}
