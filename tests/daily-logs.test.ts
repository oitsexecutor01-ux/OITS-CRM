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

test("daily log creation, filters, read scopes, author-only edits and conflicts", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const { GET, POST } = await import("../src/app/api/daily-logs/route");
  const { PATCH } = await import("../src/app/api/daily-logs/[id]/route");
  const team = [
    { id: "staff", orgRole: "EXECUTIVE", role: "SALES_STAFF", reportsToId: "manager" },
    { id: "manager", orgRole: "MANAGER", role: "SALES_STAFF", reportsToId: "hr" },
    { id: "peer", orgRole: "EXECUTIVE", role: "SALES_STAFF", reportsToId: "manager" },
    { id: "ae", orgRole: "ASSISTANT_EXECUTIVE", role: "SALES_STAFF", reportsToId: "staff" },
    { id: "hr", orgRole: "HR", role: "SALES_STAFF", reportsToId: "gm" },
    { id: "gm", orgRole: "GENERAL_MANAGER", role: "SALES_STAFF", reportsToId: "founder" },
    { id: "founder", orgRole: "FOUNDER", role: "FOUNDER_ADMIN", reportsToId: null },
    { id: "other-manager", orgRole: "MANAGER", role: "SALES_STAFF", reportsToId: "other-hr" },
    { id: "other-hr", orgRole: "HR", role: "SALES_STAFF", reportsToId: "gm" },
    { id: "other-executive", orgRole: "EXECUTIVE", role: "SALES_STAFF", reportsToId: "other-manager" },
    { id: "team-member", orgRole: "TEAM_MEMBER", role: "SALES_STAFF", reportsToId: "ae" },
    { id: "director", orgRole: "DIRECTOR", role: "SALES_STAFF", reportsToId: null },
    { id: "ceo", orgRole: "CEO", role: "SALES_STAFF", reportsToId: null },
  ].map(member => ({ ...member, email: `${member.id}@example.invalid`, name: member.id, isActive: true }));
  let person = team[0];
  const saved = { id: "log", authorId: "staff", updatedById: "staff", version: 1, ...input };
  let writes = 0;
  let lastList: { where: Record<string, unknown>; skip: number; take: number };
  let conflict = false;
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, original); }); };
  type AuthorFilter = { id?: string | { in: string[] }; orgRole?: string; reportsToId?: string; OR?: AuthorFilter[] };
  type LogFilter = { id?: string; authorId?: string; author?: AuthorFilter };
  const matchesAuthor = (member: typeof person, filter: AuthorFilter): boolean =>
    (filter.id === undefined || (typeof filter.id === "string" ? member.id === filter.id : filter.id.in.includes(member.id))) &&
    (filter.orgRole === undefined || member.orgRole === filter.orgRole) &&
    (filter.reportsToId === undefined || member.reportsToId === filter.reportsToId) &&
    (!filter.OR || filter.OR.some(option => matchesAuthor(member, option)));
  const matchesLog = (filter: LogFilter) => (!filter.id || filter.id === saved.id) &&
    (!filter.authorId || filter.authorId === saved.authorId) &&
    (!filter.author || matchesAuthor(team[0], filter.author));
  stub(prisma.user, "findUnique", async () => person);
  stub(prisma.user, "findMany", async ({ where }: { where?: AuthorFilter }) => where ? team.filter(member => matchesAuthor(member, where)) : team);
  stub(prisma.dailyLog, "findMany", async (args: typeof lastList) => { lastList = args; return matchesLog(args.where) ? [saved] : []; });
  stub(prisma.dailyLog, "count", async ({ where }: { where: LogFilter }) => matchesLog(where) ? 1 : 0);
  stub(prisma.dailyLog, "create", async ({ data }: { data: typeof saved }) => { writes++; assert.equal(data.authorId, person.id); assert.equal(data.updatedById, person.id); return saved; });
  stub(prisma.dailyLog, "findUnique", async ({ where }: { where: LogFilter }) => matchesLog(where) ? saved : null);
  stub(prisma.dailyLog, "updateMany", async ({ where, data }: { where: { version: number; authorId: string }; data: { updatedById: string } }) => {
    writes++;
    assert.equal(where.version, 1);
    assert.equal(where.authorId, person.id);
    assert.equal(data.updatedById, person.id);
    return { count: conflict ? 0 : 1 };
  });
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
    assert.equal((await post()).status, 201);
    const visibleTo = ["staff", "manager", "hr", "gm", "founder", "director", "ceo"];
    const expectedMembers: Record<string, string[]> = {
      manager: ["staff", "manager", "peer"], hr: ["staff", "peer", "hr"],
      gm: ["staff", "peer", "gm", "other-executive"], founder: ["staff", "peer", "founder", "other-executive"],
      director: ["staff", "peer", "other-executive", "director"], ceo: ["staff", "peer", "other-executive", "ceo"],
      "other-manager": ["other-manager", "other-executive"], "other-hr": ["other-hr", "other-executive"],
    };
    for (const viewer of team) {
      person = viewer;
      const response = await get("userId=staff&search=pricing");
      assert.equal(response.status, 200);
      const json = await response.json();
      const visible = visibleTo.includes(viewer.id);
      assert.equal(json.total, visible ? 1 : 0, viewer.id);
      assert.equal(json.logs.length, visible ? 1 : 0, viewer.id);
      assert.deepEqual(json.members.map((member: { id: string }) => member.id), expectedMembers[viewer.id] ?? [viewer.id]);
      if (visible) {
        assert.equal(json.logs[0].blockers, input.blockers);
        assert.equal(json.logs[0].pendingWork, input.pendingWork);
      }
    }
    assert.equal((await get("month=2026-11&date=2026-12-01")).status, 400);
    assert.equal((await get("page=0")).status, 400);
    assert.equal((await get("status=OTHER")).status, 400);
    assert.equal((await get("month=2026-11&userId=other&status=BLOCKED&search=pricing&page=2")).status, 200);
    assert.equal(lastList!.where.authorId, "other"); assert.equal(lastList!.where.status, "BLOCKED"); assert.equal(lastList!.skip, 25); assert.equal(lastList!.take, 25); assert(lastList!.where.OR);
    const before = writes;
    assert.equal((await post({ ...input, title: " " })).status, 400);
    assert.equal((await post({ ...input, workDate: "2099-01-01" })).status, 400);
    for (const viewer of team.slice(1)) {
      person = viewer;
      assert.equal((await patch()).status, visibleTo.includes(viewer.id) ? 403 : 404, viewer.id);
    }
    assert.equal(writes, before);
    person = team[0];
    assert.equal((await patch()).status, 200);
    conflict = true;
    assert.equal((await patch()).status, 409);
    person = { ...person, isActive: false };
    assert.equal((await get()).status, 401);
  } finally { restores.reverse().forEach((restore) => restore()); }
});
