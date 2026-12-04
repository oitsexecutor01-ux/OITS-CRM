import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { canAssignPrivateTask, creatableRoles, reportingIds, type OrgNode } from "../src/lib/organization";
import { canManageConnection } from "../src/lib/org-access";

const node = (id: string, orgRole: OrgRole, reportsToId?: string): OrgNode => ({ id, role: "SALES_STAFF", orgRole, reportsToId, isActive: true });
const founder = node("founder", "FOUNDER");
const ceo = node("ceo", "CEO");
const gm = node("gm", "GENERAL_MANAGER", founder.id);
const hr = node("hr", "HR", gm.id);
const manager = node("manager", "MANAGER", hr.id);
const executive = node("executive", "EXECUTIVE", manager.id);
const assistant = node("assistant", "ASSISTANT_EXECUTIVE", executive.id);
const a = node("a", "TEAM_MEMBER", assistant.id);
const b = node("b", "TEAM_MEMBER", assistant.id);
const deep = Array.from({ length: 40 }, (_, index) => node(`deep-${index}`, "TEAM_MEMBER", index ? `deep-${index - 1}` : b.id));
const members = [founder, ceo, gm, hr, manager, executive, assistant, a, b, ...deep];

test("ownership follows the full reporting chain and excludes peers at any depth", () => {
  for (const leader of [founder, ceo, gm, hr, manager, executive, assistant, b]) {
    assert(reportingIds(leader, members).includes("deep-39"));
    assert(reportingIds(leader, members).includes(b.id));
  }
  assert.deepEqual(reportingIds(a, members), [a.id]);
  assert(!reportingIds(b, members).includes(a.id));
  assert.deepEqual(creatableRoles(gm), ["HR", "MANAGER", "EXECUTIVE", "ASSISTANT_EXECUTIVE", "TEAM_MEMBER"]);
  assert.deepEqual(creatableRoles(hr), ["MANAGER", "EXECUTIVE", "ASSISTANT_EXECUTIVE", "TEAM_MEMBER"]);
  assert.deepEqual(creatableRoles(assistant), ["TEAM_MEMBER"]);
  assert.deepEqual(creatableRoles(deep[39]), []);
});

test("tasks may skip levels within the reporting team but exclude peers and other branches", () => {
  assert(canAssignPrivateTask(ceo, gm));
  assert(canAssignPrivateTask(gm, hr));
  assert(canAssignPrivateTask(assistant, b));
  assert(!canAssignPrivateTask(b, deep[0]));
  assert(canAssignPrivateTask(manager, b, reportingIds(manager, members)));
  assert(!canAssignPrivateTask(a, b));
  assert(!canAssignPrivateTask(assistant, { ...b, isActive: false }));
});

test("only owners and their GM can manage private sheet connections", () => {
  assert(canManageConnection(b, b.id, []));
  assert(canManageConnection(gm, b.id, reportingIds(gm, members)));
  assert(!canManageConnection(hr, b.id, reportingIds(hr, members)));
  assert(!canManageConnection(a, b.id, [a.id]));
  assert(!canManageConnection(gm, b.id, []));
});

