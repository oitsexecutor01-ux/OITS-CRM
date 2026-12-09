import { APPOINTMENT_TYPES, appointmentTypeLabel } from "../src/lib/appointment-types";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, mock, test } from "node:test";
import { Prisma } from "@prisma/client";
import { parseIstDateTime, toIstDateTimeInput } from "../src/lib/timezone";
import { appointmentPatchSchema, appointmentSchema, importCommitSchema, normalizePhone, quotationSchema } from "../src/lib/validators";
import { ApiError, handleApiError } from "../src/lib/api-helpers";
import { validateCompanyLinks } from "../src/lib/record-links";
import { createRecordReference } from "../src/lib/record-reference";
import { verifyHmacSha256 } from "../src/lib/integrations";
import { prisma, systemPrisma } from "../src/lib/prisma";
import { POST as aiCallback } from "../src/app/api/webhooks/ai-calling/route";
import { POST as oculixCallback } from "../src/app/api/webhooks/oculix/route";
import { processDueReminders } from "../src/lib/reminder-worker";

const restoreMethods: Array<() => void> = [];
function stub<T extends (...args: never[]) => unknown>(target: object, key: string, implementation: T) {
  const original = Reflect.get(target, key);
  const fn = mock.fn(implementation);
  Reflect.set(target, key, fn);
  restoreMethods.push(() => { Reflect.set(target, key, original); });
  return fn;
}
afterEach(() => {
  for (const restore of restoreMethods.splice(0).reverse()) restore();
  mock.restoreAll();
});

for (const [input, expected] of [
  ["2026-11-30T16:30", "2026-11-30T11:00:00.000Z"],
  ["2026-11-30T16:30:45", "2026-11-30T11:00:45.000Z"],
  ["2026-11-30T16:30:45.123", "2026-11-30T11:00:45.123Z"],
  ["2026-11-30T16:30:00Z", "2026-11-30T16:30:00.000Z"],
  ["2026-11-30T16:30:00-04:00", "2026-11-30T20:30:00.000Z"],
]) {
  test(`IST date parsing: ${input}`, () => assert.equal(parseIstDateTime(input).toISOString(), expected));
}

test("IST datetime input round trip crosses UTC day boundary", () => {
  const input = "2026-12-01T00:15";
  assert.equal(toIstDateTimeInput(parseIstDateTime(input)), input);
});

test("invalid dates are rejected before database writes", () => {
  assert(Number.isNaN(parseIstDateTime("invalid").getTime()));
  assert(Number.isNaN(parseIstDateTime("2026-02-31T12:00").getTime()));
  assert(Number.isNaN(parseIstDateTime("2026-11-30T24:00").getTime()));
  assert.equal(quotationSchema.safeParse({ companyId: "c1", enquiryId: "e1", amount: 100, sentDate: "bad" }).success, false);
  assert.equal(appointmentSchema.safeParse({ companyId: "c1", title: "Meeting", type: "MEETING", startsAt: "bad", endsAt: "bad" }).success, false);
});

test("import review accepts an invalid row so it can be individually rejected", () => {
  const result = importCommitSchema.parse({ fileName: "sample.csv", rows: [
    { rowNumber: 1, companyName: "", action: "REJECT" },
    { rowNumber: 2, companyName: "Valid Company", matchedCompanyId: "company-id", matchedContactId: "contact-id", action: "UPDATE" },
  ] });
  assert.equal(result.rows.length, 2);
});

test("phone matching retains country codes and supports local Indian numbers", () => {
  assert.equal(normalizePhone("98765 43210"), normalizePhone("+91 98765 43210"));
  assert.notEqual(normalizePhone("+44 7911 123456"), normalizePhone("+91 7911 123456"));
  assert.equal(normalizePhone("0044 7911 123456"), "447911123456");
});

