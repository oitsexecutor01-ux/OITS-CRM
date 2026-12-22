"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/Modal";
import { earlyCheckoutMinutes, isLateCheckIn, lateMinutes } from "@/lib/attendance";
import type { CheckoutItem, CheckoutReview } from "@/lib/attendance-review";

interface WorkItem {
  id: string;
  title: string;
  status: string;
  date: string | null;
  detail?: string;
  missed?: string;
  review?: { kind: CheckoutItem["kind"]; version: CheckoutItem["version"]; canFinish: boolean };
}
interface WorkSection {
  title: string;
  href: string;
  items: WorkItem[];
}

export function WorkSummaryModal({ date, checkInAt = null, onClose, onCheckout, busy = false, saveError = "" }: {
  date: string;
  checkInAt?: string | null;
  onClose: () => void;
  onCheckout?: (review?: CheckoutReview, earlyCheckoutReason?: string) => void;
  busy?: boolean;
  saveError?: string;
}) {
  const checkout = !!onCheckout;
  const [sections, setSections] = useState<WorkSection[] | null>(null);
  const [priority, setPriority] = useState("");
  const [tomorrowPriority, setTomorrowPriority] = useState("");
  const [items, setItems] = useState<Record<string, CheckoutItem>>({});
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [serverIsLate, setServerIsLate] = useState(false);
  const [serverLateMinutes, setServerLateMinutes] = useState(0);
  const [savedLateReason, setSavedLateReason] = useState<string | null>(null);
  const [lateReason, setLateReason] = useState("");
  const [lateReasonError, setLateReasonError] = useState("");
  const [savingReason, setSavingReason] = useState(false);
  const [earlyReason, setEarlyReason] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!checkout) return;
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, [checkout]);

  const isLate = !checkout && (checkInAt ? isLateCheckIn(checkInAt) : serverIsLate);
  const minutesLate = checkInAt ? lateMinutes(checkInAt) : serverLateMinutes;
  const requiresLateReason = isLate && !savedLateReason;
  const minutesEarly = checkout ? earlyCheckoutMinutes(now) : 0;
  const isEarlyCheckout = checkout && minutesEarly > 0;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/attendance/work-summary?date=${encodeURIComponent(date)}&mode=${checkout ? "checkout" : "checkin"}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Work summary unavailable");
        const result = await response.json();
        if (!controller.signal.aborted) {
          setSections(result.sections);
          setPriority(result.priority);
          if (typeof result.isLate === "boolean") setServerIsLate(result.isLate);
          if (typeof result.lateMinutes === "number") setServerLateMinutes(result.lateMinutes);
          if (result.lateReason) {
            setSavedLateReason(result.lateReason);
            setLateReason(result.lateReason);
          }
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [date, attempt, checkout]);

  function changeItem(item: WorkItem, change: Partial<CheckoutItem>) {
    if (!item.review) return;
    const key = `${item.review.kind}:${item.id}`;
    const initial: CheckoutItem = { kind: item.review.kind, id: item.id, version: item.review.version, decision: "PENDING", reason: "", blockers: "" };
    setItems(previous => ({ ...previous, [key]: { ...initial, ...previous[key], ...change } }));
  }

  function refresh() {
    setItems({});
    setError(false);
    setSections(null);
    setAttempt(value => value + 1);
  }

  async function submitLateReason() {
    const trimmed = lateReason.trim();
    if (!trimmed) {
      setLateReasonError("Please enter why you are late before closing.");
      return;
    }
    setSavingReason(true);
    setLateReasonError("");
    try {
      const response = await fetch("/api/attendance/late-reason", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, reason: trimmed }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to save late reason.");
      setSavedLateReason(trimmed);
      onClose();
    } catch (err) {
      setLateReasonError(err instanceof Error ? err.message : "Unable to save late reason.");
    } finally {
      setSavingReason(false);
    }
  }

  const inputClass = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700";
  return <Modal open title={checkout ? "End-of-day work review" : "Today's work"} subtitle={checkout ? `Review unfinished work before checking out · ${date}` : `Check-in successful · ${date}`} onClose={() => { if (!busy && !requiresLateReason) onClose(); }} dismissible={!requiresLateReason} maxWidth="2xl">
    {priority && <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
      <h3 className="text-sm font-semibold text-indigo-900">Today&apos;s first priority</h3>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-indigo-900">{priority}</p>
    </div>}
    {error ? <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
      {checkout ? "Your work summary could not be loaded. You can retry or check out without the review." : "Attendance is saved, but your work summary could not be loaded."}
      <button type="button" className="ml-2 font-semibold underline" onClick={refresh}>Retry</button>
    </div> : !sections ? <p role="status" className="text-sm text-slate-500">Loading your work…</p> :
      sections.some(section => section.items.length > 0) ? <div className="space-y-5">
        {checkout && <p className="text-sm text-slate-600">Review any items you want to update. Finished items are completed in their original module. Pending and carry-forward items remain open, with their existing dates.</p>}
        {sections.filter(section => section.items.length > 0).map(section => <section key={section.title} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900">{section.title} <span className="text-sm text-slate-500">({section.items.length})</span></h3>
            {!checkout && <Link href={section.href} className="text-sm font-medium text-indigo-600 hover:underline">View all</Link>}
          </div>
          <ul className="mt-2 divide-y divide-slate-100">
              {section.items.map(item => {
                const selected = item.review && items[`${item.review.kind}:${item.id}`];
                return <li key={item.id} className="py-3 text-sm">
                  <div className="break-words font-medium text-slate-900">{item.title}</div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
                    <span className="capitalize">{item.status}</span>
                    <span>{item.date ?? "No due date"}</span>
                    {checkout && item.missed && <span className="font-semibold text-amber-700">{item.missed}</span>}
                  </div>
                  {item.detail && <p className="mt-1 line-clamp-3 break-words text-xs text-slate-500">{item.detail}</p>}
                  {checkout && item.review && <div className="mt-3 space-y-2">
                    <label className="block text-xs font-medium text-slate-600">Work outcome
                      <select className={inputClass} disabled={busy} value={selected?.decision ?? ""} onChange={event => {
                        const decision = event.target.value as CheckoutItem["decision"] | "";
                        if (decision) changeItem(item, { decision });
                        else setItems(previous => {
                          const next = { ...previous };
                          delete next[`${item.review!.kind}:${item.id}`];
                          return next;
                        });
                      }}>
                        <option value="">Keep current status</option>
                        {item.review.canFinish && <option value="FINISHED">Finished</option>}
                        <option value="PENDING">Pending</option>
                        <option value="CARRY_FORWARD">Carry forward to tomorrow</option>
                      </select>
                    </label>
                    {!item.review.canFinish && <p className="text-xs text-slate-500">Daily Log approval and start are required before finishing.</p>}
                    {selected && <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-xs font-medium text-slate-600">{selected.decision === "FINISHED" ? "Completion note" : "Reason unfinished"}
                        <textarea disabled={busy} className={inputClass} rows={2} maxLength={2000} value={selected.reason} onChange={event => changeItem(item, { reason: event.target.value })} placeholder="Optional" />
                      </label>
                      <label className="text-xs font-medium text-slate-600">Blockers
                        <textarea disabled={busy} className={inputClass} rows={2} maxLength={2000} value={selected.blockers} onChange={event => changeItem(item, { blockers: event.target.value })} placeholder="Optional" />
                      </label>
                    </div>}
                  </div>}
                </li>;
              })}
            </ul>
        </section>)}
      </div> : null}
    {checkout && <label className="mt-5 block text-sm font-semibold text-slate-900">Tomorrow&apos;s first priority
      <textarea disabled={busy} className={`${inputClass} mt-2`} rows={3} maxLength={1000} value={tomorrowPriority} onChange={event => setTomorrowPriority(event.target.value)} placeholder="What will you tackle first tomorrow?" />
    </label>}
    {checkout && isEarlyCheckout && <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="early-check-out-reason" className="text-sm font-semibold text-amber-900">
          Why are you leaving early? <span className="text-rose-600" aria-hidden="true">*</span>
          <span className="sr-only">(required)</span>
        </label>
        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">{Math.floor(minutesEarly / 60) > 0 ? `${Math.floor(minutesEarly / 60)}h ${minutesEarly % 60}m` : `${minutesEarly}m`} early (before 7:00 PM)</span>
      </div>
      <textarea
        id="early-check-out-reason"
        required
        aria-required="true"
        disabled={busy}
        rows={3}
        maxLength={1000}
        value={earlyReason}
        onChange={event => setEarlyReason(event.target.value)}
        placeholder="Enter the reason for checking out before 7:00 PM…"
        className="mt-2 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200"
      />
      <p className="mt-1.5 text-xs text-amber-800">This field is required for early check-out before 7:00 PM IST.</p>
    </div>}
    {!checkout && isLate && <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="late-check-in-reason" className="text-sm font-semibold text-rose-900">
          Why you are late <span className="text-rose-600" aria-hidden="true">*</span>
          <span className="sr-only">(required)</span>
        </label>
        {minutesLate > 0 && <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">{Math.floor(minutesLate / 60) > 0 ? `${Math.floor(minutesLate / 60)}h ${minutesLate % 60}m` : `${minutesLate}m`} late (after 10:00 AM)</span>}
      </div>
      <textarea
        id="late-check-in-reason"
        required
        aria-required="true"
        disabled={savingReason}
        rows={3}
        maxLength={1000}
        value={lateReason}
        onChange={event => {
          setLateReason(event.target.value);
          if (lateReasonError) setLateReasonError("");
        }}
        placeholder="Enter the reason for checking in after 10:00 AM…"
        className="mt-2 w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-200"
      />
      {requiresLateReason && <p className="mt-1.5 text-xs text-rose-700">This field is required. Enter your reason to close this popup.</p>}
      {lateReasonError && <p role="alert" className="mt-1.5 text-xs font-medium text-rose-700">{lateReasonError}</p>}
    </div>}
    {checkout && saveError && <div role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
      {saveError}<button type="button" disabled={busy} onClick={refresh} className="ml-2 font-semibold underline">Refresh work</button>
    </div>}
    <div className="mt-5 flex flex-wrap justify-end gap-2">
      {onCheckout ? <>
        <button type="button" disabled={busy} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancel</button>
        <button type="button" disabled={busy || (isEarlyCheckout && !earlyReason.trim())} onClick={() => onCheckout(Object.keys(items).length || tomorrowPriority.trim() ? { workDate: date, items: Object.values(items), tomorrowPriority } : undefined, isEarlyCheckout ? earlyReason.trim() : undefined)} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40">{busy ? "Checking out…" : Object.keys(items).length || tomorrowPriority.trim() ? "Save review & check out" : "Check out"}</button>
      </> : requiresLateReason ? (
        <button type="button" disabled={savingReason || !lateReason.trim()} onClick={() => void submitLateReason()} className="rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40">{savingReason ? "Saving…" : "Save reason & continue"}</button>
      ) : (
        <button type="button" onClick={onClose} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">Got it</button>
      )}
    </div>
  </Modal>;
}
