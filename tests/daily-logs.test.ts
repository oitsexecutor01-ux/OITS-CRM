import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { dailyLogSchema, logDateSchema } from "../src/lib/daily-logs";
import { attendanceDate } from "../src/lib/attendance";

const input = { workDate: attendanceDate(), title: "Client follow-ups", project: "CRM", details: "Called clients and updated enquiries.", status: "IN_PROGRESS", minutes: 60, pendingWork: "Send proposal", blockers: "Waiting for pricing", nextPlan: "Follow up tomorrow" };
test("daily logs reject invalid dates, blank work, invalid time and identity injection", () => {
  assert(dailyLogSchema.safeParse(input).success);
  assert(logDateSchema.safeParse("2024-02-29").success);
  for (const date of ["2026-02-29", "2026-11-31", "invalid", "1999-12-31"]) assert.equal(logDateSchema.safeParse(date).success, false);
  for (const extra of [{ title: " " }, { details: " " }, { minutes: -1 }, { minutes: 1441 }, { minutes: 1.5 }, { status: "OTHER" }, { authorId: "other" }]) assert.equal(dailyLogSchema.safeParse({ ...input, ...extra }).success, false);
});

test("all members can create/read full daily logs; only owner or managers edit; stale edits conflict", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const { GET, POST } = await import("../src/app/api/daily-logs/route");
  const { PATCH } = await import("../src/app/api/daily-logs/[id]/route");
  const person = { id: "staff", name: "Staff", email: "staff@example.invalid", role: "SALES_STAFF", isActive: true };
  const saved = { id: "log", authorId: "staff", updatedById: "staff", version: 1, ...input };
  let writes = 0;
  let lastList: { where: Record<string, unknown>; skip: number; take: number };
  let conflict = false;
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, original); }); };
  stub(prisma.user, "findUnique", async () => person);
  stub(prisma.user, "findMany", async () => [person]);
  stub(prisma.dailyLog, "findMany", async (args: typeof lastList) => { lastList = args; return [saved]; });
  stub(prisma.dailyLog, "count", async () => 26);
  stub(prisma.dailyLog, "create", async ({ data }: { data: typeof saved }) => { writes++; assert.equal(data.authorId, person.id); assert.equal(data.updatedById, person.id); return saved; });
  stub(prisma.dailyLog, "findUnique", async () => saved);
  stub(prisma.dailyLog, "updateMany", async ({ where, data }: { where: { version: number }; data: { updatedById: string } }) => { writes++; assert.equal(where.version, 1); assert.equal(data.updatedById, person.id); return { count: conflict ? 0 : 1 }; });
  const token = await signSessionToken({ ...person, sub: person.id, role: "SALES_STAFF" });
  let authenticated = true;
  const run = (fn: () => Promise<Response>): Promise<Response> => workAsyncStorage.run({ route: "/api/daily-logs" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, fn));
  const get = (query = "") => run(() => GET(new Request(`http://localhost/api/daily-logs?${query}`)));
  const post = (data = input) => run(() => POST(new Request("http://localhost/api/daily-logs", { method: "POST", body: JSON.stringify(data) })));
  const patch = () => run(() => PATCH(new Request("http://localhost/api/daily-logs/log", { method: "PATCH", body: JSON.stringify({ ...input, version: 1 }) }), { params: Promise.resolve({ id: "log" }) }));
  try {
    authenticated = false;
    assert.equal((await get()).status, 401); assert.equal((await post()).status, 401); assert.equal((await patch()).status, 401);
    authenticated = true;
    for (const role of ["SALES_STAFF", "DELIVERY_STAFF", "SALES_MANAGER", "FOUNDER_ADMIN"]) {
      person.role = role;
      const response = await get(); assert.equal(response.status, 200);
      const json = await response.json(); assert.equal(json.logs[0].blockers, input.blockers); assert.equal(json.logs[0].pendingWork, input.pendingWork);
      assert.equal(lastList!.where.authorId, undefined);
      assert.equal((await post()).status, 201);
    }
    assert.equal((await get("month=2026-11&date=2026-12-01")).status, 400);
    assert.equal((await get("page=0")).status, 400);
    assert.equal((await get("status=OTHER")).status, 400);
    assert.equal((await get("month=2026-11&userId=other&status=BLOCKED&search=pricing&page=2")).status, 200);
    assert.equal(lastList!.where.authorId, "other"); assert.equal(lastList!.where.status, "BLOCKED"); assert.equal(lastList!.skip, 25); assert.equal(lastList!.take, 25); assert(lastList!.where.OR);
    const before = writes;
    assert.equal((await post({ ...input, title: " " })).status, 400);
    assert.equal((await post({ ...input, workDate: "2099-01-01" })).status, 400);
    assert.equal(writes, before);
    person.id = "other"; person.role = "SALES_STAFF";
    assert.equal((await patch()).status, 403); assert.equal(writes, before);
    person.role = "DELIVERY_STAFF"; assert.equal((await patch()).status, 403);
    person.id = "staff"; assert.equal((await patch()).status, 200);
    person.id = "manager"; person.role = "SALES_MANAGER"; assert.equal((await patch()).status, 200);
    conflict = true; assert.equal((await patch()).status, 409);
    person.isActive = false; assert.equal((await get()).status, 401);
  } finally { restores.reverse().forEach((restore) => restore()); }
});
