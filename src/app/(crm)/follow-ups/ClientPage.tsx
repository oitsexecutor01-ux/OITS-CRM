"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";
import { RecordDataStatus } from "@/components/RecordDataStatus";
import { SearchableCompanySelect } from "@/components/SearchableCompanySelect";
import { PageHelp } from "@/components/PageHelp";
import { PlanLimitBanner, usePlanLimit } from "@/components/PlanLimitBanner";
import { FollowUpDetailsFields, followUpDetailsDraft } from "@/components/FollowUpDetailsFields";
import { FollowUpEditButton } from "@/components/FollowUpEditButton";
import { followUpTypeLabel, followUpPurposeLabel } from "@/lib/follow-up-details";
import { WORKFLOW_CHANGED } from "@/lib/workflow-calendar";
import { FollowUpReassign } from "@/components/FollowUpReassign";
import { FOLLOW_UP_SOURCES, FOLLOW_UP_SOURCE_LABELS, WORKFLOW_LABELS, followUpSourceLabel, type WorkflowStep } from "@/lib/workflow-calendar";

import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";
import { normalizePhone } from "@/lib/validators";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  CheckCircle2,
  Clock,
  CalendarClock,
  Building2,
  Kanban,
  Bell,
  Phone,
  MessageSquare,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { canEditWork, canManageAllWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { celebrate } from "@/lib/celebrate";
import { formatInTimezone, toIstDateTimeInput } from "@/lib/timezone";

type FollowUpContact = { id: string; name: string; phone: string | null; whatsappNumber: string | null };

interface FollowUpRow {
  id: string;
  title: string;
  notes?: string | null;
  dueAt: string;
  status: "PENDING" | "COMPLETED" | "SNOOZED" | "CANCELLED" | "NO_SHOW";
  type?: string; purpose?: string; purposeOther?: string | null; location?: string | null; endsAt?: string | null; expectedClosingDate?: string | null;
  workflowRecordId?: string | null;
  workflowStep?: string | null; workflowOriginStep?: string | null;
  sourceCampaign?: { id: string; name: string } | null;
  reminderMinutesBefore: number;
  company: { id: string; name: string; contacts?: FollowUpContact[] };
  contact?: FollowUpContact | null;
  enquiry?: { id: string; title: string; stage: string } | null;
  assignedTo: { id: string; name: string };
  updatedAt: string; canManage?: boolean; reassignMembers?: { id: string; name: string }[];
}

const FOLLOW_UP_DISPLAY_ORDER = [...FOLLOW_UP_SOURCES].reverse();
const STEP_PRIORITY = new Map<string, number>(FOLLOW_UP_DISPLAY_ORDER.map((step, index) => [step, index]));

const STEP_COLORS: Record<string, { badge: string; accent: string }> = {
  DATA: { badge: "border-blue-200 bg-blue-50 text-blue-700", accent: "#3b82f6" },
  CAMPAIGNS: { badge: "border-violet-200 bg-violet-50 text-violet-700", accent: "#8b5cf6" },
  LEADS: { badge: "border-orange-200 bg-orange-50 text-orange-700", accent: "#f97316" },
  ENQUIRY: { badge: "border-rose-200 bg-rose-50 text-rose-700", accent: "#f43f5e" },
  CLIENTS: { badge: "border-emerald-200 bg-emerald-50 text-emerald-700", accent: "#10b981" },
};
const GENERAL_COLOR = { badge: "border-slate-200 bg-slate-50 text-slate-600", accent: "#94a3b8" };

const VIEWS = [
  { key: "YESTERDAY", label: "Yesterday" },
  { key: "TODAY", label: "Today" },
  { key: "TOMORROW", label: "Tomorrow" },
  { key: "MISSED", label: "Missed" },
  { key: "ALL", label: "All" },
] as const;

export default function FollowUpsPage() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />}>
      <FollowUpsPageContent />
    </Suspense>
  );
}

