import "./helpers/next-request-context";
import { leaveNoteReader } from "./helpers/leave-requests";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { ORG_ROLES, ORG_LEVELS, creatableRoles, reportingCandidates, reportingIds } from "../src/lib/organization";
import { GET as list, POST as assign } from "../src/app/api/tasks/route";
import { GET as detail } from "../src/app/api/tasks/[id]/route";
import { POST as update } from "../src/app/api/tasks/[id]/updates/route";
import { POST as createUser } from "../src/app/api/users/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
type Row = Record<string, unknown>;
function matches(value: unknown, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter !== "object" || filter === null) return value === filter;
  const fields = filter as Row;
  if ("in" in fields) return (fields.in as unknown[]).includes(value);
  if (typeof value !== "object" || value === null) return false;
  const row = value as Row;
  return Object.entries(fields).every(([key, condition]) => {
    if (key === "AND") return (condition as Row[]).every(part => matches(row, part));
    if (key === "OR") return (condition as Row[]).some(part => matches(row, part));
    return matches(row[key], condition);
  });
}
const person = (id: string, orgRole: OrgRole, reportsToId: string | null) => ({
  id, name: id, email: `${id}@example.invalid`, role: "SALES_STAFF" as const, orgRole, reportsToId,
  department: "ACCOUNTS" as const, division: null, isActive: true, archivedAt: null,
});
const users = [person("founder", "FOUNDER", null), person("ceo", "CEO", null), person("director", "DIRECTOR", null),
  person("gm", "GENERAL_MANAGER", "founder"), person("hr", "HR", "gm"), person("manager", "MANAGER", "hr"),
  person("executive01", "EXECUTIVE", "manager"), person("executive02", "EXECUTIVE", "manager"),
  person("ae", "ASSISTANT_EXECUTIVE", "executive02"), person("junior", "TEAM_MEMBER", "ae"),
  person("other-manager", "MANAGER", "hr"), person("other-executive", "EXECUTIVE", "other-manager")];

test("each organization role may create every lower level and never a peer or higher level", () => {
  for (const orgRole of ORG_ROLES) {
    assert.deepEqual(creatableRoles(person("actor", orgRole, null)), ORG_ROLES.filter(role => ORG_LEVELS[role] > ORG_LEVELS[orgRole]));
  }
});

test("reporting options follow the selected role across leadership and each reporting branch", () => {
  const cases: [string, OrgRole, string[]][] = [
    ["founder", "GENERAL_MANAGER", ["founder", "ceo", "director"]],
    ["founder", "EXECUTIVE", ["founder", "ceo", "director", "gm", "hr", "manager", "other-manager"]],
    ["ceo", "EXECUTIVE", ["founder", "ceo", "director", "gm", "hr", "manager", "other-manager"]],
    ["gm", "EXECUTIVE", ["gm", "hr", "manager", "other-manager"]],
    ["hr", "EXECUTIVE", ["hr", "manager", "other-manager"]],
    ["manager", "ASSISTANT_EXECUTIVE", ["manager", "executive01", "executive02"]],
    ["executive01", "ASSISTANT_EXECUTIVE", ["executive01"]],
    ["executive02", "TEAM_MEMBER", ["executive02", "ae"]],
    ["ae", "TEAM_MEMBER", ["ae"]],
    ["junior", "TEAM_MEMBER", []],
  ];
  for (const [actorId, selectedRole, expected] of cases) {
    const actor = users.find(user => user.id === actorId)!;
    const ids = reportingIds(actor, users);
    const scopedMembers = users.filter(user => ids.includes(user.id));
    assert.deepEqual(reportingCandidates(selectedRole, scopedMembers).map(user => user.id).sort(), [...expected].sort(), `${actorId}: ${selectedRole}`);
  }
  const inactive = { ...users[3], id: "inactive-gm", isActive: false };
  assert.equal(reportingCandidates("EXECUTIVE", [inactive]).length, 0);
  assert.equal(reportingCandidates("EXECUTIVE", users, "gm").some(user => user.id === "gm"), false);
});

