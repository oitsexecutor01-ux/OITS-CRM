import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { attendanceActionSchema, attendanceDate, distanceMeters, earlyCheckoutMinutes, earlyCheckoutNoteId, isEarlyCheckOut, isLateCheckIn, isWithinOfficeGeofence, lateMinutes, lateReasonNoteId, lateReasonSchema, officeGeofenceNoteId, officeGeofenceSchema, parseOfficeGeofence, resolveUserGeofence } from "../src/lib/attendance";
import { attendanceScheduleSchema, attendanceShiftData } from "../src/lib/attendance-shift";
import { nextWorkDate, priorityNoteId } from "../src/lib/attendance-review";

test("attendance validates GPS and uses IST at midnight", () => {
  assert.equal(attendanceDate(new Date("2026-11-30T18:29:59Z")), "2026-11-30");
  assert.equal(attendanceDate(new Date("2026-11-30T18:30:00Z")), "2026-12-01");
  const valid = { action: "CHECK_IN", latitude: 0, longitude: 0, accuracy: 10 };
  assert(attendanceActionSchema.safeParse(valid).success);
  for (const change of [{ latitude: 91 }, { longitude: -181 }, { accuracy: -1 }, { latitude: null }, { accuracy: undefined }, { latitude: Infinity }, { userId: "other" }, { checkInAt: "2020-01-01" }]) {
    assert.equal(attendanceActionSchema.safeParse({ ...valid, ...change }).success, false);
  }
});

