import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyLogTime, formatDailyLogTime } from "../src/lib/daily-log-time";

test("completed logs with zero reported minutes recover total time and freeze after later edits", () => {
  const log = {
    status: "COMPLETED", minutes: 0, startedAt: "2026-12-08T10:00:00Z", updatedAt: "2026-12-09T12:00:00Z",
    history: [
      { fromStatus: "IN_PROGRESS", toStatus: "COMPLETED", createdAt: "2026-12-08T11:35:00Z" },
      { fromStatus: "COMPLETED", toStatus: "COMPLETED", createdAt: "2026-12-09T12:00:00Z" },
    ],
  };
  assert.deepEqual(dailyLogTime(log), { totalSpentSeconds: 5700, completedAt: "2026-12-08T11:35:00.000Z" });
  assert.equal(formatDailyLogTime(dailyLogTime(log).totalSpentSeconds), "1h 35m");
});

test("short and multi-day work display accurate elapsed time", () => {
  const log = { status: "COMPLETED", minutes: 0, startedAt: "2026-12-08T10:00:00Z", updatedAt: "2026-12-08T10:00:25Z" };
  assert.equal(formatDailyLogTime(dailyLogTime(log).totalSpentSeconds), "25s");
  assert.equal(formatDailyLogTime(dailyLogTime({ ...log, updatedAt: "2026-12-10T11:30:00Z" }).totalSpentSeconds), "49h 30m");
});

test("running work uses the current time, and the latest completion stops reopened work", () => {
  const log = { status: "IN_PROGRESS", minutes: 0, startedAt: "2026-12-08T10:00:00Z" };
  assert.equal(dailyLogTime(log, new Date("2026-12-08T10:05:00Z")).totalSpentSeconds, 300);
  const history = [
    { fromStatus: "IN_PROGRESS", toStatus: "COMPLETED", createdAt: "2026-12-08T10:15:00Z" },
    { fromStatus: "IN_PROGRESS", toStatus: "COMPLETED", createdAt: "2026-12-08T11:00:00Z" },
  ];
  assert.equal(dailyLogTime({ ...log, status: "COMPLETED", history }).totalSpentSeconds, 3600);
});

test("legacy manual entries keep reported time, and invalid timestamps never produce negative or NaN totals", () => {
  assert.equal(dailyLogTime({ status: "COMPLETED", minutes: 90 }).totalSpentSeconds, 5400);
  assert.equal(dailyLogTime({ status: "COMPLETED", minutes: 30, startedAt: "invalid" }).totalSpentSeconds, 1800);
  assert.equal(dailyLogTime({ status: "COMPLETED", minutes: 0, startedAt: "2026-12-08T11:00:00Z", updatedAt: "2026-12-08T10:00:00Z" }).totalSpentSeconds, 0);
});
