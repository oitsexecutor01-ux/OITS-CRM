type TimeValue = Date | string | null | undefined;
type TimedLog = {
  status: string;
  minutes: number;
  startedAt?: TimeValue;
  updatedAt?: TimeValue;
  history?: readonly { fromStatus?: string | null; toStatus: string; createdAt?: TimeValue }[];
};

function timestamp(value: TimeValue) {
  return value ? new Date(value).getTime() : NaN;
}

// Completion history freezes the end time even when notes are edited later.
// This also recovers elapsed time for already completed logs saved with 0 minutes.
export function dailyLogTime(log: TimedLog, now = new Date()) {
  const start = timestamp(log.startedAt);
  const completion = [...(log.history ?? [])].reverse().find(entry =>
    entry.toStatus === "COMPLETED" && entry.fromStatus !== "COMPLETED");
  const end = log.status === "COMPLETED"
    ? timestamp(completion?.createdAt ?? log.updatedAt)
    : now.getTime();
  const tracked = ["IN_PROGRESS", "BLOCKED", "COMPLETED"].includes(log.status) && Number.isFinite(start) && Number.isFinite(end);
  return {
    totalSpentSeconds: tracked ? Math.max(0, Math.floor((end - start) / 1000)) : Math.max(0, log.minutes * 60),
    completedAt: log.status === "COMPLETED" && Number.isFinite(end) ? new Date(end).toISOString() : null,
  };
}

export function formatDailyLogTime(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