test("attendance API enforces identity, read access and check-in/out transitions", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const { GET, POST } = await import("../src/app/api/attendance/route");
  const { GET: GETSummary } = await import("../src/app/api/attendance/work-summary/route");
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, original); }); };
  const person = { id: "staff", name: "Staff", email: "staff@example.invalid", role: "SALES_STAFF", isActive: true };
  let record: Record<string, unknown> | null = null;
  const history: Array<Record<string, unknown>> = [];
  let writes = 0;
  let lastWhere: unknown;
  let locks = 0;
  const summaryWhere = new Map<string, unknown>();
  const summaryDate = "2026-12-01";
  const log = { id: "today", title: "Planned yesterday", project: "", workDate: summaryDate, status: "APPROVED", pendingWork: "", version: 1 };
  const task = { id: "task", title: "Assigned work", project: "", dueDate: summaryDate, status: "VIEWED", priority: "HIGH", version: 1, assigneeId: person.id, createdById: "manager" };
  const taskUpdates: Record<string, unknown>[] = [];
  const reminderTime = new Date("2026-12-01T00:30:00Z");
  const reminder = { id: "reminder", userId: person.id, title: "Missed call", status: "DELIVERED", remindAt: reminderTime, updatedAt: reminderTime, message: "Call in the morning" };
  const carryLog = { ...log, id: "earlier", workDate: "2026-11-30", status: "IN_PROGRESS", version: 1, authorId: person.id, blockers: "", nextPlan: "" };
  const logHistory: Record<string, unknown>[] = [];
  const notes = new Map<string, { id: string; ownerId: string; content: string }>();
  stub(prisma.personalNote, "findFirst", async ({ where }: { where: { id: string; ownerId: string } }) => {
    const note = notes.get(where.id);
    return note?.ownerId === where.ownerId ? note : null;
  });
  for (const [model, rows] of [
    ["dailyLog", [log, carryLog]],
    ["staffTask", [task]],
    ["followUp", []], ["reminder", [reminder]], ["deliveryHandoff", []],
  ] as const) {
    stub(prisma[model], "findMany", async ({ where }: { where: unknown }) => {
      summaryWhere.set(model, where);
      return model === "staffTask" ? rows.filter(row => row.status !== "COMPLETED") : rows;
    });
  }
  let configuredShift: { shiftStart?: string; shiftEnd?: string } = {};
  const tx = {
    $queryRaw: async () => { locks++; return [configuredShift]; },
    staffTask: {
      findFirst: async ({ where }: { where: { id: string; assigneeId: string } }) => task.id === where.id && task.assigneeId === where.assigneeId ? task : null,
      updateMany: async ({ where, data }: { where: { id: string; assigneeId: string; version: number }; data: { status: string } }) => {
        if (where.id !== task.id || where.assigneeId !== task.assigneeId || where.version !== task.version) return { count: 0 };
        task.status = data.status; task.version++; return { count: 1 };
      },
    },
    taskUpdate: { create: async ({ data }: { data: Record<string, unknown> }) => { taskUpdates.push(data); return data; } },
    dailyLog: {
      findFirst: async ({ where }: { where: { id: string; authorId: string } }) => where.id === carryLog.id && where.authorId === carryLog.authorId ? carryLog : null,
      updateMany: async ({ where, data }: { where: { id: string; version: number }; data: Partial<typeof carryLog> }) => {
        if (where.id !== carryLog.id || where.version !== carryLog.version) return { count: 0 };
        Object.assign(carryLog, data, { version: where.version + 1 }); return { count: 1 };
      },
      findUniqueOrThrow: async () => carryLog,
    },
    dailyLogHistory: { create: async ({ data }: { data: Record<string, unknown> }) => { logHistory.push(data); return data; } },
    reminder: {
      findFirst: async ({ where }: { where: { id: string; userId: string } }) => where.id === reminder.id && where.userId === reminder.userId ? reminder : null,
      updateMany: async ({ where, data }: { where: { id: string; updatedAt: Date }; data: Partial<typeof reminder> }) => {
        if (where.id !== reminder.id || where.updatedAt.getTime() !== reminder.updatedAt.getTime()) return { count: 0 };
        Object.assign(reminder, data); return { count: 1 };
      },
    },
    personalNote: {
      findFirst: async ({ where }: { where: { id: string; ownerId?: string } }) => {
        const note = notes.get(where.id);
        if (!note) return null;
        return !where.ownerId || note.ownerId === where.ownerId ? note : null;
      },
      create: async ({ data }: { data: { id: string; ownerId: string; content: string } }) => { notes.set(data.id, data); return data; },
      upsert: async ({ where, create, update }: { where: { id: string }; create: { id: string; ownerId: string; content: string }; update: { content: string } }) => {
        const existing = notes.get(where.id);
        const saved = existing ? { ...existing, content: update.content } : create;
        notes.set(where.id, saved);
        return saved;
      },
    },
    attendance: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => [...history, ...(record ? [record] : [])].find((row) => row.userId === where.userId && row.workDate === where.workDate && !row.checkOutAt) ?? null,
      findUnique: async () => record?.workDate === attendanceDate() ? record : null,
      create: async ({ data }: { data: Record<string, unknown> }) => { writes++; record = { id: "attendance", ...data, checkOutAt: null }; return record; },
      update: async ({ data }: { data: Record<string, unknown> }) => { writes++; record = { ...record, ...data }; return record; },
    },
  };
  stub(prisma.user, "findUnique", async () => person);
  stub(prisma.user, "findMany", async () => [person]);
  stub(prisma.attendance, "findMany", async ({ where }: { where: { userId?: string; workDate: { startsWith: string } } }) => {
    lastWhere = where;
    return [...history, ...(record ? [record] : [])].filter((row) => (!where.userId || row.userId === where.userId) && String(row.workDate).startsWith(where.workDate.startsWith));
  });
  stub(prisma.attendance, "findFirst", tx.attendance.findFirst);
  stub(prisma.attendance, "findUnique", tx.attendance.findUnique);
  stub(prisma, "$transaction", async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
  const token = await signSessionToken({ ...person, sub: person.id, role: "SALES_STAFF" });
  let authenticated = true;
  const run = async (fn: () => Promise<Response>): Promise<Response> => workAsyncStorage.run({ isStaticGeneration: false, page: "/api/attendance" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, fn));
  const post = (action: string, extra = {}) => run(() => POST(new Request("http://localhost/api/attendance", { method: "POST", body: JSON.stringify({ action, latitude: 13.08, longitude: 80.27, accuracy: 12, ...extra }) })));
  const get = (query = "") => run(() => GET(new Request(`http://localhost/api/attendance?${query}`)));
  const summary = (date = summaryDate, mode = "checkin") => run(() => GETSummary(new Request(`http://localhost/api/attendance/work-summary?date=${date}&mode=${mode}&userId=someone-else`)));
  try {
    authenticated = false;
    assert.equal((await summary()).status, 401);
    assert.equal((await get()).status, 401);
    assert.equal((await post("CHECK_IN")).status, 401);
    authenticated = true;
    assert.equal((await get("scope=team")).status, 403);
    assert.equal((await get("userId=someone-else")).status, 403);
    assert.equal((await get("month=2026-13")).status, 400);
    assert.equal((await post("CHECK_IN", { latitude: null })).status, 400);
    assert.equal((await post("CHECK_IN", { userId: "someone-else" })).status, 400);
    assert.equal(writes, 0);
    assert.equal((await post("CHECK_OUT")).status, 409);
    const checkInShift = { shiftStart: "14:00", shiftEnd: "18:00" };
    configuredShift = checkInShift;
    assert.equal((await post("CHECK_IN")).status, 201);
    assert.equal(record!.shiftStart, "14:00");
    assert.equal(record!.shiftEnd, "18:00");
    configuredShift = {};
    assert.equal(record!.userId, "staff");
    assert.equal(record!.workDate, attendanceDate());
    assert.equal(record!.checkInLatitude, 13.08);
    assert.equal(record!.checkInLongitude, 80.27);
    assert.equal(record!.checkInAccuracy, 12);
    assert(record!.checkInAt instanceof Date);
    assert.equal((await post("CHECK_IN")).status, 409);
    const earlyExtra = isEarlyCheckOut(new Date(), checkInShift) ? { earlyCheckoutReason: "Personal appointment" } : {};
    if (isEarlyCheckOut(new Date(), checkInShift)) assert.equal((await post("CHECK_OUT", { latitude: 13.1, accuracy: 20 })).status, 400);
    assert.equal((await post("CHECK_OUT", { latitude: 13.1, accuracy: 20, ...earlyExtra })).status, 200);
    assert.equal(record!.checkOutLatitude, 13.1);
    assert.equal(record!.checkOutAccuracy, 20);
    assert.equal((await post("CHECK_OUT")).status, 409);
    assert.equal((await post("CHECK_IN")).status, 409);
    assert.equal(writes, 2);
    assert.equal((await get()).status, 200);
    assert.deepEqual(lastWhere, { userId: "staff", workDate: { startsWith: attendanceDate().slice(0, 7) + "-" } });
    const summaryResponse = await summary();
    assert.equal(summaryResponse.status, 200);
    const { sections } = await summaryResponse.json();
    assert.deepEqual(sections[0].items.map((item: { id: string }) => item.id), ["today"]);
    assert.deepEqual(sections[1].items.map((item: { id: string }) => item.id), ["task"]);
    assert.deepEqual(sections[2].items.map((item: { id: string }) => item.id), ["earlier"]);
    assert.deepEqual(summaryWhere.get("dailyLog"), {
      author: { id: { in: ["staff"] } }, authorId: "staff",
      OR: [{ workDate: summaryDate }, { workDate: { lt: summaryDate }, status: { not: "COMPLETED" } }],
    });
    assert.equal((summaryWhere.get("staffTask") as { assigneeId: string }).assigneeId, "staff");
    assert.equal((summaryWhere.get("followUp") as { assignedToId: string }).assignedToId, "staff");
    assert.equal((summaryWhere.get("reminder") as { userId: string }).userId, "staff");
    const checkoutSections = (await (await summary(summaryDate, "checkout")).json()).sections;
    assert.equal(checkoutSections[1].items[0].review.canFinish, true);
    assert.equal(checkoutSections[1].items[0].missed, "Missed today · unfinished");
    assert.equal(checkoutSections[0].items[0].review.canFinish, false);
    assert.equal(checkoutSections[4].items[0].missed, "Missed today");
    assert.equal((await (await summary("2026-12-02", "checkout")).json()).sections[4].items[0].missed, "Overdue");
    person.role = "SALES_MANAGER";
    assert.equal((await get("scope=team&userId=other&month=2026-11")).status, 403);
    assert.equal((await get("scope=team&userId=staff&month=2026-11")).status, 200);
    assert.deepEqual(lastWhere, { userId: "staff", workDate: { startsWith: "2026-11-" } });
    record = { id: "old", userId: "staff", workDate: "2026-01-01", checkInAt: new Date("2026-01-01T04:00:00Z"), checkOutAt: null };
    history.push(record);
    record = null;
    const beforeCheckIn = await (await get()).json();
    assert.equal(beforeCheckIn.current, null);
    assert.equal(beforeCheckIn.todayRecord, null);
    assert.equal((await post("CHECK_OUT")).status, 409);
    assert.equal(history[0].checkOutAt, null);
    assert.equal((await post("CHECK_IN")).status, 201);
    assert.equal(record!.workDate, attendanceDate());
    assert.equal((await post("CHECK_IN")).status, 409);
    const afterCheckIn = await (await get()).json();
    assert.equal(afterCheckIn.current.workDate, attendanceDate());
    const review = {
      workDate: attendanceDate(),
      items: [
        { kind: "task", id: task.id, version: task.version, decision: "FINISHED", reason: "Delivered the work", blockers: "" },
        { kind: "log", id: carryLog.id, version: carryLog.version, decision: "CARRY_FORWARD", reason: "Waiting for approval", blockers: "Vendor unavailable" },
        { kind: "reminder", id: reminder.id, version: reminder.updatedAt.toISOString(), decision: "PENDING", reason: "Not answered", blockers: "" },
      ],
      tomorrowPriority: "Call the customer",
    };
    assert.equal((await post("CHECK_OUT", { review: { ...review, items: [{ ...review.items[0], id: "other-task" }] }, ...earlyExtra })).status, 409);
    assert.equal((await post("CHECK_OUT", { review: { ...review, items: [{ ...review.items[0], version: 99 }] }, ...earlyExtra })).status, 409);
    assert.equal(record!.checkOutAt, null);
    assert.equal(task.status, "VIEWED");
    assert.equal((await post("CHECK_OUT", { review, ...earlyExtra })).status, 200);
    assert.equal(task.status, "COMPLETED");
    assert.equal(task.version, 2);
    assert.equal(taskUpdates.length, 1);
    assert.equal(taskUpdates[0].status, "COMPLETED");
    assert.equal(taskUpdates[0].details, "Delivered the work");
    assert.equal(carryLog.status, "IN_PROGRESS");
    assert.equal(carryLog.pendingWork, "Waiting for approval");
    assert.equal(carryLog.blockers, "Vendor unavailable");
    assert.equal(carryLog.nextPlan, `Carry forward to ${nextWorkDate(attendanceDate())}`);
    assert.equal(logHistory.length, 1);
    assert.equal(reminder.status, "DELIVERED");
    assert.match(reminder.message, /Not answered/);
    const tomorrow = nextWorkDate(attendanceDate());
    assert.equal(notes.get(priorityNoteId(person.id, tomorrow))?.content, "Call the customer");
    assert.equal((await (await summary(tomorrow)).json()).priority, "Call the customer");
    assert.equal((await (await summary(tomorrow)).json()).sections[1].items.length, 0);
    assert.equal((await post("CHECK_OUT", { review })).status, 409);
    assert.equal(taskUpdates.length, 1);
    assert.equal(record!.workDate, attendanceDate());
    assert.equal(history[0].checkOutAt, null);
    const oldMonth = await (await get("scope=team&userId=staff&month=2026-01")).json();
    assert.equal(oldMonth.records[0].id, "old");
    assert.equal(oldMonth.records[0].checkOutAt, null);
    assert.equal(oldMonth.current, null);
    assert(locks >= 8);
    person.isActive = false;
    assert.equal((await post("CHECK_IN")).status, 401);
  } finally { restores.reverse().forEach((restore) => restore()); }
});

