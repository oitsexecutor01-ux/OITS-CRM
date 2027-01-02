"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { attendanceDate } from "@/lib/attendance";
import { celebrate } from "@/lib/celebrate";
import { formatReminderTime } from "@/lib/daily-log-todos";
import {
  DAY_LABELS,
  SCHEDULE_LABELS,
  formatScheduleLabel,
  type RegularTaskEntryView,
  type RegularTaskSavedTemplate,
  type RegularTaskTemplate,
  type RoutineSchedule,
} from "@/lib/regular-tasks";
import { cn } from "@/lib/utils";

interface AssignableStaff {
  id: string;
  name: string;
  role: string;
  isSelf?: boolean;
  onLeave?: boolean;
}

interface TemplateView extends RegularTaskTemplate {
  assigneeName: string;
  createdByName: string;
  canManage: boolean;
}

interface RegularTasksResponse {
  date: string;
  today: string;
  currentUserId?: string;
  canCreate: boolean;
  isLeadership: boolean;
  assignableStaff: AssignableStaff[];
  summary: {
    total: number;
    completed: number;
    pending: number;
    missed: number;
    activeTemplates: number;
  };
  entries: RegularTaskEntryView[];
  templates: TemplateView[];
  savedTemplates: RegularTaskSavedTemplate[];
}

interface RoutineTaskDraft {
  id: string;
  title: string;
  dueTime: string;
  description: string;
  project: string;
}

interface FormState {
  tasks: RoutineTaskDraft[];
  assigneeIds: string[];
  schedule: RoutineSchedule;
  daysOfWeek: number[];
  carryForward: boolean;
}

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none";

const blankForm = (): FormState => ({
  tasks: [{ id: "new-task", title: "", dueTime: "", description: "", project: "" }],
  assigneeIds: [],
  schedule: "DAILY",
  daysOfWeek: [1, 2, 3, 4, 5, 6],
  carryForward: false,
});

