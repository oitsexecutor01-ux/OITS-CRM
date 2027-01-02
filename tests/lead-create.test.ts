import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { savedProfileLocation } from "../src/lib/sales-flow-client";
import { GET, POST } from "../src/app/api/leads/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("Add Lead on the Leads page saves a lead that the Leads list returns", async (t) => {
  const viewer = { id: "sales", name: "Sales", email: "sales@example.invalid", role: "SALES_STAFF" as const, orgRole: null, reportsToId: null, isActive: true, organizationId: "legacy-sivan-films" };
  const saved: Record<string, unknown>[] = [];
  function stub(target: object, property: string, value: unknown) {
    const original = Reflect.get(target, property);
    Reflect.set(target, property, value);
    t.after(() => { Reflect.set(target, property, original); });
  }
  stub(process.env, "REALTIME_PUBLISH_URL", "");
  stub(prisma.user, "findUnique", async () => viewer);
  stub(prisma.user, "findMany", async () => [viewer]);
  stub(prisma.lead, "create", async ({ data }: { data: Record<string, unknown> }) => { const lead = { id: `lead-${saved.length + 1}`, ...data }; saved.push(lead); return lead; });
  stub(prisma.lead, "findMany", async () => saved);
  stub(prisma.dataRecord, "create", async () => assert.fail("Add Lead must not save to Data"));

  const token = await signSessionToken({ ...viewer, sub: viewer.id });
  const call = (handler: (request: Request) => Promise<Response>, init?: RequestInit): Promise<Response> =>
    workAsyncStorage.run({ route: "leads", afterContext: { after: () => {} } }, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
        get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      } }, () => handler(new Request("http://localhost/api/leads", init))));

  const location = { address: "12 Anna Salai", city: "Chennai", state: "Tamil Nadu", postalCode: "600002", country: "India", latitude: 13.06, longitude: 80.26 };
  // The same fields the Leads page form sends.
  const form = { companyName: "Test Traders", contactName: "Kumar", service: "", jobTitle: null, phone: "9000000000", whatsappNumber: null, email: null, city: null, location, industry: null, source: "Website", status: "NEW", assignedStaffId: viewer.id, notes: null };
  const created = await call(POST, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
  assert.equal(created.status, 201);

  const { leads } = await (await call(GET)).json();
  assert.equal(leads.length, 1);
  assert.equal(leads[0].companyName, "Test Traders");
  assert.equal(leads[0].status, "NEW");
  assert.equal(leads[0].assignedStaffId, viewer.id);

  assert.equal(leads[0].city, "Chennai");
  // No service was chosen; the address must still be readable.
  assert.deepEqual(savedProfileLocation(leads[0].profile), location);

  const badAddress = await call(POST, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, location: { ...location, address: "" } }) });
  assert.equal(badAddress.status, 400);

  const invalid = await call(POST, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, contactName: "" }) });
  assert.equal(invalid.status, 400);
  assert.equal(saved.length, 1);
});