test("late check-in helpers detect after 10:00 AM IST and validate reason", () => {
  // 10:00 AM IST = 04:30 UTC
  assert.equal(isLateCheckIn("2026-12-01T04:29:00Z"), false);
  assert.equal(isLateCheckIn("2026-12-01T04:30:00Z"), false);
  assert.equal(lateMinutes("2026-12-01T04:30:00Z"), 0);
  // 10:01 AM IST = 04:31 UTC
  assert.equal(isLateCheckIn("2026-12-01T04:31:00Z"), true);
  assert.equal(lateMinutes("2026-12-01T04:31:00Z"), 1);
  // 11:15 AM IST = 05:45 UTC
  assert.equal(lateMinutes("2026-12-01T05:45:00Z"), 75);
  assert.equal(lateReasonNoteId("u1", "2026-12-01"), "attendance-late-reason:u1:2026-12-01");
  assert.equal(lateReasonSchema.safeParse({ date: "2026-12-01", reason: "   " }).success, false);
  assert.equal(lateReasonSchema.safeParse({ date: "2026-12-01", reason: "Traffic delay" }).success, true);
  // 7:00 PM IST = 13:30 UTC
  assert.equal(isEarlyCheckOut("2026-12-01T13:29:00Z"), true);
  assert.equal(earlyCheckoutMinutes("2026-12-01T13:29:00Z"), 1);
  assert.equal(isEarlyCheckOut("2026-12-01T13:30:00Z"), false);
  assert.equal(earlyCheckoutMinutes("2026-12-01T13:30:00Z"), 0);
  assert.equal(earlyCheckoutNoteId("u1", "2026-12-01"), "attendance-early-checkout:u1:2026-12-01");
  assert.equal(attendanceActionSchema.safeParse({ action: "CHECK_IN", latitude: 0, longitude: 0, accuracy: 10, earlyCheckoutReason: "Early" }).success, false);
  assert.equal(attendanceActionSchema.safeParse({ action: "CHECK_OUT", latitude: 0, longitude: 0, accuracy: 10, earlyCheckoutReason: "Doctor visit" }).success, true);
});

