"use client";

import { CollapsibleFilters } from "@/components/CollapsibleFilters";

import { WorkListSkeleton } from "@/components/WorkListSkeleton";

import { WorkDateCalendar } from "@/components/WorkDateCalendar";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, Plus, Pencil, Search } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { attendanceDate } from "@/lib/attendance";
import { celebrate, celebrateDailyLog } from "@/lib/celebrate";
import { DAILY_LOG_STATUSES } from "@/lib/daily-logs";
import { dailyLogTime, formatDailyLogTime } from "@/lib/daily-log-time";
import { roleDisplayName } from "@/lib/organization";
import type { OrgRole, UserRole } from "@prisma/client";

type Status = keyof typeof DAILY_LOG_STATUSES;
interface FormData {
  workDate: string; title: string; project: string; details: string; status: Status;
  minutes: number; pendingWork: string; blockers: string; nextPlan: string;
}
interface DailyLog extends FormData {
  id: string; authorId: string; version: number; createdAt: string; updatedAt: string;
  totalSpentSeconds?: number; completedAt?: string | null;
  canReview: boolean; reviewRemark: string; approvedAt: string | null; startedAt: string | null;
  history: { id: string; action: string; fromStatus: Status | null; toStatus: Status; remark: string; createdAt: string; actor: { id: string; name: string }; snapshot: Partial<FormData> }[];
  author: { id: string; name: string; role: UserRole; orgRole: OrgRole | null }; updatedBy: { id: string; name: string };
}
interface Results {
  logs: DailyLog[]; total: number; page: number; pageSize: number;
  members: { id: string; name: string; isActive: boolean }[];
}
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none";
const buttonClass = "rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const blankForm = (): FormData => ({ workDate: attendanceDate(), title: "", project: "", details: "", status: "PENDING_APPROVAL", minutes: 0, pendingWork: "", blockers: "", nextPlan: "" });
function stamp(value: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
const statusStyles: Record<Status, string> = { PENDING_APPROVAL: "bg-amber-50 text-amber-800", CHANGES_REQUESTED: "bg-rose-50 text-rose-700", APPROVED: "bg-emerald-50 text-emerald-700", COMPLETED: "bg-emerald-50 text-emerald-700", IN_PROGRESS: "bg-indigo-50 text-indigo-700", BLOCKED: "bg-amber-50 text-amber-800" };

export default function DailyLogsPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const [date, setDate] = useState(() => attendanceDate());
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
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
  const [reviewing, setReviewing] = useState<DailyLog | null>(null);
  const [remark, setRemark] = useState("");
  const [reviewError, setReviewError] = useState("");
  const beforeStart = !editing || ["PENDING_APPROVAL", "CHANGES_REQUESTED", "APPROVED"].includes(editing.status);
  const sequence = useRef(0);
  const submitting = useRef(false);

  const load = useCallback(async (background = false) => {
    const requestId = ++sequence.current;
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({ month: date.slice(0, 7), date, page: String(page) });
      if (member) params.set("userId", member);
      if (status) params.set("status", status);
      if (search) params.set("search", search);
      const res = await fetch(`/api/daily-logs?${params}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load daily logs.");
      if (requestId === sequence.current) { setResults(json); setError(""); }
    } catch (err) {
      if (requestId === sequence.current) { if (!background) setResults(null); setError(err instanceof Error ? err.message : "Unable to load daily logs."); }
    } finally { if (requestId === sequence.current) setLoading(false); }
  }, [date, member, status, search, page]);
  useLiveRefresh(["daily-logs", "team"], () => load(true));


  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active && userId) return load(); });
    return () => { active = false; };
  }, [userId, load]);

  const start = (log?: DailyLog) => {
    setEditing(log ?? null);
    setForm(log ? { workDate: log.workDate, title: log.title, project: log.project, details: log.details, status: ["PENDING_APPROVAL", "CHANGES_REQUESTED", "APPROVED"].includes(log.status) ? "PENDING_APPROVAL" : log.status, minutes: log.minutes, pendingWork: log.pendingWork, blockers: log.blockers, nextPlan: log.nextPlan } : blankForm());
    setFormError(""); setOpen(true);
  };
  const close = () => { if (!submitting.current) setOpen(false); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true; setSaving(true); setFormError("");
    try {
      const { status: _initialStatus, ...submission } = form;
      void _initialStatus;
      const res = await fetch(editing ? `/api/daily-logs/${editing.id}` : "/api/daily-logs", {
        method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { ...form, version: editing.version } : submission),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save daily log.");
      if (!editing) void celebrateDailyLog(userId, form.workDate);
      else if (form.status === "COMPLETED" && editing.status !== "COMPLETED") celebrate("daily-log");
      setOpen(false); setNotice(beforeStart ? "Submitted for approval. Work can start once approved." : "Daily log updated.");
      // Show the saved record regardless of the previously selected filters.
      const filtersChanged = date !== form.workDate || member || status || search || page !== 1;
      setDate(form.workDate); setMember(""); setStatus(""); setSearch(""); setSearchInput(""); setPage(1);
      if (!filtersChanged) await load();
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to save daily log. Refresh the list before retrying."); }
    finally { submitting.current = false; setSaving(false); }
  };
  const act = async (log: DailyLog, action: "APPROVE" | "RETURN" | "START") => {
    if (submitting.current) return;
    submitting.current = true; setSaving(true); setReviewError(""); setError("");
    try {
      const res = await fetch(`/api/daily-logs/${log.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, version: log.version, remark: action === "START" ? "" : remark }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update daily log.");
      setReviewing(null);
      setNotice(action === "APPROVE" ? "Work approved. The staff member can now start." : action === "RETURN" ? "Returned to the staff member with your remark." : "Work started.");
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to update daily log.";
      if (action === "START") setError(message); else setReviewError(message);
    } finally { submitting.current = false; setSaving(false); }
  };
  const field = (key: keyof FormData, value: string | number) => setForm((previous) => ({ ...previous, [key]: value }));

  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><BookOpen className="h-6 w-6 text-indigo-600" />Daily Logs<PageHelp page="daily-logs" /></h1><p className="mt-1 text-sm text-slate-500">Submit daily work for approval, review corrections and start after approval.</p></div>
      <button type="button" onClick={() => start()} disabled={!user} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"><Plus className="h-4 w-4" />Add Daily Log</button>
    </div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    <CollapsibleFilters date={date} activeCount={[member, status, search].filter(Boolean).length}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-end gap-2"><label className="grid flex-1 gap-1 text-xs font-semibold text-slate-600">Work date<input type="date" required value={date} onChange={(e) => { if (e.target.value) { setDate(e.target.value); setPage(1); } }} className={inputClass} /></label><button type="button" onClick={() => { setDate(attendanceDate()); setPage(1); }} className={buttonClass}>Today</button></div>
        {(results?.members.length ?? 0) > 1 && <label className="grid gap-1 text-xs font-semibold text-slate-600">Member<select value={member} onChange={(e) => { setMember(e.target.value); setPage(1); }} className={inputClass}><option value="">All visible members</option>{results?.members.map((person) => <option value={person.id} key={person.id}>{person.name}{person.isActive ? "" : " (inactive)"}</option>)}</select></label>}
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Status<select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={inputClass}><option value="">All statuses</option>{Object.entries(DAILY_LOG_STATUSES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); setSearch(searchInput.trim()); setPage(1); }} className="mt-3 flex flex-wrap gap-2">
        <input type="search" aria-label="Search daily logs" placeholder="Search work details, project, pending work…" maxLength={200} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); if (!e.target.value) { setSearch(""); setPage(1); } }} className={`${inputClass} min-w-48 flex-1`} />
        <button type="submit" className={`${buttonClass} inline-flex items-center gap-2`}><Search className="h-4 w-4" />Search</button>
        <button type="button" onClick={() => void load()} disabled={loading} className={buttonClass}>Refresh</button>
      </form>
    </CollapsibleFilters>
    <WorkDateCalendar resource="daily-logs" label="Logs" date={date} onChange={value => { setDate(value); setPage(1); }} filters={new URLSearchParams({ ...(member ? { userId: member } : {}), ...(status ? { status } : {}), ...(search ? { search } : {}) }).toString()} />
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}<button type="button" onClick={() => void load()} className="ml-3 underline">Retry</button></div>}
    {loading ? <WorkListSkeleton kind="logs" /> : results?.logs.length ? <div className="space-y-2.5">{results.logs.map((log) => {
      const isExpanded = !!expandedIds[log.id];
      return <article key={log.id} className="rounded-2xl border border-slate-200 bg-white shadow-2xs transition">
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setExpandedIds(prev => ({ ...prev, [log.id]: !prev[log.id] }))}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50/70 rounded-2xl"
        >
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-slate-900 sm:text-base">{log.title}</h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {log.author.name} · {roleDisplayName(log.author)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusStyles[log.status]}`}>{DAILY_LOG_STATUSES[log.status]}</span>
            {isExpanded ? <ChevronUp className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />}
          </div>
        </button>
        {isExpanded && (
          <div className="border-t border-slate-100 px-5 pb-5 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-medium">{log.workDate}</span>
                <span>· Total time spent: {formatDailyLogTime(log.totalSpentSeconds ?? dailyLogTime(log).totalSpentSeconds)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {log.canReview && <button type="button" disabled={saving} onClick={() => { setReviewing(log); setRemark(""); setReviewError(""); }} className={buttonClass}>Review submission</button>}
                {user?.id === log.authorId && log.status === "APPROVED" && <button type="button" disabled={saving} onClick={() => void act(log, "START")} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Start Work</button>}
                {user?.id === log.authorId && <button type="button" onClick={() => start(log)} className={`${buttonClass} inline-flex items-center gap-1.5`}><Pencil className="h-3.5 w-3.5" />{log.status === "CHANGES_REQUESTED" ? "Correct & Resubmit" : "Edit"}</button>}
              </div>
            </div>
            {log.startedAt && <p className="mt-3 text-xs text-slate-500">Started: {stamp(log.startedAt)} IST{log.completedAt ? ` · Completed: ${stamp(log.completedAt)} IST` : ""}</p>}
            {log.reviewRemark && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><strong>Review remark: </strong>{log.reviewRemark}</p>}
            {log.status === "PENDING_APPROVAL" && <p className="mt-3 text-sm text-amber-700">Waiting for a reporting superior to approve. Work has not started.</p>}
            {log.status === "CHANGES_REQUESTED" && <p className="mt-3 text-sm text-rose-700">Correct the work details and resubmit for approval.</p>}
            {log.project && <p className="mt-3 whitespace-pre-wrap break-words text-sm font-medium text-indigo-700">Client / Project: {log.project}</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">{[["Work details", log.details], ["Pending work", log.pendingWork], ["Blockers / Help needed", log.blockers], ["Next plan", log.nextPlan]].map(([label, value]) => <div key={label}><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{value || "—"}</p></div>)}</div>
            {!!log.history?.length && <details className="mt-4 rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-semibold text-slate-700">Submission & approval history ({log.history.length})</summary><ol className="mt-3 space-y-3">{log.history.map(entry => <li key={entry.id} className="border-t border-slate-100 pt-2 text-xs text-slate-600"><p className="font-semibold">{entry.actor.name} · {entry.action.replaceAll("_", " ")} · {DAILY_LOG_STATUSES[entry.toStatus]} · {stamp(entry.createdAt)} IST</p>{entry.remark && <p className="mt-1 whitespace-pre-wrap">Remark: {entry.remark}</p>}<details className="mt-1"><summary className="cursor-pointer">View saved submission</summary><div className="mt-2 space-y-1">{Object.entries({ "Work date": entry.snapshot.workDate, Title: entry.snapshot.title, Project: entry.snapshot.project, Details: entry.snapshot.details, "Time spent (minutes)": entry.snapshot.minutes, "Pending work": entry.snapshot.pendingWork, Blockers: entry.snapshot.blockers, "Next plan": entry.snapshot.nextPlan }).map(([label, value]) => <p className="whitespace-pre-wrap break-words" key={label}><strong>{label}: </strong>{value ?? "—"}</p>)}</div></details></li>)}</ol></details>}
            <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400">Added {stamp(log.createdAt)} IST{log.version > 1 ? ` · Updated by ${log.updatedBy.name} at ${stamp(log.updatedAt)} IST` : ""}</p>
          </div>
        )}
      </article>;
    })}</div> : !error && <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center"><BookOpen className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-700">No daily logs found</p><p className="mt-1 text-sm text-slate-500">Add your work update or change the filters.</p></div>}
    {results && !loading && <div className="flex items-center justify-between gap-3 text-sm text-slate-500"><span>{results.total} logs · Page {page} of {Math.max(1, Math.ceil(results.total / results.pageSize))}</span><div className="flex gap-2"><button className={buttonClass} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><button className={buttonClass} disabled={page * results.pageSize >= results.total} onClick={() => setPage(page + 1)}>Next</button></div></div>}
    <Modal open={!!reviewing} onClose={() => { if (!submitting.current) setReviewing(null); }} title="Review Daily Work" subtitle={reviewing ? `${reviewing.author.name} · ${reviewing.title}` : ""}>
      {reviewing && <div className="space-y-4"><p className="whitespace-pre-wrap break-words text-sm text-slate-700">{reviewing.details}</p><label className="grid gap-1 text-xs font-semibold text-slate-600">Review remark (required when returning)<textarea value={remark} maxLength={5000} rows={4} onChange={event => setRemark(event.target.value)} className={inputClass} /></label>{reviewError && <p role="alert" className="text-sm text-rose-600">{reviewError}</p>}<div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={saving} onClick={() => setReviewing(null)} className={buttonClass}>Cancel</button><button type="button" disabled={saving || !remark.trim()} onClick={() => void act(reviewing, "RETURN")} className={buttonClass}>Return for Correction</button><button type="button" disabled={saving} onClick={() => void act(reviewing, "APPROVE")} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Approve Work</button></div></div>}
    </Modal>
    <Modal open={open} onClose={close} title={editing?.status === "CHANGES_REQUESTED" ? "Correct & Resubmit Daily Log" : editing ? "Edit Daily Log" : "Add Daily Log"} subtitle={beforeStart ? "Submit for approval before starting work. Editing approved work requires fresh approval." : "Update your work progress."} maxWidth="2xl">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Work date *<input type="date" value={form.workDate} min="2000-01-01" required onChange={(e) => field("workDate", e.target.value)} className={inputClass} /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Status<select disabled={beforeStart} value={form.status} onChange={(e) => field("status", e.target.value)} className={inputClass}>{Object.entries(DAILY_LOG_STATUSES).filter(([value]) => beforeStart ? value === "PENDING_APPROVAL" : ["IN_PROGRESS", "COMPLETED", "BLOCKED"].includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Work title *<input value={form.title} onChange={(e) => field("title", e.target.value)} maxLength={200} required placeholder="e.g. Client follow-ups and website updates" className={inputClass} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Client / Project<input value={form.project} onChange={(e) => field("project", e.target.value)} maxLength={200} className={inputClass} /></label>
          {editing?.startedAt && !beforeStart ? <div className="grid gap-1 text-xs font-semibold text-slate-600"><span>Total time spent (automatic)</span><p className={inputClass}>{formatDailyLogTime(editing.totalSpentSeconds ?? dailyLogTime(editing).totalSpentSeconds)}</p><p className="font-normal">Calculated from Start Work until completion.</p></div> : <label className="grid gap-1 text-xs font-semibold text-slate-600">Time spent (minutes)<input type="number" disabled={beforeStart} value={form.minutes} min={0} max={1440} step={1} required onChange={(e) => field("minutes", e.target.value === "" ? 0 : Number(e.target.value))} className={inputClass} /></label>}
        </div>
        {([ ["details", "Work details *", 10000], ["pendingWork", "Pending work", 5000], ["blockers", "Blockers / Help needed", 5000], ["nextPlan", "Next plan", 5000] ] as const).map(([key, label, maxLength]) => <label key={key} className="grid gap-1 text-xs font-semibold text-slate-600">{label}<textarea value={form[key]} onChange={(e) => field(key, e.target.value)} maxLength={maxLength} rows={key === "details" ? 4 : 2} required={key === "details"} className={inputClass} /></label>)}
        {formError && <p role="alert" className="text-sm text-rose-600">{formError}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={close} disabled={saving} className={buttonClass}>Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{saving ? "Saving…" : beforeStart ? editing ? "Resubmit for Approval" : "Submit for Approval" : "Save Progress"}</button></div>
      </form>
    </Modal>
  </div>;
}
