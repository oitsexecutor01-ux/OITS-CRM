import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLeaveRequestSchema,
  getLeaveUserIdsForDate,
  hasOverlappingLeave,
  isUserOnLeaveOnDate,
  parseLeaveRequests,
  serializeLeaveRequests,
  type LeaveRequestRecord,
} from "../src/lib/leave-requests";

const sample: LeaveRequestRecord[] = [
  {
    id: "l1",
    organizationId: "org1",
    userId: "u1",
    userName: "Ravi",
    leaveType: "CASUAL",
    startDate: "2026-12-30",
    endDate: "2026-12-31",
    reason: "Family function",
    status: "APPROVED",
    reviewedById: "mgr1",
    reviewedByName: "Manager",
    reviewNote: "",
    reviewedAt: "2026-12-29T10:00:00.000Z",
    createdAt: "2026-12-29T09:00:00.000Z",
  },
  {
    id: "l2",
    organizationId: "org1",
    userId: "u2",
    userName: "Priya",
    leaveType: "SICK",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    reason: "Fever",
    status: "PENDING",
    reviewedById: null,
    reviewedByName: null,
    reviewNote: "",
    reviewedAt: null,
    createdAt: "2026-12-31T08:00:00.000Z",
  },
  {
    id: "l3",
    organizationId: "org1",
    userId: "u3",
    userName: "Kiran",
    leaveType: "CASUAL",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    reason: "Personal",
    status: "REJECTED",
    reviewedById: "mgr1",
    reviewedByName: "Manager",
    reviewNote: "Busy day",
    reviewedAt: "2026-12-30T11:00:00.000Z",
    createdAt: "2026-12-30T10:00:00.000Z",
  },
];

test("identifies approved leave across date ranges and excludes pending/rejected", () => {
  assert.equal(isUserOnLeaveOnDate(sample, "u1", "2026-12-30")?.id, "l1");
  assert.equal(isUserOnLeaveOnDate(sample, "u1", "2026-12-31")?.id, "l1");
  assert.equal(isUserOnLeaveOnDate(sample, "u1", "2027-01-01"), undefined);
  assert.equal(isUserOnLeaveOnDate(sample, "u2", "2026-12-31"), undefined);
  assert.equal(isUserOnLeaveOnDate(sample, "u3", "2026-12-31"), undefined);

  const ids = getLeaveUserIdsForDate(sample, "2026-12-31");
  assert.deepEqual(Array.from(ids), ["u1"]);
});

test("detects overlapping pending or approved leave while allowing rejected dates", () => {
  assert.equal(hasOverlappingLeave(sample, "u1", "2026-12-31", "2027-01-02"), true);
  assert.equal(hasOverlappingLeave(sample, "u2", "2026-12-31", "2026-12-31"), true);
  assert.equal(hasOverlappingLeave(sample, "u3", "2026-12-31", "2026-12-31"), false);
  assert.equal(hasOverlappingLeave(sample, "u1", "2027-01-01", "2027-01-02"), false);
});

test("validates leave request input and serializes/parses records cleanly", () => {
  assert.throws(() => createLeaveRequestSchema.parse({
    leaveType: "CASUAL",
    startDate: "2026-12-31",
    endDate: "2026-12-30",
    reason: "Invalid range",
  }));
  const parsed = createLeaveRequestSchema.parse({
    leaveType: "SICK",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    reason: "Doctor visit",
  });
  assert.equal(parsed.leaveType, "SICK");
  assert.deepEqual(parseLeaveRequests(serializeLeaveRequests(sample)), sample);
  assert.deepEqual(parseLeaveRequests("bad-json"), []);

  assert.throws(() => createLeaveRequestSchema.parse({
    leaveType: "HOUR_LEAVE",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    reason: "Missing time",
  }));
  assert.throws(() => createLeaveRequestSchema.parse({
    leaveType: "HOUR_LEAVE",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    startTime: "15:00",
    endTime: "14:00",
    reason: "Reversed time",
  }));
  const hourLeave = createLeaveRequestSchema.parse({
    leaveType: "HOUR_LEAVE",
    startDate: "2026-12-31",
    endDate: "2026-12-31",
    startTime: "14:00",
    endTime: "16:00",
    reason: "Bank work",
  });
  assert.equal(hourLeave.startTime, "14:00");
  assert.equal(hourLeave.endTime, "16:00");
});
