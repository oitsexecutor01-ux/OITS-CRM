import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { assertLinkedWork } from "../src/lib/work-access";
import { activitySchema, appointmentSchema, createClientSchema, normalizeCompanyName, quotationSchema, receiptSchema } from "../src/lib/validators";
import { GET as reminderIcs } from "../src/app/api/reminders/[id]/ics/route";
import { POST as recordReceipt } from "../src/app/api/receipts/route";
import { POST as recordActivity } from "../src/app/api/activities/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const actor = { id: "founder", role: "FOUNDER_ADMIN" as const, name: "Founder", email: "founder@example.invalid", isActive: true };

async function authenticated<T>(fn: () => Promise<T>) {
  const token = await signSessionToken({ ...actor, sub: actor.id });
  return workAsyncStorage.run({ route: "/api/audit" }, () => workUnitAsyncStorage.run({
    type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
  }, fn));
}

test("business datetime schemas normalize IST while preserving date-only values and explicit offsets", () => {
  const local = "2026-12-05T00:15";
  const expected = "2026-12-04T18:45:00.000Z";
  assert.equal(activitySchema.parse({ type: "NOTE", summary: "Test note", occurredAt: local }).occurredAt, expected);
  assert.equal(receiptSchema.parse({ companyId: "c1", amount: 100, paymentMode: "Cash", receivedAt: local }).receivedAt, expected);
  assert.equal(quotationSchema.parse({ companyId: "c1", enquiryId: "e1", amount: 100, sentDate: local }).sentDate, expected);
  const profile = { service: "Films", kickoffDate: local, targetDeliveryDate: "2026-12-10" };
  assert.equal(createClientSchema.parse(profile).kickoffDate, expected);
  assert.equal(createClientSchema.parse(profile).targetDeliveryDate, "2026-12-10");
  assert.equal(createClientSchema.parse({ ...profile, kickoffDate: "2026-12-05T00:15-04:00" }).kickoffDate, "2026-12-05T04:15:00.000Z");
  assert.equal(createClientSchema.safeParse({ ...profile, kickoffDate: "2026-02-31" }).success, false);
  assert.equal(appointmentSchema.safeParse({ companyId: "c1", title: "Meeting", startsAt: "2026-12-05", endsAt: "2026-12-06" }).success, false);
});

test("company keys preserve Tamil vowel marks and canonical Unicode names", () => {
  assert.notEqual(normalizeCompanyName("சிவன்"), normalizeCompanyName("தமிழ்"));
  assert.notEqual(normalizeCompanyName("கிரி Films"), normalizeCompanyName("கீரி Films"));
  assert.notEqual(normalizeCompanyName("சிவன் Films"), normalizeCompanyName("தமிழ் Films"));
  assert.equal(normalizeCompanyName("Café"), normalizeCompanyName("Cafe\u0301"));
  assert.equal(normalizeCompanyName("  SIVAN   FILMS "), "sivan films");
});

test("even administrators cannot link work from different companies or quotations from different enquiries", async () => {
  const db = {
    company: { findUnique: async () => ({ id: "c1" }) },
    contact: { findUnique: async () => ({ companyId: "c2" }) },
    lead: { findUnique: async () => ({ companyId: "c2" }) },
    client: { findUnique: async () => ({ companyId: "c2" }) },
    enquiry: { findUnique: async () => ({ companyId: "c1" }) },
    quotation: { findUnique: async () => ({ companyId: "c1", enquiryId: "e2" }) },
  } as unknown as Prisma.TransactionClient;
  for (const links of [{ contactId: "contact" }, { leadId: "lead" }, { clientId: "client" }]) {
    await assert.rejects(assertLinkedWork(db, actor, { companyId: "c1", ...links }), { status: 400 });
  }
  await assert.rejects(assertLinkedWork(db, actor, { enquiryId: "e1", quotationId: "q1" }), { status: 400 });
  await assertLinkedWork(db, actor, { companyId: "c1", enquiryId: "e1" });
});

