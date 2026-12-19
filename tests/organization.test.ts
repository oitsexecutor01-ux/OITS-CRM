import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { canAssignPrivateTask, creatableRoles, reportingIds, type OrgNode } from "../src/lib/organization";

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
  Reflect.set(prisma.user, "findUnique", async () => ({ ...actor, organization: { subscriptionPlan: "team" } }));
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
