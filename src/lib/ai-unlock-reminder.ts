export const UNLOCK_REMINDER_INTERVAL_MS = 60 * 60_000;

/**
 * Decides whether the locked AI robot should ask to be unlocked.
 * `since` is when it was locked or last asked; `null` or an unusable value starts a new hour.
 */
export function checkUnlockReminder(since: number | null, now: number): { due: boolean; since: number } {
  if (since === null || !Number.isFinite(since) || since <= 0 || since > now) return { due: false, since: now };
  return now - since >= UNLOCK_REMINDER_INTERVAL_MS ? { due: true, since: now } : { due: false, since };
}
