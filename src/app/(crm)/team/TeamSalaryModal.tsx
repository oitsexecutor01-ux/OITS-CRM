"use client";

import { useCallback, useEffect, useState } from "react";
import { Calculator, Printer, RotateCcw, Wallet } from "lucide-react";
import { Modal } from "@/components/Modal";
import { attendanceDate } from "@/lib/attendance";
import {
  calculateStaffSalary,
  SALARY_TYPE_LABELS,
  SALARY_TYPES,
  type MonthlyAttendanceSummary,
  type SalaryProfile,
  type SalaryType,
} from "@/lib/salary";

interface StaffOption {
  id: string;
  name: string;
}

interface TeamSalaryModalProps {
  open: boolean;
  initialMemberId?: string;
  members: StaffOption[];
  onClose: () => void;
  onSaved: (profiles: Record<string, SalaryProfile>) => void;
}

const EMPTY_ATT: MonthlyAttendanceSummary = {
  presentDays: 0,
  halfDays: 0,
  approvedLeaveDays: 0,
  totalWorkedMinutes: 0,
};

export function TeamSalaryModal({
  open,
  initialMemberId,
  members,
  onClose,
  onSaved,
}: TeamSalaryModalProps) {
  const [memberId, setMemberId] = useState(initialMemberId || members[0]?.id || "");
  const [month, setMonth] = useState(() => attendanceDate().slice(0, 7));
  const [profiles, setProfiles] = useState<Record<string, SalaryProfile>>({});
  const [attendanceByUser, setAttendanceByUser] = useState<Record<string, MonthlyAttendanceSummary>>({});
  const [weeklyByUser, setWeeklyByUser] = useState<Record<string, MonthlyAttendanceSummary>>({});
  const [resetDate, setResetDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [salaryType, setSalaryType] = useState<SalaryType>("DAILY");
  const [baseAmount, setBaseAmount] = useState("0");
  const [workingDaysPerMonth, setWorkingDaysPerMonth] = useState("26");
  const [allowances, setAllowances] = useState("0");
  const [deductions, setDeductions] = useState("0");
  const [extraBonus, setExtraBonus] = useState("0");
  const [extraDeduction, setExtraDeduction] = useState("0");

  const applyProfileToForm = useCallback((uid: string, map: Record<string, SalaryProfile>) => {
    const p = map[uid];
    setSalaryType(p?.salaryType ?? "DAILY");
    setBaseAmount(String(p?.baseAmount ?? 0));
    setWorkingDaysPerMonth(String(p?.workingDaysPerMonth ?? 26));
    setAllowances(String(p?.allowances ?? 0));
    setDeductions(String(p?.deductions ?? 0));
  }, []);

  const loadSalaryData = useCallback(async (targetMonth: string, targetUid: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/team/salary?month=${encodeURIComponent(targetMonth)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load salary data.");
      const nextProfiles = (json.profiles ?? {}) as Record<string, SalaryProfile>;
      setProfiles(nextProfiles);
      setAttendanceByUser(json.attendanceByUser ?? {});
      setWeeklyByUser(json.weeklyAttendanceByUser ?? {});
      setResetDate(json.resetDate ?? null);
      if (targetUid) applyProfileToForm(targetUid, nextProfiles);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load salary data.");
    } finally {
      setLoading(false);
    }
  }, [applyProfileToForm]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const uid = initialMemberId || members[0]?.id || "";
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setMemberId(uid);
      setNotice("");
      setExtraBonus("0");
      setExtraDeduction("0");
      void loadSalaryData(month, uid);
    });
    return () => { cancelled = true; };
  }, [open, initialMemberId, members, month, loadSalaryData]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!memberId || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/team/salary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: memberId,
          salaryType,
          baseAmount: Number(baseAmount) || 0,
          workingDaysPerMonth: Math.max(1, Math.min(31, Number(workingDaysPerMonth) || 26)),
          allowances: Number(allowances) || 0,
          deductions: Number(deductions) || 0,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save salary setup.");
      setProfiles(json.profiles);
      onSaved(json.profiles);
      setNotice("Salary setup saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save salary setup.");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset(action: "RESET" | "CLEAR_RESET") {
    if (saving) return;
    setSaving(true);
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
      await loadSalaryData(month, memberId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset salary cycle.");
    } finally {
      setSaving(false);
    }
  }

  const draftProfile = {
    salaryType,
    baseAmount: Math.max(0, Number(baseAmount) || 0),
    workingDaysPerMonth: Math.max(1, Math.min(31, Number(workingDaysPerMonth) || 26)),
    allowances: Math.max(0, Number(allowances) || 0),
    deductions: Math.max(0, Number(deductions) || 0),
  };
  const monthlyAtt = attendanceByUser[memberId] ?? EMPTY_ATT;
  const weeklyAtt = weeklyByUser[memberId] ?? EMPTY_ATT;
  const monthlyCalc = calculateStaffSalary(draftProfile, monthlyAtt, {
    extraBonus: Number(extraBonus) || 0,
    extraDeduction: Number(extraDeduction) || 0,
  });
  const weeklyCalc = calculateStaffSalary(
    { ...draftProfile, allowances: 0, deductions: 0 },
    weeklyAtt,
  );
  const selectedMemberName = members.find((m) => m.id === memberId)?.name ?? "Staff";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Salary Setup & Calculation"
      subtitle="Configure Date-wise (Daily), Hour-wise (Hourly), or Monthly salary and calculate from Attendance."
      maxWidth="2xl"
    >
      <div className="space-y-5 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Team Member
            <select
              value={memberId}
              onChange={(e) => {
                const nextId = e.target.value;
                setMemberId(nextId);
                applyProfileToForm(nextId, profiles);
                setNotice("");
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Month
            <input
              type="month"
              value={month}
              onChange={(e) => { if (e.target.value) setMonth(e.target.value); }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </label>
        </div>

        <form onSubmit={saveProfile} className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
              <Wallet className="h-4 w-4 text-indigo-600" /> Salary Rate Setup
            </h3>
            <button
              type="submit"
              disabled={saving || !memberId}
              className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save Salary Setup"}
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Salary Basis
              <select
                value={salaryType}
                onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                {SALARY_TYPES.map((type) => (
                  <option key={type} value={type}>{SALARY_TYPE_LABELS[type]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              {salaryType === "HOURLY" ? "Rate per Hour (₹)" : salaryType === "DAILY" ? "Rate per Day (₹)" : "Monthly Salary (₹)"}
              <input
                type="number"
                min={0}
                step="any"
                value={baseAmount}
                onChange={(e) => setBaseAmount(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>
            {salaryType === "MONTHLY" && (
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Working Days / Month
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={workingDaysPerMonth}
                  onChange={(e) => setWorkingDaysPerMonth(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              </label>
            )}
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Fixed Allowances (₹)
              <input
                type="number"
                min={0}
                step="any"
                value={allowances}
                onChange={(e) => setAllowances(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Fixed Deductions (₹)
              <input
                type="number"
                min={0}
                step="any"
                value={deductions}
                onChange={(e) => setDeductions(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>
          </div>
        </form>

        <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-900">
                <Calculator className="h-4 w-4 text-indigo-600" />
                Live Calculation — {selectedMemberName}
              </h3>
              {resetDate && (
                <p className="mt-0.5 text-[11px] text-amber-700">
                  Cycle reset active from {resetDate}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleReset("RESET")}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Cycle
              </button>
              {resetDate && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleReset("CLEAR_RESET")}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear Reset
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <p className="py-4 text-center text-xs text-slate-500">Calculating from attendance…</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">This Week (Running)</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">₹{weeklyCalc.earnedBase.toLocaleString("en-IN")}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {weeklyAtt.presentDays} present · {weeklyAtt.approvedLeaveDays} leave · {weeklyCalc.workedHours} hrs
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Month Net Payable ({month})</p>
                  <p className="mt-1 text-xl font-bold text-emerald-950">₹{monthlyCalc.netPay.toLocaleString("en-IN")}</p>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    {monthlyAtt.presentDays} present · {monthlyAtt.approvedLeaveDays} leave · {monthlyCalc.workedHours} hrs
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-medium text-slate-700">
                  Month Bonus / Overtime (₹)
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={extraBonus}
                    onChange={(e) => setExtraBonus(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="grid gap-1 text-xs font-medium text-slate-700">
                  Extra Deduction / Advance (₹)
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={extraDeduction}
                    onChange={(e) => setExtraDeduction(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </label>
              </div>
            </>
          )}
        </div>

        {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
        {notice && <p role="status" className="text-xs font-medium text-emerald-700">{notice}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" /> Print Summary
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
