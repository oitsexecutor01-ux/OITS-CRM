import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateAttendancePolicy, formatMinutesHm } from "../src/lib/attendance-policy";
import type { LeaveRequestRecord } from "../src/lib/leave-requests";

test("Standard Flexible treats 9h on a 10h target (min 9h) as GRACE_MET with zero deficit", () => {
  const result = evaluateAttendancePolicy(
    { mode: "FLEXIBLE", targetHours: 10, minHours: 9 },
    [
      {
        workDate: "2026-12-30",
        checkInAt: "2026-12-30T04:00:00.000Z",
        checkOutAt: "2026-12-30T13:00:00.000Z", // 9h
      },
    ],
    [],
  );
  assert.equal(result.byDate["2026-12-30"].status, "GRACE_MET");
  assert.equal(result.pendingDeficitMinutes, 0);
});

test("Strict Corporate tracks pending deficit in Time Bank and clears it with extra hours next day", () => {
  const day1Only = evaluateAttendancePolicy(
    { mode: "CORPORATE", targetHours: 10, minHours: 10 },
    [
      {
        workDate: "2026-12-30",
        checkInAt: "2026-12-30T04:00:00.000Z",
        checkOutAt: "2026-12-30T13:00:00.000Z", // 9h (-1h)
      },
    ],
    [],
  );
  assert.equal(day1Only.byDate["2026-12-30"].status, "DEFICIT");
  assert.equal(day1Only.pendingDeficitMinutes, 60);
  assert.equal(formatMinutesHm(day1Only.pendingDeficitMinutes), "1h");

  const bothDays = evaluateAttendancePolicy(
    { mode: "CORPORATE", targetHours: 10, minHours: 10 },
    [
      {
        workDate: "2026-12-30",
        checkInAt: "2026-12-30T04:00:00.000Z",
        checkOutAt: "2026-12-30T13:00:00.000Z", // 9h (-1h)
      },
      {
        workDate: "2026-12-31",
        checkInAt: "2026-12-31T04:00:00.000Z",
        checkOutAt: "2026-12-31T15:00:00.000Z", // 11h (+1h)
      },
    ],
    [],
  );
  assert.equal(bothDays.byDate["2026-12-31"].status, "TARGET_MET");
  assert.equal(bothDays.pendingDeficitMinutes, 0);
});

test("Strict Corporate credits approved Hourly Leave toward daily target", () => {
  const hourlyLeave: LeaveRequestRecord = {
    id: "hl1",
    organizationId: "org1",
    userId: "u1",
    userName: "Ravi",
    leaveType: "HOUR_LEAVE",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    startTime: "17:00",
    endTime: "18:00",
    reason: "Personal",
    status: "APPROVED",
    reviewedById: "mgr1",
    reviewedByName: "Manager",
    reviewNote: "",
    reviewedAt: "2026-12-31T05:00:00.000Z",
    createdAt: "2026-12-31T04:30:00.000Z",
  };
  const result = evaluateAttendancePolicy(
    { mode: "CORPORATE", targetHours: 10, minHours: 10 },
    [
      {
        workDate: "2026-12-31",
        checkInAt: "2026-12-31T04:00:00.000Z",
        checkOutAt: "2026-12-31T13:00:00.000Z", // 9h + 1h leave = 10h
      },
    ],
    [hourlyLeave],
  );
  assert.equal(result.byDate["2026-12-31"].status, "COVERED_BY_LEAVE");
  assert.equal(result.pendingDeficitMinutes, 0);
});
