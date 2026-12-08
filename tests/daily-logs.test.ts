import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { dailyLogSchema, logDateSchema, DAILY_LOG_STATUSES } from "../src/lib/daily-logs";
import { readFileSync } from "node:fs";
import { attendanceDate } from "../src/lib/attendance";

const input = { workDate: attendanceDate(), title: "Client follow-ups", project: "CRM", details: "Call clients and update enquiries.", status: "PENDING_APPROVAL", minutes: 0, pendingWork: "Send proposal", blockers: "Waiting for pricing", nextPlan: "Follow up tomorrow" };

test("approval migration replaces the legacy status constraint with all supported workflow states", () => {
  const sql = readFileSync(new URL("../prisma/updates/20261208_daily_log_approval.sql", import.meta.url), "utf8");
  assert.match(sql, /DROP CONSTRAINT IF EXISTS "DailyLog_status_check"/);
  const check = sql.match(/CHECK \("status" IN \(([^)]+)\)\)/);
  assert(check, "Migration must update the status CHECK, not just its default");
  const allowed = [...check[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(allowed.sort(), Object.keys(DAILY_LOG_STATUSES).sort());
  assert.match(sql, /^BEGIN;/m);
  assert.match(sql, /COMMIT;\s*$/);
});
test("daily logs reject invalid dates, blank work, invalid time and identity injection", () => {
  assert(dailyLogSchema.safeParse(input).success);
  assert(logDateSchema.safeParse("2024-02-29").success);
  for (const date of ["2026-02-29", "2026-11-31", "invalid", "1999-12-31"]) assert.equal(logDateSchema.safeParse(date).success, false);
  for (const extra of [{ title: " " }, { details: " " }, { minutes: -1 }, { minutes: 1441 }, { minutes: 1.5 }, { status: "OTHER" }, { authorId: "other" }]) assert.equal(dailyLogSchema.safeParse({ ...input, ...extra }).success, false);
});

test("daily logs require superior approval, preserve resubmission history and block unauthorized or stale actions", async t => {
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
  // Prisma test doubles hold snapshots and relations with heterogeneous shapes.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Row = Record<string, any>;
  let saved: Row = {};
  const history: Row[] = [];
  let conflict = false;
  let failHistory = false;
  let lastList: Row = {};
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); t.after(() => { Reflect.set(target, key, original); }); };
  const matches = (row: Row, where: Row): boolean => Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "OR") return value.some((part: Row) => matches(row, part));
    if (typeof value !== "object" || value === null) return row[key] === value;
    if ("in" in value) return value.in.includes(row[key]);
    if ("startsWith" in value) return row[key]?.startsWith(value.startsWith);
    if ("contains" in value) return row[key]?.toLowerCase().includes(value.contains.toLowerCase());
    return matches(row[key] ?? {}, value);
  });
  const hydrate = () => ({ ...saved, author: team.find(member => member.id === saved.authorId), history });
  stub(prisma.user, "findUnique", async () => person);
  stub(prisma.user, "findMany", async ({ where = {} }: Row = {}) => team.filter(member => matches(member, where)));
  stub(prisma.dailyLog, "findMany", async (args: Row) => { lastList = args; return matches(hydrate(), args.where) ? [hydrate()] : []; });
  stub(prisma.dailyLog, "count", async ({ where }: Row) => matches(hydrate(), where) ? 1 : 0);
  stub(prisma.dailyLog, "create", async ({ data }: Row) => {
    const { history: nested, ...fields } = data;
    saved = { id: "log", version: 1, reviewRemark: "", ...fields };
    history.push({ ...nested.create, snapshot: structuredClone(nested.create.snapshot) });
    return hydrate();
  });
  stub(prisma.dailyLog, "findUnique", async ({ where }: Row) => matches(hydrate(), where) ? hydrate() : null);
  stub(prisma.dailyLog, "findUniqueOrThrow", async () => ({ ...saved }));
  stub(prisma.dailyLog, "updateMany", async ({ where, data }: Row) => {
    if (conflict || !matches(hydrate(), where)) return { count: 0 };
    saved = { ...saved, ...data, version: saved.version + 1 };
    return { count: 1 };
  });
  stub(prisma.dailyLogHistory, "create", async ({ data }: Row) => {
    if (failHistory) throw new Error("History write failed");
    history.push(structuredClone(data)); return data;
  });
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => {
    const before = structuredClone(saved), historyCount = history.length;
    try { return await fn(prisma); } catch (error) { saved = before; history.splice(historyCount); throw error; }
  });
  let authenticated = true;
  const run = async (fn: () => Promise<Response>): Promise<Response> => {
    const token = await signSessionToken({ ...person, sub: person.id, role: person.role as "SALES_STAFF" });
    return workAsyncStorage.run({ route: "/api/daily-logs" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, fn));
  };
  const get = (query = "") => run(() => GET(new Request(`http://localhost/api/daily-logs?${query}`)));
  const post = (data: Row = input) => run(() => POST(new Request("http://localhost/api/daily-logs", { method: "POST", body: JSON.stringify(data) })));
  const patch = (data: Row) => run(() => PATCH(new Request("http://localhost/api/daily-logs/log", { method: "PATCH", body: JSON.stringify({ version: saved.version, ...data }) }), { params: Promise.resolve({ id: "log" }) }));

  authenticated = false;
  assert.equal((await get()).status, 401); assert.equal((await post()).status, 401); assert.equal((await patch({ action: "START" })).status, 401);
  authenticated = true;
  assert.equal((await post({ ...input, status: "IN_PROGRESS" })).status, 400);
  assert.equal((await post({ ...input, status: "COMPLETED" })).status, 400);
  assert.equal((await post({ ...input, minutes: 60 })).status, 400);
  assert.equal((await post({ ...input, title: " " })).status, 400);
  assert.equal((await post({ ...input, workDate: "2099-02-30" })).status, 400);
  const { status: _initialStatus, ...submission } = input;
  void _initialStatus;
  assert.equal((await post(submission)).status, 201, "Server initializes new submissions as pending without a client-selected status");
  assert.equal(saved.status, "PENDING_APPROVAL"); assert.equal(saved.authorId, "staff");
  assert.equal(history[0].snapshot.details, input.details);
  const visibleTo = ["staff", "manager", "hr", "gm", "founder", "director", "ceo"];
  for (const viewer of team) {
    person = viewer;
    const json = await (await get("userId=staff&search=pricing")).json();
    const visible = visibleTo.includes(viewer.id);
    assert.equal(json.logs.length, visible ? 1 : 0, viewer.id);
    if (visible) assert.equal(json.logs[0].canReview, viewer.id !== "staff", viewer.id);
    assert.equal((await patch({ ...input })).status, viewer.id === "staff" ? 200 : visible ? 403 : 404, viewer.id);
    assert.equal((await patch({ action: "START" })).status, viewer.id === "staff" ? 409 : visible ? 403 : 404, viewer.id);
  }
  person = team[0];
  assert.equal((await patch({ action: "APPROVE" })).status, 403, "Self approval is forbidden");
  assert.equal((await patch({ ...input, status: "COMPLETED", minutes: 30 })).status, 400, "Cannot bypass approval using a form update");
  for (const index of [2, 3, 7, 8, 9, 10]) {
    person = team[index];
    assert.equal((await patch({ action: "APPROVE" })).status, 404, "Peer, lower and unrelated staff cannot approve");
  }
  person = team[1];
  assert.equal((await patch({ action: "RETURN", remark: " " })).status, 400);
  assert.equal((await patch({ action: "RETURN", remark: "Add the client names and plan." })).status, 200);
  assert.equal(saved.status, "CHANGES_REQUESTED");
  assert.equal(saved.reviewRemark, "Add the client names and plan.");
  person = team[0];
  assert.equal((await patch({ action: "START" })).status, 409);
  assert.equal((await patch({ ...input, details: "Call Client A and send proposal to Client B." })).status, 200);
  assert.equal(saved.status, "PENDING_APPROVAL");
  assert.equal(history.find(entry => entry.action === "RETURN")?.remark, "Add the client names and plan.");
  assert.equal(history[0].snapshot.details, input.details, "Original submission survives resubmission");
  for (const index of [1, 4, 5, 6, 11, 12]) {
    person = team[index];
    assert.equal((await patch({ action: "APPROVE", remark: "Plan approved" })).status, 200, `${person.id} can approve within the reporting chain`);
    assert.equal(saved.status, "APPROVED");
    assert.equal((await patch({ action: "RETURN", remark: "Old review" })).status, 409, "An already reviewed submission cannot be reviewed again");
    person = team[0];
    assert.equal((await patch({ ...input })).status, 200, "Editing approved work requires fresh approval");
  }
  person = team[1];
  conflict = true;
  const beforeHistory = history.length;
  assert.equal((await patch({ action: "APPROVE" })).status, 409);
  assert.equal(history.length, beforeHistory);
  conflict = false;
  assert.equal((await patch({ action: "APPROVE", version: saved.version - 1 })).status, 409);
  failHistory = true;
  assert.equal((await patch({ action: "APPROVE" })).status, 500);
  assert.equal(saved.status, "PENDING_APPROVAL", "History failure rolls back approval");
  failHistory = false;
  assert.equal((await patch({ action: "APPROVE" })).status, 200);
  person = team[0];
  assert.equal((await patch({ action: "START" })).status, 200);
  assert.equal(saved.status, "IN_PROGRESS"); assert(saved.startedAt);
  assert.equal((await patch({ action: "START" })).status, 409);
  assert.equal((await patch({ ...input, status: "COMPLETED", minutes: 60 })).status, 200);
  assert.equal(saved.status, "COMPLETED");
  assert.equal((await get("month=2026-11&date=2026-12-01")).status, 400);
  assert.equal((await get("page=0")).status, 400);
  assert.equal((await get("status=OTHER")).status, 400);
  assert.equal((await get("status=PENDING_APPROVAL&page=2")).status, 200);
  assert.equal(lastList.where.status, "PENDING_APPROVAL"); assert.equal(lastList.skip, 25);
  for (const daysAhead of [1, 7, 35]) {
    const date = new Date(`${attendanceDate()}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + daysAhead);
    const workDate = date.toISOString().slice(0, 10);
    assert.equal((await post({ ...submission, workDate })).status, 201, "Future plans can be submitted for approval");
    assert.equal(saved.workDate, workDate);
    assert.equal(saved.status, "PENDING_APPROVAL");
    assert.equal((await patch({ ...input, workDate })).status, 200, "Future plans can be edited and resubmitted");
    assert.equal((await patch({ action: "START" })).status, 409, "Future plans still require approval before starting");
    const result = await (await get(`month=${workDate.slice(0, 7)}&date=${workDate}`)).json();
    assert.equal(result.logs.length, 1, "Future plans appear under their selected month and day");
  }
  // An AE's submission follows the full reporting chain too.
  saved.authorId = "ae"; saved.status = "PENDING_APPROVAL";
  person = team[0];
  assert.equal((await patch({ action: "APPROVE" })).status, 200, "Executive can approve their AE's work");
  person = team[2];
  assert.equal((await patch({ action: "APPROVE" })).status, 404, "Another Executive cannot access this AE");
  saved.authorId = "director"; saved.status = "PENDING_APPROVAL";
  person = team[6];
  assert.equal((await patch({ action: "APPROVE" })).status, 403, "Leadership peers cannot approve each other");
  person = { ...person, isActive: false };
  assert.equal((await get()).status, 401);
});
