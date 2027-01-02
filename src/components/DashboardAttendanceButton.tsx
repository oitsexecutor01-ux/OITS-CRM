"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock3 } from "lucide-react";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { WorkSummaryModal } from "@/app/(crm)/attendance/WorkSummaryModal";
import { attendanceDate } from "@/lib/attendance";
import type { CheckoutReview } from "@/lib/attendance-review";
import { celebrateCheckout } from "@/lib/celebrate";

interface AttendanceRecord {
  id: string;
  workDate: string;
  checkInAt: string;
  checkOutAt: string | null;
}

function getIstHour(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return Number(parts.find((p) => p.type === "hour")?.value ?? 0);
}

function formatCheckInTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(new Date(iso))
    .toUpperCase();
}

function captureLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(new Error("Location requires HTTPS."));
    if (!navigator.geolocation) return reject(new Error("Location is unavailable in this browser."));
    navigator.geolocation.getCurrentPosition(
      resolve,
      (error) => {
        reject(
          new Error(
            error.code === 1
              ? "Location permission denied. Allow location in browser settings."
              : error.code === 3
                ? "Location request timed out. Check GPS settings and retry."
                : "Unable to find your location."
          )
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  });
}

export function DashboardAttendanceButton() {
  const [current, setCurrent] = useState<AttendanceRecord | null>(null);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [istHour, setIstHour] = useState(() => getIstHour());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summaryDate, setSummaryDate] = useState<string | null>(null);
  const [summaryCheckInAt, setSummaryCheckInAt] = useState<string | null>(null);
  const [checkoutDate, setCheckoutDate] = useState<string | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    try {
      const month = attendanceDate().slice(0, 7);
      const res = await fetch(`/api/attendance?month=${encodeURIComponent(month)}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      setCurrent(json.current ?? null);
      setTodayRecord(json.todayRecord ?? null);
      setLoaded(true);
    } catch {
      // keep silent on dashboard header
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    const timer = window.setInterval(() => setIstHour(getIstHour()), 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  useLiveRefresh(["attendance"], () => load(), !busy && !checkoutDate && !summaryDate);

  const mark = async (action: "CHECK_IN" | "CHECK_OUT", review?: CheckoutReview, earlyCheckoutReason?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (action === "CHECK_IN") {
        const annRes = await fetch("/api/founder-announcements", { cache: "no-store" }).catch(() => null);
        if (annRes?.ok) {
          const annData = await annRes.json().catch(() => null);
          if (annData?.hasBlockingPopup) {
            window.dispatchEvent(new CustomEvent("oits:open-founder-popup"));
            throw new Error("Please acknowledge the Founder Announcement pop-up before checking in.");
          }
        }
      }
      const position = await captureLocation();
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          ...(review ? { review } : {}),
          ...(earlyCheckoutReason ? { earlyCheckoutReason } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save attendance.");
      if (action === "CHECK_IN") {
        setSummaryDate(json.record.workDate);
        setSummaryCheckInAt(json.record.checkInAt ?? null);
      } else {
        setCheckoutDate(null);
        celebrateCheckout(review);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save attendance.");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  };

  if (!loaded) return null;

  const showCheckIn = !current && !todayRecord;
  const showCheckOut = !!current && istHour >= 16;

  return (
    <>
      {summaryDate && (
        <WorkSummaryModal
          date={summaryDate}
          checkInAt={summaryCheckInAt}
          onClose={() => {
            setSummaryDate(null);
            setSummaryCheckInAt(null);
          }}
        />
      )}
      {checkoutDate && (
        <WorkSummaryModal
          date={checkoutDate}
          onClose={() => setCheckoutDate(null)}
          onCheckout={(review, earlyCheckoutReason) => void mark("CHECK_OUT", review, earlyCheckoutReason)}
          busy={busy}
          saveError={error}
        />
      )}

      {showCheckIn ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void mark("CHECK_IN")}
          title={error || "Check in with your current location"}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
        >
          <Clock3 className="h-3.5 w-3.5" />
          {busy ? "Checking in…" : "Check In"}
        </button>
      ) : showCheckOut ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (current) {
              setError("");
              setCheckoutDate(current.workDate);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
        >
          <Clock3 className="h-3.5 w-3.5" />
          Check Out
        </button>
      ) : current ? (
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
          <Clock3 className="h-3.5 w-3.5" />
          Checked in · {formatCheckInTime(current.checkInAt)}
        </span>
      ) : null}

      {error && showCheckIn && (
        <span role="alert" className="w-full text-right text-xs font-medium text-rose-600 sm:w-auto">
          {error}
        </span>
      )}
    </>
  );
}
