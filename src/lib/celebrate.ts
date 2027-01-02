import { attendanceDate } from "./attendance";
import type { CheckoutReview } from "./attendance-review";

export type CelebrationKind =
  | "task" | "regular-task" | "daily-log" | "all-tasks" | "won" | "new-client"
  | "paid" | "lead" | "follow-up" | "goal" | "streak";
export type Celebration = { kind: CelebrationKind; title?: string; text?: string };

export const CELEBRATE_EVENT = "oits:celebrate";
/** No effect stays on screen longer than this. */
export const CELEBRATION_MS = 2000;
const SOUND_KEY = "oits-celebration-sound";

/** Call only after the save has succeeded. CelebrationLayer plays it over the page without blocking clicks. */
export function celebrate(kind: CelebrationKind, card: Omit<Celebration, "kind"> = {}) {
  window.dispatchEvent(new CustomEvent<Celebration>(CELEBRATE_EVENT, { detail: { kind, ...card } }));
}

/** Off until the person turns it on, per browser. */
export function celebrationSoundOn() {
  try { return window.localStorage.getItem(SOUND_KEY) === "1"; } catch { return false; }
}
export function saveCelebrationSound(on: boolean) {
  try { window.localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* Storage is blocked; the sound stays off. */ }
}

/** A small burst, then the big one when it was the person's own last pending task. */
export async function celebrateTask(own: boolean) {
  celebrate("task");
  if (!own) return;
  const facts = await fetch("/api/ai-assistant/robot", { cache: "no-store" })
    .then(response => response.ok ? response.json() : null).catch(() => null);
  if (facts?.tasksPending === 0) celebrate("all-tasks");
}

export function celebrateCheckout(review?: CheckoutReview) {
  const finished = (kind: string) => !!review?.items.some(item => item.kind === kind && item.decision === "FINISHED");
  if (finished("task")) void celebrateTask(true);
  if (finished("log")) celebrate("daily-log");
}

const previousDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Days in a row with a daily log, ending today. A Sunday without a log is skipped, not counted as a break. */
export function dailyLogStreak(days: ReadonlySet<string>, today: string) {
  let count = 0;
  let day = today;
  while (days.has(day) || (count > 0 && new Date(`${day}T00:00:00Z`).getUTCDay() === 0)) {
    if (days.has(day)) count++;
    day = previousDay(day);
  }
  return { count, brokenOn: day };
}

/** Both-side party paper for a new log, plus a badge on every seventh day in a row. */
export async function celebrateDailyLog(userId: string | undefined, workDate: string) {
  celebrate("daily-log");
  const today = attendanceDate();
  if (!userId || workDate !== today) return;
  try {
    const days = new Set<string>();
    let month = today.slice(0, 7);
    let streak = { count: 0, brokenOn: today };
    for (let read = 0; read < 12 && streak.brokenOn.slice(0, 7) >= month; read++) {
      const params = new URLSearchParams({ month, calendar: "true", userId });
      const response = await fetch(`/api/daily-logs?${params}`, { cache: "no-store" });
      if (!response.ok) return;
      const counts: Record<string, number> = (await response.json()).counts ?? {};
      if (read === 0 && counts[today] !== 1) return; // The badge belongs to the day's first log.
      for (const [day, count] of Object.entries(counts)) if (count > 0) days.add(day);
      streak = dailyLogStreak(days, today);
      month = previousDay(`${month}-01`).slice(0, 7);
    }
    if (streak.count > 0 && streak.count % 7 === 0)
      celebrate("streak", { title: `${streak.count} day streak 🔥`, text: "Thodarndhu daily log potteenga, super!" });
  } catch { /* The log is saved; a missing badge is harmless. */ }
}