test("webhook signatures reject missing secrets and tampered bodies", () => {
  const secret = "test-only-webhook-secret";
  const body = '{"id":"1"}';
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  assert.equal(verifyHmacSha256(body, null, undefined), false);
  assert.equal(verifyHmacSha256(body, signature, secret), true);
  assert.equal(verifyHmacSha256(body + " ", signature, secret), false);
  assert.equal(verifyHmacSha256(body, "bad", secret), false);
});

test("unconfigured public webhooks cannot write CRM data", async () => {
  const aiSecret = process.env.AI_CALLING_WEBHOOK_SECRET;
  const oculixSecret = process.env.OCULIX_WEBHOOK_SECRET;
  delete process.env.AI_CALLING_WEBHOOK_SECRET;
  delete process.env.OCULIX_WEBHOOK_SECRET;
  try {
    assert.equal((await aiCallback(new Request("http://localhost/api/webhooks/ai-calling", { method: "POST", body: "{}" }))).status, 503);
    assert.equal((await oculixCallback(new Request("http://localhost/api/webhooks/oculix", { method: "POST", body: "{}" }))).status, 503);
  } finally {
    if (aiSecret === undefined) delete process.env.AI_CALLING_WEBHOOK_SECRET;
    else process.env.AI_CALLING_WEBHOOK_SECRET = aiSecret;
    if (oculixSecret === undefined) delete process.env.OCULIX_WEBHOOK_SECRET;
    else process.env.OCULIX_WEBHOOK_SECRET = oculixSecret;
  }
});

