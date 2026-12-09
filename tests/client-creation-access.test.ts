import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole, UserRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { POST, GET } from "../src/app/api/clients/route";
import { GET as detail, PATCH } from "../src/app/api/clients/[id]/route";
import { hasPermission } from "../src/lib/rbac";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
type Row = Record<string, unknown>;
function matches(value: unknown, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter !== "object" || filter === null) return value === filter;
  const fields = filter as Row;
  if ("in" in fields) return (fields.in as unknown[]).includes(value);
  if (typeof value !== "object" || value === null) return false;
  const row = value as Row;
  return Object.entries(fields).every(([key, condition]) => {
    if (key === "AND") return (condition as Row[]).every(part => matches(row, part));
    if (key === "OR") return (condition as Row[]).some(part => matches(row, part));
    return matches(row[key], condition);
  });
}

test("all organization roles create clients with GPS; lists, nearby search and direct URLs share only upwards", async (t) => {
  const person = (id: string, orgRole: OrgRole, reportsToId: string | null, role: UserRole = "SALES_STAFF") =>
    ({ id, name: id, email: `${id}@example.invalid`, orgRole, reportsToId, role, isActive: true });
  const users = [
    person("founder", "FOUNDER", null, "FOUNDER_ADMIN"), person("ceo", "CEO", null), person("director", "DIRECTOR", null),
    person("gm", "GENERAL_MANAGER", "founder"), person("hr", "HR", "gm"), person("manager", "MANAGER", "hr"),
    person("executive", "EXECUTIVE", "manager"), person("ae", "ASSISTANT_EXECUTIVE", "executive"),
    person("peer", "EXECUTIVE", "manager"), person("other-manager", "MANAGER", "hr"),
    person("delivery-ae", "ASSISTANT_EXECUTIVE", "executive", "DELIVERY_STAFF"),
  ];
  let actor = users[0];
  const clients: Row[] = [];
  const companies: Row[] = [];
  const location = { address: "123 Test Road", city: "Salem", state: "Tamil Nadu", postalCode: "636001", country: "India", latitude: 11.67, longitude: 78.14 };
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key);
    Reflect.set(target, key, replacement);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  stub(prisma.company, "findUnique", async ({ where }: { where: Row }) => companies.find(row => matches(row, where)) ?? null);
  stub(prisma.company, "findFirst", prisma.company.findUnique);
  stub(prisma.company, "create", async ({ data }: { data: Row }) => {
    const company = { id: actor.id, sheetOwnerId: null, contacts: [], ...data };
    companies.push(company);
    return company;
  });
  stub(prisma.company, "update", async ({ where, data }: { where: Row; data: Row }) => {
    const company = companies.find(row => matches(row, where));
    assert(company);
    Object.assign(company, data);
    return company;
  });
  stub(prisma.client, "create", async ({ data }: { data: Row }) => {
    const client = { id: actor.id, sourceEnquiryId: null, sourceEnquiry: null, ...data, company: companies.find(row => row.id === data.companyId) };
    clients.push(client);
    return client;
  });
  stub(prisma.activity, "create", async () => ({}));
  stub(prisma.client, "findMany", async ({ where }: { where: Row }) => clients.filter(row => matches(row, where)));
  for (const method of ["findFirst", "findUnique"]) {
    stub(prisma.client, method, async ({ where }: { where: Row }) => clients.find(row => matches(row, where)) ?? null);
  }
  let writes = 0;
  stub(prisma.client, "update", async ({ where, data }: { where: Row; data: Row }) => {
    const client = clients.find(row => matches(row, where));
    assert(client);
    writes++;
    const companyUpdate = data.company as { update: Row } | undefined;
    if (companyUpdate) Object.assign(client.company as Row, companyUpdate.update);
    return client;
  });
  async function call(handler: (request: Request) => Promise<Response>, path: string, body?: Row) {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: path }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => handler(new Request(`http://localhost/api/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined))));
  }
  for (const user of users) {
    actor = user;
    assert(hasPermission(actor.role, "clients:write"));
    const response = await call(POST, "clients", { mode: "NEW_COMPANY", companyName: `Company ${actor.id}`, service: "Ad films", location });
    assert.equal(response.status, 201, actor.id);
    const client = clients.at(-1)!;
    assert.equal(client.convertedById, actor.id);
    assert.equal((client.company as Row).assignedStaffId, actor.id);
    assert.equal((client.company as Row).latitude, location.latitude);
    assert.equal((client.company as Row).locationUpdatedById, actor.id);
  }
  const expected: Record<string, string[]> = {
    gm: ["gm", "hr", "manager", "executive", "ae", "peer", "other-manager", "delivery-ae"],
    hr: ["hr", "manager", "executive", "ae", "peer", "other-manager", "delivery-ae"],
    manager: ["manager", "executive", "ae", "peer", "delivery-ae"], executive: ["executive", "ae", "delivery-ae"],
    ae: ["ae"], peer: ["peer"], "other-manager": ["other-manager"], "delivery-ae": ["delivery-ae"],
  };
  for (const user of users) {
    actor = user;
    const ids = expected[actor.id] ?? users.map(user => user.id);
    for (const path of ["clients", "clients?latitude=11.67&longitude=78.14&radiusKm=5"]) {
      const response = await call(GET, path);
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).clients.map((row: Row) => row.id).sort(), [...ids].sort(), `${actor.id}: ${path}`);
    }
    for (const target of users) {
      const context = { params: Promise.resolve({ id: target.id }) };
      assert.equal((await call(req => detail(req, context), `clients/${target.id}`)).status, ids.includes(target.id) ? 200 : 404, `${actor.id} reads ${target.id}`);
    }
    const response = await call(req => PATCH(req, { params: Promise.resolve({ id: actor.id }) }), `clients/${actor.id}`, { location: { ...location, latitude: 11.671 } });
    assert.equal(response.status, 200, `${actor.id} edits own location`);
  }
  const ownWrites = writes;
  actor = users.find(user => user.id === "ae")!;
  assert.equal((await call(req => PATCH(req, { params: Promise.resolve({ id: "executive" }) }), "clients/executive", { location })).status, 404);
  actor = users.find(user => user.id === "peer")!;
  assert.equal((await call(req => PATCH(req, { params: Promise.resolve({ id: "executive" }) }), "clients/executive", { location })).status, 404);
  assert.equal(writes, ownWrites);
});
