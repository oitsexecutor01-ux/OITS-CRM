"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaffSalaryTab } from "./StaffSalaryTab";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  MapPin,
  RefreshCw,
  UserRound,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { attendanceDate } from "@/lib/attendance";
import { cn } from "@/lib/utils";

type TabId = "attendance" | "tasks" | "sales" | "finance" | "salary";

interface StaffOption {
  id: string;
  name: string;
  role: string;
  department: string;
}

interface StaffProfileData {
  today: string;
  from: string;
  to: string;
  staffList: StaffOption[];
  profile: {
    user: {
      id: string;
      name: string;
      email: string;
      role: string;
      department: string;
      reportsTo: string;
      joinedAt: string;
    };
    summary: {
      presentDays: number;
      lateDays: number;
      earlyCheckoutDays: number;
      missingCheckoutDays: number;
      totalWorkedMinutes: number;
      avgWorkedMinutes: number;
      tasksCompleted: number;
      tasksPending: number;
      tasksOverdue: number;
      taskUpdateMinutes: number;
      dailyLogsCount: number;
      dailyLogsPendingApproval: number;
      dailyLogsBlocked: number;
      dailyLogsMinutes: number;
      followUpsCompleted: number;
      followUpsPending: number;
      remindersCompleted: number;
      remindersPending: number;
      appointmentsCount: number;
      leadsCount: number;
      enquiriesCount: number;
      quotationsCount: number;
      quotationsAmount: number;
      receiptsCount: number;
      receiptsAmount: number;
      handoffsPending: number;
      expensesCount: number;
      expensesTotal: number;
      allocationsTotal: number;
      walletBalance: number;
      walletTotalAllocated: number;
      walletTotalSpent: number;
    };
    attendance: Array<{
      id: string;
      workDate: string;
      checkInAt: string;
      checkOutAt: string | null;
      workedMinutes: number | null;
      isActiveToday: boolean;
      isLate: boolean;
      lateMinutes: number;
      lateReason: string;
      isEarlyCheckout: boolean;
      earlyCheckoutMinutes: number;
      earlyCheckoutReason: string;
      geofenceStatus: "office" | "custom" | "exempt" | "outside" | "none";
      distanceFromTargetMeters: number | null;
    }>;
    tasks: Array<{
      id: string;
      title: string;
      project: string;
      priority: string;
      status: string;
      dueDate: string | null;
      isOverdue: boolean;
      latestUpdate: {
        details: string;
        blockers: string;
        nextPlan: string;
        minutes: number;
        createdAt: string;
      } | null;
    }>;
    dailyLogs: Array<{
      id: string;
      workDate: string;
      title: string;
      project: string;
      details: string;
      status: string;
      minutes: number;
      pendingWork: string;
      blockers: string;
      nextPlan: string;
      reviewRemark: string;
    }>;
    sales: {
      followUps: Array<{ id: string; title: string; companyName: string; status: string; dueAt: string }>;
      reminders: Array<{ id: string; title: string; companyName: string; status: string; remindAt: string }>;
      leads: Array<{ id: string; companyName: string; contactName: string; source: string; status: string; createdAt: string }>;
      enquiries: Array<{ id: string; title: string; companyName: string; stage: string; quotedAmount: number | null; createdAt: string }>;
      quotations: Array<{ id: string; quoteRef: string; companyName: string; amount: number; currency: string; status: string; createdAt: string }>;
      receipts: Array<{ id: string; receiptNumber: string; companyName: string; amount: number; currency: string; paymentMode: string; receivedAt: string }>;
      handoffs: Array<{ id: string; companyName: string; agreedScope: string; status: string; targetDeliveryDate: string | null }>;
    };
    finance: {
      expenses: Array<{ id: string; category: string; amount: number; expenseDate: string; note: string; hasBill: boolean }>;
      allocations: Array<{ id: string; amount: number; purpose: string; allocationDate: string; allocatedBy: string }>;
    };
  } | null;
}

