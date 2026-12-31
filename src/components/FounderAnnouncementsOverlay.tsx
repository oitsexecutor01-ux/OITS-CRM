"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Megaphone, Clock, CheckCircle2, X, ArrowRight, Pin } from "lucide-react";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import {
  FOUNDER_ANNOUNCEMENT_CATEGORIES,
  formatHHmm12h,
  type FounderAnnouncementCategoryValue,
} from "@/lib/founder-announcements";

type PendingPopup = {
  id: string;
  category: FounderAnnouncementCategoryValue;
  title: string;
  message: string;
  startsAt: string;
  endsAt: string;
  requireAckBeforeCheckIn: boolean;
  isPinned: boolean;
  createdBy: { id: string; name: string; roleTitle: string | null };
  activeSlot: { slotKey: string; slotLabel: "MORNING" | "EVENING"; triggerTime: string } | null;
  status: "ACTIVE" | "SCHEDULED" | "EXPIRED";
};

export function FounderAnnouncementPopup() {
  const [popups, setPopups] = useState<PendingPopup[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [forceOpen, setForceOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/founder-announcements", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setPopups(data.pendingPopups || []);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    const timer = window.setInterval(() => void load(), 60_000);
    const onOpen = () => {
      setDismissedIds([]);
      setForceOpen(true);
      void load();
    };
    window.addEventListener("oits:open-founder-popup", onOpen);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("oits:open-founder-popup", onOpen);
    };
  }, [load]);

  useLiveRefresh(["founder-announcements"], load);

  const visiblePopups = popups.filter((p) => forceOpen || !dismissedIds.includes(p.id));
  const current = visiblePopups[0];
  if (!current) return null;

  const catMeta = FOUNDER_ANNOUNCEMENT_CATEGORIES.find((c) => c.value === current.category);

  const acknowledge = async (item: PendingPopup) => {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/founder-announcements/${encodeURIComponent(item.id)}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotKey: item.activeSlot?.slotKey }),
      });
      if (res.ok) {
        setPopups((prev) => prev.filter((p) => p.id !== item.id));
        setForceOpen(false);
        window.dispatchEvent(new CustomEvent("oits:founder-announcements-updated"));
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="founder-announcement-modal-title"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              <Megaphone className="h-3.5 w-3.5" />
              Founder Briefing
            </span>
            {catMeta && (
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${catMeta.badgeClass}`}>
                {catMeta.label}
              </span>
            )}
            {current.activeSlot && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                <Clock className="h-3 w-3" />
                {current.activeSlot.slotLabel === "MORNING" ? "Morning" : "Evening"} ·{" "}
                {formatHHmm12h(current.activeSlot.triggerTime)}
              </span>
            )}
          </div>
          {!current.requireAckBeforeCheckIn && (
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, current.id])}
              className="rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
              aria-label="Close announcement"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <h2 id="founder-announcement-modal-title" className="mt-4 text-lg font-bold">
          {current.title}
        </h2>
        <p className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
          {current.message}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
          <span>
            From {current.createdBy.name}
            {visiblePopups.length > 1 ? ` · 1 of ${visiblePopups.length} announcements` : ""}
          </span>
          {current.requireAckBeforeCheckIn && (
            <span className="font-medium text-amber-700">
              Acknowledge to continue to Check-In
            </span>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {!current.requireAckBeforeCheckIn && (
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, current.id])}
              className="rounded-xl border border-border px-4 py-2 text-xs font-medium hover:bg-secondary"
            >
              Close
            </button>
          )}
          <button
            type="button"
            disabled={busyId === current.id}
            onClick={() => void acknowledge(current)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-95 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {busyId === current.id ? "Confirming..." : "Acknowledge & Continue"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function FounderAnnouncementDashboardBanner() {
  const [items, setItems] = useState<PendingPopup[]>([]);
  const [canManage, setCanManage] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/founder-announcements", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setCanManage(Boolean(data.canManage));
      const active = (data.announcements || []).filter(
        (a: PendingPopup) => a.status === "ACTIVE",
      );
      setItems(active.slice(0, 3));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    const onUpdated = () => void load();
    window.addEventListener("oits:founder-announcements-updated", onUpdated);
    return () => window.removeEventListener("oits:founder-announcements-updated", onUpdated);
  }, [load]);

  useLiveRefresh(["founder-announcements"], load);

  if (items.length === 0 && !canManage) return null;

  return (
    <section className="rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 via-white to-amber-50/60 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Megaphone className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Founder Announcements &amp; Plans</h2>
            <p className="text-xs text-slate-500">
              Active weekly, monthly, yearly plans and team goals
            </p>
          </div>
        </div>
        <Link
          href="/announcements"
          className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
        >
          {canManage ? "Manage Announcements" : "View All"}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {items.length > 0 && (
        <div className="mt-3 grid gap-2.5 md:grid-cols-3">
          {items.map((item) => {
            const catMeta = FOUNDER_ANNOUNCEMENT_CATEGORIES.find((c) => c.value === item.category);
            return (
              <Link
                key={item.id}
                href="/announcements"
                className="group rounded-xl border border-slate-200/80 bg-white p-3 transition hover:border-indigo-300 hover:shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  {catMeta && (
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${catMeta.badgeClass}`}>
                      {catMeta.label}
                    </span>
                  )}
                  {item.isPinned && <Pin className="h-3 w-3 text-amber-600" />}
                </div>
                <p className="mt-1.5 line-clamp-1 text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                  {item.title}
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">{item.message}</p>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
