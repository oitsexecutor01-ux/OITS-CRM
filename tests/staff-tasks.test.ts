import "./helpers/next-request-context";
import { leaveNoteReader } from "./helpers/leave-requests";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createTaskSchema, taskUpdateSchema } from "../src/lib/staff-tasks";

const taskInput = { title: "Private work", description: "Instructions", assigneeId: "staff-a", project: "CRM", dueDate: "2026-12-10", priority: "HIGH" };
const updateInput = { version: 1, status: "IN_PROGRESS", details: "Started the work", minutes: 30, blockers: "", nextPlan: "Continue implementation" };
test("private tasks reject blank instructions, invalid dates/time/status and author injection", () => {
  assert(createTaskSchema.safeParse(taskInput).success); assert(taskUpdateSchema.safeParse(updateInput).success);
  for (const change of [{ title: " " }, { description: " " }, { dueDate: "2026-02-30" }, { dueDate: "2026-02-30 10:00" }, { dueDate: "2026-12-10 24:00" }, { dueDate: "2026-12-10 10:60" }, { createdById: "other" }, { status: "COMPLETED" }]) assert.equal(createTaskSchema.safeParse({ ...taskInput, ...change }).success, false);
  for (const dueDate of [null, "2028-02-29", "2026-12-10 00:00", "2026-12-10 23:59"]) assert(createTaskSchema.safeParse({ ...taskInput, dueDate }).success);
  assert(taskUpdateSchema.safeParse({ ...updateInput, status: "VIEWED" }).success);
  for (const change of [{ details: " " }, { minutes: -1 }, { minutes: 1.5 }, { status: "UNKNOWN" }, { status: "TODO" }, { authorId: "other" }, { taskId: "other" }, { version: 0 }]) assert.equal(taskUpdateSchema.safeParse({ ...updateInput, ...change }).success, false);
});