test("assigned sheets connect only for their owner and rows are shared up the reporting chain", async (t) => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { SESSION_COOKIE_NAME, signSessionToken } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const sheets = await import("../src/app/api/sheets/route");
  const records = await import("../src/app/api/sheets/records/route");

  let actor = gm;
  const spreadsheetId = "team-member-b-sheet-id";
  const category = { id: "school", columns: ["Name"], records: [{ recordId: "S001", cells: { Name: "School" }, sourceRemoved: false }] };
  let connection: { id: string; ownerId: string; enabled: boolean; spreadsheetId: string } | null = null;

  function stub(target: object, key: string, implementation: unknown) {
    const original = Reflect.get(target, key);
    Reflect.set(target, key, implementation);
    t.after(() => { Reflect.set(target, key, original); });
  }

  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => members);
  stub(prisma.user, "findFirst", async ({ where }: { where: { id: string } }) => members.find(member => member.id === where.id) || null);
  stub(prisma.googleSheetConnection, "create", async ({ data }: { data: Omit<NonNullable<typeof connection>, "id"> }) => {
    connection = { id: "b-sheet", ...data };
    return connection;
  });
  stub(prisma.googleSheetConnection, "findFirst", async ({ where }: { where: { spreadsheetId: string; AND?: { ownerId?: { in: string[] } }[] } }) => {
    const ids = where.AND?.[0]?.ownerId?.in;
    return connection?.spreadsheetId === where.spreadsheetId && (!ids || ids.includes(connection.ownerId)) ? connection : null;
  });
  stub(prisma.googleSheetConnection, "update", async ({ data }: { data: { enabled: boolean } }) => {
    assert(connection);
    connection = { ...connection, ...data };
    return connection;
  });
  stub(prisma.googleSheetCategory, "findFirst", async ({ where }: { where: { id: string; connection?: { ownerId?: { in: string[] } } } }) => {
    assert(connection);
    const ids = where.connection?.ownerId?.in;
    return where.id === category.id && (!ids || ids.includes(connection.ownerId)) ? category : null;
  });
  stub(prisma.googleSheetCrmLink, "findMany", async () => []);

  async function run(handler: (request: Request) => Promise<Response>, path: string, body?: object) {
    const token = await signSessionToken({ sub: actor.id, email: "test@example.invalid", name: actor.id, role: actor.role });
    return workAsyncStorage.run({ route: path }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render",
      cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => handler(new Request(`http://localhost${path}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined))));
  }

  assert.equal((await run(sheets.POST, "/api/sheets", { spreadsheet: spreadsheetId, ownerId: b.id })).status, 201);
  assert.equal((connection as { enabled: boolean } | null)?.enabled, false);
  actor = a;
  assert.equal((await run(sheets.POST, "/api/sheets", { spreadsheet: spreadsheetId })).status, 403);
  assert.equal((await run(records.GET, "/api/sheets/records?categoryId=school")).status, 404);
  actor = b;
  assert.equal((await run(sheets.POST, "/api/sheets", { spreadsheet: spreadsheetId })).status, 200);
  assert.equal((connection as { enabled: boolean } | null)?.enabled, true);
  for (const viewer of [b, assistant, executive, manager, hr, gm, founder, ceo]) {
    actor = viewer;
    const response = await run(records.GET, "/api/sheets/records?categoryId=school");
    assert.equal(response.status, 200, viewer.id);
    assert.equal((await response.json()).records[0].recordId, "S001");
  }
});

test("the GM creates HR, HR creates a departmental Manager, and an Executive inherits that department", async (t) => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { SESSION_COOKIE_NAME, signSessionToken } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const { POST } = await import("../src/app/api/users/route");
  let actor: OrgNode & { department?: string } = gm;
  const originalUser = prisma.user.findUnique;
  const originalCreate = prisma.user.create;
  Reflect.set(prisma.user, "findUnique", async () => actor);
  Reflect.set(prisma.user, "create", async ({ data }: { data: Record<string, unknown> }) => ({
    orgRole: data.orgRole, department: data.department, division: data.division, reportsToId: data.reportsToId,
  }));
  t.after(() => {
    Reflect.set(prisma.user, "findUnique", originalUser);
    Reflect.set(prisma.user, "create", originalCreate);
  });

  async function create(orgRole: OrgRole, fields: object = {}) {
    const token = await signSessionToken({ sub: actor.id, email: "test@example.invalid", name: actor.id, role: actor.role });
    const body = { name: "Test Person", email: "employee@example.invalid", password: "test-password", orgRole, ...fields };
    return workAsyncStorage.run({ route: "/api/users" }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render",
      cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => POST(new Request("http://localhost/api/users", { method: "POST", body: JSON.stringify(body) }))));
  }

  assert.equal((await create("MANAGER", { department: "ACCOUNTS" })).status, 201);
  assert.deepEqual((await (await create("HR")).json()).user, { orgRole: "HR", reportsToId: gm.id });
  actor = hr;
  assert.equal((await create("MANAGER")).status, 400);
  assert.deepEqual((await (await create("MANAGER", { department: "ACCOUNTS" })).json()).user, {
    orgRole: "MANAGER", department: "ACCOUNTS", reportsToId: hr.id,
  });
  actor = { ...manager, department: "ACCOUNTS" };
  assert.equal((await create("EXECUTIVE", { division: "Post-production" })).status, 400);
  assert.deepEqual((await (await create("EXECUTIVE", { division: "Collections" })).json()).user, {
    orgRole: "EXECUTIVE", department: "ACCOUNTS", division: "Collections", reportsToId: manager.id,
  });
});
