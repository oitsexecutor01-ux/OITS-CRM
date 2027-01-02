import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { PATCH, DELETE } from "../src/app/api/data/[id]/route";
import { dataRecordEditSchema, dataRecordStatusSchema, dataRecordRemarkSchema, dataRecordCallSchema } from "../src/lib/data-record-edit";
import { savedSalesProfile } from "../src/lib/sales-flow-client";
import type { OrgNode } from "../src/lib/organization";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const input = { companyName: "Updated Clinic", industry: "Medical", city: "Salem", website: "clinic.example", contacts: [], service: "General enquiry", quotedAmount: 1000, agreedScope: "Updated scope", preservedNotes: "New notes" };

test("Data edit schema rejects identity injection, invalid primary contacts and duplicate people", () => {
  for (const status of [null, "HOT", "WARM", "COLD"]) assert(dataRecordStatusSchema.safeParse({ status }).success);
  for (const status of ["", "NEW", "hot", 1]) assert.equal(dataRecordStatusSchema.safeParse({ status }).success, false);
  assert.equal(dataRecordStatusSchema.safeParse({ status: "HOT", ownerId: "peer" }).success, false);
  assert(dataRecordEditSchema.safeParse(input).success);
  assert(dataRecordRemarkSchema.safeParse({ remark: "" }).success);
  assert.equal(dataRecordCallSchema.parse({ action: "LOG_CALL", phone: "+91 98765 43210" }).phone, "919876543210");
  assert.equal(dataRecordCallSchema.safeParse({ action: "LOG_CALL", phone: "123" }).success, false);
  assert.equal(dataRecordCallSchema.safeParse({ action: "LOG_CALL", phone: "9876543210", occurredAt: "2000-01-01" }).success, false);
  assert.equal(dataRecordRemarkSchema.parse({ remark: "  Call: interested  " }).remark, "Call: interested");
  for (const invalid of [{ remark: 42 }, { remark: "x".repeat(4001) }, { remark: "Reply", ownerId: "peer" }]) {
    assert.equal(dataRecordRemarkSchema.safeParse(invalid).success, false);
  }
  for (const patch of [{ ownerId: "peer" }, { folderId: "other" }, { companyId: "other" }, { leadId: "other" }, { service: "" }, { quotedAmount: -1 }, { primaryContactIndex: 1 }, { contacts: [{ name: "Test" }, { name: "Test" }] }]) {
    assert.equal(dataRecordEditSchema.safeParse({ ...input, ...patch }).success, false);
  }
});