test("skipped-level accounts retain the selected reporting person; task reads follow the recipient, not the creator's team", async (t) => {
  let actor = users[0];
  const tasks: Row[] = [];
  let accountWrites = 0;
  let updateReads = 0;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findMany", async ({ where }: { where?: Row }) => users.filter(row => matches(row, where)));
  stub(prisma.user, "findUnique", async ({ where, select }: { where: Row; select: Row }) => select.email ? { ...actor, organization: { subscriptionPlan: "team" } } : users.find(row => matches(row, where)) ?? null);
  stub(prisma.user, "findFirst", async ({ where }: { where: Row }) => users.find(row => matches(row, where)) ?? null);
  stub(prisma.user, "create", async ({ data }: { data: Row }) => { accountWrites++; return data; });
  stub(prisma.staffTask, "create", async ({ data }: { data: Row }) => {
    const task = { id: `task-${tasks.length}`, ...data, version: 1, status: "VIEWED", createdBy: actor, assignee: users.find(user => user.id === data.assigneeId) };
    tasks.push(task); return task;
  });
  stub(prisma.staffTask, "findMany", async ({ where }: { where: Row }) => tasks.filter(row => matches(row, where)));
  stub(prisma.staffTask, "count", async ({ where }: { where: Row }) => tasks.filter(row => matches(row, where)).length);
  stub(prisma.staffTask, "findFirst", async ({ where }: { where: Row }) => tasks.find(row => matches(row, where)) ?? null);
  stub(prisma.taskUpdate, "findMany", async () => { updateReads++; return []; });
  stub(prisma.taskUpdate, "count", async () => 0);
  stub(prisma.personalNote, "findUnique", leaveNoteReader(undefined));
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  stub(prisma.staffTask, "updateMany", async () => ({ count: 1 }));
  stub(prisma.taskUpdate, "create", async ({ data }: { data: Row }) => data);
  async function call(handler: (req: Request) => Promise<Response>, path: string, body?: Row) {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: path }, () => workUnitAsyncStorage.run({ type: "request", phase: "render",
      cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => handler(new Request(`http://localhost/api/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined))));
  }
  const account = { name: "New Executive", email: "new@example.invalid", password: "test-pass", orgRole: "EXECUTIVE", reportsToId: "manager", division: "Sales" };
  for (const id of ["founder", "ceo", "director", "gm", "hr"]) {
    actor = users.find(user => user.id === id)!;
    const response = await call(createUser, "users", account);
    assert.equal(response.status, 201, `${id} creates an Executive`);
    const data = (await response.json()).user;
    assert.equal(data.reportsToId, "manager"); assert.equal(data.department, "ACCOUNTS"); assert.equal(data.division, "Sales");
  }
  actor = users.find(user => user.id === "manager")!;
  assert.equal((await call(createUser, "users", { ...account, orgRole: "TEAM_MEMBER", division: undefined, reportsToId: "ae" })).status, 201);
  const writes = accountWrites;
  for (const fields of [{ reportsToId: "other-manager" }, { reportsToId: "ae" }, { orgRole: "MANAGER" }, { orgRole: "HR" }, { reportsToId: "missing" }]) {
    assert.notEqual((await call(createUser, "users", { ...account, ...fields })).status, 201);
  }
  assert.equal(accountWrites, writes);
  const task = { title: "AE work", description: "Instructions", assigneeId: "ae", priority: "NORMAL" };
  for (const id of ["founder", "ceo", "director", "gm", "hr", "manager", "executive02"]) {
    actor = users.find(user => user.id === id)!;
    assert.equal((await call(assign, "tasks", task)).status, 201, id);
    const body = await (await call(list, "tasks")).json();
    assert(body.members.some((member: Row) => member.id === "ae"), `${id} can select AE`);
  }
  for (const id of ["executive01", "ae", "junior", "other-manager"]) {
    actor = users.find(user => user.id === id)!;
    assert.equal((await call(assign, "tasks", task)).status, 403, `${id} cannot assign AE`);
  }
  for (const viewer of users) {
    actor = viewer;
    const visible = !["executive01", "junior", "other-manager", "other-executive"].includes(viewer.id);
    const body = await (await call(list, "tasks?assigneeId=ae")).json();
    assert.equal(body.total, visible ? tasks.length : 0, `${viewer.id}: count`);
    assert.equal(body.tasks.length, body.total);
    const before = updateReads;
    for (const record of tasks) {
      const response = await call(req => detail(req, { params: Promise.resolve({ id: String(record.id) }) }), `tasks/${record.id}`);
      assert.equal(response.status, visible ? 200 : 404, `${viewer.id}: detail`);
      if (visible) assert.equal((await response.json()).task.createdBy.id, record.createdById);
    }
    if (!visible) assert.equal(updateReads, before);
  }
  actor = users.find(user => user.id === "executive01")!;
  assert.equal((await call(req => update(req, { params: Promise.resolve({ id: "task-0" }) }), "tasks/task-0/updates", {
    version: 1, status: "COMPLETED", details: "Unrelated update", minutes: 0,
  })).status, 404);
  // A creator can track a task even if the recipient is later moved to another branch.
  tasks.push({ id: "moved", assigneeId: "other-executive", createdById: "executive02" });
  actor = users.find(user => user.id === "executive02")!;
  assert.equal((await call(req => detail(req, { params: Promise.resolve({ id: "moved" }) }), "tasks/moved")).status, 200);
  actor = users.find(user => user.id === "executive01")!;
  assert.equal((await call(req => detail(req, { params: Promise.resolve({ id: "moved" }) }), "tasks/moved")).status, 404);
});
