import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { GET } from "../src/app/api/dashboard/calendar/route";
import { calendarMonthRange, countCalendarDates, countCalendarStatuses, eventDay, monthDays, shiftMonth } from "../src/lib/dashboard-calendar";

test("calendar months and days handle IST midnight, leap years and year changes", () => {
  const range = calendarMonthRange("2026-12");
  assert.equal(range.start.toISOString(), "2026-11-30T18:30:00.000Z");
  assert.equal(range.end.toISOString(), "2026-12-31T18:30:00.000Z");
  assert.equal(range.next, "2027-01-01");
  assert.equal(eventDay(new Date("2026-11-30T18:30:00Z")), "2026-12-01");
  assert.equal(eventDay(new Date("2026-12-31T18:30:00Z")), "2027-01-01");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  const leap = monthDays("2028-02");
  assert.equal(leap.filter(Boolean).length, 29);
  assert.equal(leap.length % 7, 0);
  assert.equal(leap.indexOf("2028-02-01"), 2);
  assert.equal(monthDays("2026-02").filter(Boolean).length, 28);
});

test("calendar counts include every monthly record, grouped by its IST day", () => {
  const dates = Array.from({ length: 40 }, () => "2026-12-10");
  dates.push(eventDay(new Date("2026-12-10T18:30:00Z")));
  assert.deepEqual(countCalendarDates(dates), { "2026-12-10": 40, "2026-12-11": 1 });
  assert.deepEqual(countCalendarDates([]), {});
});

test("work calendars keep completed, ongoing, next and blocked counts separate on mixed dates", () => {
  const rows = ["COMPLETED", "COMPLETED", "IN_PROGRESS", "VIEWED", "PENDING_APPROVAL", "APPROVED", "BLOCKED", "CHANGES_REQUESTED"].map(status => ({ date: "2026-12-10", status }));
  rows.push({ date: "2026-12-11", status: "VIEWED" });
  assert.deepEqual(countCalendarStatuses(rows), {
    "2026-12-10": { completed: 2, progress: 1, next: 3, blocked: 2 },
    "2026-12-11": { next: 1 },
  });
  assert.deepEqual(countCalendarStatuses([]), {});
});

type Row = Record<string, unknown>;
function matches(value: unknown, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter !== "object" || filter === null) return value === filter;
  const fields = filter as Row;
  if ("in" in fields) return (fields.in as unknown[]).includes(value);
  if ("gte" in fields || "lt" in fields) {
    return value != null && (!fields.gte || (value as string) >= (fields.gte as string)) && (!fields.lt || (value as string) < (fields.lt as string));
  }
  if (typeof value !== "object" || value === null) return false;
  const row = value as Row;
  return Object.entries(fields).every(([key, condition]) => {
    if (key === "AND") return (condition as Row[]).every(part => matches(row, part));
    if (key === "OR") return (condition as Row[]).some(part => matches(row, part));
    return matches(row[key], condition);
  });
}

test("calendar events respect reporting visibility, assignment authors and exclusive IST month boundaries", async (t) => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const person = (id: string, orgRole: OrgRole, reportsToId: string | null) => ({ id, name: id, email: `${id}@example.invalid`, role: "SALES_STAFF" as const, orgRole, reportsToId, isActive: true });
  const users = [person("founder", "FOUNDER", null), person("ceo", "CEO", null), person("director", "DIRECTOR", null),
    person("gm", "GENERAL_MANAGER", "founder"), person("hr", "HR", "gm"), person("manager", "MANAGER", "hr"),
    person("executive01", "EXECUTIVE", "manager"), person("executive02", "EXECUTIVE", "manager"),
    person("ae", "ASSISTANT_EXECUTIVE", "executive02"), person("junior", "TEAM_MEMBER", "ae")];
  let actor = users[0];
  let authenticated = true;
  const start = new Date("2026-11-30T18:30:00Z");
  const before = new Date(+start - 1);
  const end = new Date("2026-12-31T18:30:00Z");
  const company = { name: "Test company", sheetOwnerId: null, assignedStaffId: "ae" };
  const followUp = { id: "follow", title: "AE Follow-up", dueAt: start, status: "PENDING", notes: "Private note", assignedToId: "ae", assignedTo: users[8], createdById: "ae", createdBy: users[8], company };
  const appointment = { ...followUp, id: "appointment", title: "Migrated AE Appointment", type: "IN_PERSON", purpose: "NEGOTIATION", dueAt: new Date(+end - 1), endsAt: end, location: "Salem" };
  const task = { id: "task", title: "Founder assigned AE task", dueDate: "2026-12-04", createdAt: start, status: "VIEWED", description: "Instructions", project: "CRM", assigneeId: "ae", assignee: users[8], createdById: "founder", createdBy: users[0] };
  const rows = {
    followUp: [followUp, appointment, { ...followUp, id: "too-early", dueAt: before }, { ...followUp, id: "next-month", dueAt: end }],
    staffTask: [task, { ...task, id: "undated", dueDate: null }, { ...task, id: "next-month", dueDate: "2027-01-01" }, { ...task, id: "early-undated", dueDate: null, createdAt: before }],
  };
  const stub = (target: object, key: string, replacement: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => { Reflect.set(target, key, original); }); };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma.appointment, "findMany", async () => { throw new Error("The retired appointment model must not be queried by the calendar"); });
  let reads = 0;
  for (const model of ["followUp", "staffTask"] as const) {
    stub(prisma[model], "findMany", async ({ where }: { where: Row }) => { reads++; return rows[model].filter(row => matches(row, where)); });
  }
  async function call(query = "month=2026-12") {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: "/api/dashboard/calendar" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
      get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined,
    } }, () => GET(new Request(`http://localhost/api/dashboard/calendar?${query}`))));
  }
  authenticated = false;
  assert.equal((await call()).status, 401); assert.equal(reads, 0); authenticated = true;
  for (const query of ["month=2026-13", "month=bad", "month=2026-1", "month=1999-12"]) assert.equal((await call(query)).status, 400);
  assert.equal(reads, 0);
  for (const viewer of users) {
    actor = viewer;
    const visible = !["executive01", "junior"].includes(viewer.id);
    const response = await call();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    const body = await response.json();
    assert.deepEqual(body.events.map((event: Row) => event.id).sort(), visible ? ["appointment", "follow", "task", "undated"] : [], viewer.id);
    if (visible) {
      assert.equal(body.events.find((event: Row) => event.id === "follow").date, "2026-12-01");
      assert.equal(body.events.find((event: Row) => event.id === "appointment").date, "2026-12-31");
      assert.equal(body.events.find((event: Row) => event.id === "appointment").kind, "followUp");
      assert.equal(body.events.find((event: Row) => event.id === "appointment").purpose, "NEGOTIATION");
      assert.equal(body.events.find((event: Row) => event.id === "task").createdBy.name, "founder");
      assert.equal(body.events.find((event: Row) => event.id === "undated").hasDueDate, false);
    }
  }
});