test("outbound AI callback updates initiated call and preserves its CRM links", async () => {
  const saved = process.env.AI_CALLING_WEBHOOK_SECRET;
  process.env.AI_CALLING_WEBHOOK_SECRET = "test-secret";
  stub(prisma.aiCallRecord, "findUnique", async () => ({ id: "call-row", companyId: "company-1", contactId: "contact-1", rawPayload: null }));
  stub(prisma.contact, "findMany", async () => []);
  stub(prisma.user, "findFirst", async () => null);
  stub(prisma, "$transaction", async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
  const update = stub(prisma.aiCallRecord, "update", async () => ({}));
  const create = stub(prisma.aiCallRecord, "create", async () => ({}));
  stub(prisma.pendingAiRecord, "findUnique", async () => null);
  stub(prisma.pendingAiRecord, "create", async () => ({}));
  stub(prisma.integrationLog, "create", async () => ({}));
  try {
    const response = await aiCallback(new Request("http://localhost/api/webhooks/ai-calling", {
      method: "POST", headers: { "x-webhook-secret": "test-secret" },
      body: JSON.stringify({ callId: "provider-call", phone: "+919876543210", summary: "Customer interested", status: "COMPLETED" }),
    }));
    assert.equal(response.status, 201);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(update.mock.callCount(), 1);
    const args = (update.mock.calls[0].arguments as unknown as [{ data: { companyId: string; status: string } }])[0] as { data: { companyId: string; status: string } };
    assert.equal(args.data.companyId, "company-1");
    assert.equal(args.data.status, "COMPLETED");
  } finally {
    if (saved === undefined) delete process.env.AI_CALLING_WEBHOOK_SECRET;
    else process.env.AI_CALLING_WEBHOOK_SECRET = saved;
  }
});

test("company links reject contacts, enquiries and quotations from another company", async () => {
  const tx = {
    contact: { findUnique: async () => ({ companyId: "other" }) },
    enquiry: { findUnique: async () => ({ companyId: "other" }) },
    quotation: { findUnique: async () => ({ companyId: "company", enquiryId: "other" }) },
  } as unknown as Prisma.TransactionClient;
  await assert.rejects(validateCompanyLinks(tx, { companyId: "company", contactId: "contact" }), ApiError);
  await assert.rejects(validateCompanyLinks(tx, { companyId: "company", enquiryId: "enquiry" }), ApiError);
  await assert.rejects(validateCompanyLinks(tx, { companyId: "company", quotationId: "quote", enquiryId: "enquiry" }), ApiError);
});

test("record references are independent of row counts and deletions", () => {
  const refs = new Set(Array.from({ length: 1000 }, () => createRecordReference("QT-2026")));
  assert.equal(refs.size, 1000);
  for (const ref of refs) assert(ref.startsWith("QT-2026-"));
});

test("API errors return actionable client statuses", () => {
  assert.equal(handleApiError(new SyntaxError("invalid JSON")).status, 400);
  assert.equal(handleApiError(new ApiError("Already converted", 409)).status, 409);
  for (const [code, status] of [["P2003", 400], ["P2034", 409], ["P2025", 404], ["P2002", 409]] as const) {
    assert.equal(handleApiError(new Prisma.PrismaClientKnownRequestError("test", { code, clientVersion: "6" })).status, status);
  }
});

test("a reminder claimed by another worker does not send again", async () => {
  stub(prisma.reminder, "findMany", async () => [{ id: "reminder", remindAt: new Date(), user: { email: "test@example.invalid", pushSubscriptions: [] } }]);
  stub(prisma.reminder, "updateMany", async () => ({ count: 0 }));
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response());
  stub(systemPrisma.organization, "findMany", async () => [{ id: "legacy-sivan-films" }]);
  await processDueReminders();
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("closed database transactions return a retryable error instead of generic 500", async (t) => {
  t.mock.method(console, "error", () => {});
  const response = handleApiError(new Prisma.PrismaClientKnownRequestError(
    "Transaction API error: Transaction not found", { code: "P2028", clientVersion: "6" }
  ));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, "TRANSACTION_UNAVAILABLE");
  assert.match(body.error, /try again/i);
});


test("reminders read before reassignment cannot be claimed for the previous member", async () => {
  const due = new Date();
  const version = new Date(+due - 1000);
  stub(prisma.reminder, "findMany", async () => [{ id: "reassigned", userId: "previous", updatedAt: version, remindAt: due, user: { email: "old@example.invalid", pushSubscriptions: [] } }]);
  const claim = mock.fn(async (args: { where: { userId?: string; updatedAt?: Date } }) => {
    assert.equal(args.where.userId, "previous");
    assert.equal(args.where.updatedAt, version);
    // The live row now belongs to the new member and has a different version.
    return { count: 0 };
  });
  stub(prisma.reminder, "updateMany", claim);
  const outgoing = mock.method(globalThis, "fetch", async () => new Response());
  stub(systemPrisma.organization, "findMany", async () => [{ id: "legacy-sivan-films" }]);
  assert.equal(await processDueReminders(), 0);
  assert.equal(claim.mock.callCount(), 1);
  assert.equal(outgoing.mock.callCount(), 0);
});

test("stale Prisma workflow clients return a specific restart instruction", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const message of ["Unknown argument `workflowStep`. Available options are marked with ?.", "Unknown field `workflowRecordId` for select statement on model FollowUp."]) {
    const response = handleApiError(new Prisma.PrismaClientValidationError(message, { clientVersion: "6" }));
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.code, "CLIENT_RESTART_REQUIRED");
    assert.match(data.error, /npm run dev/);
  }
  // A programming error unrelated to the generated workflow fields must not
  // be mislabeled as a client setup problem.
  assert.equal(handleApiError(new Prisma.PrismaClientValidationError("Unknown argument `unrelatedField`.", { clientVersion: "6" })).status, 500);
});

test("appointment types accept Call, In person, Zoom and VR for creation and edits", () => {
  for (const option of APPOINTMENT_TYPES) {
    const input = { title: "Client appointment", companyId: "company", startsAt: "2026-12-10T10:00", endsAt: "2026-12-10T11:00", type: option.value };
    assert(appointmentSchema.safeParse(input).success);
    assert(appointmentPatchSchema.safeParse({ type: option.value }).success);
    assert.equal(appointmentTypeLabel(option.value), option.label);
  }
  assert.equal(appointmentSchema.shape.type.parse(undefined), "MEETING", "Legacy in-person appointments keep their stored value");
  assert.equal(appointmentPatchSchema.safeParse({ type: "INVALID" }).success, false);
});
