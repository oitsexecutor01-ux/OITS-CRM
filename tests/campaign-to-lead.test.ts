import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { POST as promote } from "../src/app/api/data/[id]/to-lead/route";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { retryTransactionConflict } from "../src/lib/retry-transaction-conflict";
import { ApiError } from "../src/lib/api-helpers";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
function stub(t: TestContext, target: object, key: string, value: unknown) {
  const old = Reflect.get(target, key); Reflect.set(target, key, value);
  t.after(() => { Reflect.set(target, key, old); });
}
const conflict = () => new Prisma.PrismaClientKnownRequestError("Serialization conflict", { code: "P2034", clientVersion: "6.19.3" });

test("campaign Data promotes after a rolled-back write conflict without duplicate leads or lost membership/work", async t => {
  const user = { id: "exec", name: "Executive", email: "exec@example.com", role: "SALES_STAFF" as const, isActive: true };
  const contact = { name: "Gold Contact", phone: "919876543210", email: "gold@example.com" };
  const company = { id: "company", name: "Gold Company", city: "Salem", industry: "Jewellery", contacts: [contact] };
  let record = { id: "data", ownerId: "exec", companyId: "company", leadId: null as string | null, company, payload: { service: "General enquiry", remark: "Called customer" }, campaigns: [{ campaignId: "gold-campaign" }] };
  type SavedLead = { id: string; assignedStaffId: string; profile: unknown; companyName: string; contactName: string; phone: string; status: string };
  let leads: SavedLead[] = [];
  let work = { workflowStep: "DATA", workflowRecordId: "data", status: "PENDING", campaignId: "gold-campaign", companyId: "company" };
  let activities: object[] = [];
  let attempts = 0;
  stub(t, prisma.user, "findUnique", async () => user);
  stub(t, prisma.dataRecord, "findFirst", async () => record);
  stub(t, prisma.lead, "findFirst", async () => leads.find(lead => lead.id === record.leadId));
  stub(t, prisma.lead, "create", async ({ data }: { data: Omit<SavedLead, "id"> }) => { const lead = { id: `lead-${leads.length + 1}`, ...data }; leads.push(lead); return lead; });
  stub(t, prisma.dataRecord, "update", async ({ data }: { data: { leadId: string } }) => { Object.assign(record, data); return record; });
  stub(t, prisma.followUp, "updateMany", async ({ data }: { data: object }) => { Object.assign(work, data); return { count: 1 }; });
  stub(t, prisma.activity, "create", async ({ data }: { data: object }) => { activities.push(data); return data; });
  stub(t, prisma, "$transaction", async (run: (tx: typeof prisma) => Promise<unknown>) => {
    const previous = structuredClone({ record, leads, work, activities });
    const result = await run(prisma);
    if (++attempts === 1) {
      ({ record, leads, work, activities } = previous);
      throw conflict();
    }
    return result;
  });
  const token = await signSessionToken({ ...user, sub: user.id });
  const call = () => workAsyncStorage.run({ route: "/api/data/data/to-lead" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (key: string) => key === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => promote(new Request("http://localhost/api/data/data/to-lead", { method: "POST" }), { params: Promise.resolve({ id: "data" }) })));
  assert.equal((await call()).status, 200);
  assert.equal(attempts, 2); assert.equal(leads.length, 1); assert.equal(activities.length, 1);
  assert.equal(record.leadId, leads[0].id); assert.equal(leads[0].assignedStaffId, "exec");
  assert.equal(leads[0].companyName, company.name); assert.equal(leads[0].contactName, contact.name);
  assert.equal(leads[0].phone, contact.phone); assert.equal(leads[0].status, "NEW");
  assert.deepEqual(leads[0].profile, record.payload);
  assert.deepEqual(record.campaigns, [{ campaignId: "gold-campaign" }]);
  assert.equal(work.workflowStep, "LEADS"); assert.equal(work.workflowRecordId, leads[0].id);
  assert.equal(work.campaignId, "gold-campaign");
  assert.equal((await call()).status, 200);
  assert.equal(leads.length, 1); assert.equal(activities.length, 1);
});
test("transaction retries are bounded and do not retry permissions, duplicates or uncertain commit errors", async () => {
  let count = 0;
  await assert.rejects(() => retryTransactionConflict(async () => { count++; throw conflict(); }), { code: "P2034" });
  assert.equal(count, 3);
  for (const error of [new ApiError("Forbidden", 403), new ApiError("Data not found", 404), ...["P2002", "P2028", "P1001"].map(code => new Prisma.PrismaClientKnownRequestError(code, { code, clientVersion: "6.19.3" }))]) {
    let calls = 0;
    await assert.rejects(() => retryTransactionConflict(async () => { calls++; throw error; }));
    assert.equal(calls, 1);
  }
});
