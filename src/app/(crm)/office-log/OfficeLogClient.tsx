"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  IndianRupee,
  LogOut,
  MapPin,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { attendanceDate, canReadTeamAttendance } from "@/lib/attendance";
import { cn } from "@/lib/utils";

type DayStatus = "complete" | "in_progress" | "attention" | "absent";
type TabId = "staff" | "sales" | "ops" | "finance";
type StaffFilter =
  | "all"
  | "complete"
  | "in_progress"
  | "attention"
  | "absent"
  | "late"
  | "not_logged_off"
  | "no_log";

interface StaffRow {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    department: string;
  };
  dayStatus: DayStatus;
  attendance: {
    checkInAt: string;
    checkOutAt: string | null;
    isLate: boolean;
    lateMinutes: number;
    lateReason: string;
    isEarlyCheckout: boolean;
    earlyCheckoutMinutes: number;
    earlyCheckoutReason: string;
    geofenceStatus: "office" | "custom" | "exempt" | "outside" | "none";
    distanceFromTargetMeters: number | null;
    tomorrowPriority: string;
  } | null;
  tasks: {
    total: number;
    completed: number;
    pending: number;
    minutes: number;
    items: Array<{
      id: string;
      title: string;
      project: string;
      priority: string;
      status: string;
      dueDate: string | null;
    }>;
    updates: Array<{
      id: string;
      taskId: string;
      taskTitle: string;
      fromStatus: string;
      status: string;
      details: string;
      minutes: number;
      blockers: string;
      nextPlan: string;
      createdAt: string;
    }>;
  };
  dailyLogs: {
    count: number;
    minutes: number;
    pendingApproval: number;
    blocked: number;
    approved: number;
    completed: number;
    items: Array<{
      id: string;
      title: string;
      project: string;
      details: string;
      status: string;
      minutes: number;
      pendingWork: string;
      blockers: string;
      nextPlan: string;
      reviewRemark: string;
      startedAt: string | null;
      approvedAt: string | null;
      updatedAt: string;
    }>;
  };
  blockers: string[];
  followUps: { total: number; completed: number; pending: number };
  reminders: { total: number; completed: number; pending: number };
  appointments: { total: number };
  sales: {
    activities: number;
    leads: number;
    enquiries: number;
    quotations: number;
    quotationAmount: number;
    receipts: number;
    receiptAmount: number;
  };
  finance: {
    expenseCount: number;
    expenseTotal: number;
    walletBalance: number;
  };
}