test("Data row edits and deletion enforce reporting access and preserve original metadata/related records", async t => {
  const users: OrgNode[] = [
    { id: "exec", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "junior", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec", isActive: true },
  ];
  let actor = users[0], signedIn = true, removed = false, companyWrites = 0;
  const company = { id: "company", name: "Clinic", normalizedName: "sheet:exec:clinic", sheetOwnerId: "exec", latitude: 11.6, longitude: 78.1 };
  let payload: Record<string, unknown> = { mode: "NEW_COMPANY", companyName: "Clinic", service: "General enquiry", importFileName: "directory.xlsx", source: "Bulk Data Import", importedAddress: { address: "Old address" }, primaryContactIndex: 0, contact: { name: "Old contact", phone: "9876543210", extraPhones: ["0422-4355666"] } };
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, original));
  };
  type Where = { id: string; ownerId?: { in: string[] }; company: unknown };
  const visible = (where: Where) => { assert(where.company); return where.id === "data" && (!where.ownerId || where.ownerId.in.includes("exec")); };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma, "$transaction", async (run: (db: typeof prisma) => unknown) => run(prisma));
  stub(prisma.dataRecord, "findFirst", async ({ where }: { where: Where }) => !removed && visible(where) ? { id: "data", ownerId: "exec", companyId: "company", folderId: "folder", leadId: "lead", company, payload } : null);
  stub(prisma.company, "update", async ({ data }: { data: Record<string, unknown> }) => {
    companyWrites++;
    assert.equal(data.normalizedName, "sheet:exec:updated clinic");
    assert.equal("latitude" in data, false, "Existing GPS coordinates remain intact");
    return { ...company, ...data };
  });
  const calls: Record<string, unknown>[] = [];
  stub(prisma.activity, "create", async ({ data }: { data: Record<string, unknown> }) => {
    calls.push(data); return { id: `call-${calls.length}`, ...data };
  });
  stub(prisma.dataRecord, "update", async ({ data }: { data: { payload: Record<string, unknown> } }) => {
    assert.deepEqual(Object.keys(data), ["payload"], "Owner, folder and linked Lead remain unchanged");
    payload = JSON.parse(JSON.stringify(data.payload));
    return { id: "data", payload };
  });
  stub(prisma.dataRecord, "deleteMany", async ({ where }: { where: Where }) => {
    if (removed || !visible(where)) return { count: 0 };
    removed = true; return { count: 1 };
  });
  for (const model of [prisma.company, prisma.contact, prisma.lead]) stub(model, "deleteMany", async () => { throw new Error("Deleting a Data row must preserve related CRM records"); });
  async function call(handler: typeof PATCH | typeof DELETE, method: string, body: unknown) {
    const token = await signSessionToken({ sub: actor.id, role: actor.role, name: "Test", email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/data/data" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => signedIn && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => handler(new Request("http://localhost/api/data/data", { method, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "data" }) })));
  }
  for (const viewer of [users[2], users[3]]) {
    actor = viewer;
    assert.equal((await call(PATCH, "PATCH", input)).status, 404);
    assert.equal((await call(PATCH, "PATCH", { status: "HOT" })).status, 404);
    assert.equal((await call(PATCH, "PATCH", { remark: "Peer edit" })).status, 404);
    assert.equal((await call(PATCH, "PATCH", { action: "LOG_CALL", phone: "9876543210" })).status, 404);
    assert.equal((await call(DELETE, "DELETE", { confirm: true })).status, 404);
  }
  assert.equal(companyWrites, 0);
  assert.equal(calls.length, 0);
  actor = users[0];
  const beforeCall = { ...payload };
  const startedAt = Date.now();
  assert.equal((await call(PATCH, "PATCH", { action: "LOG_CALL", phone: "9876543210" })).status, 200);
  const lastCall = payload.lastCall as { occurredAt: string; staffId: string; phone: string };
  assert.equal(lastCall.staffId, "exec");
  assert.equal(lastCall.phone, "919876543210");
  assert(Date.parse(lastCall.occurredAt) >= startedAt);
  assert.equal(calls[0].type, "CALL");
  assert.equal(calls[0].companyId, "company");
  assert.deepEqual({ ...payload }, { ...beforeCall, lastCall }, "Call logging preserves profile, status and remark");
  assert.equal((await call(PATCH, "PATCH", { action: "LOG_CALL", phone: "9123456789" })).status, 400);
  assert.equal(calls.length, 1, "Unsaved numbers cannot generate call activities");
  assert.equal((await call(PATCH, "PATCH", { action: "LOG_CALL", phone: "0422 4355666" })).status, 200, "Saved additional numbers can be called");
  for (const viewer of [users[0], users[1]]) {
    actor = viewer;
    const originalPayload = { ...payload };
    const previousCompanyWrites: number = companyWrites;
    for (const status of ["HOT", "WARM", "COLD", null, "HOT"]) {
      assert.equal((await call(PATCH, "PATCH", { status })).status, 200);
      assert.deepEqual(payload, { ...originalPayload, status }, "Status updates preserve all other record metadata");
    }
    for (const remark of ["Called: asked to send proposal", "WhatsApp: reply received", ""]) {
      const before = { ...payload };
      assert.equal((await call(PATCH, "PATCH", { remark })).status, 200);
      assert.deepEqual(payload, { ...before, remark }, "Remark updates preserve status, profile and import metadata");
    }
    assert.equal((await call(PATCH, "PATCH", { remark: "x".repeat(4001) })).status, 400);
    assert.equal(companyWrites, previousCompanyWrites, "Status and remark changes do not edit the company");
    assert.equal((await call(PATCH, "PATCH", { status: "INVALID" })).status, 400);
    assert.equal((await call(PATCH, "PATCH", input)).status, 200, "Owners and reporting superiors can edit");
    assert.equal(payload.status, "HOT", "Editing profile details preserves the selected status");
    assert.equal(payload.importFileName, "directory.xlsx");
    assert.deepEqual(payload.importedAddress, { address: "Old address" });
    assert(savedSalesProfile(payload), "Edited records can still be promoted to Leads");
    assert.equal(payload.contact, null);
    assert.equal(payload.primaryContactIndex, undefined, "Removing all contacts clears the previous primary index");
  }
  assert.equal((await call(DELETE, "DELETE", { confirm: false })).status, 400);
  assert.equal((await call(DELETE, "DELETE", { confirm: true })).status, 200);
  assert.equal((await call(DELETE, "DELETE", { confirm: true })).status, 404);
  actor = { ...users[0], role: "DELIVERY_STAFF" };
  assert.equal((await call(PATCH, "PATCH", input)).status, 403);
  assert.equal((await call(PATCH, "PATCH", { status: "HOT" })).status, 403);
  assert.equal((await call(DELETE, "DELETE", { confirm: true })).status, 403);
  assert.equal((await call(PATCH, "PATCH", { remark: "Blocked" })).status, 403);
  assert.equal((await call(PATCH, "PATCH", { action: "LOG_CALL", phone: "9876543210" })).status, 403);
  signedIn = false;
  assert.equal((await call(PATCH, "PATCH", { action: "LOG_CALL", phone: "9876543210" })).status, 401);
  assert.equal((await call(PATCH, "PATCH", { remark: "Blocked" })).status, 401);
  assert.equal((await call(PATCH, "PATCH", input)).status, 401);
  assert.equal((await call(PATCH, "PATCH", { status: "HOT" })).status, 401);
  assert.equal((await call(DELETE, "DELETE", { confirm: true })).status, 401);
});
