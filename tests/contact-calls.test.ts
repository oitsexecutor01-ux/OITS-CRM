import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { callSheetUpdates } from "../src/lib/contact-call-data";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { POST, PATCH, PUT } from "../src/app/api/contacts/[id]/call/route";
import { syncContactCall } from "../src/lib/contact-call-sheets";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const call = { id: "call", occurredAt: new Date("2026-12-03T06:00:00Z"), outcome: "CONNECTED", summary: "Asked for quote", staff: { name: "Executive" } };

test("sheet call update resolves sorted rows and writes boolean/date and only tracking cells", () => {
  const values = [["Record ID", "Name", "Called", "Formula"], ["B", "School B", "", "=1+1"], ["A", "School A"]];
  const result = callSheetUpdates(values, "A", 42, call);
  assert.equal(result.columnCount, 8);
  const updates = result.requests.map(r => r.updateCells);
  const data = updates.filter(r => r.start.rowIndex === 2);
  assert.equal(data.length, 5);
  assert.equal(data[0].start.columnIndex, 2);
  assert.deepEqual(data[0].rows[0].values[0].userEnteredValue, { boolValue: true });
  assert.deepEqual(data[1].rows[0].values[0].userEnteredValue, { numberValue: call.occurredAt.getTime() / 86400000 + 25569 + 5.5 / 24 });
  assert(!updates.some(r => r.start.columnIndex === 3));
  assert.throws(() => callSheetUpdates(values, "missing", 42, call), /no longer exists/);
  assert.throws(() => callSheetUpdates([...values, ["A", "Duplicate"]], "A", 42, call), /duplicate Record ID/);
  assert.throws(() => callSheetUpdates([["Record ID", ...Array.from({ length: 99 }, (_, i) => `Col ${i}`)], ["A"]], "A", 42, call), /100-column/);
});

test("call attempt, results and retries preserve ownership and do not duplicate calls", async t => {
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
  stub(prisma.googleSheetCrmLink, "findMany", async () => []);
  stub(prisma.activity, "create", async ({ data }: { data: object }) => { created++; activity = { ...data, id: "call", occurredAt: call.occurredAt }; return activity; });
  stub(prisma.activity, "findFirst", async ({ where }: { where: { id?: string; staffId?: string } }) => (!where.id || where.id === activity?.id) && (!where.staffId || where.staffId === activity?.staffId) ? activity : null);
  stub(prisma.activity, "update", async ({ data }: { data: object }) => { updated++; activity = { ...activity, ...data }; return activity; });
  const token = await signSessionToken({ ...actor, sub: actor.id, role: "SALES_STAFF" });
  const request = async (method: "POST" | "PATCH" | "PUT", body?: object) => workAsyncStorage.run({ route: "/api/contacts/[id]/call" }, () =>
    workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () =>
      ({ POST, PATCH, PUT })[method](new Request("http://localhost/api/contacts/contact/call", { method, ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ id: "contact" }) })));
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
  const retry = await request("PUT");
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).sheet.status, "NOT_LINKED");
  assert.equal(created, 1);
  assert.equal(updated, 3);
});

test("sheet writer uses stable tab ID and returns actionable Editor permission failures", async t => {
  const stub = (target: object, key: string, value: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, value);
    t.after(() => { Reflect.set(target, key, original); });
  };
  const originalEmail = process.env.GOOGLE_SHEETS_CLIENT_EMAIL;
  const originalKey = process.env.GOOGLE_SHEETS_PRIVATE_KEY;
  process.env.GOOGLE_SHEETS_CLIENT_EMAIL = "test@example.invalid";
  process.env.GOOGLE_SHEETS_PRIVATE_KEY = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  t.after(() => {
    if (originalEmail === undefined) delete process.env.GOOGLE_SHEETS_CLIENT_EMAIL; else process.env.GOOGLE_SHEETS_CLIENT_EMAIL = originalEmail;
    if (originalKey === undefined) delete process.env.GOOGLE_SHEETS_PRIVATE_KEY; else process.env.GOOGLE_SHEETS_PRIVATE_KEY = originalKey;
  });
  const connection = { enabled: true, spreadsheetId: "spreadsheet", lockUntil: null as Date | null };
  const link = { contactId: "contact", recordId: "A", category: { sheetId: 42, connection }, sourceRemoved: false };
  const tx = {
    $queryRaw: async () => [], googleSheetCrmLink: { findUnique: async () => link },
    activity: { findFirst: async () => call },
  };
  stub(prisma.googleSheetCrmLink, "findMany", async () => [{ id: "link", category: { connectionId: "connection" } }]);
  stub(prisma, "$transaction", async (cb: (db: typeof tx) => Promise<unknown>) => cb(tx));
  let deny = true;
  let writes = 0;
  stub(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "test-token" });
    if (url.includes(":batchUpdate")) {
      writes++;
      const body = JSON.parse(String(init!.body));
      assert(body.requests.every((r: { updateCells: { start: { sheetId: number } } }) => r.updateCells.start.sheetId === 42));
      return Response.json({}, { status: deny ? 403 : 200 });
    }
    if (url.includes("/values/")) { assert(url.includes("Renamed")); return Response.json({ values: [["Record ID", "Name"], ["B", "Other"], ["A", "School"]] }); }
    return Response.json({ sheets: [{ properties: { sheetId: 42, title: "Renamed tab", gridProperties: { columnCount: 26 } } }] });
  });
  assert.match((await syncContactCall("contact")).message, /Editor/);
  deny = false;
  assert.equal((await syncContactCall("contact")).status, "SYNCED");
  connection.lockUntil = new Date(Date.now() + 60000);
  assert.match((await syncContactCall("contact")).message, /running/);
  connection.lockUntil = null;
  link.sourceRemoved = true;
  assert.match((await syncContactCall("contact")).message, /removed/);
  assert.equal(writes, 2);
  stub(prisma.googleSheetCrmLink, "findMany", async () => { throw new Error("Sheet database temporarily unavailable"); });
  assert.equal((await syncContactCall("contact")).status, "FAILED");
});