interface OfficeLogData {
  date: string;
  today: string;
  summary: {
    totalStaff: number;
    present: number;
    absent: number;
    late: number;
    loggedOff: number;
    activeNow: number;
    dailyLogsSubmitted: number;
    dailyLogsPendingApproval: number;
    dailyLogsBlocked: number;
    tasksTotal: number;
    tasksCompleted: number;
    tasksPending: number;
    taskUpdatesCount: number;
    followUpsTotal: number;
    followUpsCompleted: number;
    followUpsPending: number;
    remindersTotal: number;
    remindersPending: number;
    appointmentsTotal: number;
    leadsCount: number;
    enquiriesCount: number;
    quotationsCount: number;
    quotationsAmount: number;
    receiptsCount: number;
    receiptsAmount: number;
    activitiesCount: number;
    handoffsCount: number;
    whatsAppCount: number;
    aiCallsCount: number;
    pendingAiCount: number;
    productionCount: number;
    expensesCount: number;
    expensesTotal: number;
    allocationsTotal: number;
  };
  staffRows: StaffRow[];
  salesActivity: {
    followUps: Array<{ id: string; title: string; companyName: string; status: string; dueAt: string; assignedTo: string }>;
    reminders: Array<{ id: string; title: string; companyName: string; status: string; remindAt: string; assignedTo: string }>;
    appointments: Array<{ id: string; title: string; companyName: string; status: string; startsAt: string; assignedTo: string }>;
    leads: Array<{ id: string; companyName: string; contactName: string; source: string; status: string; assignedTo: string; createdAt: string }>;
    enquiries: Array<{ id: string; title: string; companyName: string; stage: string; quotedAmount: number | null; owner: string; createdAt: string }>;
    quotations: Array<{ id: string; quoteRef: string; companyName: string; amount: number; currency: string; status: string; createdBy: string; createdAt: string }>;
    receipts: Array<{ id: string; receiptNumber: string; companyName: string; amount: number; currency: string; paymentMode: string; recordedBy: string; receivedAt: string }>;
  };
  opsActivity: {
    handoffs: Array<{ id: string; companyName: string; agreedScope: string; status: string; owner: string; targetDeliveryDate: string | null }>;
    whatsApp: Array<{ id: string; senderName: string; phone: string; lastMessageAt: string; preview: string; owner: string; needsReply: boolean }>;
    aiCalls: Array<{ id: string; phone: string; direction: string; status: string; durationSeconds: number | null; summary: string; outcome: string; initiatedBy: string; createdAt: string }>;
    pendingAi: Array<{ id: string; channel: string; senderName: string; phone: string; summary: string; status: string; createdAt: string }>;
    production: Array<{ id: string; batchCode: string; productName: string; quantity: number; unit: string; status: string; assignedLine: string; dueDate: string | null }>;
  };
  staffFinance: {
    expenses: Array<{ id: string; staffName: string; category: string; amount: number; expenseDate: string; note: string; hasBill: boolean }>;
    allocations: Array<{ id: string; staffName: string; allocatedBy: string; amount: number; purpose: string; allocationDate: string }>;
  };
}

function shiftDate(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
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

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) return `${rem}m`;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

function workedMinutes(checkInAt: string, checkOutAt: string | null, isToday: boolean): number | null {
  const startMs = new Date(checkInAt).getTime();
  if (!Number.isFinite(startMs)) return null;
  const endMs = checkOutAt ? new Date(checkOutAt).getTime() : isToday ? Date.now() : NaN;
  if (!Number.isFinite(endMs) || endMs < startMs) return null;
  return Math.floor((endMs - startMs) / 60_000);
}

