"use client";

import { CollapsibleFilters } from "@/components/CollapsibleFilters";

import { WorkListSkeleton } from "@/components/WorkListSkeleton";

import { WorkDateCalendar } from "@/components/WorkDateCalendar";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { PlanLimitBanner, usePlanLimit } from "@/components/PlanLimitBanner";
import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList, Search } from "lucide-react";
import { DartAssignButton } from "@/components/DartAssignButton";
import { useAuth } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { StaffTaskDetail } from "@/components/StaffTaskDetail";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/staff-tasks";
import type { OrgRole, UserRole } from "@prisma/client";
import { creatableRoles, roleDisplayName } from "@/lib/organization";
import { attendanceDate } from "@/lib/attendance";

interface Task {
  id: string; title: string; project: string; assigneeId: string; status: keyof typeof TASK_STATUSES;
  priority: keyof typeof TASK_PRIORITIES; dueDate: string | null; assignee: { id: string; name: string };
  createdBy: { name: string; role: UserRole; orgRole: OrgRole | null };
  _count: { updates: number };
}
interface Results { tasks: Task[]; total: number; pageSize: number; members: { id: string; name: string; orgRole: OrgRole | null; role: UserRole; onLeave?: boolean }[] }
const control = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none";
const button = "rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const emptyForm = { title: "", description: "", project: "", assigneeId: "", dueDate: "", dueTime: "", priority: "NORMAL" };
export default function TasksPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [date, setDate] = useState(() => attendanceDate());
  const [status, setStatus] = useState("");
  const [member, setMember] = useState("");
  const [view, setView] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [assignedTaskId, setAssignedTaskId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [formError, setFormError] = useState("");
  const sequence = useRef(0);
  const inFlight = useRef(false);
  const taskDetails = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected || !window.matchMedia("(max-width: 1023px)").matches) return;
    const frame = requestAnimationFrame(() => {
      taskDetails.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "start",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  const load = useCallback(async (background = false) => {
    const current = ++sequence.current;
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({ date, page: String(page) });
      if (status) params.set("status", status);
      if (view) params.set("view", view);
      if (member) params.set("assigneeId", member);
      if (search) params.set("search", search);
      const response = await fetch(`/api/tasks?${params}`, { cache: "no-store" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || "Unable to load tasks.");
      if (current === sequence.current) { setResults(json); setError(""); }
    } catch (err) { if (current === sequence.current) { if (!background) setResults(null); setError(err instanceof Error ? err.message : "Unable to load tasks."); } }
    finally { if (current === sequence.current) setLoading(false); }
  }, [date, page, status, member, search, view]);
  useLiveRefresh(["tasks", "team"], () => load(true));

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active && userId) return load(); });
    return () => { active = false; };
  }, [userId, load, refreshKey]);
  useEffect(() => {
    if (!assignedTaskId) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setOpen(false); setSelected(assignedTaskId); setForm(emptyForm);
      setStatus(""); setView(""); setMember(""); setQuery(""); setSearch(""); setPage(1);
      setAssignedTaskId(null); inFlight.current = false; setSaving(false);
      setRefreshKey(value => value + 1);
    }, reducedMotion ? 400 : 1800);
    return () => window.clearTimeout(timer);
  }, [assignedTaskId]);
  const close = () => { if (!inFlight.current) setOpen(false); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setSaving(true); setFormError("");
    let assigned = false;
    try {
      const dueValue = form.dueDate ? (form.dueTime ? `${form.dueDate} ${form.dueTime}` : form.dueDate) : null;
      const { dueTime: _ignoredDueTime, ...restForm } = form;
      void _ignoredDueTime;
      const response = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...restForm, dueDate: dueValue }) });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || "Unable to assign task.");
      assigned = true;
      setAssignedTaskId(json.task.id);
    } catch (err) { setFormError(err instanceof Error ? err.message : "Unable to assign task. Refresh the list before retrying."); }
    finally { if (!assigned) { inFlight.current = false; setSaving(false); } }
  };
  const field = (key: keyof typeof form, value: string) => setForm((previous) => ({ ...previous, [key]: value }));
  const canAssign = !!user && creatableRoles(user).length > 0;
  const limit = usePlanLimit("StaffTask");
  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><ClipboardList className="h-6 w-6 text-indigo-600" />Staff Tasks<PageHelp page="tasks" /></h1><p className="mt-1 text-sm text-slate-500">View your work and track progress in your reporting team.</p></div>
      {canAssign && <DartAssignButton type="button" disabled={loading || !!error || saving || limit.atLimit} onClick={() => { setForm(emptyForm); setFormError(""); setAssignedTaskId(null); setOpen(true); }} />}
    </div>
    <PlanLimitBanner {...limit} resource="StaffTask" />
    <CollapsibleFilters date={date} activeCount={[member, status, search, view].filter(Boolean).length}><div className="flex flex-wrap items-end gap-3">
      <div className="flex items-end gap-2"><label className="grid gap-1 text-xs font-semibold text-slate-600">Task date<input type="date" required value={date} onChange={e => { if (e.target.value) { setDate(e.target.value); setPage(1); setSelected(null); } }} className={control} /></label><button type="button" className={button} onClick={() => { setDate(attendanceDate()); setPage(1); setSelected(null); }}>Today</button></div>
      <label className="grid min-w-40 gap-1 text-xs font-semibold text-slate-600">View<select value={view} onChange={e => { setView(e.target.value); setPage(1); }} className={control}><option value="">All visible tasks</option><option value="mine">My Tasks</option><option value="assigned">Assigned by Me</option></select></label>
      <label className="grid min-w-40 gap-1 text-xs font-semibold text-slate-600">Status<select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={control}><option value="">All statuses</option>{Object.entries(TASK_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {canAssign && <label className="grid min-w-40 gap-1 text-xs font-semibold text-slate-600">Assigned staff<select value={member} onChange={(e) => { setMember(e.target.value); setPage(1); }} className={control}><option value="">All staff</option>{results?.members.map((person) => <option key={person.id} value={person.id}>{person.name} · {roleDisplayName(person)}</option>)}</select></label>}
      <form className="flex min-w-52 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); setPage(1); }}><input type="search" aria-label="Search tasks" placeholder="Search tasks or project…" value={query} maxLength={200} onChange={(e) => { setQuery(e.target.value); if (!e.target.value) { setSearch(""); setPage(1); } }} className={control} /><button type="submit" aria-label="Search" className={button}><Search className="h-4 w-4" /></button></form>
      <button type="button" disabled={loading} className={button} onClick={() => void load()}>Refresh</button>
    </div></CollapsibleFilters>
    <WorkDateCalendar resource="tasks" label="Tasks" date={date} onChange={value => { setDate(value); setPage(1); setSelected(null); }} filters={new URLSearchParams({ ...(member ? { assigneeId: member } : {}), ...(status ? { status } : {}), ...(search ? { search } : {}), ...(view ? { view } : {}) }).toString()} />
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error}<button type="button" onClick={() => void load()} className="ml-3 underline">Retry</button></p>}
    <div className={`grid items-start gap-5 ${selected ? "xl:grid-cols-2" : ""}`}>
      <section className="min-w-0 space-y-3" aria-label="Assigned tasks">
        {loading ? <WorkListSkeleton kind="tasks" /> : results?.tasks.length ? results.tasks.map((task) => <button type="button" key={task.id} onClick={() => setSelected(task.id)} className={`block w-full rounded-2xl border bg-white p-5 text-left shadow-2xs transition hover:border-indigo-300 ${selected === task.id ? "border-indigo-500 ring-1 ring-indigo-500" : "border-slate-200"}`}>
          <div className="flex flex-wrap justify-between gap-2 text-xs font-semibold"><span className={`rounded-full px-2.5 py-1 ${task.status === "COMPLETED" ? "bg-emerald-50 text-emerald-700" : task.status === "BLOCKED" ? "bg-amber-50 text-amber-800" : task.status === "VIEWED" ? "bg-slate-100 text-slate-700" : "bg-indigo-50 text-indigo-700"}`}>{TASK_STATUSES[task.status]}</span><span className="py-1 text-slate-500">{TASK_PRIORITIES[task.priority]} priority</span></div>
          <h2 className="mt-3 break-words font-semibold text-slate-900">{task.title}</h2>{task.project && <p className="mt-1 break-words text-sm text-slate-500">{task.project}</p>}
          <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-slate-500"><span>{task.assignee.name}</span><span className={task.dueDate && task.dueDate.slice(0, 10) < attendanceDate() && task.status !== "COMPLETED" ? "font-semibold text-rose-600" : ""}>Due: {task.dueDate || "Not set"}</span></div><p className="mt-2 text-xs text-slate-500">Assigned by {task.createdBy.name} · {roleDisplayName(task.createdBy)}</p><p className="mt-3 text-xs font-medium text-indigo-600">{task._count.updates} work updates · Open task →</p>
        </button>) : !error && <p className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">{"No tasks found for these filters."}</p>}
        {results && !loading && <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>{results.total} tasks · Page {page} of {Math.max(1, Math.ceil(results.total / results.pageSize))}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={button}>Previous</button><button type="button" disabled={page * results.pageSize >= results.total} onClick={() => setPage(page + 1)} className={button}>Next</button></div></div>}
      </section>
      {selected && <div ref={taskDetails} className="min-w-0 scroll-mt-24"><StaffTaskDetail key={selected} id={selected} onClose={() => setSelected(null)} onUpdated={() => void load()} /></div>}
    </div>
    <Modal open={open && canAssign} onClose={close} title="Assign Staff Task" maxWidth="2xl">
      <form onSubmit={save} className="space-y-4"><label className="grid gap-1 text-xs font-semibold text-slate-600">Assigned staff *<select value={form.assigneeId} required onChange={(e) => field("assigneeId", e.target.value)} className={control} disabled={saving}><option value="">Choose a member</option>{results?.members.map((person) => <option key={person.id} value={person.id}>{person.name} · {roleDisplayName(person)}{person.onLeave ? " (On Leave)" : ""}</option>)}</select></label>
        {results?.members.find((m) => m.id === form.assigneeId)?.onLeave && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            This staff member is on approved leave today. You can still schedule this task for a later date or assign someone else.
          </p>
        )}
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Task title *<input value={form.title} required maxLength={200} onChange={(e) => field("title", e.target.value)} className={control} disabled={saving} /></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Work instructions *<textarea rows={4} value={form.description} required maxLength={10000} onChange={(e) => field("description", e.target.value)} className={control} disabled={saving} /></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-600">Client / Project<input value={form.project} maxLength={200} onChange={(e) => field("project", e.target.value)} className={control} disabled={saving} /></label>
        <div className="grid gap-3 sm:grid-cols-3"><label className="grid gap-1 text-xs font-semibold text-slate-600">Due date<input type="date" min="2000-01-01" value={form.dueDate} onChange={(e) => field("dueDate", e.target.value)} className={control} disabled={saving} /></label><label className="grid gap-1 text-xs font-semibold text-slate-600">Due time<input type="time" value={form.dueTime} onChange={(e) => field("dueTime", e.target.value)} className={control} disabled={saving || !form.dueDate} /></label><label className="grid gap-1 text-xs font-semibold text-slate-600">Priority<select value={form.priority} onChange={(e) => field("priority", e.target.value)} className={control} disabled={saving}>{Object.entries(TASK_PRIORITIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
        {!results?.members.length && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">No active members below your level are linked to your reporting team. Ask the Founder to check the AE account’s role, active status and Reports To in Team &amp; Roles. An AE reporting to another Executive cannot be assigned work here.</p>}
        {formError && <p role="alert" className="text-sm text-rose-600">{formError}</p>}
        <div className="flex items-center justify-end gap-2"><button type="button" onClick={close} disabled={saving} className={button}>Cancel</button><DartAssignButton phase={assignedTaskId ? "assigned" : saving ? "assigning" : "idle"} disabled={!results?.members.length} /></div>
      </form>
    </Modal>
  </div>;
}