test("tasks enforce downward assignment and reporting-team reads, counts, details and logs", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const list = await import("../src/app/api/tasks/route");
  const detail = await import("../src/app/api/tasks/[id]/route");
  const updates = await import("../src/app/api/tasks/[id]/updates/route");
  const user: { id: string; role: string; name: string; email: string; isActive: boolean; orgRole?: string } = { id: "staff-a", role: "SALES_STAFF", name: "Staff", email: "staff@example.invalid", isActive: true };
  const task = { id: "private", assigneeId: "staff-a", createdById: "admin", status: "VIEWED", version: 1 };
  let listWhere: Record<string, unknown> = {};
  let countWhere: unknown;
  let logReads = 0, taskWrites = 0, logWrites = 0;
  let stale = false, validAssignee = true;
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, original); }); };
  stub(prisma.user, "findUnique", async (args: { select?: { name?: boolean } }) => args.select?.name ? user : { isActive: validAssignee, id: "staff-a", role: "SALES_STAFF", orgRole: user.orgRole ? "ASSISTANT_EXECUTIVE" : null, reportsToId: user.orgRole ? "executive" : null });
  stub(prisma.user, "findMany", async () => []);
  stub(prisma.staffTask, "findMany", async ({ where }: { where: Record<string, unknown> }) => { listWhere = where; return []; });
  stub(prisma.staffTask, "count", async ({ where }: { where: unknown }) => { countWhere = where; return 0; });
  const includesId = (filter: string | { in: string[] } | undefined, id: string) =>
    typeof filter === "string" ? filter === id : filter?.in.includes(id);
  type TaskScope = { OR?: Array<{ assigneeId?: string | { in: string[] }; createdById?: string | { in: string[] } }> };
  const findTask = async ({ where }: { where: TaskScope & { id: string; AND?: TaskScope[] } }) => {
    const filters = where.OR ?? where.AND?.[0]?.OR;
    return where.id === task.id && (!filters || filters.some(filter =>
      includesId(filter.assigneeId, task.assigneeId) || includesId(filter.createdById, task.createdById))) ? task : null;
  };
  stub(prisma.staffTask, "findFirst", findTask);
  stub(prisma.staffTask, "create", async ({ data }: { data: Record<string, unknown> }) => { taskWrites++; assert.equal(data.createdById, user.id); return { id: "new", ...data }; });
  stub(prisma.taskUpdate, "findMany", async () => { logReads++; return []; });
  stub(prisma.taskUpdate, "count", async () => 0);
  stub(prisma.personalNote, "findUnique", leaveNoteReader(undefined));
  const tx = { staffTask: { findFirst: findTask, updateMany: async ({ where }: { where: { OR: Array<{ assigneeId?: string; createdById?: string }>; version: number } }) => {
    assert.equal(where.version, 1); assert.deepEqual(where.OR, [{ assigneeId: user.id }, { createdById: user.id }]);
    if (stale) return { count: 0 }; taskWrites++; return { count: 1 };
  } }, taskUpdate: { create: async ({ data }: { data: Record<string, unknown> }) => { logWrites++; assert.equal(data.taskId, "private"); assert.equal(data.authorId, user.id); assert.equal(data.fromStatus, "VIEWED"); return data; } } };
  stub(prisma, "$transaction", async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
  const token = await signSessionToken({ sub: user.id, name: user.name, email: user.email, role: "SALES_STAFF" });
  let authenticated = true;
  const run = (fn: () => Promise<Response>): Promise<Response> => workAsyncStorage.run({ route: "/api/tasks" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, fn));
  const get = (query = "") => run(() => list.GET(new Request(`http://localhost/api/tasks?${query}`)));
  const post = () => run(() => list.POST(new Request("http://localhost/api/tasks", { method: "POST", body: JSON.stringify(taskInput) })));
  const getDetail = (id = "private") => run(() => detail.GET(new Request("http://localhost/api/tasks/" + id), { params: Promise.resolve({ id }) }));
  const addLog = () => run(() => updates.POST(new Request("http://localhost/api/tasks/private/updates", { method: "POST", body: JSON.stringify(updateInput) }), { params: Promise.resolve({ id: "private" }) }));
  try {
    authenticated = false;
    for (const handler of [get, post, getDetail, addLog]) assert.equal((await handler()).status, 401);
    authenticated = true;
    for (const role of ["SALES_STAFF", "DELIVERY_STAFF", "SALES_MANAGER"]) {
      user.role = role; user.id = "staff-b";
      assert.equal((await get("assigneeId=staff-a&search=Private")).status, 200);
      assert.deepEqual(listWhere.AND, [{ OR: [{ assigneeId: { in: ["staff-b"] } }, { createdById: "staff-b" }] }]); assert.deepEqual(countWhere, listWhere);
      assert.equal((await post()).status, 403);
      assert.equal((await getDetail()).status, 404); assert.equal((await addLog()).status, 404);
    }
    assert.equal(logReads, 0); assert.equal(taskWrites, 0); assert.equal(logWrites, 0);
    user.id = "staff-a"; user.role = "DELIVERY_STAFF";
    assert.equal((await getDetail()).status, 200); assert.equal(logReads, 1);
    assert.equal((await addLog()).status, 201); assert.equal(logWrites, 1);
    stale = true; assert.equal((await addLog()).status, 409); assert.equal(logWrites, 1); stale = false;
    user.id = "executive"; user.role = "SALES_STAFF"; user.orgRole = "EXECUTIVE";
    assert.equal((await post()).status, 201);
    user.id = "other-admin"; user.role = "FOUNDER_ADMIN"; user.orgRole = "CEO";
    const leadershipDetail = await getDetail();
    assert.equal(leadershipDetail.status, 200);
    assert.equal((await leadershipDetail.json()).canUpdate, false);
    assert.equal((await addLog()).status, 404);
    user.id = "admin"; user.role = "FOUNDER_ADMIN"; user.orgRole = undefined;
    assert.equal((await post()).status, 201);
    assert.equal((await get()).status, 200); assert.equal(listWhere.assigneeId, undefined);
    assert.equal((await get("assigneeId=staff-a")).status, 200); assert.equal(listWhere.assigneeId, "staff-a");
    assert.equal((await getDetail()).status, 200); assert.equal((await addLog()).status, 201);
    validAssignee = false; assert.equal((await post()).status, 403);
    assert.equal((await getDetail("missing")).status, 404);
    assert.equal((await get("date=2026-12-10&assigneeId=staff-a")).status, 200);
    assert.equal(listWhere.assigneeId, "staff-a");
    assert.deepEqual(listWhere.AND, [
      {},
      { OR: [
        { dueDate: "2026-12-10" },
        { dueDate: { startsWith: "2026-12-10 " } },
        { dueDate: null, createdAt: { gte: new Date("2026-12-09T18:30:00Z"), lt: new Date("2026-12-10T18:30:00Z") } },
      ] },
    ]);
    assert.deepEqual(countWhere, listWhere);
    assert.equal((await get("date=2026-02-30")).status, 400);
    assert.equal((await get("date=invalid")).status, 400);
    user.id = "staff-a"; user.role = "SALES_STAFF";
    const calendarResponse = await get("calendar=true&month=2026-12&status=VIEWED");
    assert.equal(calendarResponse.status, 200);
    assert.deepEqual((await calendarResponse.json()).counts, {});
    assert.deepEqual(listWhere.AND, [
      { OR: [{ assigneeId: { in: ["staff-a"] } }, { createdById: "staff-a" }] },
      { OR: [
        { dueDate: { gte: "2026-12-01", lt: "2027-01-01" } },
        { dueDate: null, createdAt: { gte: new Date("2026-11-30T18:30:00Z"), lt: new Date("2026-12-31T18:30:00Z") } },
      ] },
    ]);
    assert.equal(listWhere.status, "VIEWED");
    assert.equal((await get("status=TODO")).status, 400, "The removed To do status is no longer accepted by task filters");
    assert.equal((await get("calendar=true&month=2026-13")).status, 400);

    assert.equal((await get("page=0")).status, 400);
    user.isActive = false; assert.equal((await getDetail()).status, 401);
  } finally { restores.reverse().forEach((restore) => restore()); }
});