function FollowUpsPageContent() {
  const searchParams = useSearchParams();
  const focusedFollowUpId = searchParams.get("followUpId");
  const [stepFilter, setStepFilter] = useState(searchParams.get("step") || "");
  const initialView = (searchParams.get("view") || "TODAY").toUpperCase();
  const { user } = useAuth();
  const canWrite = user ? hasUserPermission(user, "followups:write") : false;
  const canDelete = user ? hasUserPermission(user, "followups:delete") : false;
  const limit = usePlanLimit("FollowUp");

  const [view, setView] = useState(initialView);
  const [assignedToId, setAssignedToId] = useState("");
  const [search, setSearch] = useState("");
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionError, setActionError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);

  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [enquiries, setEnquiries] = useState<
    { id: string; title: string; companyId: string }[]
  >([]);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [details, setDetails] = useState(() => followUpDetailsDraft());
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [enquiryId, setEnquiryId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState(5);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Reschedule modal
  const [rescheduleTarget, setRescheduleTarget] = useState<FollowUpRow | null>(null);
  const [rescheduleAssignee, setRescheduleAssignee] = useState("");
  const [rescheduling, setRescheduling] = useState(false);
  const [rescheduleError, setRescheduleError] = useState("");
  const [newDueAt, setNewDueAt] = useState("");
  const [newReminderMins, setNewReminderMins] = useState(5);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<FollowUpRow | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadFollowUps = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (stepFilter) params.set("step", stepFilter);
      params.set("view", view);
      if (assignedToId) params.set("assignedToId", assignedToId);
      const res = await fetch(`/api/follow-ups?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load follow-ups.");
      setLoadError("");
      setFollowUps(json.followUps || []);
      setNowMs(Date.now());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load follow-ups.");
    } finally {
      setLoading(false);
    }
  }, [view, assignedToId, stepFilter]);
  useLiveRefresh(["follow-ups", "team"], () => loadFollowUps());


  useEffect(() => {
    void Promise.resolve().then(() => loadFollowUps());
  }, [loadFollowUps]);

  useEffect(() => {
    Promise.all([
      fetch("/api/companies").then((r) => (r.ok ? r.json() : { companies: [] })),
      fetch("/api/enquiries").then((r) => (r.ok ? r.json() : { enquiries: [] })),
      fetch("/api/users").then((r) => (r.ok ? r.json() : { users: [] })),
    ])
      .then(([cData, eData, uData]) => {
        setCompanies(cData.companies || []);
        setEnquiries(eData.enquiries || []);
        setStaff(uData.users || []);
      })
      .catch(() => {});
  }, []);

  const filteredEnquiries = companyId
    ? enquiries.filter((e) => e.companyId === companyId)
    : [];

  const openCreate = () => {
    setDetails(followUpDetailsDraft());
    setTitle("");
    setNotes("");
    setCompanyId("");
    setEnquiryId("");
    setAssigneeId(user?.id || "");
    setDueAt(toIstDateTimeInput(new Date(Date.now() + 60 * 60 * 1000)));
    setReminderMinutesBefore(5);
    setFormError(null);
    setCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (details.endsAt && details.endsAt <= dueAt) {
      setFormError("End time must be after the start time.");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/follow-ups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...details,
          title,
          notes: notes || null,
          dueAt,
          reminderMinutesBefore,
          companyId,
          enquiryId: enquiryId || null,
          assignedToId: assigneeId || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(json.error || "Failed to create follow-up.");
        return;
      }
      setCreateOpen(false);
      window.dispatchEvent(new Event(WORKFLOW_CHANGED));
      loadFollowUps();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateFollowUp = async (id: string, body: Record<string, unknown>, onError?: (message: string) => void) => {
    setActionError("");
    try {
      const res = await fetch(`/api/follow-ups/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update follow-up.");
      if (body.action === "COMPLETE") celebrate("follow-up");
      window.dispatchEvent(new Event(WORKFLOW_CHANGED));
      await loadFollowUps();
      return true;
    } catch (error) { const message = error instanceof Error ? error.message : "Unable to update follow-up."; setActionError(message); onError?.(message); return false; }
  };
  const handleComplete = (id: string) => updateFollowUp(id, { action: "COMPLETE" });
  const handleSnooze = (id: string, snoozeMinutes: number) => updateFollowUp(id, { action: "SNOOZE", snoozeMinutes });

  const handleDelete = async () => {
    if (!deleteTarget || deletingBusy) return;
    setDeletingBusy(true);
    setActionError("");
    try {
      const res = await fetch(`/api/follow-ups/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to delete follow-up.");
      setDeleteTarget(null);
      window.dispatchEvent(new Event(WORKFLOW_CHANGED));
      await loadFollowUps();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to delete follow-up.");
      setDeleteTarget(null);
    } finally {
      setDeletingBusy(false);
    }
  };

  const openReschedule = (item: FollowUpRow) => {
    setRescheduleTarget(item);
    setRescheduleAssignee(item.assignedTo.id);
    setRescheduleError("");
    setNewDueAt(toIstDateTimeInput(item.dueAt));
    setNewReminderMins(item.reminderMinutesBefore);
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || rescheduling) return;
    setRescheduling(true); setRescheduleError("");
    try {
      const saved = await updateFollowUp(rescheduleTarget.id, {
        action: "RESCHEDULE", newDueAt, reminderMinutesBefore: newReminderMins,
        assignedToId: rescheduleAssignee, version: rescheduleTarget.updatedAt,
      }, setRescheduleError);
      if (saved) setRescheduleTarget(null);
    } finally { setRescheduling(false); }
  };

  const visibleRows = followUps.filter(row => (!focusedFollowUpId || row.id === focusedFollowUpId) && matchesSearch(search, row.title, followUpSourceLabel(row), row.sourceCampaign?.name, row.notes, row.company.name, row.enquiry?.title, row.assignedTo.name, row.status, row.dueAt, followUpTypeLabel(row.type), followUpPurposeLabel(row.purpose, row.purposeOther), row.location)).sort((a, b) => {
    const aPriority = STEP_PRIORITY.get(a.workflowOriginStep || a.workflowStep || "") ?? FOLLOW_UP_DISPLAY_ORDER.length;
    const bPriority = STEP_PRIORITY.get(b.workflowOriginStep || b.workflowStep || "") ?? FOLLOW_UP_DISPLAY_ORDER.length;
    return aPriority - bPriority || new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime() || a.id.localeCompare(b.id);
  });

  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Workflow step
        <select aria-label="Filter by workflow step" value={stepFilter} onChange={e => setStepFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
          <option value="">All steps</option>{FOLLOW_UP_DISPLAY_ORDER.map(step => <option key={step} value={step}>{FOLLOW_UP_SOURCE_LABELS[step]}</option>)}
        </select>
      </label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Follow-up Management<PageHelp page="follow-ups" /></h1>
          <p className="text-sm text-slate-500">
            Track daily follow-ups in IST (UTC+05:30) linked to companies and enquiries.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            disabled={limit.atLimit}
            title={limit.limitTitle}
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 transition"
          >
            <Plus className="h-4 w-4" />
            Schedule Follow-up
          </button>
        )}
      </div>

      <PlanLimitBanner {...limit} resource="FollowUp" />

      {/* Views + Staff Filter */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => setView(v.key)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                view === v.key
                  ? v.key === "MISSED"
                    ? "bg-rose-600 text-white"
                    : "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        <select
          value={assignedToId}
          onChange={(e) => setAssignedToId(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Staff</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <SearchBox value={search} onChange={setSearch} label="Search follow-ups" placeholder="Title, company, enquiry or staff…" />
      <div aria-label="Follow-up step colors" className="flex flex-wrap gap-2">
        {FOLLOW_UP_DISPLAY_ORDER.map(step => <span key={step} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${STEP_COLORS[step].badge}`}>
          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: STEP_COLORS[step].accent }} />
          {FOLLOW_UP_SOURCE_LABELS[step]}
        </span>)}
      </div>

      {focusedFollowUpId && <Link href="/follow-ups?view=ALL" className="inline-flex text-sm font-semibold text-indigo-600 hover:underline">← View all follow-ups</Link>}
      {actionError && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{actionError}</p>}
      {loadError && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{loadError} <button type="button" onClick={() => { void loadFollowUps(); }} className="font-semibold underline">Retry</button></p>}
      {loadError ? null : loading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      ) : visibleRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <CalendarClock className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            No follow-ups in {VIEWS.find((v) => v.key === view)?.label || view}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRows.map((item) => {
            const contact = item.contact || item.company.contacts?.[0];
            const phone = normalizePhone(contact?.phone || contact?.whatsappNumber);
            const whatsapp = normalizePhone(contact?.whatsappNumber || contact?.phone);
            const canCall = /^[1-9]\d{6,14}$/.test(phone);
            const canWhatsApp = /^[1-9]\d{6,14}$/.test(whatsapp);
            const contactName = contact?.name || item.company.name;
            const stepColor = STEP_COLORS[item.workflowOriginStep || item.workflowStep || ""] || GENERAL_COLOR;
            const isOverdue =
              ["PENDING", "SNOOZED"].includes(item.status) && new Date(item.dueAt).getTime() < nowMs;
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-l-4 border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center"
                style={{ borderLeftColor: stepColor.accent }}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-slate-900">{item.title}</span>
                    <RecordDataStatus step={item.workflowStep} recordId={item.workflowRecordId} />
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        item.status === "COMPLETED"
                          ? "bg-emerald-50 text-emerald-700"
                          : isOverdue
                          ? "bg-rose-50 text-rose-700"
                          : item.status === "SNOOZED"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-indigo-50 text-indigo-700"
                      }`}
                    >
                      {item.status === "COMPLETED"
                        ? "Completed"
                        : isOverdue
                        ? "Overdue"
                        : item.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-lg border px-2 py-1 font-semibold ${stepColor.badge}`}>Created in: {followUpSourceLabel(item)}</span>
                    {item.sourceCampaign && <Link href={`/campaigns/${item.sourceCampaign.id}`} className="font-semibold text-indigo-600 hover:underline">{item.sourceCampaign.name}</Link>}
                    {item.workflowStep && item.workflowOriginStep && item.workflowStep !== item.workflowOriginStep && !(item.workflowOriginStep === "CAMPAIGNS" && item.workflowStep === "DATA") && <span className="text-slate-500">Current step: {WORKFLOW_LABELS[item.workflowStep as WorkflowStep] || item.workflowStep}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    <Link
                      href={`/companies/${item.company.id}`}
                      className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      {item.company.name}
                    </Link>
                    {item.enquiry && (
                      <Link
                        href={`/enquiries/${item.enquiry.id}`}
                        className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-indigo-600"
                      >
                        <Kanban className="h-3.5 w-3.5" />
                        {item.enquiry.title}
                      </Link>
                    )}
                    <span>Assigned: {item.assignedTo.name}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {formatInTimezone(item.dueAt)} IST
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Bell className="h-3.5 w-3.5 text-slate-400" />
                      Reminder {item.reminderMinutesBefore}m before
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-indigo-700">{followUpTypeLabel(item.type)} · {followUpPurposeLabel(item.purpose, item.purposeOther)}</p>
                  {item.location && <p className="break-all text-xs text-slate-600">Location / link: {item.location}</p>}
                  {item.expectedClosingDate && <p className="text-xs text-slate-500">Expected Closing Date: {item.expectedClosingDate.split("-").reverse().join("/")}</p>}
                  {item.endsAt && <p className="text-xs text-slate-500">End: {formatInTimezone(item.endsAt)} IST</p>}
                  {item.notes && <p className="text-xs text-slate-500">{item.notes}</p>}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {contact && <span className="text-xs text-slate-500">{contact.name}</span>}
                    <a href={canCall ? `tel:+${phone}` : undefined} aria-label={`Call ${contactName}`} aria-disabled={!canCall}
                      title={canCall ? `Call +${phone}` : "No valid phone number saved"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
                      <Phone className="h-3.5 w-3.5" />Call
                    </a>
                    <a href={canWhatsApp ? `https://wa.me/${whatsapp}` : undefined} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${contactName}`} aria-disabled={!canWhatsApp}
                      title={canWhatsApp ? `WhatsApp +${whatsapp}` : "No valid WhatsApp number saved"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
                      <MessageSquare className="h-3.5 w-3.5" />WhatsApp
                    </a>
                  </div>
                </div>

                {(canWrite || canDelete) && (item.canManage ?? canEditWork(user, item.assignedTo.id)) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canWrite && (
                      <FollowUpEditButton item={item} onSaved={() => { void loadFollowUps(); }} />
                    )}
                    {canWrite && ["PENDING", "SNOOZED"].includes(item.status) && (
                      <>
                        <FollowUpReassign item={item} onUpdated={() => { void loadFollowUps(); }} />
                        <button
                          type="button"
                          onClick={() => handleComplete(item.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Complete
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSnooze(item.id, 30)}
                          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Snooze 30m
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSnooze(item.id, 1440)}
                          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          +1 Day
                        </button>
                        <button type="button" onClick={() => { if (window.confirm("Cancel this follow-up?")) void updateFollowUp(item.id, { action: "CANCEL" }); }} className="rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700">Cancel follow-up</button>
                        <button
                          type="button"
                          onClick={() => openReschedule(item)}
                          className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          Reschedule
                        </button>
                      </>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Follow-up Modal */}
      <Modal
        open={createOpen}
        onClose={() => { if (!submitting) setCreateOpen(false); }}
        title="Schedule Follow-up (IST)"
        subtitle="Creates a server-side reminder automatically."
        maxWidth="2xl"
      >
        <form onSubmit={handleCreate} className="min-w-0 space-y-4 whitespace-normal text-left">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Follow up on CRM proposal"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <FollowUpDetailsFields value={details} onChange={setDetails} startTime={{ value: dueAt, onChange: setDueAt }} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SearchableCompanySelect key={createOpen ? "open" : "closed"} companies={companies} value={companyId} disabled={submitting} onChange={cid => {
              setCompanyId(cid);
              setEnquiryId("");
            }} />
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Enquiry (Optional)
              </label>
              <select
                value={enquiryId}
                onChange={(e) => setEnquiryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">No linked enquiry</option>
                {filteredEnquiries.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Reminder Before
              </label>
              <select
                value={reminderMinutesBefore}
                onChange={(e) => setReminderMinutesBefore(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value={5}>5 min (Default)</option>
                <option value={10}>10 min</option>
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={60}>1 hour</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Assign To</label>
            <select
              value={assigneeId}
                disabled={!canManageAllWork(user)}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>
          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Saving..." : "Create Follow-up"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => { if (!rescheduling) setRescheduleTarget(null); }}
        title="Reschedule Follow-up"
        subtitle={rescheduleTarget?.title}
      >
        <form onSubmit={handleReschedule} className="space-y-4">
          <fieldset disabled={rescheduling} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-700">Reassign To
            <select required value={rescheduleAssignee} disabled={rescheduling || !rescheduleTarget?.reassignMembers?.length} onChange={event => setRescheduleAssignee(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm disabled:opacity-60">
              <option value={rescheduleTarget?.assignedTo.id}>{rescheduleTarget?.assignedTo.name} (Current)</option>
              {rescheduleTarget?.reassignMembers?.filter(member => member.id !== rescheduleTarget.assignedTo.id).map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select>
          </label>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              New Start time (IST)
            </label>
            <input
              type="datetime-local"
              value={newDueAt}
              onChange={(e) => setNewDueAt(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Reminder Before
            </label>
            <select
              value={newReminderMins}
              onChange={(e) => setNewReminderMins(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            >
              <option value={5}>5 min (Default)</option>
              <option value={10}>10 min</option>
              <option value={15}>15 min</option>
              <option value={30}>30 min</option>
              <option value={60}>1 hour</option>
            </select>
          </div>
          </fieldset>
          {rescheduleError && <p role="alert" className="text-sm text-rose-600">{rescheduleError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={rescheduling}
              onClick={() => setRescheduleTarget(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rescheduling}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              {rescheduling ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleteTarget}
        onClose={() => { if (!deletingBusy) setDeleteTarget(null); }}
        title="Delete Follow-up"
        subtitle={deleteTarget?.title}
      >
        <p className="text-sm text-slate-600">
          Delete <span className="font-semibold text-slate-900">{deleteTarget?.title}</span>? This will permanently remove the follow-up and its reminders.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={deletingBusy}
            onClick={() => setDeleteTarget(null)}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deletingBusy}
            onClick={() => void handleDelete()}
            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {deletingBusy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
