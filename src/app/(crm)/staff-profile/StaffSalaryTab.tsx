"use client";

import { useCallback, useEffect, useState } from "react";
import { RotateCcw, Wallet } from "lucide-react";
import { attendanceDate } from "@/lib/attendance";
import {
  calculateStaffSalary,
  formatSalaryRate,
  SALARY_TYPE_LABELS,
  type MonthlyAttendanceSummary,
  type SalaryProfile,
} from "@/lib/salary";

interface SalaryStaffRow {
  id: string;
  name: string;
  email: string;
  roleLabel: string;
  departmentName: string | null;
}

const EMPTY_ATT: MonthlyAttendanceSummary = {
  presentDays: 0,
  halfDays: 0,
  approvedLeaveDays: 0,
  totalWorkedMinutes: 0,
};

export function StaffSalaryTab() {
  const [month, setMonth] = useState(() => attendanceDate().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [resetDate, setResetDate] = useState<string | null>(null);
  const [weekRange, setWeekRange] = useState<{ start: string; end: string } | null>(null);
  const [staff, setStaff] = useState<SalaryStaffRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, SalaryProfile>>({});
  const [monthlyAtt, setMonthlyAtt] = useState<Record<string, MonthlyAttendanceSummary>>({});
  const [weeklyAtt, setWeeklyAtt] = useState<Record<string, MonthlyAttendanceSummary>>({});

  const load = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/team/salary?month=${encodeURIComponent(targetMonth)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load salary report.");
      setCanManage(!!json.canManage);
      setResetDate(json.resetDate ?? null);
      setWeekRange(json.weekStart && json.weekEnd ? { start: json.weekStart, end: json.weekEnd } : null);
      setStaff(Array.isArray(json.staff) ? json.staff : []);
      setProfiles(json.profiles ?? {});
      setMonthlyAtt(json.attendanceByUser ?? {});
      setWeeklyAtt(json.weeklyAttendanceByUser ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load salary report.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load(month));
  }, [month, load]);

  async function handleReset(action: "RESET" | "CLEAR_RESET") {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/team/salary", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to reset salary cycle.");
      setNotice(action === "RESET" ? "Salary calculation reset from today." : "Salary reset cleared.");
      await load(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset salary cycle.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Wallet className="h-4 w-4 text-indigo-600" />
            Staff Salary Report
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Updates automatically from daily attendance &amp; approved leaves
            {weekRange ? ` · Current week: ${weekRange.start} to ${weekRange.end}` : ""}
            {resetDate ? ` · Reset from ${resetDate}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            aria-label="Salary month"
            value={month}
            onChange={(e) => { if (e.target.value) setMonth(e.target.value); }}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm text-slate-900"
          />
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReset("RESET")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          )}
          {canManage && resetDate && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReset("CLEAR_RESET")}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear Reset
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700">{notice}</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Basis &amp; Rate</th>
                <th className="px-4 py-3">This Week</th>
                <th className="px-4 py-3">This Month ({month})</th>
                <th className="px-4 py-3 text-right">Calculated Salary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={5} className="p-8 text-center text-slate-400">Loading salary report…</td></tr>
              ) : staff.length === 0 ? (
                <tr><td colSpan={5} className="p-8 text-center text-slate-400">No staff records found.</td></tr>
              ) : (
                staff.map((member) => {
                  const profile = profiles[member.id];
                  const mAtt = monthlyAtt[member.id] ?? EMPTY_ATT;
                  const wAtt = weeklyAtt[member.id] ?? EMPTY_ATT;
                  const mCalc = profile ? calculateStaffSalary(profile, mAtt) : null;
                  const wCalc = profile
                    ? calculateStaffSalary({ ...profile, allowances: 0, deductions: 0 }, wAtt)
                    : null;

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{member.name}</div>
                        <div className="text-xs text-slate-500">
                          {member.roleLabel}{member.departmentName ? ` · ${member.departmentName}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {profile && profile.baseAmount > 0 ? (
                          <>
                            <div className="font-semibold text-slate-800">{formatSalaryRate(profile)}</div>
                            <div className="text-slate-500">{SALARY_TYPE_LABELS[profile.salaryType]}</div>
                          </>
                        ) : (
                          <span className="text-slate-400">Not set</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {wCalc ? (
                          <>
                            <div className="font-semibold text-slate-900">₹{wCalc.earnedBase.toLocaleString("en-IN")}</div>
                            <div>{wAtt.presentDays}d · {wCalc.workedHours}h</div>
                          </>
                        ) : (
                          <span>{wAtt.presentDays}d · {Math.round((wAtt.totalWorkedMinutes / 60) * 10) / 10}h</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {mAtt.presentDays} present · {mAtt.approvedLeaveDays} leave ·{" "}
                        {Math.round((mAtt.totalWorkedMinutes / 60) * 10) / 10} hrs
                      </td>
                      <td className="px-4 py-3 text-right">
                        {mCalc ? (
                          <span className="text-base font-bold text-emerald-700">
                            ₹{mCalc.netPay.toLocaleString("en-IN")}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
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
  );
}
