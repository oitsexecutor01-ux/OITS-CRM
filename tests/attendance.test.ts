import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { attendanceActionSchema, attendanceDate } from "../src/lib/attendance";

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
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, original); }); };
  const person = { id: "staff", name: "Staff", email: "staff@example.invalid", role: "SALES_STAFF", isActive: true };
  let record: Record<string, unknown> | null = null;
  const history: Array<Record<string, unknown>> = [];
  let writes = 0;
  let lastWhere: unknown;
  let locks = 0;
  const tx = {
    $queryRaw: async () => { locks++; return [{ id: person.id }]; },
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
  try {
    authenticated = false;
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
    assert.equal((await post("CHECK_IN")).status, 201);
    assert.equal(record!.userId, "staff");
    assert.equal(record!.workDate, attendanceDate());
    assert.equal(record!.checkInLatitude, 13.08);
    assert.equal(record!.checkInLongitude, 80.27);
    assert.equal(record!.checkInAccuracy, 12);
    assert(record!.checkInAt instanceof Date);
    assert.equal((await post("CHECK_IN")).status, 409);
    assert.equal((await post("CHECK_OUT", { latitude: 13.1, accuracy: 20 })).status, 200);
    assert.equal(record!.checkOutLatitude, 13.1);
    assert.equal(record!.checkOutAccuracy, 20);
    assert.equal((await post("CHECK_OUT")).status, 409);
    assert.equal((await post("CHECK_IN")).status, 409);
    assert.equal(writes, 2);
    assert.equal((await get()).status, 200);
    assert.deepEqual(lastWhere, { userId: "staff", workDate: { startsWith: attendanceDate().slice(0, 7) + "-" } });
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
    assert.equal((await post("CHECK_OUT")).status, 200);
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