test("receipt writes store local datetime as IST and activities reject mismatched links before writing", async t => {
  const stub = (target: object, key: string, value: unknown) => {
    const saved = Reflect.get(target, key); Reflect.set(target, key, value);
    t.after(() => { Reflect.set(target, key, saved); });
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.company, "findUnique", async () => ({ id: "c1" }));
  stub(prisma.contact, "findUnique", async () => ({ companyId: "c2" }));
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => unknown) => fn(prisma));
  let activityWrites = 0;
  stub(prisma.activity, "create", async () => { activityWrites++; return {}; });
  stub(prisma.receipt, "create", async ({ data }: { data: { receivedAt: Date } }) => {
    assert.equal(data.receivedAt.toISOString(), "2026-12-04T18:45:00.000Z");
    return data;
  });
  const request = (body: unknown) => new Request("http://localhost/api/audit", { method: "POST", body: JSON.stringify(body) });
  const receipt = await authenticated(() => recordReceipt(request({ companyId: "c1", amount: 100, paymentMode: "Cash", receivedAt: "2026-12-05T00:15" })));
  assert.equal(receipt.status, 201);
  assert.equal(activityWrites, 1);
  const activity = await authenticated(() => recordActivity(request({ type: "NOTE", summary: "Wrong company", companyId: "c1", contactId: "contact" })));
  assert.equal(activity.status, 400);
  assert.equal(activityWrites, 1, "Invalid links must not create an activity");
});

test("reminder calendar exports return safe JSON errors when their database queries fail", async t => {
  const savedUser = prisma.user.findUnique;
  const savedAppointment = prisma.appointment.findUnique;
  const savedReminder = prisma.reminder.findUnique;
  t.after(() => {
    prisma.user.findUnique = savedUser;
    prisma.appointment.findUnique = savedAppointment;
    prisma.reminder.findUnique = savedReminder;
  });
  t.mock.method(console, "error", () => {});
  Reflect.set(prisma.user, "findUnique", async () => actor);
  const fail = async () => { throw new Prisma.PrismaClientKnownRequestError("Private database details", { code: "P1001", clientVersion: "6" }); };
  Reflect.set(prisma.appointment, "findUnique", fail);
  Reflect.set(prisma.reminder, "findUnique", fail);
  for (const handler of [reminderIcs]) {
    const response = await authenticated(() => handler(new Request("http://localhost/api/calendar"), { params: Promise.resolve({ id: "item" }) }));
    assert.equal(response.status, 503);
    assert.doesNotMatch(JSON.stringify(await response.json()), /Private database/);
  }
});

test("calendar exports escape CRLF and lone CR in titles and descriptions", async t => {
  const savedUser = prisma.user.findUnique;
  const savedAppointment = prisma.appointment.findUnique;
  const savedReminder = prisma.reminder.findUnique;
  t.after(() => {
    prisma.user.findUnique = savedUser;
    prisma.appointment.findUnique = savedAppointment;
    prisma.reminder.findUnique = savedReminder;
  });
  Reflect.set(prisma.user, "findUnique", async () => actor);
  const startsAt = new Date("2026-12-05T09:00:00Z");
  const title = "Meeting\r\nATTENDEE:unexpected\rLOCATION:injected";
  Reflect.set(prisma.appointment, "findUnique", async () => ({
    id: "item", title, company: { name: "Test" }, assignedStaff: actor,
    startsAt, endsAt: new Date(+startsAt + 3600000), type: "MEETING", reminderMinutesBefore: 5, timezone: "Asia/Kolkata",
  }));
  Reflect.set(prisma.reminder, "findUnique", async () => ({ id: "item", title, message: title, remindAt: startsAt, minutesBefore: 5 }));
  for (const handler of [reminderIcs]) {
    const response = await authenticated(() => handler(new Request("http://localhost/api/calendar"), { params: Promise.resolve({ id: "item" }) }));
    assert.equal(response.status, 200);
    const ics = await response.text();
    assert(!ics.includes("\r\nATTENDEE:"));
    assert(!ics.includes("\rLOCATION:injected"));
    assert(ics.includes("\\nATTENDEE:unexpected\\nLOCATION:injected"));
  }
});
