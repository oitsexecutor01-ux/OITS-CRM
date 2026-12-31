"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, LockKeyhole, Trash2 } from "lucide-react";
import { attendanceDate } from "@/lib/attendance";
import type { DiaryEntry } from "@/app/api/notes/diary/route";
import styles from "./notes.module.css";

function shiftDate(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function formatDayName(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
  }).format(dt);
}

function formatShortDate(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

export function DailyDiarySection() {
  const [date, setDate] = useState(() => attendanceDate());
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [flipDir, setFlipDir] = useState<"next" | "prev" | null>(null);
  const [flipSeq, setFlipSeq] = useState(0);
  const flipTimer = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const syncEditorToDate = useCallback((targetDate: string, list: DiaryEntry[]) => {
    const match = list.find((e) => e.date === targetDate);
    setTitle(match?.title ?? "");
    setContent(match?.content ?? "");
  }, []);

  const navigateToDate = useCallback((targetDate: string) => {
    if (!targetDate || targetDate === date) return;
    const dir = targetDate > date ? "next" : "prev";
    setDate(targetDate);
    syncEditorToDate(targetDate, entries);
    setNotice("");
    setError("");
    setFlipDir(dir);
    setFlipSeq((s) => s + 1);
    if (flipTimer.current) window.clearTimeout(flipTimer.current);
    flipTimer.current = window.setTimeout(() => setFlipDir(null), 420);
  }, [date, entries, syncEditorToDate]);

  useEffect(() => () => {
    if (flipTimer.current) window.clearTimeout(flipTimer.current);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/notes/diary", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load diary.");
      const list = Array.isArray(json.entries) ? (json.entries as DiaryEntry[]) : [];
      setEntries(list);
      syncEditorToDate(attendanceDate(), list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load diary.");
    } finally {
      setLoading(false);
    }
  }, [syncEditorToDate]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function saveEntry(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/notes/diary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, title, content }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save diary entry.");
      const next = Array.isArray(json.entries) ? (json.entries as DiaryEntry[]) : [];
      setEntries(next);
      setNotice(`Saved for ${formatShortDate(date)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save diary entry.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteEntry(targetDate: string) {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/notes/diary", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: targetDate }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to delete diary entry.");
      const next = Array.isArray(json.entries) ? (json.entries as DiaryEntry[]) : [];
      setEntries(next);
      if (targetDate === date) {
        setTitle("");
        setContent("");
      }
      setNotice("Page cleared.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete diary entry.");
    } finally {
      setSaving(false);
    }
  }

  const today = attendanceDate();
  const hasEntryForDate = entries.some((e) => e.date === date);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <BookOpen className="h-6 w-6 text-indigo-600" />
            Daily Diary
          </h1>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
            <LockKeyhole className="h-3.5 w-3.5" />
            Personal notebook · Only you can see your diary pages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Pick diary date"
            value={date}
            onChange={(e) => { if (e.target.value) navigateToDate(e.target.value); }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
          />
          {date !== today && (
            <button
              type="button"
              onClick={() => navigateToDate(today)}
              className="rounded-xl bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              Today
            </button>
          )}
        </div>
      </div>

      <div
        className={styles.diaryBook}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
          const delta = endX - touchStartX.current;
          touchStartX.current = null;
          if (delta > 50) navigateToDate(shiftDate(date, -1));
          else if (delta < -50) navigateToDate(shiftDate(date, 1));
        }}
      >
        <form
          key={`${date}-${flipSeq}`}
          onSubmit={saveEntry}
          className={`${styles.diaryPage} ${
            flipDir === "next" ? styles.flipNext : flipDir === "prev" ? styles.flipPrev : ""
          } flex min-h-[420px] flex-col justify-between rounded-r-3xl rounded-l-lg border border-amber-200/80 p-5 pl-14 sm:p-7 sm:pl-16`}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-amber-200/70 pb-3">
              <div>
                <span className="text-lg font-bold text-slate-900">{formatDayName(date)}</span>
                <span className="ml-2 text-xs font-semibold text-amber-800">
                  {date === today ? "· Today" : ""}
                </span>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-600">{formatShortDate(date)}</span>
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder="Heading (optional)…"
              className="w-full border-0 bg-transparent text-base font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />

            <textarea
              rows={9}
              required
              maxLength={20000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={`Write your page for ${formatShortDate(date)}…`}
              className="w-full resize-y border-0 bg-transparent text-sm leading-8 text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          <div className="space-y-3 pt-4">
            {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
            {notice && <p role="status" className="text-xs font-medium text-emerald-700">{notice}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/60 pt-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous day page"
                  onClick={() => navigateToDate(shiftDate(date, -1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                >
                  <ChevronLeft className="h-4 w-4" /> Prev
                </button>
                <button
                  type="button"
                  aria-label="Next day page"
                  onClick={() => navigateToDate(shiftDate(date, 1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                {hasEntryForDate && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void deleteEntry(date)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || !content.trim()}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? "Saving…" : hasEntryForDate ? "Update Page" : "Save Page"}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {!loading && entries.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Saved Pages ({entries.length})
          </h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {entries.slice(0, 20).map((entry) => (
              <button
                key={entry.date}
                type="button"
                onClick={() => navigateToDate(entry.date)}
                className={`rounded-xl border px-3 py-1.5 text-left text-xs transition ${
                  entry.date === date
                    ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span className="font-mono font-bold">{entry.date}</span>
                {entry.title ? ` · ${entry.title}` : ""}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
