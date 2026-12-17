import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { POST, PATCH } from "../src/app/api/contacts/[id]/call/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const occurredAt = new Date("2026-12-03T06:00:00Z");

test("call attempts and result updates preserve ownership without duplicating calls", async t => {
  const actor = { id: "executive", name: "Executive", email: "executive@example.invalid", role: "SALES_STAFF", orgRole: "EXECUTIVE", isActive: true };
  let owner = actor.id;
  let created = 0;
  let updated = 0;
  let activity: Record<string, unknown> | null = null;
  const stub = (target: object, key: string, value: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, value);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => [actor]);
  stub(prisma.contact, "findUnique", async () => ({ id: "contact", companyId: "company", phone: "123" }));
  stub(prisma.contact, "findUniqueOrThrow", async () => ({ id: "contact", companyId: "company", phone: "123" }));
  stub(prisma.company, "findUnique", async () => ({ id: "company", assignedStaffId: owner }));
  stub(prisma.activity, "create", async ({ data }: { data: object }) => { created++; activity = { ...data, id: "call", occurredAt }; return activity; });
  stub(prisma.activity, "findFirst", async ({ where }: { where: { id?: string; staffId?: string } }) => (!where.id || where.id === activity?.id) && (!where.staffId || where.staffId === activity?.staffId) ? activity : null);
  stub(prisma.activity, "update", async ({ data }: { data: object }) => { updated++; activity = { ...activity, ...data }; return activity; });
  const token = await signSessionToken({ ...actor, sub: actor.id, role: "SALES_STAFF" });
  const request = async (method: "POST" | "PATCH", body?: object) => workAsyncStorage.run({ route: "/api/contacts/[id]/call" }, () =>
    workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () =>
      ({ POST, PATCH })[method](new Request("http://localhost/api/contacts/contact/call", { method, ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ id: "contact" }) })));
  owner = "someone-else";
  assert.equal((await request("POST")).status, 403);
  assert.equal(created, 0);
  owner = actor.id;
  assert.equal((await request("POST")).status, 201);
  assert.equal(created, 1);
  assert.equal((await request("PATCH", { activityId: "call", outcome: "INVALID", remark: "Test" })).status, 400);
  assert.equal((await request("PATCH", { activityId: "other-call", outcome: "CONNECTED", remark: "Test" })).status, 404);
  activity!.staffId = "another-executive";
  assert.equal((await request("PATCH", { activityId: "call", outcome: "CONNECTED", remark: "Test" })).status, 404);
  activity!.staffId = actor.id;
  for (const outcome of ["CONNECTED", "REJECTED", "NOT_CONNECTED"]) {
    assert.equal((await request("PATCH", { activityId: "call", outcome, remark: "Follow up tomorrow" })).status, 200);
    assert.equal(activity!.outcome, outcome);
    assert.equal(activity!.summary, "Follow up tomorrow");
  }
  assert.equal(created, 1);
  assert.equal(updated, 3);
});