test("office geofence calculates distance and respects radius and exemptions", () => {
  const office = officeGeofenceSchema.parse({
    enabled: true,
    latitude: 13.0827,
    longitude: 80.2707,
    radiusMeters: 50,
    exemptUserIds: ["field-1"],
    userLocations: {
      "branch-1": { latitude: 13.05, longitude: 80.25, radiusMeters: 100 },
    },
  });
  assert.equal(office.exemptUserIds.length, 1);
  assert.equal(resolveUserGeofence("staff-1", office)?.mode, "office");
  assert.equal(resolveUserGeofence("field-1", office)?.mode, "exempt");
  assert.deepEqual(resolveUserGeofence("branch-1", office), { mode: "custom", latitude: 13.05, longitude: 80.25, radiusMeters: 100 });
  assert.equal(distanceMeters(13.0827, 80.2707, 13.0827, 80.2707), 0);
  // ~22m north (inside 50m radius)
  assert.equal(isWithinOfficeGeofence(13.0829, 80.2707, office).allowed, true);
  // ~222m north (outside 50m radius)
  const outside = isWithinOfficeGeofence(13.0847, 80.2707, office);
  assert.equal(outside.allowed, false);
  assert(outside.distanceMeters > 200);
  assert.deepEqual(parseOfficeGeofence(JSON.stringify(office)), office);
  assert.equal(parseOfficeGeofence("invalid-json"), null);
  assert.equal(officeGeofenceNoteId("org-1"), "attendance-office-geofence:org-1");
  assert.equal(officeGeofenceSchema.safeParse({ ...office, radiusMeters: 5 }).success, false);
});

test("part-time attendance uses the scheduled IST start and end", () => {
  const schedule = attendanceScheduleSchema.parse({ type: "PART_TIME", start: "14:00", end: "18:00" });
  const shift = attendanceShiftData(schedule);
  assert.equal(lateMinutes("2026-12-01T08:30:00Z", shift), 0);
  assert.equal(lateMinutes("2026-12-01T08:45:00Z", shift), 15);
  assert.equal(earlyCheckoutMinutes("2026-12-01T12:15:00Z", shift), 15);
  assert.equal(isEarlyCheckOut("2026-12-01T12:30:00Z", shift), false);
  assert.equal(attendanceScheduleSchema.safeParse({ type: "PART_TIME", start: "18:00", end: "14:00" }).success, false);
  assert.equal(attendanceScheduleSchema.safeParse({ type: "PART_TIME", start: "14:00" }).success, false);
  assert.deepEqual(attendanceShiftData({ type: "FULL_TIME" }), { shiftStart: null, shiftEnd: null });
});