function shiftDate(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function formatDateLabel(dateStr: string, today: string): string {
  const label = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(`${dateStr}T00:00:00+05:30`));
  if (dateStr === today) return `Today · ${label}`;
  if (dateStr === shiftDate(today, -1)) return `Yesterday · ${label}`;
  return label;
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function currentIstHHMM(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function formatRole(role: string): string {
  return role
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function RegularTasksClient() {
  const todayDefault = useMemo(() => attendanceDate(), []);
  const [date, setDate] = useState(todayDefault);
  const [data, setData] = useState<RegularTasksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"mine" | "checklist" | "templates">("checklist");
  const [statusFilter, setStatusFilter] = useState<"all" | "PENDING" | "COMPLETED" | "MISSED" | "ON_LEAVE">("all");
  const [staffFilter, setStaffFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateView | null>(null);
  const [modalMode, setModalMode] = useState<"assign" | "template">("assign");
  const [form, setForm] = useState<FormState>(blankForm);
  const [templateName, setTemplateName] = useState("");
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [selectedSavedTemplateId, setSelectedSavedTemplateId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Optional completion note modal state
  const [completing, setCompleting] = useState<RegularTaskEntryView | null>(null);
  const [completionNote, setCompletionNote] = useState("");

  const seqRef = useRef(0);

  const load = useCallback(
    async (background = false) => {
      const reqId = ++seqRef.current;
      if (background) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetch(`/api/regular-tasks?date=${encodeURIComponent(date)}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (reqId !== seqRef.current) return;
        if (!res.ok) throw new Error(json?.error || "Unable to load regular tasks.");
        setData(json as RegularTasksResponse);
        setError(null);
      } catch (err) {
        if (reqId !== seqRef.current) return;
        if (!background) {
          setData(null);
          setError(err instanceof Error ? err.message : "Unable to load regular tasks.");
        }
      } finally {
        if (reqId === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [date],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return load(false);
    });
    return () => {
      active = false;
    };
  }, [load]);

  useLiveRefresh(["tasks", "team"], () => load(true));

  const staffOptions = useMemo(() => {
    if (!data) return [];
    const seen = new Map<string, string>();
    for (const e of data.entries) {
      seen.set(e.assigneeId, e.assigneeName);
    }
    return Array.from(seen.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  const filteredEntries = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.entries.filter((e) => {
      if (activeTab === "mine" && !e.isOwn) return false;
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (activeTab !== "mine" && staffFilter !== "all" && e.assigneeId !== staffFilter) return false;
      if (q) {
        const hay = `${e.title} ${e.description} ${e.project} ${e.assigneeName} ${e.createdByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, activeTab, statusFilter, staffFilter, query]);

  const myEntriesCount = useMemo(
    () => (data ? data.entries.filter((e) => e.isOwn).length : 0),
    [data],
  );

  const filteredTemplates = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.templates.filter((t) => {
      if (staffFilter !== "all" && t.assigneeId !== staffFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.project} ${t.assigneeName} ${t.createdByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, staffFilter, query]);

  const openCreateModal = (selfOnly = false) => {
    setEditing(null);
    setModalMode("assign");
    setTemplateName("");
    setSaveAsTemplate(false);
    setSelectedSavedTemplateId("");
    const selfId = selfOnly
      ? data?.currentUserId || data?.assignableStaff.find((u) => u.isSelf)?.id
      : undefined;
    setForm({
      ...blankForm(),
      assigneeIds: selfId ? [selfId] : [],
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openCreateTemplateModal = () => {
    setEditing(null);
    setModalMode("template");
    setTemplateName("");
    setSaveAsTemplate(false);
    setSelectedSavedTemplateId("");
    setForm(blankForm());
    setFormError(null);
    setModalOpen(true);
  };

  const applySavedTemplate = (templateId: string) => {
    setSelectedSavedTemplateId(templateId);
    const savedTemplate = data?.savedTemplates.find((template) => template.id === templateId);
    if (!savedTemplate) {
      setForm((prev) => ({ ...blankForm(), assigneeIds: prev.assigneeIds }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      tasks: savedTemplate.tasks.map((task, index) => ({
        ...task,
        dueTime: task.dueTime ?? "",
        id: `${savedTemplate.id}-${index}`,
      })),
      schedule: savedTemplate.schedule,
      daysOfWeek: savedTemplate.daysOfWeek,
      carryForward: savedTemplate.carryForward,
    }));
    setFormError(null);
  };

  const openEditModal = (tpl: TemplateView) => {
    setEditing(tpl);
    setModalMode("assign");
    setTemplateName("");
    setSaveAsTemplate(false);
    setSelectedSavedTemplateId("");
    setForm({
      tasks: [{
        id: tpl.id,
        title: tpl.title,
        dueTime: tpl.dueTime ?? "",
        description: tpl.description,
        project: tpl.project,
      }],
      assigneeIds: [tpl.assigneeId],
      schedule: tpl.schedule,
      daysOfWeek: tpl.daysOfWeek?.length ? tpl.daysOfWeek : [1, 2, 3, 4, 5, 6],
      carryForward: !!tpl.carryForward,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const toggleAssignee = (id: string) => {
    setForm((prev) => ({
      ...prev,
      assigneeIds: prev.assigneeIds.includes(id)
        ? prev.assigneeIds.filter((x) => x !== id)
        : [...prev.assigneeIds, id],
    }));
  };

  const addTaskDraft = () => {
    setForm((prev) => ({
      ...prev,
      tasks: [...prev.tasks, { id: crypto.randomUUID(), title: "", dueTime: "", description: "", project: "" }],
    }));
  };

  const updateTaskDraft = (id: string, updates: Partial<RoutineTaskDraft>) => {
    setForm((prev) => ({
      ...prev,
      tasks: prev.tasks.map((task) => task.id === id ? { ...task, ...updates } : task),
    }));
  };

  const removeTaskDraft = (id: string) => {
    setForm((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((task) => task.id !== id),
    }));
  };

  const toggleDay = (dow: number) => {
    setForm((prev) => {
      const next = prev.daysOfWeek.includes(dow)
        ? prev.daysOfWeek.filter((d) => d !== dow)
        : [...prev.daysOfWeek, dow].sort((a, b) => a - b);
      return { ...prev, daysOfWeek: next.length ? next : [dow] };
    });
  };

  const submitForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        const res = await fetch("/api/regular-tasks", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update",
            routineId: editing.id,
            title: form.tasks[0]?.title ?? "",
            description: form.tasks[0]?.description ?? "",
            project: form.tasks[0]?.project ?? "",
            schedule: form.schedule,
            daysOfWeek: form.schedule === "CUSTOM" ? form.daysOfWeek : undefined,
            dueTime: form.tasks[0]?.dueTime || null,
            carryForward: form.carryForward,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error || "Unable to update routine task.");
        setNotice("Routine task updated.");
      } else if (modalMode === "template") {
        const res = await fetch("/api/regular-tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "saveTemplate",
            name: templateName,
            tasks: form.tasks.map(({ title, dueTime, description, project }) => ({
              title,
              dueTime: dueTime || null,
              description,
              project,
            })),
            schedule: form.schedule,
            daysOfWeek: form.schedule === "CUSTOM" ? form.daysOfWeek : undefined,
            carryForward: form.carryForward,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error || "Unable to save routine task template.");
        setNotice(`Template "${templateName.trim()}" saved and ready to assign.`);
      } else {
        if (form.assigneeIds.length === 0) {
          throw new Error("Select at least one staff member.");
        }
        const res = await fetch("/api/regular-tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tasks: form.tasks.map(({ title, dueTime, description, project }) => ({
              title,
              dueTime: dueTime || null,
              description,
              project,
            })),
            assigneeIds: form.assigneeIds,
            schedule: form.schedule,
            daysOfWeek: form.schedule === "CUSTOM" ? form.daysOfWeek : undefined,
            carryForward: form.carryForward,
            startDate: date,
            saveAsTemplate,
            ...(saveAsTemplate ? { templateName: templateName.trim() } : {}),
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error || "Unable to create routine task.");
        const assignedNotice = `${form.tasks.length} routine task${form.tasks.length === 1 ? "" : "s"} assigned to ${form.assigneeIds.length} staff member${form.assigneeIds.length === 1 ? "" : "s"}.`;
        setNotice(saveAsTemplate ? `${assignedNotice} "${templateName.trim()}" saved as a template.` : assignedNotice);
      }
      setModalOpen(false);
      await load(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to save routine task.");
    } finally {
      setSaving(false);
    }
  };

  const completeEntry = async (entry: RegularTaskEntryView, note = "") => {
    setBusyId(entry.routineId);
    try {
      const res = await fetch("/api/regular-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete",
          routineId: entry.routineId,
          assigneeId: entry.assigneeId,
          workDate: entry.workDate,
          note,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "Unable to complete routine task.");
      celebrate("regular-task");
      setCompleting(null);
      setCompletionNote("");
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete routine task.");
    } finally {
      setBusyId(null);
    }
  };

  const reopenEntry = async (entry: RegularTaskEntryView) => {
    setBusyId(entry.routineId);
    try {
      const res = await fetch("/api/regular-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reopen",
          routineId: entry.routineId,
          assigneeId: entry.assigneeId,
          workDate: entry.workDate,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "Unable to reopen routine task.");
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reopen routine task.");
    } finally {
      setBusyId(null);
    }
  };

  const toggleTemplateActive = async (tpl: TemplateView) => {
    setBusyId(tpl.id);
    try {
      const res = await fetch("/api/regular-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggleActive", routineId: tpl.id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "Unable to update routine task.");
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update routine task.");
    } finally {
      setBusyId(null);
    }
  };

  const deleteTemplate = async (tpl: TemplateView) => {
    setBusyId(tpl.id);
    try {
      const res = await fetch("/api/regular-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", routineId: tpl.id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "Unable to delete routine task.");
      setNotice(`Deleted "${tpl.title}".`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete routine task.");
    } finally {
      setBusyId(null);
    }
  };

  const today = data?.today ?? todayDefault;
  const s = data?.summary;
  const nowHHMM = currentIstHHMM();

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Repeat className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Regular Tasks</h1>
            <p className="text-xs text-slate-500">
              Daily routine work · {formatDateLabel(date, today)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => setDate(shiftDate(date, -1))}
              className="inline-flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-200/70"
              aria-label="Previous day"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
              aria-label="Select date"
              className="bg-transparent px-3 text-sm font-medium text-slate-900 outline-none"
            />
            <button
              type="button"
              onClick={() => setDate(shiftDate(date, 1))}
              className="inline-flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-200/70"
              aria-label="Next day"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDate(today)}
            className={cn(
              "h-9 rounded-xl border px-3 text-xs font-semibold transition",
              date === today
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading || refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </button>
          {data?.canCreate && (
            <>
              <button
                type="button"
                onClick={() => openCreateModal(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" />
                My Regular Work
              </button>
              <button
                type="button"
                onClick={openCreateTemplateModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Template
              </button>
              <button
                type="button"
                onClick={() => openCreateModal(false)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Routine Task
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="rounded p-1 hover:bg-emerald-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Summary Cards */}
      {s && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Today</span>
              <Repeat className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{s.total}</div>
            <div className="text-[11px] text-slate-500">{s.activeTemplates} active routine templates</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Completed</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-emerald-700">{s.completed}</div>
            <div className="text-[11px] text-slate-500">
              {s.total > 0 ? `${Math.round((s.completed / s.total) * 100)}% finished` : "No tasks scheduled"}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pending</span>
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700">{s.pending}</div>
            <div className="text-[11px] text-slate-500">Waiting to be marked done</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Missed</span>
              <Users className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-rose-700">{s.missed}</div>
            <div className="text-[11px] text-slate-500">Unfinished on past dates</div>
          </div>
        </div>
      )}

      {/* Tabs */}
      {data?.canCreate && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("mine")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition",
              activeTab === "mine"
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-slate-700 hover:bg-slate-100",
            )}
          >
            My Regular Work
            <span className={cn("rounded-full px-2 py-0.5 text-[11px]", activeTab === "mine" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600")}>
              {myEntriesCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("checklist")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition",
              activeTab === "checklist"
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-slate-700 hover:bg-slate-100",
            )}
          >
            Today&apos;s Checklist
            <span className={cn("rounded-full px-2 py-0.5 text-[11px]", activeTab === "checklist" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600")}>
              {data.entries.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("templates")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition",
              activeTab === "templates"
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-slate-700 hover:bg-slate-100",
            )}
          >
            Manage Templates
            <span className={cn("rounded-full px-2 py-0.5 text-[11px]", activeTab === "templates" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600")}>
              {data.templates.length}
            </span>
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(activeTab === "checklist" || activeTab === "mine") &&
            (["all", "PENDING", "COMPLETED", "MISSED", "ON_LEAVE"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-xs font-medium transition",
                  statusFilter === k
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100",
                )}
              >
                {k === "all" ? "All" : k === "PENDING" ? "Pending" : k === "COMPLETED" ? "Completed" : k === "ON_LEAVE" ? "Leave" : "Missed"}
              </button>
            ))}
          {activeTab !== "mine" && staffOptions.length > 1 && (
            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500"
            >
              <option value="all">All staff</option>
              {staffOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search routine tasks..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {loading && !data ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : null}

      {/* Checklist View (My Regular Work or Team Checklist) */}
      {data && (activeTab === "checklist" || activeTab === "mine") && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {filteredEntries.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Repeat className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                {activeTab === "mine"
                  ? `No personal regular work scheduled for ${date}`
                  : `No routine tasks scheduled for ${date}`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {activeTab === "mine" && data.canCreate
                  ? "Click \"+ My Regular Work\" to add your own daily routine work."
                  : data.canCreate
                    ? "Click \"Create Routine Task\" to assign daily routine work to your team."
                    : "Routine tasks assigned by your reporting manager will appear here automatically."}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredEntries.map((entry) => {
                const isDone = entry.status === "COMPLETED";
                const isMissed = entry.status === "MISSED";
                const isOnLeave = entry.status === "ON_LEAVE";
                const isDue =
                  !isDone &&
                  !isOnLeave &&
                  date === today &&
                  !!entry.dueTime &&
                  nowHHMM >= entry.dueTime;

                return (
                  <li
                    key={`${entry.routineId}-${entry.workDate}`}
                    className={cn(
                      "flex flex-col gap-3 px-5 py-4 transition sm:flex-row sm:items-start sm:justify-between",
                      isDone ? "bg-emerald-50/30" : isOnLeave ? "bg-amber-50/40" : isMissed ? "bg-rose-50/30" : "hover:bg-slate-50/70",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isDone}
                        disabled={busyId === entry.routineId}
                        onChange={() => {
                          if (isDone) {
                            void reopenEntry(entry);
                          } else {
                            setCompleting(entry);
                            setCompletionNote("");
                          }
                        }}
                        aria-label={`Mark ${entry.title} ${isDone ? "pending" : "completed"}`}
                        className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-indigo-600"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "text-sm font-semibold",
                              isDone ? "text-slate-400 line-through" : "text-slate-900",
                            )}
                          >
                            {entry.title}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {formatScheduleLabel(entry.schedule, entry.daysOfWeek)}
                          </span>
                          {entry.dueTime && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                isDone
                                  ? "bg-slate-100 text-slate-400"
                                  : isDue
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-indigo-50 text-indigo-700",
                              )}
                            >
                              <Bell className="h-2.5 w-2.5" />
                              {formatReminderTime(entry.dueTime)}
                              {isDue ? " · Due" : ""}
                            </span>
                          )}
                          {entry.carryForward && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              Carry-forward
                            </span>
                          )}
                          {isOnLeave && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              Leave
                            </span>
                          )}
                        </div>
                        {entry.description && (
                          <p className="whitespace-pre-wrap break-words text-xs text-slate-600">
                            {entry.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          <span>
                            Assigned to: <strong className="text-slate-700">{entry.assigneeName}</strong>
                          </span>
                          <span>By: {entry.createdByName}</span>
                          {entry.project && <span className="text-indigo-700">{entry.project}</span>}
                        </div>
                        {entry.note && (
                          <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs text-emerald-900">
                            <strong>Note:</strong> {entry.note}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                          isDone
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : isOnLeave
                              ? "border-amber-200 bg-amber-100 text-amber-800"
                              : isMissed
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-amber-200 bg-amber-50 text-amber-700",
                        )}
                      >
                        {isDone ? "Completed" : isOnLeave ? "Leave" : isMissed ? "Missed" : "Pending"}
                      </span>
                      {entry.completedAt && (
                        <span className="text-[11px] text-slate-500">
                          {formatTime(entry.completedAt)}
                        </span>
                      )}
                      {!isDone && !isOnLeave && (
                        <button
                          type="button"
                          disabled={busyId === entry.routineId}
                          onClick={() => void completeEntry(entry)}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          Mark Done
                        </button>
                      )}
                      {entry.canManage && (() => {
                        const tpl = data.templates.find((t) => t.id === entry.routineId);
                        if (!tpl) return null;
                        return (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(tpl)}
                              title="Edit routine"
                              aria-label={`Edit ${entry.title}`}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === entry.routineId}
                              onClick={() => void deleteTemplate(tpl)}
                              title="Delete routine"
                              aria-label={`Delete ${entry.title}`}
                              className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Manage Templates View (Reporters & Admin) */}
      {data && activeTab === "templates" && data.canCreate && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {filteredTemplates.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-slate-700">No routine templates yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a routine task so it repeats automatically for your team.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Routine Task</th>
                    <th className="px-4 py-3">Assignee</th>
                    <th className="px-4 py-3">Schedule</th>
                    <th className="px-4 py-3">Reminder</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTemplates.map((tpl) => (
                    <tr key={tpl.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{tpl.title}</div>
                        <div className="text-xs text-slate-500">
                          {tpl.project ? `${tpl.project} · ` : ""}
                          By {tpl.createdByName}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{tpl.assigneeName}</td>
                      <td className="px-4 py-3 text-xs">
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                          {formatScheduleLabel(tpl.schedule, tpl.daysOfWeek)}
                        </span>
                        {tpl.carryForward && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Carry-forward
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {tpl.dueTime ? formatReminderTime(tpl.dueTime) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            tpl.isActive
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-100 text-slate-500",
                          )}
                        >
                          {tpl.isActive ? "Active" : "Paused"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {tpl.canManage && (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={busyId === tpl.id}
                              onClick={() => void toggleTemplateActive(tpl)}
                              title={tpl.isActive ? "Pause routine" : "Resume routine"}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            >
                              {tpl.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(tpl)}
                              title="Edit routine"
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === tpl.id}
                              onClick={() => void deleteTemplate(tpl)}
                              title="Delete routine"
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Routine Task Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit Routine Task" : modalMode === "template" ? "Create Task Template" : "Create Routine Task"}
        subtitle={
          editing
            ? `Editing routine for ${editing.assigneeName}`
            : modalMode === "template"
              ? "Save a reusable set of routine tasks to assign to staff later."
              : "Assign daily routine work to staff reporting under you."
        }
        maxWidth="2xl"
      >
        <form onSubmit={submitForm} className="space-y-4">
          {modalMode === "template" && (
            <label className="grid gap-1 text-xs font-semibold text-slate-600">
              Template name *
              <input
                type="text"
                required
                maxLength={100}
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="e.g. Morning Sales Routine"
                className={inputClass}
              />
            </label>
          )}

          {modalMode === "assign" && !editing && (
            <label className="grid gap-1 text-xs font-semibold text-slate-600">
              Use a saved template
              <select
                value={selectedSavedTemplateId}
                onChange={(e) => applySavedTemplate(e.target.value)}
                disabled={!data?.savedTemplates.length}
                className={inputClass}
              >
                <option value="">
                  {data?.savedTemplates.length ? "Start with blank tasks" : "No templates saved yet"}
                </option>
                {(data?.savedTemplates ?? []).map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name} · {template.tasks.length} task{template.tasks.length === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-600">Routine Tasks &amp; Times *</span>
              {!editing && (
                <button
                  type="button"
                  onClick={addTaskDraft}
                  disabled={form.tasks.length >= 50}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add task
                </button>
              )}
            </div>
            {form.tasks.map((task, index) => (
              <div key={task.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
                  <label className="grid gap-1 text-xs font-semibold text-slate-600">
                    Task {index + 1} title *
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={task.title}
                      onChange={(e) => updateTaskDraft(task.id, { title: e.target.value })}
                      placeholder="e.g. Check pending WhatsApp replies"
                      className={inputClass}
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-slate-600">
                    Reminder Time (IST)
                    <input
                      type="time"
                      value={task.dueTime}
                      onChange={(e) => updateTaskDraft(task.id, { dueTime: e.target.value })}
                      className={inputClass}
                    />
                  </label>
                  {!editing && form.tasks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeTaskDraft(task.id)}
                      aria-label={`Remove task ${index + 1}`}
                      className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold text-slate-600">
                    Category / Project
                    <input
                      type="text"
                      maxLength={150}
                      value={task.project}
                      onChange={(e) => updateTaskDraft(task.id, { project: e.target.value })}
                      placeholder="Optional (e.g. Marketing, Sales)"
                      className={inputClass}
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-slate-600">
                    Instructions / Details
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={task.description}
                      onChange={(e) => updateTaskDraft(task.id, { description: e.target.value })}
                      placeholder="Optional checklist or instructions..."
                      className={inputClass}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          {/* Schedule selector */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-600">Repeat Schedule</span>
            <div className="flex flex-wrap gap-2">
              {(["DAILY", "MON_SAT", "MON_FRI", "CUSTOM"] as RoutineSchedule[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, schedule: sc }))}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                    form.schedule === sc
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {SCHEDULE_LABELS[sc]}
                </button>
              ))}
            </div>
            {form.schedule === "CUSTOM" && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {DAY_LABELS.map((label, dow) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleDay(dow)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                      form.daysOfWeek.includes(dow)
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 bg-white text-slate-500",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Carry forward toggle */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <input
              type="checkbox"
              checked={form.carryForward}
              onChange={(e) => setForm((p) => ({ ...p, carryForward: e.target.checked }))}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
            />
            <span className="text-xs">
              <strong className="block text-slate-800">Auto-shift if unfinished</strong>
              <span className="text-slate-500">
                Keep showing this routine on future days until marked Done (otherwise it resets daily and records as Missed).
              </span>
            </span>
          </label>

          {/* Assignees (create mode only) */}
          {!editing && modalMode === "assign" && data && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">
                  Assign to staff ({form.assigneeIds.length} selected) *
                </span>
                {data.assignableStaff.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        assigneeIds:
                          p.assigneeIds.length === data.assignableStaff.length
                            ? []
                            : data.assignableStaff.map((u) => u.id),
                      }))
                    }
                    className="text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    {form.assigneeIds.length === data.assignableStaff.length ? "Clear all" : "Select all"}
                  </button>
                )}
              </div>
              <div className="grid max-h-44 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
                {data.assignableStaff.map((staff) => (
                  <label
                    key={staff.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition",
                      form.assigneeIds.includes(staff.id)
                        ? "border-indigo-300 bg-indigo-50 text-indigo-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={form.assigneeIds.includes(staff.id)}
                      onChange={() => toggleAssignee(staff.id)}
                      className="h-3.5 w-3.5 rounded accent-indigo-600"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      <strong className="block truncate">
                        {staff.name}
                        {staff.isSelf ? " (Me)" : ""}
                        {staff.onLeave ? " (On Leave)" : ""}
                      </strong>
                      <span className="text-[10px] text-slate-500">{formatRole(staff.role)}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {!editing && modalMode === "assign" && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <label className="flex cursor-pointer items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={saveAsTemplate}
                  onChange={(e) => {
                    setSaveAsTemplate(e.target.checked);
                    if (!e.target.checked) setTemplateName("");
                  }}
                  className="mt-0.5 h-4 w-4 rounded accent-indigo-600"
                />
                <span>
                  <strong className="block text-slate-800">Save this setup as a reusable template</strong>
                  <span className="text-slate-500">Use it later when assigning tasks to other staff.</span>
                </span>
              </label>
              {saveAsTemplate && (
                <label className="grid gap-1 text-xs font-semibold text-slate-600">
                  Template name *
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder="e.g. Morning Sales Routine"
                    className={inputClass}
                  />
                </label>
              )}
            </div>
          )}

          {formError && (
            <p role="alert" className="text-sm text-rose-600">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving…" : editing ? "Save Changes" : modalMode === "template" ? "Save Template" : "Create & Assign"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Complete with Optional Note Modal */}
      <Modal
        open={!!completing}
        onClose={() => {
          if (!busyId) setCompleting(null);
        }}
        title="Complete Routine Task"
        subtitle={completing ? `${completing.title} · ${completing.assigneeName}` : ""}
      >
        {completing && (
          <div className="space-y-4">
            <label className="grid gap-1 text-xs font-semibold text-slate-600">
              Remark / Proof note (optional)
              <textarea
                rows={3}
                maxLength={1000}
                value={completionNote}
                onChange={(e) => setCompletionNote(e.target.value)}
                placeholder="Optional note, count, or link..."
                className={inputClass}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompleting(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === completing.routineId}
                onClick={() => void completeEntry(completing, completionNote)}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busyId === completing.routineId ? "Saving…" : "Mark Completed"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
