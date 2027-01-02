"use client";

import { WorkListSkeleton } from "@/components/WorkListSkeleton";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { useCallback, useEffect, useRef, useState } from "react";
import { TASK_STATUSES, TASK_PRIORITIES } from "@/lib/staff-tasks";
import type { OrgRole, UserRole } from "@prisma/client";
import { roleDisplayName } from "@/lib/organization";
import { attendanceDate } from "@/lib/attendance";
import { celebrateTask } from "@/lib/celebrate";
import { useAuth } from "@/components/AppShell";

type Status = keyof typeof TASK_STATUSES;
interface Task {
  id: string; title: string; description: string; project: string; status: Status;
  priority: keyof typeof TASK_PRIORITIES; dueDate: string | null; version: number;
  assignee: { id: string; name: string }; createdBy: { name: string; role: UserRole; orgRole: OrgRole | null }; createdAt: string;
}
interface Update {
  id: string; fromStatus: Status; status: Status; details: string; minutes: number;
  blockers: string; nextPlan: string; author: { name: string }; createdAt: string;
}
interface Detail { task: Task; updates: Update[]; page: number; total: number; pageSize: number; canUpdate: boolean }
const control = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none";
const button = "rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";
function time(value: string) { return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }

export function StaffTaskDetail({ id, onUpdated, onClose }: { id: string; onUpdated: () => void; onClose: () => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<Detail | null>(null);
  const [formVersion, setFormVersion] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [status, setStatus] = useState<Status>("VIEWED");
  const [details, setDetails] = useState("");
  const [minutes, setMinutes] = useState(0);
  const [blockers, setBlockers] = useState("");
  const [nextPlan, setNextPlan] = useState("");
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const submitting = useRef(false);
  const load = useCallback(async (background = false) => {
    const requestId = ++sequence.current;
    if (!background) setLoading(true);
    try {
      const response = await fetch(`/api/tasks/${id}?page=${page}`, { cache: "no-store" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to load task.");
      if (requestId === sequence.current) { setData(json); if (!background) { setStatus(json.task.status); setFormVersion(json.task.version); } setError(""); }
    } catch (err) { if (requestId === sequence.current) { if (!background) setData(null); setError(err instanceof Error ? err.message : "Unable to load task."); } }
    finally { if (requestId === sequence.current) setLoading(false); }
  }, [id, page]);
  useLiveRefresh(["tasks", "team"], () => load(true), !saving);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) return load(); });
    return () => { active = false; };
  }, [load]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!data?.canUpdate || submitting.current) return;
    submitting.current = true; setSaving(true); setFormError(""); setNotice("");
    try {
      const response = await fetch(`/api/tasks/${id}/updates`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: formVersion ?? data.task.version, status, details, minutes, blockers, nextPlan }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to save update.");
      if (status === "COMPLETED" && json.update.fromStatus !== "COMPLETED") void celebrateTask(data.task.assignee.id === user?.id);
      setDetails(""); setMinutes(0); setBlockers(""); setNextPlan(""); setNotice("Work update saved.");
      if (page !== 1) setPage(1); else await load();
      onUpdated();
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to save update. Refresh the task before retrying."); }
    finally { submitting.current = false; setSaving(false); }
  };
  return <section className="min-w-0 rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xs" aria-label="Task details and work history">
    <div className="mb-4 flex justify-between gap-3"><h2 className="text-lg font-bold text-slate-900">Task & Work Updates</h2><div className="flex gap-2"><button type="button" onClick={() => void load()} disabled={loading || saving} className={button}>Refresh</button><button type="button" onClick={onClose} disabled={saving} className={button}>Close</button></div></div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {loading ? <WorkListSkeleton kind="tasks" detail /> : data && <>
      <div className="space-y-3 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-indigo-50 px-3 py-1 text-indigo-700">{TASK_STATUSES[data.task.status]}</span><span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">{TASK_PRIORITIES[data.task.priority]} priority</span></div>
        <h3 className="break-words text-xl font-semibold text-slate-900">{data.task.title}</h3>
        <p className="text-sm text-slate-600">Assigned to {data.task.assignee.name} · By {data.task.createdBy.name} ({roleDisplayName(data.task.createdBy)})</p>
        {data.task.project && <p className="break-words text-sm font-medium text-indigo-700">Client / Project: {data.task.project}</p>}
        <p className={`text-sm ${data.task.dueDate && data.task.dueDate < attendanceDate() && data.task.status !== "COMPLETED" ? "font-semibold text-rose-600" : "text-slate-500"}`}>Due: {data.task.dueDate || "No due date"}</p>
        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{data.task.description}</p>
        <p className="text-xs text-slate-400">Assigned {time(data.task.createdAt)} IST</p>
      </div>
      {data.canUpdate && <form onSubmit={save} className="mt-5 space-y-3">
        <h3 className="font-semibold text-slate-900">Add work update</h3>
        <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-xs font-semibold text-slate-600">Task status<select value={status} onChange={(e) => setStatus(e.target.value as Status)} className={control} disabled={saving}>{Object.entries(TASK_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="grid gap-1 text-xs font-semibold text-slate-600">Time spent on this update (minutes)<input type="number" min={0} max={1440} step={1} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={control} required disabled={saving} /></label></div>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Work details *<textarea rows={3} maxLength={10000} value={details} onChange={(e) => setDetails(e.target.value)} className={control} required disabled={saving} placeholder="What did you work on? You can add more updates to this task later." /></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Blockers / Help needed<textarea rows={2} maxLength={5000} value={blockers} onChange={(e) => setBlockers(e.target.value)} className={control} disabled={saving} /></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Next plan<textarea rows={2} maxLength={5000} value={nextPlan} onChange={(e) => setNextPlan(e.target.value)} className={control} disabled={saving} /></label>
        {formError && <div role="alert" className="text-sm text-rose-600">{formError}</div>}
        {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
        <button type="submit" disabled={saving || loading} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{saving ? "Saving…" : "Save Work Update"}</button>
      </form>}
      <div className="mt-6 border-t border-slate-100 pt-5"><h3 className="font-semibold text-slate-900">Work history · {data.total} updates</h3><p className="mt-1 text-xs text-slate-500">Latest first. Every update stays under this task.</p>
        {data.updates.length ? <div className="mt-4 space-y-4">{data.updates.map((entry) => <article key={entry.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-semibold text-slate-900">{entry.author.name} <span className="font-normal text-slate-500">· {time(entry.createdAt)} IST</span></p>
          <p className="mt-1 text-xs font-medium text-indigo-700">{entry.fromStatus === entry.status ? TASK_STATUSES[entry.status] : `${TASK_STATUSES[entry.fromStatus]} → ${TASK_STATUSES[entry.status]}`} · {Math.floor(entry.minutes / 60)}h {entry.minutes % 60}m</p>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{entry.details}</p>
          {entry.blockers && <div className="mt-3"><h4 className="text-xs font-semibold text-amber-700">Blockers / Help needed</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{entry.blockers}</p></div>}
          {entry.nextPlan && <div className="mt-3"><h4 className="text-xs font-semibold text-slate-500">Next plan</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{entry.nextPlan}</p></div>}
        </article>)}</div> : <p className="py-5 text-sm text-slate-400">No work updates yet.</p>}
        {data.total > data.pageSize && <div className="mt-4 flex justify-between gap-2"><button type="button" className={button} disabled={page <= 1 || saving} onClick={() => setPage(page - 1)}>Newer</button><span className="py-2 text-xs text-slate-500">Page {page} of {Math.ceil(data.total / data.pageSize)}</span><button type="button" className={button} disabled={page * data.pageSize >= data.total || saving} onClick={() => setPage(page + 1)}>Older</button></div>}
      </div>
    </>}
  </section>;
}
