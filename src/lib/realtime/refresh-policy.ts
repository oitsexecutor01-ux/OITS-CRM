export const SYNC_INTERVAL = 120_000;
export const RECOVERY_INTERVAL = 300_000;
export const PRIORITY_INTERVAL = 30_000;

export function dueRefresh(now: number, lastSync: number, lastPrioritySync: number, connected: boolean): "all" | "priority" | null {
  if (now - lastSync >= (connected ? RECOVERY_INTERVAL : SYNC_INTERVAL)) return "all";
  if (now - lastPrioritySync >= (connected ? SYNC_INTERVAL : PRIORITY_INTERVAL)) return "priority";
  return null;
}
