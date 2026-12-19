"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Plus, Sparkles, Trash2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { formatINR } from "@/lib/finance-format";

type EventSummary = {
  id: string;
  name: string;
  description: string;
  allocatedBudget: number;
  eventDate: string | null;
  status: string;
  totalIncome: number;
  totalExpense: number;
  remainingBudget: number;
  netBalance: number;
  _count?: { categories: number; transactions: number };
};

export default function FinanceEventsClientPage() {
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [evName, setEvName] = useState("");
  const [evBudget, setEvBudget] = useState("");
  const [evDate, setEvDate] = useState("");
  const [evDesc, setEvDesc] = useState("");
  const [evSaving, setEvSaving] = useState(false);

  const loadEvents = useCallback(async () => {
    const res = await fetch("/api/finance/events", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Unable to load events.");
    setEvents(data.events || []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await loadEvents();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load events.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadEvents]);

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setEvSaving(true);
    setError("");
    try {
      const res = await fetch("/api/finance/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: evName,
          allocatedBudget: Number(evBudget),
          eventDate: evDate || null,
          description: evDesc,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to create event.");
      setEvName("");
      setEvBudget("");
      setEvDate("");
      setEvDesc("");
      setEventModalOpen(false);
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create event.");
    } finally {
      setEvSaving(false);
    }
  }

  async function handleDeleteEvent(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/finance/events/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unable to delete event.");
      setEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete event.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Finance Events</h1>
            <p className="text-xs text-slate-500">
              Click any event to manage its categories, record income &amp; expenses, and view transaction history.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEventModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          New Event
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading events…</p>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">No events yet. Create an event with an allocated budget to start tracking.</p>
          <button
            type="button"
            onClick={() => setEventModalOpen(true)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Create First Event
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((ev) => {
            const pct = Math.min(100, Math.round((ev.totalExpense / Math.max(1, ev.allocatedBudget)) * 100));
            const over = ev.remainingBudget < 0;
            return (
              <div
                key={ev.id}
                className="flex flex-col justify-between space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-indigo-300"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/finance/events/${ev.id}`} className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold text-slate-900 hover:text-indigo-600">{ev.name}</p>
                    <p className="text-xs text-slate-500">
                      {ev.eventDate ? new Date(ev.eventDate).toLocaleDateString("en-IN") : "No date"} ·{" "}
                      {ev._count?.categories ?? 0} categories · {ev._count?.transactions ?? 0} txns
                    </p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleDeleteEvent(ev.id)}
                    aria-label={`Delete ${ev.name}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <Link href={`/finance/events/${ev.id}`} className="block space-y-2">
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${over ? "bg-rose-500" : "bg-indigo-600"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Allocated: {formatINR(ev.allocatedBudget)}</span>
                    <span className={`font-semibold ${over ? "text-rose-600" : "text-emerald-600"}`}>
                      {over ? `Over ${formatINR(Math.abs(ev.remainingBudget))}` : `${formatINR(ev.remainingBudget)} left`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs font-semibold text-indigo-600">
                    <span>Spent: {formatINR(ev.totalExpense)} · Income: {formatINR(ev.totalIncome)}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </div>
                </Link>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={eventModalOpen}
        onClose={() => { if (!evSaving) setEventModalOpen(false); }}
        title="Create Finance Event"
        subtitle="Allocate a dedicated budget and track event income & expenses separately"
        maxWidth="md"
      >
        <form onSubmit={handleCreateEvent} className="space-y-3 text-sm">
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Event Name *
            <input
              required
              value={evName}
              onChange={(e) => setEvName(e.target.value)}
              placeholder="e.g. Annual Product Launch"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Allocated Budget (₹) *
              <input
                required
                type="number"
                min="1"
                step="0.01"
                value={evBudget}
                onChange={(e) => setEvBudget(e.target.value)}
                placeholder="50000"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Event Date (optional)
              <input
                type="date"
                value={evDate}
                onChange={(e) => setEvDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Notes (optional)
            <textarea
              rows={2}
              value={evDesc}
              onChange={(e) => setEvDesc(e.target.value)}
              placeholder="Event purpose or notes"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={evSaving}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {evSaving ? "Creating…" : "Create Event"}
          </button>
        </form>
      </Modal>
    </div>
  );
}
