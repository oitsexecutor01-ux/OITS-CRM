import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { followUpSchema } from "../src/lib/validators";
import { FOLLOW_UP_TYPES, FOLLOW_UP_PURPOSES } from "../src/lib/follow-up-details";
import { followUpDetailsData } from "../src/lib/follow-up-details-server";
import { POST } from "../src/app/api/follow-ups/route";
import { PATCH } from "../src/app/api/follow-ups/[id]/route";
import type { OrgNode } from "../src/lib/organization";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const base = { title: "Customer follow-up", companyId: "company", dueAt: "2026-12-10T10:00" };

test("every follow-up Type and Purpose combination is independent; Others requires text", () => {
  for (const type of FOLLOW_UP_TYPES) for (const purpose of FOLLOW_UP_PURPOSES) {
    const input = followUpSchema.parse({ ...base, type: type.value, purpose: purpose.value, purposeOther: "  Customer request  " });
    assert.equal(input.type, type.value); assert.equal(input.purpose, purpose.value);
    const saved = followUpDetailsData(input, new Date("2026-12-10T04:30:00Z"));
    assert.equal(saved.purposeOther, purpose.value === "OTHER" ? "Customer request" : null);
  }
  for (const purposeOther of [undefined, "", "   ", null]) assert.equal(followUpSchema.safeParse({ ...base, purpose: "OTHER", purposeOther }).success, false);
  assert.equal(followUpSchema.safeParse({ ...base, type: "INVALID" }).success, false);
  assert.equal(followUpSchema.safeParse({ ...base, purpose: "INVALID" }).success, false);
  const invalidEnd = followUpSchema.parse({ ...base, endsAt: "2026-12-10T09:00" });
  assert.throws(() => followUpDetailsData(invalidEnd, new Date("2026-12-10T04:30:00Z")), /End time must be after/);
  for (const expectedClosingDate of ["2026-02-30", "2026-12-10T10:00", "10/12/2026"]) assert.equal(followUpSchema.safeParse({ ...base, expectedClosingDate }).success, false);
  assert.equal(followUpDetailsData(followUpSchema.parse({ ...base, expectedClosingDate: "2028-02-29" }), new Date(base.dueAt)).expectedClosingDate, "2028-02-29");
  assert.equal(followUpDetailsData(followUpSchema.parse(base), new Date(base.dueAt)).expectedClosingDate, null);
  assert.equal(followUpSchema.parse(base).type, "CASUAL", "Legacy requests retain a sensible default");
});

test("standalone follow-ups create and edit Type/Purpose while preserving reminders and team ownership", async t => {
  const users: OrgNode[] = [
    { id: "exec", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
  ];
  let actor = users[0];
  const company = { id: "company", name: "Customer", assignedStaffId: "exec", sheetOwnerId: "exec" };
  let record: Record<string, unknown> = {};
  const reminders: Record<string, unknown>[] = [];
  let editWrites = 0;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, original));
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma.company, "findUnique", async () => company);
  stub(prisma, "$transaction", async (run: (db: typeof prisma) => unknown) => run(prisma));
  stub(prisma.followUp, "create", async ({ data }: { data: Record<string, unknown> }) => {
    record = { ...data, id: "work", company, status: "PENDING" }; return record;
  });
  stub(prisma.followUp, "findUnique", async ({ where }: { where: { AND: { assignedToId?: { in: string[] } }[] } }) => {
    const scope = where.AND[0];
    return !scope.assignedToId || scope.assignedToId.in.includes("exec") ? record : null;
  });
  stub(prisma.followUp, "update", async ({ data }: { data: Record<string, unknown> }) => {
    editWrites++; record = { ...record, ...data }; return record;
  });
  stub(prisma.reminder, "create", async ({ data }: { data: Record<string, unknown> }) => { reminders.push(data); return data; });
  async function call(method: "POST" | "PATCH", body: unknown) {
    const token = await signSessionToken({ sub: actor.id, role: actor.role, name: "Test", email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/follow-ups" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => {
      const request = new Request("http://localhost/api/follow-ups", { method, body: JSON.stringify(body) });
      return method === "POST" ? POST(request) : PATCH(request, { params: Promise.resolve({ id: "work" }) });
    }));
  }
  assert.equal((await call("POST", { ...base, type: "VR", purpose: "OTHER", purposeOther: "Demo", endsAt: "2026-12-10T11:00", location: "VR room", expectedClosingDate: "2026-12-31" })).status, 201);
  assert.equal(record.expectedClosingDate, "2026-12-31");
  assert.equal(record.type, "VR"); assert.equal(record.purposeOther, "Demo");
  assert.equal(reminders.length, 1); assert.equal(reminders[0].followUpId, "work"); assert.equal(reminders[0].targetType, "FOLLOW_UP");
  actor = users[2];
  assert.equal((await call("PATCH", { action: "EDIT", type: "CALL" })).status, 404);
  assert.equal(editWrites, 0);
  actor = users[1];
  assert.equal((await call("PATCH", { action: "EDIT", type: "ZOOM", purpose: "NEGOTIATION" })).status, 200);
  assert.equal(record.type, "ZOOM"); assert.equal(record.purpose, "NEGOTIATION"); assert.equal(record.purposeOther, null);
  assert.equal((await call("PATCH", { action: "EDIT", title: "Title only" })).status, 200);
  assert.equal(record.type, "ZOOM", "Editing the title alone preserves Type");
  assert.equal(record.purpose, "NEGOTIATION", "Editing the title alone preserves Purpose");
  assert.equal(record.expectedClosingDate, "2026-12-31", "Unrelated edits preserve the date");
  assert.equal((await call("PATCH", { action: "EDIT", expectedClosingDate: "2027-01-15" })).status, 200);
  assert.equal(record.expectedClosingDate, "2027-01-15");
  assert.equal((await call("PATCH", { action: "EDIT", expectedClosingDate: "2027-02-30" })).status, 400);
  assert.equal(record.expectedClosingDate, "2027-01-15");
  assert.equal((await call("PATCH", { action: "EDIT", expectedClosingDate: "" })).status, 200);
  assert.equal(record.expectedClosingDate, null, "Optional date can be cleared");
  assert.equal(record.assignedToId, "exec"); assert.equal(record.createdById, "exec");
  assert.equal(reminders.length, 1, "Editing details does not duplicate reminders");
  assert.equal((await call("PATCH", { action: "EDIT", purpose: "OTHER", purposeOther: " " })).status, 400);
  assert.equal(record.purpose, "NEGOTIATION", "Invalid edits leave the saved purpose unchanged");
});
