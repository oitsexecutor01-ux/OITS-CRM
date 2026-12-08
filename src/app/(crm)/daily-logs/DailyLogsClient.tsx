"use client";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Plus, Pencil, Search } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { attendanceDate } from "@/lib/attendance";
import { DAILY_LOG_STATUSES } from "@/lib/daily-logs";
import { ROLE_LABELS } from "@/lib/rbac";
import { ORG_LABELS } from "@/lib/organization";
import type { OrgRole, UserRole } from "@prisma/client";

type Status = keyof typeof DAILY_LOG_STATUSES;
interface FormData {
  workDate: string; title: string; project: string; details: string; status: Status;
  minutes: number; pendingWork: string; blockers: string; nextPlan: string;
}
interface DailyLog extends FormData {
  id: string; authorId: string; version: number; createdAt: string; updatedAt: string;
  author: { id: string; name: string; role: UserRole; orgRole: OrgRole | null }; updatedBy: { id: string; name: string };
}
interface Results {
  logs: DailyLog[]; total: number; page: number; pageSize: number;
  members: { id: string; name: string; isActive: boolean }[];
}
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none";
const buttonClass = "rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const blankForm = (): FormData => ({ workDate: attendanceDate(), title: "", project: "", details: "", status: "IN_PROGRESS", minutes: 0, pendingWork: "", blockers: "", nextPlan: "" });
function stamp(value: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
const statusStyles: Record<Status, string> = { COMPLETED: "bg-emerald-50 text-emerald-700", IN_PROGRESS: "bg-indigo-50 text-indigo-700", BLOCKED: "bg-amber-50 text-amber-800" };

export default function DailyLogsPage() {
  const { user } = useAuth();
  const [month, setMonth] = useState(() => attendanceDate().slice(0, 7));
  const [date, setDate] = useState("");
  const [member, setMember] = useState("");
  const [status, setStatus] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DailyLog | null>(null);
  const [form, setForm] = useState<FormData>(blankForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const sequence = useRef(0);
  const submitting = useRef(false);

  const load = useCallback(async () => {
    const requestId = ++sequence.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ month, page: String(page) });
      if (date) params.set("date", date);
      if (member) params.set("userId", member);
      if (status) params.set("status", status);
      if (search) params.set("search", search);
      const res = await fetch(`/api/daily-logs?${params}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load daily logs.");
      if (requestId === sequence.current) { setResults(json); setError(""); }
    } catch (err) {
      if (requestId === sequence.current) { setResults(null); setError(err instanceof Error ? err.message : "Unable to load daily logs."); }
    } finally { if (requestId === sequence.current) setLoading(false); }
  }, [month, date, member, status, search, page]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active && user) return load(); });
    return () => { active = false; };
  }, [user, load]);

  const start = (log?: DailyLog) => {
    setEditing(log ?? null);
    setForm(log ? { workDate: log.workDate, title: log.title, project: log.project, details: log.details, status: log.status, minutes: log.minutes, pendingWork: log.pendingWork, blockers: log.blockers, nextPlan: log.nextPlan } : blankForm());
    setFormError(""); setOpen(true);
  };
  const close = () => { if (!submitting.current) setOpen(false); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true; setSaving(true); setFormError("");
    try {
      const res = await fetch(editing ? `/api/daily-logs/${editing.id}` : "/api/daily-logs", {
        method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { ...form, version: editing.version } : form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to save daily log.");
      setOpen(false); setNotice(editing ? "Daily log updated." : "Daily log saved.");
      // Show the saved record regardless of the previously selected filters.
      const filtersChanged = month !== form.workDate.slice(0, 7) || date !== form.workDate || member || status || search || page !== 1;
      setMonth(form.workDate.slice(0, 7)); setDate(form.workDate); setMember(""); setStatus(""); setSearch(""); setSearchInput(""); setPage(1);
      if (!filtersChanged) await load();
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to save daily log. Refresh the list before retrying."); }
    finally { submitting.current = false; setSaving(false); }
  };
  const field = (key: keyof FormData, value: string | number) => setForm((previous) => ({ ...previous, [key]: value }));

  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><BookOpen className="h-6 w-6 text-indigo-600" />Daily Logs<PageHelp page="daily-logs" /></h1><p className="mt-1 text-sm text-slate-500">View your own entries and the team logs available to your role.</p></div>
      <button type="button" onClick={() => start()} disabled={!user} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"><Plus className="h-4 w-4" />Add Daily Log</button>
    </div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Month<input type="month" value={month} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setDate(""); setPage(1); } }} className={inputClass} /></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Specific day (optional)<input type="date" min={`${month}-01`} max={`${month}-${new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()}`} value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} className={inputClass} /></label>
        {(results?.members.length ?? 0) > 1 && <label className="grid gap-1 text-xs font-semibold text-slate-600">Member<select value={member} onChange={(e) => { setMember(e.target.value); setPage(1); }} className={inputClass}><option value="">All visible members</option>{results?.members.map((person) => <option value={person.id} key={person.id}>{person.name}{person.isActive ? "" : " (inactive)"}</option>)}</select></label>}
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Status<select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={inputClass}><option value="">All statuses</option>{Object.entries(DAILY_LOG_STATUSES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); setSearch(searchInput.trim()); setPage(1); }} className="mt-3 flex flex-wrap gap-2">
        <input type="search" aria-label="Search daily logs" placeholder="Search work details, project, pending work…" maxLength={200} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); if (!e.target.value) { setSearch(""); setPage(1); } }} className={`${inputClass} min-w-48 flex-1`} />
        <button type="submit" className={`${buttonClass} inline-flex items-center gap-2`}><Search className="h-4 w-4" />Search</button>
        <button type="button" onClick={() => void load()} disabled={loading} className={buttonClass}>Refresh</button>
      </form>
    </section>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}<button type="button" onClick={() => void load()} className="ml-3 underline">Retry</button></div>}
    {loading ? <div className="py-12 text-center text-sm text-slate-400">Loading daily logs…</div> : results?.logs.length ? <div className="space-y-4">{results.logs.map((log) => <article key={log.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-slate-500">{log.workDate}</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[log.status]}`}>{DAILY_LOG_STATUSES[log.status]}</span><span className="text-xs text-slate-500">{Math.floor(log.minutes / 60)}h {log.minutes % 60}m</span></div><h2 className="mt-2 break-words text-lg font-semibold text-slate-900">{log.title}</h2><p className="mt-1 text-sm text-slate-600">{log.author.name} · {log.author.orgRole ? ORG_LABELS[log.author.orgRole] : ROLE_LABELS[log.author.role]}</p></div>
        {user?.id === log.authorId && <button type="button" onClick={() => start(log)} className={`${buttonClass} inline-flex items-center gap-1.5`}><Pencil className="h-3.5 w-3.5" />Edit</button>}
      </div>
      {log.project && <p className="mt-3 whitespace-pre-wrap break-words text-sm font-medium text-indigo-700">Client / Project: {log.project}</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{[["Work details", log.details], ["Pending work", log.pendingWork], ["Blockers / Help needed", log.blockers], ["Next plan", log.nextPlan]].map(([label, value]) => <div key={label}><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{value || "—"}</p></div>)}</div>
      <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400">Added {stamp(log.createdAt)} IST{log.version > 1 ? ` · Updated by ${log.updatedBy.name} at ${stamp(log.updatedAt)} IST` : ""}</p>
    </article>)}</div> : !error && <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center"><BookOpen className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-700">No daily logs found</p><p className="mt-1 text-sm text-slate-500">Add your work update or change the filters.</p></div>}
    {results && !loading && <div className="flex items-center justify-between gap-3 text-sm text-slate-500"><span>{results.total} logs · Page {page} of {Math.max(1, Math.ceil(results.total / results.pageSize))}</span><div className="flex gap-2"><button className={buttonClass} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><button className={buttonClass} disabled={page * results.pageSize >= results.total} onClick={() => setPage(page + 1)}>Next</button></div></div>}
    <Modal open={open} onClose={close} title={editing ? "Edit Daily Log" : "Add Daily Log"} subtitle="Visibility follows your role and reporting hierarchy." maxWidth="2xl">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Work date *<input type="date" value={form.workDate} min="2000-01-01" max={attendanceDate()} required onChange={(e) => field("workDate", e.target.value)} className={inputClass} /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Status<select value={form.status} onChange={(e) => field("status", e.target.value)} className={inputClass}>{Object.entries(DAILY_LOG_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Work title *<input value={form.title} onChange={(e) => field("title", e.target.value)} maxLength={200} required placeholder="e.g. Client follow-ups and website updates" className={inputClass} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Client / Project<input value={form.project} onChange={(e) => field("project", e.target.value)} maxLength={200} className={inputClass} /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Time spent (minutes)<input type="number" value={form.minutes} min={0} max={1440} step={1} required onChange={(e) => field("minutes", e.target.value === "" ? 0 : Number(e.target.value))} className={inputClass} /></label>
        </div>
        {([ ["details", "Work details *", 10000], ["pendingWork", "Pending work", 5000], ["blockers", "Blockers / Help needed", 5000], ["nextPlan", "Next plan", 5000] ] as const).map(([key, label, maxLength]) => <label key={key} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<textarea value={form[key]} onChange={(e) => field(key, e.target.value)} maxLength={maxLength} rows={key === "details" ? 4 : 2} required={key === "details"} className={inputClass} /></label>)}
        {formError && <p role="alert" className="text-sm text-rose-600">{formError}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={close} disabled={saving} className={buttonClass}>Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{saving ? "Saving…" : "Save Log"}</button></div>
      </form>
    </Modal>
  </div>;
}