function statusPill(status: string) {
  const s = status.toUpperCase();
  if (["COMPLETED", "APPROVED", "WON", "RECEIVED", "PAID", "COMPLETE"].includes(s)) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (["BLOCKED", "ATTENTION", "LOST", "OVERDUE", "CANCELLED"].includes(s)) {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (["PENDING_APPROVAL", "PENDING", "SNOOZED", "IN_PROGRESS"].includes(s)) {
    return "bg-amber-50 text-amber-700 border-amber-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function formatStatusLabel(status: string) {
  return status
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function geofenceBadge(status: NonNullable<StaffRow["attendance"]>["geofenceStatus"], dist: number | null) {
  switch (status) {
    case "office":
      return { text: dist !== null ? `Office (${dist}m)` : "Office", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "custom":
      return { text: dist !== null ? `Assigned (${dist}m)` : "Assigned", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
    case "exempt":
      return { text: "Exempt", cls: "bg-slate-100 text-slate-600 border-slate-200" };
    case "outside":
      return { text: dist !== null ? `Outside (${dist}m)` : "Outside", cls: "bg-rose-50 text-rose-700 border-rose-200" };
    default:
      return null;
  }
}

export default function OfficeLogClient() {
  const { user } = useAuth();
  const canView = !!user && canReadTeamAttendance(user);
  const todayDefault = useMemo(() => attendanceDate(), []);
  const [date, setDate] = useState(todayDefault);
  const [data, setData] = useState<OfficeLogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("staff");
  const [staffFilter, setStaffFilter] = useState<StaffFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(
    async (background = false) => {
      if (!canView) return;
      const reqId = ++seqRef.current;
      if (background) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetch(`/api/office-log?date=${encodeURIComponent(date)}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (reqId !== seqRef.current) return;
        if (!res.ok) throw new Error(json?.error || "Unable to load Office Log.");
        setData(json as OfficeLogData);
        setError(null);
      } catch (err) {
        if (reqId !== seqRef.current) return;
        if (!background) {
          setData(null);
          setError(err instanceof Error ? err.message : "Unable to load Office Log.");
        }
      } finally {
        if (reqId === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canView, date],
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

  useLiveRefresh(
    [
      "attendance",
      "tasks",
      "daily-logs",
      "follow-ups",
      "reminders",
      "leads",
      "enquiries",
      "receipts",
      "quotations",
      "handoffs",
      "whatsapp",
      "team",
    ],
    () => load(true),
    canView,
  );

  const filteredStaff = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.staffRows.filter((row) => {
      if (q) {
        const hay = `${row.user.name} ${row.user.email} ${row.user.role} ${row.user.department}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      switch (staffFilter) {
        case "complete":
          return row.dayStatus === "complete";
        case "in_progress":
          return row.dayStatus === "in_progress";
        case "attention":
          return row.dayStatus === "attention";
        case "absent":
          return !row.attendance;
        case "late":
          return !!row.attendance?.isLate;
        case "not_logged_off":
          return !!row.attendance && !row.attendance.checkOutAt;
        case "no_log":
          return row.dailyLogs.count === 0;
        default:
          return true;
      }
    });
  }, [data, query, staffFilter]);

  const selectedStaff = useMemo(() => {
    if (!data || !selectedStaffId) return null;
    return data.staffRows.find((r) => r.user.id === selectedStaffId) ?? null;
  }, [data, selectedStaffId]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-5 w-5" />
          Admin Access Required
        </div>
        <p className="mt-2 text-sm text-amber-800">
          Office Log is available only to admins, leadership, HR, and managers.
        </p>
      </div>
    );
  }

  const today = data?.today ?? todayDefault;
  const s = data?.summary;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header & Date Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Office Log
              </h1>
              <p className="text-xs text-slate-500">
                Single-day snapshot in IST · {formatDateLabel(date, today)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => setDate(shiftDate(date, -1))}
              className="inline-flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-200/70"
              aria-label="Previous day"
              title="Previous day"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <label className="relative flex items-center px-3">
              <input
                type="date"
                value={date}
                max={today}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                }}
                aria-label="Select Office Log date"
                className="bg-transparent text-sm font-medium text-slate-900 outline-none"
              />
            </label>
            <button
              type="button"
              disabled={date >= today}
              onClick={() => setDate(shiftDate(date, 1))}
              className="inline-flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-200/70 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Next day"
              title="Next day"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDate(shiftDate(today, -1))}
            className={cn(
              "h-9 rounded-xl border px-3 text-xs font-semibold transition",
              date === shiftDate(today, -1)
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            Yesterday
          </button>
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
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Summary KPI Cards */}
      {s && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <SummaryCard
            icon={<Users className="h-4 w-4 text-emerald-600" />}
            label="Attendance"
            value={`${s.present} / ${s.totalStaff}`}
            sub={`${s.absent} absent · ${s.late} late`}
          />
          <SummaryCard
            icon={<LogOut className="h-4 w-4 text-indigo-600" />}
            label="Log-off Status"
            value={`${s.loggedOff} done`}
            sub={`${s.activeNow} still active`}
          />
          <SummaryCard
            icon={<CheckCircle2 className="h-4 w-4 text-blue-600" />}
            label="Tasks"
            value={`${s.tasksCompleted} / ${s.tasksTotal}`}
            sub={`${s.tasksPending} pending · ${s.taskUpdatesCount} updates`}
          />
          <SummaryCard
            icon={<FileText className="h-4 w-4 text-amber-600" />}
            label="Daily Logs"
            value={`${s.dailyLogsSubmitted} staff`}
            sub={`${s.dailyLogsPendingApproval} approval · ${s.dailyLogsBlocked} blocked`}
          />
          <SummaryCard
            icon={<IndianRupee className="h-4 w-4 text-emerald-600" />}
            label="Sales & Receipts"
            value={formatCurrency(s.receiptsAmount)}
            sub={`${s.leadsCount} leads · ${s.quotationsCount} quotes`}
          />
          <SummaryCard
            icon={<Wallet className="h-4 w-4 text-rose-600" />}
            label="Expenses & Ops"
            value={formatCurrency(s.expensesTotal)}
            sub={`${s.whatsAppCount} WA · ${s.aiCallsCount} AI calls`}
          />
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "staff" as TabId, label: "Staff Overview", count: s?.totalStaff },
          {
            id: "sales" as TabId,
            label: "Sales Activity",
            count: s ? s.followUpsTotal + s.leadsCount + s.enquiriesCount + s.quotationsCount + s.receiptsCount : undefined,
          },
          {
            id: "ops" as TabId,
            label: "Ops & Messaging",
            count: s ? s.handoffsCount + s.whatsAppCount + s.aiCallsCount + s.pendingAiCount + s.productionCount : undefined,
          },
          {
            id: "finance" as TabId,
            label: "Staff Expenses",
            count: s?.expensesCount,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition",
              activeTab === tab.id
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-white text-slate-700 hover:bg-slate-100",
            )}
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px]",
                  activeTab === tab.id
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-600",
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Loading skeleton */}
      {loading && !data ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : null}

      {/* TAB 1: Staff Overview */}
      {data && activeTab === "staff" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "All"],
                  ["complete", "Complete"],
                  ["in_progress", "In Progress"],
                  ["attention", "Attention"],
                  ["absent", "Absent"],
                  ["late", "Late"],
                  ["not_logged_off", "Not Logged Off"],
                  ["no_log", "No Daily Log"],
                ] as Array<[StaffFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStaffFilter(key)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-xs font-medium transition",
                    staffFilter === key
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search staff..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3">Attendance</th>
                    <th className="px-4 py-3">Log-off</th>
                    <th className="px-4 py-3">Tasks</th>
                    <th className="px-4 py-3">Daily Log</th>
                    <th className="px-4 py-3">Follow-ups & Sales</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                        No staff match this filter for {date}.
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((row) => {
                      const geo = row.attendance
                        ? geofenceBadge(row.attendance.geofenceStatus, row.attendance.distanceFromTargetMeters)
                        : null;
                      return (
                        <tr
                          key={row.user.id}
                          onClick={() => setSelectedStaffId(row.user.id)}
                          className="cursor-pointer transition hover:bg-indigo-50/50"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{row.user.name}</div>
                            <div className="text-xs text-slate-500">
                              {formatStatusLabel(row.user.role)}
                              {row.user.department ? ` · ${formatStatusLabel(row.user.department)}` : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {row.attendance ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 font-medium text-slate-800">
                                  <Clock className="h-3.5 w-3.5 text-emerald-600" />
                                  {formatTime(row.attendance.checkInAt)}
                                  {row.attendance.isLate && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                      +{formatDuration(row.attendance.lateMinutes)} late
                                    </span>
                                  )}
                                </div>
                                {geo && (
                                  <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium", geo.cls)}>
                                    <MapPin className="h-2.5 w-2.5" />
                                    {geo.text}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs font-medium text-rose-600">Not checked in</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {(() => {
                              const totalMins = row.attendance
                                ? workedMinutes(row.attendance.checkInAt, row.attendance.checkOutAt, date === today)
                                : null;
                              if (row.attendance?.checkOutAt) {
                                return (
                                  <div className="space-y-1">
                                    <div className="font-medium text-slate-800">
                                      {formatTime(row.attendance.checkOutAt)}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1">
                                      {totalMins !== null && (
                                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                          Total {formatDuration(totalMins)}
                                        </span>
                                      )}
                                      {row.attendance.isEarlyCheckout && (
                                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                          {formatDuration(row.attendance.earlyCheckoutMinutes)} early
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              }
                              if (row.attendance) {
                                return (
                                  <div className="space-y-1">
                                    <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                                      Active
                                    </span>
                                    {totalMins !== null && (
                                      <div className="text-[10px] font-semibold text-slate-500">
                                        {formatDuration(totalMins)} so far
                                      </div>
                                    )}
                                  </div>
                                );
                              }
                              return <span className="text-xs text-slate-400">—</span>;
                            })()}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-800">
                              {row.tasks.completed} / {row.tasks.total} done
                            </div>
                            <div className="text-xs text-slate-500">
                              {row.tasks.pending} pending
                              {row.tasks.minutes > 0 ? ` · ${formatDuration(row.tasks.minutes)}` : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {row.dailyLogs.count > 0 ? (
                              <div className="space-y-1">
                                <div className="font-medium text-slate-800">
                                  {row.dailyLogs.count} log{row.dailyLogs.count > 1 ? "s" : ""}
                                  {row.dailyLogs.minutes > 0 ? ` · ${formatDuration(row.dailyLogs.minutes)}` : ""}
                                </div>
                                <div className="flex flex-wrap gap-1 text-[10px] font-semibold">
                                  {row.dailyLogs.pendingApproval > 0 && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
                                      {row.dailyLogs.pendingApproval} pending
                                    </span>
                                  )}
                                  {row.dailyLogs.blocked > 0 && (
                                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-800">
                                      {row.dailyLogs.blocked} blocked
                                    </span>
                                  )}
                                  {row.dailyLogs.approved + row.dailyLogs.completed > 0 && (
                                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">
                                      {row.dailyLogs.approved + row.dailyLogs.completed} ok
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">No log</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <div>
                              FU {row.followUps.completed}/{row.followUps.total} · Rem {row.reminders.completed}/{row.reminders.total}
                            </div>
                            <div className="text-slate-500">
                              {row.sales.leads}L · {row.sales.enquiries}E · {formatCurrency(row.sales.receiptAmount)}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                                statusPill(row.dayStatus),
                              )}
                            >
                              {row.dayStatus === "complete"
                                ? "All Done"
                                : row.dayStatus === "in_progress"
                                  ? "In Progress"
                                  : row.dayStatus === "attention"
                                    ? "Attention"
                                    : "Absent"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Sales Activity */}
      {data && activeTab === "sales" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Follow-ups" count={data.salesActivity.followUps.length} href="/follow-ups">
            {data.salesActivity.followUps.map((f) => (
              <RowItem
                key={f.id}
                title={f.title}
                subtitle={`${f.companyName} · ${f.assignedTo} · ${formatTime(f.dueAt)}`}
                status={f.status}
              />
            ))}
          </SectionCard>
          <SectionCard title="Reminders" count={data.salesActivity.reminders.length} href="/reminders">
            {data.salesActivity.reminders.map((r) => (
              <RowItem
                key={r.id}
                title={r.title}
                subtitle={`${r.companyName ? `${r.companyName} · ` : ""}${r.assignedTo} · ${formatTime(r.remindAt)}`}
                status={r.status}
              />
            ))}
          </SectionCard>
          <SectionCard title="Leads Created" count={data.salesActivity.leads.length} href="/leads">
            {data.salesActivity.leads.map((l) => (
              <RowItem
                key={l.id}
                title={l.companyName}
                subtitle={`${l.contactName} · ${l.source} · ${l.assignedTo}`}
                status={l.status}
              />
            ))}
          </SectionCard>
          <SectionCard title="Enquiries Created" count={data.salesActivity.enquiries.length} href="/enquiries">
            {data.salesActivity.enquiries.map((e) => (
              <RowItem
                key={e.id}
                title={e.title}
                subtitle={`${e.companyName} · ${e.owner}${e.quotedAmount ? ` · ${formatCurrency(e.quotedAmount)}` : ""}`}
                status={e.stage}
              />
            ))}
          </SectionCard>
          <SectionCard title="Quotations" count={data.salesActivity.quotations.length} href="/quotations">
            {data.salesActivity.quotations.map((q) => (
              <RowItem
                key={q.id}
                title={`${q.quoteRef} · ${q.companyName}`}
                subtitle={`${q.createdBy} · ${formatCurrency(q.amount)}`}
                status={q.status}
              />
            ))}
          </SectionCard>
          <SectionCard title="Receipts Recorded" count={data.salesActivity.receipts.length} href="/reports">
            {data.salesActivity.receipts.map((r) => (
              <RowItem
                key={r.id}
                title={`${r.receiptNumber} · ${r.companyName}`}
                subtitle={`${r.recordedBy} · ${r.paymentMode} · ${formatCurrency(r.amount)}`}
                status="RECEIVED"
              />
            ))}
          </SectionCard>
        </div>
      )}

      {/* TAB 3: Ops & Messaging */}
      {data && activeTab === "ops" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard
            title="WhatsApp Activity"
            count={data.opsActivity.whatsApp.length}
            href="/whatsapp"
            icon={<MessageSquare className="h-4 w-4 text-emerald-600" />}
          >
            {data.opsActivity.whatsApp.map((w) => (
              <RowItem
                key={w.id}
                title={w.senderName}
                subtitle={`${w.owner} · ${formatTime(w.lastMessageAt)}${w.preview ? ` · ${w.preview}` : ""}`}
                status={w.needsReply ? "ATTENTION" : "ACTIVE"}
                badgeText={w.needsReply ? "Needs Reply" : "Replied"}
              />
            ))}
          </SectionCard>
          <SectionCard
            title="Delivery Handoffs"
            count={data.opsActivity.handoffs.length}
            href="/handoffs"
            icon={<Activity className="h-4 w-4 text-indigo-600" />}
          >
            {data.opsActivity.handoffs.map((h) => (
              <RowItem
                key={h.id}
                title={h.companyName}
                subtitle={`${h.owner} · ${h.agreedScope}`}
                status={h.status}
              />
            ))}
          </SectionCard>
          <SectionCard
            title="AI Calls"
            count={data.opsActivity.aiCalls.length}
            href="/oculix"
            icon={<PhoneCall className="h-4 w-4 text-blue-600" />}
          >
            {data.opsActivity.aiCalls.map((c) => (
              <RowItem
                key={c.id}
                title={`${c.phone} (${c.direction})`}
                subtitle={`${c.initiatedBy} · ${c.summary}`}
                status={c.status}
              />
            ))}
          </SectionCard>
          <SectionCard
            title="Pending AI Records"
            count={data.opsActivity.pendingAi.length}
            href="/oculix"
            icon={<Sparkles className="h-4 w-4 text-amber-600" />}
          >
            {data.opsActivity.pendingAi.map((p) => (
              <RowItem
                key={p.id}
                title={`${p.senderName} · ${p.channel}`}
                subtitle={p.summary}
                status={p.status}
              />
            ))}
          </SectionCard>
          <SectionCard title="Production Orders" count={data.opsActivity.production.length} href="/production">
            {data.opsActivity.production.map((p) => (
              <RowItem
                key={p.id}
                title={`${p.batchCode} · ${p.productName}`}
                subtitle={`${p.quantity} ${p.unit}${p.assignedLine ? ` · ${p.assignedLine}` : ""}`}
                status={p.status}
              />
            ))}
          </SectionCard>
        </div>
      )}

      {/* TAB 4: Staff Expenses */}
      {data && activeTab === "finance" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Staff Expenses" count={data.staffFinance.expenses.length} href="/finance/staff">
            {data.staffFinance.expenses.map((e) => (
              <RowItem
                key={e.id}
                title={`${e.staffName} · ${e.category}`}
                subtitle={`${formatCurrency(e.amount)}${e.note ? ` · ${e.note}` : ""}`}
                status={e.hasBill ? "APPROVED" : "PENDING"}
                badgeText={e.hasBill ? "Bill Attached" : "No Bill"}
              />
            ))}
          </SectionCard>
          <SectionCard title="Wallet Allocations" count={data.staffFinance.allocations.length} href="/finance/staff">
            {data.staffFinance.allocations.map((a) => (
              <RowItem
                key={a.id}
                title={`${a.staffName} · ${formatCurrency(a.amount)}`}
                subtitle={`By ${a.allocatedBy} · ${a.purpose}`}
                status="COMPLETED"
              />
            ))}
          </SectionCard>
        </div>
      )}

      {/* Staff Day Detail Drawer */}
      {selectedStaff && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-[1px]">
          <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{selectedStaff.user.name}</h2>
                <p className="text-xs text-slate-500">
                  {formatStatusLabel(selectedStaff.user.role)} · {date}
                </p>
                <Link
                  href={`/staff-profile?userId=${encodeURIComponent(selectedStaff.user.id)}`}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                >
                  Open Staff Profile →
                </Link>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStaffId(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close staff detail"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-5">
              {/* Attendance Details */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Attendance & Log-off
                </div>
                {selectedStaff.attendance ? (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Check-in</span>
                      <span className="font-semibold text-slate-900">
                        {formatTime(selectedStaff.attendance.checkInAt)}
                        {selectedStaff.attendance.isLate ? ` (+${formatDuration(selectedStaff.attendance.lateMinutes)} late)` : ""}
                      </span>
                    </div>
                    {selectedStaff.attendance.lateReason && (
                      <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                        <strong>Late reason:</strong> {selectedStaff.attendance.lateReason}
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Check-out (Log-off)</span>
                      <span className="font-semibold text-slate-900">
                        {selectedStaff.attendance.checkOutAt
                          ? `${formatTime(selectedStaff.attendance.checkOutAt)}${selectedStaff.attendance.isEarlyCheckout ? ` (${formatDuration(selectedStaff.attendance.earlyCheckoutMinutes)} early)` : ""}`
                          : "Still active"}
                      </span>
                    </div>
                    {(() => {
                      const totalMins = workedMinutes(
                        selectedStaff.attendance.checkInAt,
                        selectedStaff.attendance.checkOutAt,
                        date === today,
                      );
                      if (totalMins === null) return null;
                      return (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Total Time</span>
                          <span className="font-semibold text-emerald-700">
                            {formatDuration(totalMins)}
                            {!selectedStaff.attendance.checkOutAt ? " (so far)" : ""}
                          </span>
                        </div>
                      );
                    })()}
                    {selectedStaff.attendance.earlyCheckoutReason && (
                      <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                        <strong>Early checkout reason:</strong> {selectedStaff.attendance.earlyCheckoutReason}
                      </div>
                    )}
                    {selectedStaff.attendance.tomorrowPriority && (
                      <div className="rounded-lg bg-indigo-50 p-2 text-xs text-indigo-900">
                        <strong>Tomorrow&apos;s priority:</strong> {selectedStaff.attendance.tomorrowPriority}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-sm font-medium text-rose-600">No attendance recorded for {date}.</div>
                )}
              </div>

              {/* Daily Logs */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Daily Logs ({selectedStaff.dailyLogs.count})
                  </h3>
                  <Link href="/daily-logs" className="text-xs font-medium text-indigo-600 hover:underline">
                    Open Daily Logs
                  </Link>
                </div>
                {selectedStaff.dailyLogs.items.length === 0 ? (
                  <p className="text-xs text-slate-400">No daily log submitted on {date}.</p>
                ) : (
                  selectedStaff.dailyLogs.items.map((log) => (
                    <div key={log.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{log.title}</span>
                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", statusPill(log.status))}>
                          {formatStatusLabel(log.status)}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{log.details}</p>
                      {log.blockers && <p className="mt-1 text-rose-600"><strong>Blockers:</strong> {log.blockers}</p>}
                      {log.pendingWork && <p className="mt-1 text-amber-700"><strong>Pending:</strong> {log.pendingWork}</p>}
                      {log.nextPlan && <p className="mt-1 text-indigo-700"><strong>Next plan:</strong> {log.nextPlan}</p>}
                      {log.reviewRemark && <p className="mt-1 text-slate-500"><strong>Remark:</strong> {log.reviewRemark}</p>}
                    </div>
                  ))
                )}
              </div>

              {/* Tasks & Task Updates */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Tasks & Updates ({selectedStaff.tasks.items.length} tasks · {selectedStaff.tasks.updates.length} updates)
                  </h3>
                  <Link href="/tasks" className="text-xs font-medium text-indigo-600 hover:underline">
                    Open Tasks
                  </Link>
                </div>
                {selectedStaff.tasks.items.map((t) => (
                  <RowItem key={t.id} title={t.title} subtitle={t.project || "General"} status={t.status} />
                ))}
                {selectedStaff.tasks.updates.map((u) => (
                  <div key={u.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{u.taskTitle}</span>
                      <span className="text-slate-500">{formatTime(u.createdAt)}{u.minutes > 0 ? ` · ${formatDuration(u.minutes)}` : ""}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{u.details}</p>
                    {u.blockers && <p className="mt-1 text-rose-600"><strong>Blocker:</strong> {u.blockers}</p>}
                  </div>
                ))}
                {selectedStaff.tasks.items.length === 0 && selectedStaff.tasks.updates.length === 0 && (
                  <p className="text-xs text-slate-400">No tasks or updates recorded on {date}.</p>
                )}
              </div>

              {/* Sales & Finance snapshot */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 p-4 text-xs">
                <div>
                  <div className="text-slate-500">Follow-ups</div>
                  <div className="font-semibold text-slate-900">
                    {selectedStaff.followUps.completed} / {selectedStaff.followUps.total} done
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Reminders</div>
                  <div className="font-semibold text-slate-900">
                    {selectedStaff.reminders.completed} / {selectedStaff.reminders.total} done
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Receipts</div>
                  <div className="font-semibold text-emerald-700">
                    {formatCurrency(selectedStaff.sales.receiptAmount)} ({selectedStaff.sales.receipts})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Expenses / Wallet</div>
                  <div className="font-semibold text-slate-900">
                    {formatCurrency(selectedStaff.finance.expenseTotal)} / {formatCurrency(selectedStaff.finance.walletBalance)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 text-lg font-bold tracking-tight text-slate-900">{value}</div>
      <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}

function SectionCard({
  title,
  count,
  href,
  icon,
  children,
}: {
  title: string;
  count: number;
  href: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
            {count}
          </span>
        </div>
        <Link href={href} className="text-xs font-medium text-indigo-600 hover:underline">
          View all
        </Link>
      </div>
      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
        {count === 0 ? <p className="py-4 text-center text-xs text-slate-400">No entries for this date.</p> : children}
      </div>
    </div>
  );
}

function RowItem({
  title,
  subtitle,
  status,
  badgeText,
}: {
  title: string;
  subtitle: string;
  status: string;
  badgeText?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs">
      <div className="min-w-0">
        <div className="truncate font-semibold text-slate-900">{title}</div>
        <div className="truncate text-slate-500">{subtitle}</div>
      </div>
      <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold", statusPill(status))}>
        {badgeText ?? formatStatusLabel(status)}
      </span>
    </div>
  );
}