function shiftDate(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function formatDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) return `${rem}m`;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function formatDate(dateStr: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(dateStr.length === 10 ? `${dateStr}T00:00:00+05:30` : dateStr));
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatLabel(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function statusPill(status: string) {
  const s = status.toUpperCase();
  if (["COMPLETED", "APPROVED", "WON", "RECEIVED", "PAID"].includes(s)) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (["BLOCKED", "OVERDUE", "LOST", "CANCELLED"].includes(s)) {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (["PENDING_APPROVAL", "PENDING", "SNOOZED", "IN_PROGRESS"].includes(s)) {
    return "bg-amber-50 text-amber-700 border-amber-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function geofenceBadge(status: StaffProfileData["profile"] extends null ? never : NonNullable<StaffProfileData["profile"]>["attendance"][number]["geofenceStatus"], dist: number | null) {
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

export default function StaffProfileClient() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const canView = !!user;

  const todayDefault = useMemo(() => attendanceDate(), []);
  const urlUserId = searchParams.get("userId") ?? "";
  const [selectedUserId, setSelectedUserId] = useState(urlUserId);
  const [from, setFrom] = useState(() => shiftDate(todayDefault, -29));
  const [to, setTo] = useState(todayDefault);
  const [activeTab, setActiveTab] = useState<TabId>("attendance");
  const [data, setData] = useState<StaffProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (urlUserId && urlUserId !== selectedUserId) {
      Promise.resolve().then(() => setSelectedUserId(urlUserId));
    }
  }, [urlUserId, selectedUserId]);

  const load = useCallback(
    async (background = false) => {
      if (!canView) return;
      const reqId = ++seqRef.current;
      if (background) setRefreshing(true);
      else setLoading(true);
      try {
        const params = new URLSearchParams({ from, to });
        if (selectedUserId) params.set("userId", selectedUserId);
        const res = await fetch(`/api/staff-profile?${params.toString()}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (reqId !== seqRef.current) return;
        if (!res.ok) throw new Error(json?.error || "Unable to load Staff Profile.");
        setData(json as StaffProfileData);
        setError(null);
      } catch (err) {
        if (reqId !== seqRef.current) return;
        if (!background) {
          setData(null);
          setError(err instanceof Error ? err.message : "Unable to load Staff Profile.");
        }
      } finally {
        if (reqId === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canView, from, to, selectedUserId],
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
    ["attendance", "tasks", "daily-logs", "follow-ups", "reminders", "leads", "enquiries", "quotations", "receipts", "handoffs", "team"],
    () => load(true),
    canView,
  );

  const handleSelectStaff = (id: string) => {
    setSelectedUserId(id);
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set("userId", id);
    else params.delete("userId");
    router.replace(`/staff-profile?${params.toString()}`, { scroll: false });
  };

  const applyPreset = (days: number | "month") => {
    const today = data?.today ?? todayDefault;
    setTo(today);
    if (days === "month") {
      setFrom(`${today.slice(0, 7)}-01`);
    } else {
      setFrom(shiftDate(today, -(days - 1)));
    }
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-5 w-5" />
          Admin Access Required
        </div>
        <p className="mt-2 text-sm text-amber-800">
          Staff Profile is available only to admins, leadership, HR, and managers.
        </p>
      </div>
    );
  }

  const today = data?.today ?? todayDefault;
  const profile = data?.profile;
  const s = profile?.summary;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Top Bar: Staff Picker + Date Range */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <UserRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">Staff Profile</h1>
              <p className="text-xs text-slate-500">
                Complete attendance, tasks, daily logs, sales &amp; expenses for any staff member
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/office-log"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Office Log
            </Link>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loading || refreshing}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
              Refresh
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <label htmlFor="staff-profile-select" className="text-xs font-semibold text-slate-500">
              Select Staff
            </label>
            <select
              id="staff-profile-select"
              value={profile?.user.id ?? selectedUserId}
              onChange={(e) => handleSelectStaff(e.target.value)}
              className="h-9 min-w-[220px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              {(data?.staffList ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} · {formatLabel(st.role)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1">
              <input
                type="date"
                value={from}
                max={to}
                onChange={(e) => {
                  if (e.target.value) setFrom(e.target.value);
                }}
                aria-label="From date"
                className="bg-transparent text-xs font-medium text-slate-900 outline-none"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(e) => {
                  if (e.target.value) setTo(e.target.value);
                }}
                aria-label="To date"
                className="bg-transparent text-xs font-medium text-slate-900 outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => applyPreset(7)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              7 Days
            </button>
            <button
              type="button"
              onClick={() => applyPreset(30)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              30 Days
            </button>
            <button
              type="button"
              onClick={() => applyPreset("month")}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              This Month
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : null}

      {/* Selected Staff Header Card */}
      {profile && s && (
        <>
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{profile.user.name}</h2>
              <p className="text-xs text-slate-500">
                {formatLabel(profile.user.role)}
                {profile.user.department ? ` · ${formatLabel(profile.user.department)}` : ""}
                {profile.user.reportsTo ? ` · Reports to ${profile.user.reportsTo}` : ""}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {profile.user.email} · Joined {formatDate(profile.user.joinedAt)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-semibold text-emerald-700">
                {s.presentDays} Present
              </span>
              <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-semibold text-amber-800">
                {s.lateDays} Late
              </span>
              {s.missingCheckoutDays > 0 && (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 font-semibold text-rose-700">
                  {s.missingCheckoutDays} Missing Log-off
                </span>
              )}
            </div>
          </div>

          {/* Summary KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <SummaryCard
              icon={<Clock className="h-4 w-4 text-emerald-600" />}
              label="Total Working Time"
              value={formatDuration(s.totalWorkedMinutes)}
              sub={`Avg ${formatDuration(s.avgWorkedMinutes)} / day`}
            />
            <SummaryCard
              icon={<CheckCircle2 className="h-4 w-4 text-blue-600" />}
              label="Tasks"
              value={`${s.tasksCompleted} done`}
              sub={`${s.tasksPending} pending · ${s.tasksOverdue} overdue`}
            />
            <SummaryCard
              icon={<FileText className="h-4 w-4 text-amber-600" />}
              label="Daily Logs"
              value={`${s.dailyLogsCount} logs`}
              sub={`${s.dailyLogsPendingApproval} approval · ${s.dailyLogsBlocked} blocked`}
            />
            <SummaryCard
              icon={<IndianRupee className="h-4 w-4 text-emerald-600" />}
              label="Sales & Receipts"
              value={formatCurrency(s.receiptsAmount)}
              sub={`${s.leadsCount}L · ${s.enquiriesCount}E · ${s.followUpsPending} FU pending`}
            />
            <SummaryCard
              icon={<Wallet className="h-4 w-4 text-indigo-600" />}
              label="Wallet Balance"
              value={formatCurrency(s.walletBalance)}
              sub={`${formatCurrency(s.expensesTotal)} spent in range`}
            />
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            {[
              { id: "attendance" as TabId, label: "Attendance Log", count: profile.attendance.length },
              { id: "tasks" as TabId, label: "Tasks & Daily Logs", count: profile.tasks.length + profile.dailyLogs.length },
              {
                id: "sales" as TabId,
                label: "Sales & Pending",
                count:
                  profile.sales.followUps.length +
                  profile.sales.reminders.length +
                  profile.sales.leads.length +
                  profile.sales.enquiries.length +
                  profile.sales.quotations.length +
                  profile.sales.receipts.length +
                  profile.sales.handoffs.length,
              },
              {
                id: "finance" as TabId,
                label: "Expenses & Wallet",
                count: profile.finance.expenses.length + profile.finance.allocations.length,
              },
              {
                id: "salary" as TabId,
                label: "Salary",
                count: data.staffList.length || 1,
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
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px]",
                    activeTab === tab.id ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* TAB 1: Attendance Log */}
          {activeTab === "attendance" && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Check-in</th>
                      <th className="px-4 py-3">Check-out (Log-off)</th>
                      <th className="px-4 py-3">Total Time</th>
                      <th className="px-4 py-3">Reasons / Location</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {profile.attendance.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                          No attendance records found in this date range.
                        </td>
                      </tr>
                    ) : (
                      profile.attendance.map((att) => {
                        const geo = geofenceBadge(att.geofenceStatus, att.distanceFromTargetMeters);
                        return (
                          <tr key={att.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 font-medium text-slate-900">{formatDate(att.workDate)}</td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-slate-800">{formatTime(att.checkInAt)}</span>
                                {att.isLate && (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                    +{formatDuration(att.lateMinutes)} late
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {att.checkOutAt ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-slate-800">{formatTime(att.checkOutAt)}</span>
                                  {att.isEarlyCheckout && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                      {formatDuration(att.earlyCheckoutMinutes)} early
                                    </span>
                                  )}
                                </div>
                              ) : att.isActiveToday ? (
                                <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                                  Active
                                </span>
                              ) : (
                                <span className="text-xs font-medium text-rose-600">Missing log-off</span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {att.workedMinutes !== null ? (
                                <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                                  {formatDuration(att.workedMinutes)}
                                  {att.isActiveToday ? " so far" : ""}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <div className="space-y-1">
                                {geo && (
                                  <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium", geo.cls)}>
                                    <MapPin className="h-2.5 w-2.5" />
                                    {geo.text}
                                  </span>
                                )}
                                {att.lateReason && <div><strong>Late:</strong> {att.lateReason}</div>}
                                {att.earlyCheckoutReason && <div><strong>Early out:</strong> {att.earlyCheckoutReason}</div>}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: Tasks & Daily Logs */}
          {activeTab === "tasks" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="Assigned Tasks" count={profile.tasks.length} href="/tasks">
                {profile.tasks.map((t) => (
                  <div key={t.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{t.title}</div>
                        <div className="text-slate-500">
                          {t.project || "General"}
                          {t.dueDate ? ` · Due ${t.dueDate}` : ""}
                        </div>
                      </div>
                      <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold", statusPill(t.isOverdue ? "OVERDUE" : t.status))}>
                        {t.isOverdue ? "Overdue" : formatLabel(t.status)}
                      </span>
                    </div>
                    {t.latestUpdate && (
                      <div className="mt-2 border-t border-slate-200/70 pt-2 text-slate-600">
                        <div>{t.latestUpdate.details}</div>
                        {t.latestUpdate.blockers && <div className="mt-0.5 text-rose-600"><strong>Blocker:</strong> {t.latestUpdate.blockers}</div>}
                        {t.latestUpdate.minutes > 0 && <div className="mt-0.5 text-slate-400">Logged: {formatDuration(t.latestUpdate.minutes)}</div>}
                      </div>
                    )}
                  </div>
                ))}
              </SectionCard>

              <SectionCard title="Daily Logs" count={profile.dailyLogs.length} href="/daily-logs">
                {profile.dailyLogs.map((l) => (
                  <div key={l.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{l.title}</div>
                        <div className="text-slate-500">
                          {l.workDate}
                          {l.minutes > 0 ? ` · ${formatDuration(l.minutes)}` : ""}
                        </div>
                      </div>
                      <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold", statusPill(l.status))}>
                        {formatLabel(l.status)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-slate-600">{l.details}</p>
                    {l.blockers && <p className="mt-1 text-rose-600"><strong>Blockers:</strong> {l.blockers}</p>}
                    {l.pendingWork && <p className="mt-1 text-amber-700"><strong>Pending:</strong> {l.pendingWork}</p>}
                    {l.reviewRemark && <p className="mt-1 text-slate-500"><strong>Remark:</strong> {l.reviewRemark}</p>}
                  </div>
                ))}
              </SectionCard>
            </div>
          )}

          {/* TAB 3: Sales & Pending */}
          {activeTab === "sales" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="Follow-ups" count={profile.sales.followUps.length} href="/follow-ups">
                {profile.sales.followUps.map((f) => (
                  <RowItem key={f.id} title={f.title} subtitle={`${f.companyName} · ${formatDate(f.dueAt)}`} status={f.status} />
                ))}
              </SectionCard>
              <SectionCard title="Reminders" count={profile.sales.reminders.length} href="/reminders">
                {profile.sales.reminders.map((r) => (
                  <RowItem key={r.id} title={r.title} subtitle={`${r.companyName ? `${r.companyName} · ` : ""}${formatDate(r.remindAt)}`} status={r.status} />
                ))}
              </SectionCard>
              <SectionCard title="Leads" count={profile.sales.leads.length} href="/leads">
                {profile.sales.leads.map((l) => (
                  <RowItem key={l.id} title={l.companyName} subtitle={`${l.contactName} · ${l.source}`} status={l.status} />
                ))}
              </SectionCard>
              <SectionCard title="Enquiries" count={profile.sales.enquiries.length} href="/enquiries">
                {profile.sales.enquiries.map((e) => (
                  <RowItem
                    key={e.id}
                    title={e.title}
                    subtitle={`${e.companyName}${e.quotedAmount ? ` · ${formatCurrency(e.quotedAmount)}` : ""}`}
                    status={e.stage}
                  />
                ))}
              </SectionCard>
              <SectionCard title="Quotations" count={profile.sales.quotations.length} href="/quotations">
                {profile.sales.quotations.map((q) => (
                  <RowItem key={q.id} title={`${q.quoteRef} · ${q.companyName}`} subtitle={formatCurrency(q.amount)} status={q.status} />
                ))}
              </SectionCard>
              <SectionCard title="Receipts" count={profile.sales.receipts.length} href="/reports">
                {profile.sales.receipts.map((r) => (
                  <RowItem key={r.id} title={`${r.receiptNumber} · ${r.companyName}`} subtitle={`${r.paymentMode} · ${formatCurrency(r.amount)}`} status="RECEIVED" />
                ))}
              </SectionCard>
              <SectionCard title="Delivery Handoffs" count={profile.sales.handoffs.length} href="/handoffs">
                {profile.sales.handoffs.map((h) => (
                  <RowItem key={h.id} title={h.companyName} subtitle={h.agreedScope} status={h.status} />
                ))}
              </SectionCard>
            </div>
          )}

          {/* TAB 4: Expenses & Wallet */}
          {activeTab === "finance" && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <SummaryCard icon={<Wallet className="h-4 w-4 text-indigo-600" />} label="Current Balance" value={formatCurrency(s.walletBalance)} sub="Available wallet balance" />
                <SummaryCard icon={<IndianRupee className="h-4 w-4 text-emerald-600" />} label="Total Allocated (All-time)" value={formatCurrency(s.walletTotalAllocated)} sub={`${formatCurrency(s.allocationsTotal)} in selected range`} />
                <SummaryCard icon={<IndianRupee className="h-4 w-4 text-rose-600" />} label="Total Spent (All-time)" value={formatCurrency(s.walletTotalSpent)} sub={`${formatCurrency(s.expensesTotal)} in selected range`} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <SectionCard title="Expenses" count={profile.finance.expenses.length} href="/finance/staff">
                  {profile.finance.expenses.map((e) => (
                    <RowItem
                      key={e.id}
                      title={`${e.category} · ${formatCurrency(e.amount)}`}
                      subtitle={`${formatDate(e.expenseDate)}${e.note ? ` · ${e.note}` : ""}`}
                      status={e.hasBill ? "APPROVED" : "PENDING"}
                      badgeText={e.hasBill ? "Bill Attached" : "No Bill"}
                    />
                  ))}
                </SectionCard>
                <SectionCard title="Allocations" count={profile.finance.allocations.length} href="/finance/staff">
                  {profile.finance.allocations.map((a) => (
                    <RowItem
                      key={a.id}
                      title={`${formatCurrency(a.amount)} · ${a.purpose}`}
                      subtitle={`By ${a.allocatedBy} · ${formatDate(a.allocationDate)}`}
                      status="COMPLETED"
                    />
                  ))}
                </SectionCard>
              </div>
            </div>
          )}

          {/* TAB 5: Staff Salary */}
          {activeTab === "salary" && <StaffSalaryTab />}
        </>
      )}
    </div>
  );
}

function SummaryCard({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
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
  children,
}: {
  title: string;
  count: number;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{count}</span>
        </div>
        <Link href={href} className="text-xs font-medium text-indigo-600 hover:underline">
          View all
        </Link>
      </div>
      <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
        {count === 0 ? <p className="py-4 text-center text-xs text-slate-400">No entries found.</p> : children}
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
        {badgeText ?? formatLabel(status)}
      </span>
    </div>
  );
}
