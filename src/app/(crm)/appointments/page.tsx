"use client";
import { WORKFLOW_STEPS, WORKFLOW_LABELS } from "@/lib/workflow-calendar";

import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  Calendar,
  Phone,
  Video,
  Download,
  CheckCircle2,
  Globe,
  Building2,
  ChevronLeft,
  ChevronRight,
  UserRoundCog,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { canEditWork, canManageAllWork } from "@/lib/work-permissions";
import { hasPermission } from "@/lib/rbac";
import {
  DEFAULT_TIMEZONE,
  INTERNATIONAL_TIMEZONES,
  formatInTimezone,
  formatIstTime,
  getIstDateKey,
  parseIstDateTime,
  toIstDateTimeInput,
} from "@/lib/timezone";

interface AppointmentRow {
  id: string;
  title: string;
  type: "MEETING" | "CALL";
  description?: string | null;
  location?: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  contactTimezone?: string | null;
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  reminderMinutesBefore: number;
  company: { id: string; name: string };
  enquiry?: { id: string; title: string } | null;
  contact?: { id: string; name: string } | null;
  assignedStaff: { id: string; name: string };
  canManage?: boolean;
  reassignMembers?: { id: string; name: string }[];
}

export default function AppointmentsPage() {
  const searchParams = useSearchParams();
  const [stepFilter, setStepFilter] = useState(searchParams.get("step") || "");
  const initialView = (searchParams.get("view") || "TODAY").toUpperCase();
  const { user } = useAuth();
  const canWrite = user ? hasPermission(user.role, "appointments:write") : false;

  const [view, setView] = useState<"YESTERDAY" | "TODAY" | "TOMORROW" | "CALENDAR" | "ALL">(
    initialView === "ALL"
      ? "ALL"
      : initialView === "CALENDAR"
      ? "CALENDAR"
      : initialView === "YESTERDAY"
      ? "YESTERDAY"
      : initialView === "TOMORROW"
      ? "TOMORROW"
      : "TODAY"
  );
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  const [search, setSearch] = useState("");
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [enquiries, setEnquiries] = useState<
    { id: string; title: string; companyId: string }[]
  >([]);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"MEETING" | "CALL">("MEETING");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [contactTimezone, setContactTimezone] = useState("");
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState(5);
  const [companyId, setCompanyId] = useState("");
  const [enquiryId, setEnquiryId] = useState("");
  const [assignedStaffId, setAssignedStaffId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [reassigning, setReassigning] = useState<AppointmentRow | null>(null);
  const [nextStaffId, setNextStaffId] = useState("");
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [savingReassignment, setSavingReassignment] = useState(false);

  const loadAppointments = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (stepFilter) params.set("step", stepFilter);
      if (view === "CALENDAR") {
        params.set("month", monthCursor);
      } else {
        params.set("view", view);
      }
      const res = await fetch(`/api/appointments?${params.toString()}`);
      const json = await res.json();
      setAppointments(json.appointments || []);
    } finally {
      setLoading(false);
    }
  }, [view, monthCursor, stepFilter]);

  const saveReassignment = async () => {
    if (!reassigning || !nextStaffId || savingReassignment) return;
    setSavingReassignment(true);
    setReassignError(null);
    try {
      const response = await fetch(`/api/appointments/${reassigning.id}/reassign`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignedStaffId: nextStaffId, currentStaffId: reassigning.assignedStaff.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to reassign appointment.");
      setReassigning(null);
      await loadAppointments();
    } catch (error) {
      setReassignError(error instanceof Error ? error.message : "Failed to reassign appointment.");
    } finally {
      setSavingReassignment(false);
    }
  };

  useEffect(() => {
    void Promise.resolve().then(() => loadAppointments());
  }, [loadAppointments]);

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

  const openCreate = () => {
    const start = new Date(Date.now() + 60 * 60 * 1000);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    const firstCompanyId = companies[0]?.id || "";
    setTitle("");
    setType("MEETING");
    setDescription("");
    setLocation("");
    setStartsAt(toIstDateTimeInput(start));
    setEndsAt(toIstDateTimeInput(end));
    setContactTimezone("");
    setReminderMinutesBefore(5);
    setCompanyId(firstCompanyId);
    setEnquiryId("");
    setAssignedStaffId(user?.id || "");
    setFormError(null);
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          type,
          description: description || null,
          location: location || null,
          startsAt,
          endsAt,
          timezone: DEFAULT_TIMEZONE,
          contactTimezone: contactTimezone || null,
          reminderMinutesBefore,
          companyId,
          enquiryId: enquiryId || null,
          assignedStaffId: assignedStaffId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to schedule appointment.");
        return;
      }
      setModalOpen(false);
      loadAppointments();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateStatus = async (id: string, status: AppointmentRow["status"]) => {
    await fetch(`/api/appointments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    loadAppointments();
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = monthCursor.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMonthCursor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  // Build calendar days for monthCursor
  const [calYear, calMonth] = monthCursor.split("-").map(Number);
  const firstDayOfMonth = new Date(calYear, calMonth - 1, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const calendarCells = Array.from({ length: firstDayOfMonth + daysInMonth }, (_, idx) => {
    if (idx < firstDayOfMonth) return null;
    const day = idx - firstDayOfMonth + 1;
    const key = `${calYear}-${String(calMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { day, key };
  });

  const filteredEnquiries = companyId
    ? enquiries.filter((e) => e.companyId === companyId)
    : enquiries;

  const visibleRows = appointments.filter(row => matchesSearch(search, row.title, row.description, row.location, row.company.name, row.contact?.name, row.enquiry?.title, row.assignedStaff.name, row.status, row.startsAt));

  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Workflow step
        <select aria-label="Filter by workflow step" value={stepFilter} onChange={e => setStepFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
          <option value="">All steps</option>{WORKFLOW_STEPS.map(step => <option key={step} value={step}>{WORKFLOW_LABELS[step]}</option>)}
        </select>
      </label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Appointments</h1>
          <p className="text-sm text-slate-500">
            Schedule calls and meetings in IST with international timezone preview and calendar export.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            disabled={companies.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
          >
            <Plus className="h-4 w-4" />
            Schedule Appointment
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {(["YESTERDAY", "TODAY", "TOMORROW", "ALL", "CALENDAR"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                view === v
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {v === "CALENDAR"
                ? "Calendar View"
                : v.charAt(0) + v.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {view === "CALENDAR" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-slate-800">{monthCursor} (IST)</span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <SearchBox value={search} onChange={setSearch} label="Search appointments" placeholder="Title, company, contact, location or staff…" />

      {loading ? (
        <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      ) : view === "CALENDAR" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-500">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-2.5">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {calendarCells.map((cell, i) => {
              if (!cell) {
                return <div key={`empty-${i}`} className="min-h-24 bg-slate-50/40" />;
              }
              const dayItems = visibleRows.filter(
                (a) => getIstDateKey(new Date(a.startsAt)) === cell.key
              );
              return (
                <div key={cell.key} className="min-h-24 p-2">
                  <div className="text-xs font-semibold text-slate-500">{cell.day}</div>
                  <div className="mt-1 space-y-1">
                    {dayItems.map((appt) => (
                      <div
                        key={appt.id}
                        className="rounded-md bg-indigo-50 px-1.5 py-1 text-[11px] font-medium text-indigo-800 truncate"
                        title={`${formatIstTime(appt.startsAt)} — ${appt.title} (${appt.company.name})`}
                      >
                        {formatIstTime(appt.startsAt)} {appt.title}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <Calendar className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">No appointments scheduled</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRows.map((appt) => (
            <div
              key={appt.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                    {appt.type === "CALL" ? (
                      <Phone className="h-3 w-3" />
                    ) : (
                      <Video className="h-3 w-3" />
                    )}
                    {appt.type}
                  </span>
                  <span className="text-base font-bold text-slate-900">{appt.title}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      appt.status === "COMPLETED"
                        ? "bg-emerald-50 text-emerald-700"
                        : appt.status === "CANCELLED"
                        ? "bg-slate-100 text-slate-500"
                        : "bg-sky-50 text-sky-700"
                    }`}
                  >
                    {appt.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <Link
                    href={`/companies/${appt.company.id}`}
                    className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    {appt.company.name}
                  </Link>
                  {appt.enquiry && <span>Enquiry: {appt.enquiry.title}</span>}
                  <span>Staff: {appt.assignedStaff.name}</span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                  <span className="font-semibold">
                    {formatInTimezone(appt.startsAt, DEFAULT_TIMEZONE)} –{" "}
                    {formatIstTime(appt.endsAt)} IST
                  </span>
                  {appt.contactTimezone && appt.contactTimezone !== DEFAULT_TIMEZONE && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      <Globe className="h-3 w-3" />
                      Contact TZ ({appt.contactTimezone}):{" "}
                      {formatInTimezone(appt.startsAt, appt.contactTimezone)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canWrite && !!appt.reassignMembers?.length && appt.status === "SCHEDULED" && (
                  <button type="button" onClick={() => { setReassigning(appt); setNextStaffId(""); setReassignError(null); }}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50">
                    <UserRoundCog className="h-3.5 w-3.5" /> Reassign
                  </button>
                )}
                <a
                  href={`/api/appointments/${appt.id}/ics`}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export .ics
                </a>
                {canWrite && (appt.canManage ?? canEditWork(user, appt.assignedStaff.id)) && appt.status === "SCHEDULED" && (
                  <>
                    <button
                      type="button"
                      onClick={() => updateStatus(appt.id, "COMPLETED")}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Complete
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStatus(appt.id, "CANCELLED")}
                      className="rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!reassigning} onClose={() => { if (!savingReassignment) setReassigning(null); }} title="Reassign Appointment" maxWidth="md">
        <form onSubmit={event => { event.preventDefault(); void saveReassignment(); }} className="space-y-4">
          <p className="text-sm text-slate-600">{reassigning?.title} · Currently assigned to <strong>{reassigning?.assignedStaff.name}</strong></p>
          <label className="block text-sm font-medium text-slate-700">
            Assign to
            <select required value={nextStaffId} onChange={event => setNextStaffId(event.target.value)} disabled={savingReassignment}
              className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2">
              <option value="">Select team member</option>
              {reassigning?.reassignMembers?.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-slate-500">The appointment and its reminder will move to the selected member.</p>
          {reassignError && <p role="alert" className="text-sm text-rose-600">{reassignError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={savingReassignment} onClick={() => setReassigning(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={!nextStaffId || savingReassignment} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingReassignment ? "Reassigning..." : "Save Reassignment"}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Schedule Appointment (IST)"
        subtitle="Default timezone is IST (Asia/Kolkata). Optionally select an international contact timezone."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Title *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Demo & Scope Walkthrough"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "MEETING" | "CALL")}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="MEETING">Meeting</option>
                <option value="CALL">Call</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
              <select
                value={companyId}
                onChange={(e) => {
                  setCompanyId(e.target.value);
                  setEnquiryId("");
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              >
                <option value="">Select company</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Enquiry (optional)
              </label>
              <select
                value={enquiryId}
                onChange={(e) => setEnquiryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">None</option>
                {filteredEnquiries.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Start (IST) *
              </label>
              <input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                End (IST) *
              </label>
              <input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                International Contact Timezone
              </label>
              <select
                value={contactTimezone}
                onChange={(e) => setContactTimezone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Same as IST (Local)</option>
                {INTERNATIONAL_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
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

          {contactTimezone && startsAt && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
              <strong>Timezone Preview:</strong>{" "}
              {formatInTimezone(parseIstDateTime(startsAt), DEFAULT_TIMEZONE)} IST ={" "}
              <strong>
                {formatInTimezone(parseIstDateTime(startsAt), contactTimezone)}
              </strong>{" "}
              ({contactTimezone})
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Assigned Staff
              </label>
              <select
                value={assignedStaffId}
                disabled={!canManageAllWork(user)}
                onChange={(e) => setAssignedStaffId(e.target.value)}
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Location / Meeting Link
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Google Meet / Office"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>

          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Scheduling..." : "Schedule Appointment"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
