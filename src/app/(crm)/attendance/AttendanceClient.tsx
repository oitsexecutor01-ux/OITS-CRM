"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarOff, Clock3, MapPin } from "lucide-react";
import { LeaveRequestsSection } from "./LeaveRequestsSection";
import { WorkSummaryModal } from "./WorkSummaryModal";
import {
  formatMinutesHm,
  POLICY_MODE_LABELS,
  type AttendancePolicy,
  type PolicyEvaluationSummary,
} from "@/lib/attendance-policy";
import type { LeaveRequestRecord } from "@/lib/leave-requests";
import type { AttendanceShift } from "@/lib/attendance-shift";
import type { CheckoutReview } from "@/lib/attendance-review";
import { celebrateCheckout } from "@/lib/celebrate";
import { useAuth } from "@/components/AppShell";
import { attendanceDate, canReadTeamAttendance, resolveUserGeofence, type OfficeGeofence } from "@/lib/attendance";

interface Attendance extends AttendanceShift {
  id: string;
  workDate: string;
  checkInAt: string;
  checkOutAt: string | null;
  checkInLatitude: number;
  checkInLongitude: number;
  checkInAccuracy: number;
  checkOutLatitude: number | null;
  checkOutLongitude: number | null;
  checkOutAccuracy: number | null;
  user?: { id: string; name: string };
}
interface AttendanceData {
  records: Attendance[];
  current: Attendance | null;
  todayRecord: Attendance | null;
  today: string;
  staff: { id: string; name: string }[];
}
const control = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700";
function time(value: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
function duration(record: Attendance, today: string) {
  if (!record.checkOutAt) return record.workDate < today ? "—" : "In progress";
  const minutes = Math.max(0, Math.floor((Date.parse(record.checkOutAt) - Date.parse(record.checkInAt)) / 60000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
function Location({ latitude, longitude, accuracy }: { latitude: number | null; longitude: number | null; accuracy: number | null }) {
  if (latitude === null || longitude === null) return <span className="text-slate-400">—</span>;
  return <div className="space-y-1 text-xs">
    <div className="font-mono text-slate-600">{latitude.toFixed(6)}, {longitude.toFixed(6)}</div>
    <div className="text-slate-500">Accuracy: ±{Math.round(accuracy ?? 0)} m</div>
    <a href={`https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"><MapPin className="h-3 w-3" />View on Map</a>
  </div>;
}
function captureLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(new Error("Location requires HTTPS. Open the secure CRM address and retry."));
    if (!navigator.geolocation) return reject(new Error("Location is unavailable in this browser. Try a supported mobile browser."));
    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      reject(new Error(error.code === 1
        ? "Location permission denied. Allow location for this site in browser settings, then retry. Attendance has not been saved."
        : error.code === 3
          ? "Location request timed out. Check your GPS/location settings and retry. Attendance has not been saved."
          : "Unable to find your location. Enable device location and retry. Attendance has not been saved."));
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  });
}

export default function AttendancePage() {
  const { user } = useAuth();
  const teamAccess = !!user && canReadTeamAttendance(user);
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState(() => attendanceDate().slice(0, 7));
  const [scope, setScope] = useState("mine");
  const [staffId, setStaffId] = useState("");
  const [data, setData] = useState<AttendanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [summaryDate, setSummaryDate] = useState<string | null>(null);
  const [summaryRecord, setSummaryRecord] = useState<Attendance | null>(null);
  const [checkoutDate, setCheckoutDate] = useState<string | null>(null);
  const [geofence, setGeofence] = useState<OfficeGeofence | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [onLeaveTodayIds, setOnLeaveTodayIds] = useState<string[]>([]);
  const [leaveLoading, setLeaveLoading] = useState(true);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [myPolicy, setMyPolicy] = useState<AttendancePolicy | null>(null);
  const [policyEval, setPolicyEval] = useState<PolicyEvaluationSummary | null>(null);
  const sequence = useRef(0);
  const inFlight = useRef(false);
  const lastRolloverDate = useRef("");

  const load = useCallback(async (background = false) => {
    const requestId = ++sequence.current;
    if (!background) setLoading(true);
    try {
      const query = new URLSearchParams({ month });
      if (teamAccess && scope === "team") {
        query.set("scope", "team");
        if (staffId) query.set("userId", staffId);
      }
      const res = await fetch(`/api/attendance?${query}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load attendance.");
      if (requestId === sequence.current) { setData(json); setError(""); }
    } catch (err) {
      if (!background && requestId === sequence.current) { setData(null); setError(err instanceof Error ? err.message : "Unable to load attendance."); }
    } finally { if (requestId === sequence.current) setLoading(false); }
  }, [month, scope, staffId, teamAccess]);

  const loadLeaves = useCallback(async () => {
    try {
      const res = await fetch("/api/attendance/leave", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json) {
        setLeaveRequests(Array.isArray(json.requests) ? json.requests : []);
        setOnLeaveTodayIds(Array.isArray(json.onLeaveTodayIds) ? json.onLeaveTodayIds : []);
      }
    } finally {
      setLeaveLoading(false);
    }
  }, []);

  const loadPolicy = useCallback(async () => {
    try {
      const res = await fetch(`/api/team/attendance-policy?mine=true&month=${encodeURIComponent(month)}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json) {
        setMyPolicy(json.policy ?? null);
        setPolicyEval(json.evaluation ?? null);
      }
    } catch {
      // Non-blocking policy indicator.
    }
  }, [month]);

  useLiveRefresh(["attendance", "team"], () => {
    void load(true);
    void loadLeaves();
    void loadPolicy();
  }, !busy && !checkoutDate && !summaryDate);


  useEffect(() => {
    if (!user) return;
    void Promise.resolve().then(() => {
      void load();
      void loadLeaves();
      void loadPolicy();
    });
  }, [user, load, loadLeaves, loadPolicy]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch("/api/attendance/geofence", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        setGeofence(json.geofence ?? null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const refresh = () => { if (!inFlight.current) void load(true); };
    const timer = window.setInterval(() => {
      const clientDate = attendanceDate();
      if (!loading && data && clientDate !== data.today && lastRolloverDate.current !== clientDate) {
        lastRolloverDate.current = clientDate;
        refresh();
      }
    }, 1000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [user, data, loading, load]);

  const mark = async (action: "CHECK_IN" | "CHECK_OUT", review?: CheckoutReview, earlyCheckoutReason?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(""); setMessage("Finding your current location…");
    let requestSent = false;
    try {
      const position = await captureLocation();
      setMessage("Saving attendance…");
      requestSent = true;
      const res = await fetch("/api/attendance", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          ...(review ? { review } : {}),
          ...(earlyCheckoutReason ? { earlyCheckoutReason } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to save attendance. Refresh to check your status before retrying.");
      setMessage(`${action === "CHECK_IN" ? "Checked in" : "Checked out"} successfully with your location.`);
      if (action === "CHECK_IN") { setSummaryDate(json.record.workDate); setSummaryRecord(json.record); }
      else { setCheckoutDate(null); celebrateCheckout(review); }
      await load();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Unable to save attendance. Refresh to check your status before retrying.";
      setMessage(""); setError(errMsg);
      // A network failure can happen after a successful write. Refresh state before another attempt.
      if (requestSent) void load().then(() => setError(errMsg));
    } finally { setBusy(false); inFlight.current = false; }
  };

  const current = data?.current;
  const today = data?.todayRecord;
  const completed = data?.records.filter((record) => record.checkOutAt) ?? [];
  const totalMinutes = completed.reduce((sum, record) => sum + Math.floor((Date.parse(record.checkOutAt!) - Date.parse(record.checkInAt)) / 60000), 0);
  const missingCheckouts = data?.records.filter((record) => !record.checkOutAt && record.workDate < data.today).length ?? 0;

  const visibleRecords = (data?.records || []).filter(record => matchesSearch(search, record.user?.name, record.workDate, time(record.checkInAt), record.checkOutAt ? time(record.checkOutAt) : record.workDate < (data?.today || "") ? "Missing checkout" : "Checked in"));
  return <div className="space-y-6">
    {summaryDate && <WorkSummaryModal date={summaryDate} checkInAt={summaryRecord?.checkInAt} shift={summaryRecord} onClose={() => { setSummaryDate(null); setSummaryRecord(null); }} />}
    {checkoutDate && <WorkSummaryModal date={checkoutDate} shift={current} onClose={() => setCheckoutDate(null)} onCheckout={(review, earlyCheckoutReason) => void mark("CHECK_OUT", review, earlyCheckoutReason)} busy={busy} saveError={error} />}
    <div><h1 className="text-2xl font-bold text-slate-900">Staff Attendance<PageHelp page="attendance" /></h1><p className="mt-1 text-sm text-slate-500">Check in and out with your current location. All times are in India Standard Time.</p></div>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div><h2 className="flex items-center gap-2 font-semibold text-slate-900"><Clock3 className="h-5 w-5 text-indigo-600" />My attendance today</h2>
          <p className="mt-2 text-sm text-slate-600">{loading ? "Loading attendance…" : !data ? "Attendance unavailable. Refresh to retry." : current ? `Checked in: ${time(current.checkInAt)}` : today ? `Completed · ${duration(today, data.today)}` : user && onLeaveTodayIds.includes(user.id) ? "On approved leave today" : "Ready to check in"}</p>
          {user && onLeaveTodayIds.includes(user.id) && (
            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              <CalendarOff className="h-3 w-3" /> On Leave Today
            </span>
          )}
          {myPolicy && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {POLICY_MODE_LABELS[myPolicy.mode]} · {myPolicy.startTime}–{myPolicy.endTime} IST ·{" "}
                {myPolicy.mode === "CORPORATE"
                  ? `Target ${myPolicy.targetHours}h`
                  : `Min ${myPolicy.minHours}h / ${myPolicy.targetHours}h`}
              </span>
              {myPolicy.mode === "CORPORATE" && policyEval && (
                policyEval.pendingDeficitMinutes > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                    Pending Hours (Time Bank): {formatMinutesHm(policyEval.pendingDeficitMinutes)} remaining
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    Time Bank: 0h pending
                  </span>
                )
              )}
            </div>
          )}
          {today?.shiftStart && today.shiftEnd && <p className="mt-1 text-sm text-slate-600">Part Time shift · {today.shiftStart}–{today.shiftEnd} IST</p>}
          {(() => {
            const rule = user ? resolveUserGeofence(user.id, geofence) : null;
            if (!rule) return null;
            return (
              <p className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${rule.mode === "exempt" ? "bg-emerald-50 text-emerald-700" : "bg-indigo-50 text-indigo-700"}`}>
                <MapPin className="h-3 w-3" />
                {rule.mode === "exempt" ? "Field work · check in from anywhere" : `Restricted attendance · within ${rule.radiusMeters}m`}
              </p>
            );
          })()}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || loading || !data || !!current || !!today} onClick={() => void mark("CHECK_IN")} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40">Check In</button>
          <button type="button" disabled={busy || loading || !current} onClick={() => { if (current) { setError(""); setCheckoutDate(current.workDate); } }} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40">Check Out</button>
          <button type="button" onClick={() => setLeaveModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-100">
            <CalendarOff className="h-4 w-4" /> Request Leave
          </button>
        </div>
      </div>
      <p className="mt-4 text-xs text-slate-500">Allow location when prompted. Coordinates and GPS accuracy are saved only when you check in or out. One attendance record per IST day; worked hours include breaks. A missed checkout is marked in history and does not block the next day’s check-in.</p>
      {today && <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
        <div><p className="mb-2 text-xs font-semibold text-slate-500">CHECK-IN · {time(today.checkInAt)}</p><Location latitude={today.checkInLatitude} longitude={today.checkInLongitude} accuracy={today.checkInAccuracy} /></div>
        {today.checkOutAt && <div><p className="mb-2 text-xs font-semibold text-slate-500">CHECK-OUT · {time(today.checkOutAt)}</p><Location latitude={today.checkOutLatitude} longitude={today.checkOutLongitude} accuracy={today.checkOutAccuracy} /></div>}
      </div>}
    </section>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}<button type="button" onClick={() => void load()} disabled={busy} className="ml-3 font-semibold underline">Refresh status</button></div>}
    {message && <p role="status" className="text-sm font-medium text-indigo-700">{message}</p>}
    <LeaveRequestsSection
      requests={leaveRequests}
      loading={leaveLoading}
      teamAccess={teamAccess}
      currentUserId={user?.id}
      modalOpen={leaveModalOpen}
      onOpenModal={() => setLeaveModalOpen(true)}
      onCloseModal={() => setLeaveModalOpen(false)}
      onChanged={async () => {
        await loadLeaves();
        await loadPolicy();
      }}
    />
    <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
      <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-5">
        <div className="mr-auto"><h2 className="font-semibold text-slate-900">Attendance history</h2><p className="mt-1 text-xs text-slate-500">{loading ? "Loading…" : `${data?.records.length ?? 0} records · ${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m completed`}</p></div>
        <label className="grid gap-1 text-xs font-medium text-slate-500">Month<input type="month" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} className={control} disabled={busy} /></label>
        {teamAccess && <label className="grid gap-1 text-xs font-medium text-slate-500">View<select value={scope} onChange={(e) => { setScope(e.target.value); setStaffId(""); }} className={control} disabled={busy}><option value="mine">My attendance</option><option value="team">All staff</option></select></label>}
        {teamAccess && scope === "team" && <label className="grid gap-1 text-xs font-medium text-slate-500">Staff<select value={staffId} onChange={(e) => setStaffId(e.target.value)} className={control} disabled={busy}><option value="">All staff</option>{data?.staff.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}</select></label>}
        <button type="button" onClick={() => void load()} disabled={busy || loading} className={control}>Refresh</button>
      </div>
      {!loading && missingCheckouts > 0 && <p role="status" className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800">{missingCheckouts} missing checkout {missingCheckouts === 1 ? "record" : "records"} for the selected month{scope === "team" ? " and staff" : ""}. See the dates and staff names below. Hours are unavailable for these records.</p>}
      <SearchBox value={search} onChange={setSearch} label="Search attendance" placeholder="Staff name, date, time or checkout status…" className="m-5" />
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Date / Staff", "Check In", "Check-in Location", "Check Out", "Check-out Location", "Hours"].map((title) => <th key={title} className="whitespace-nowrap px-5 py-3">{title}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{loading ? <tr><td colSpan={6} className="p-8 text-center text-slate-400">Loading attendance…</td></tr> : visibleRecords.length ? visibleRecords.map((record) => <tr key={record.id}>
          <td className="whitespace-nowrap px-5 py-4"><div className="font-semibold text-slate-900">{record.workDate}</div><div className="text-xs text-slate-500">{record.user?.name}</div></td>
          <td className="whitespace-nowrap px-5 py-4">{time(record.checkInAt)}</td>
          <td className="px-5 py-4"><Location latitude={record.checkInLatitude} longitude={record.checkInLongitude} accuracy={record.checkInAccuracy} /></td>
          <td className="whitespace-nowrap px-5 py-4">{record.checkOutAt ? time(record.checkOutAt) : <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">{record.workDate < (data?.today || "") ? "Missing checkout" : "Checked in"}</span>}</td>
          <td className="px-5 py-4"><Location latitude={record.checkOutLatitude} longitude={record.checkOutLongitude} accuracy={record.checkOutAccuracy} /></td>
          <td className="whitespace-nowrap px-5 py-4">
            <div>{duration(record, data?.today || "")}</div>
            {scope === "mine" && policyEval?.byDate[record.workDate] && policyEval.byDate[record.workDate].status !== "IN_PROGRESS" && (() => {
              const ev = policyEval.byDate[record.workDate];
              if (ev.status === "DEFICIT") {
                return (
                  <span className="mt-1 inline-block rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                    Shortfall -{formatMinutesHm(-ev.deltaMinutes)}
                  </span>
                );
              }
              if (ev.status === "COVERED_BY_LEAVE") {
                return (
                  <span className="mt-1 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Leave Covered
                  </span>
                );
              }
              return (
                <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  {ev.status === "GRACE_MET" ? "Grace OK" : "Target Met"}
                  {ev.deltaMinutes > 0 ? ` (+${formatMinutesHm(ev.deltaMinutes)})` : ""}
                </span>
              );
            })()}
          </td>
        </tr>) : <tr><td colSpan={6} className="p-8 text-center text-slate-400">{error ? "Attendance could not be loaded." : search ? "No attendance records match your search." : "No attendance records for this month."}</td></tr>}</tbody>
      </table></div>
    </section>
  </div>;
}
