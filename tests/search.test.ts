import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { matchesSearch, searchIndexedRows } from "../src/lib/search";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { GET as searchData } from "../src/app/api/data/route";
import { GET as searchIntegrations } from "../src/app/api/integrations/status/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
type Row = Record<string, unknown>;
function matches(row: unknown, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (filter === null || typeof filter !== "object") return row === filter;
  const condition = filter as Row;
  if ("in" in condition) return (condition.in as unknown[]).includes(row);
  if ("some" in condition) return Array.isArray(row) && row.some(item => matches(item, condition.some));
  if ("path" in condition) {
    let value = row;
    for (const key of condition.path as string[]) value = (value as Row)?.[key];
    return typeof value === "string" && value.toLocaleLowerCase().includes(String(condition.string_contains).toLocaleLowerCase());
  }
  if ("contains" in condition) return typeof row === "string" && row.toLocaleLowerCase().includes(String(condition.contains).toLocaleLowerCase());
  if (!row || typeof row !== "object") return false;
  return Object.entries(condition).every(([key, value]) => key === "AND" ? (value as unknown[]).every(part => matches(row, part))
    : key === "OR" ? (value as unknown[]).some(part => matches(row, part)) : matches((row as Row)[key], value));
}

test("search handles case, whitespace, Tamil, status labels, formatted phone numbers and clearing", () => {
  assert(matchesSearch("  priya SALEM ", "Priya Kumar", "Salem"));
  assert(matchesSearch("9876543210", "+91 98765 43210"));
  assert(matchesSearch("in progress", "IN_PROGRESS"));
  assert(matchesSearch("சேலம்", "சேலம் நிறுவனம்"));
  assert(matchesSearch("   ", undefined, null));
  assert(!matchesSearch("missing", "Priya", "Salem"));
  assert(!matchesSearch("peer-secret", { internalId: "peer-secret" }), "Objects and hidden metadata are not searchable by accident");
  assert(matchesSearch("0", 0));
});

test("filtering an editable import preview retains original row indexes and clearing restores all rows", () => {
  const rows = [{ name: "First", phone: "111" }, { name: "Second", phone: "222" }, { name: "Third", phone: "333" }];
  const selected = searchIndexedRows(rows, "Second", row => [row.name, row.phone]);
  assert.equal(selected.length, 1); assert.equal(selected[0].index, 1);
  rows[selected[0].index].phone = "changed";
  assert.equal(rows[0].phone, "111"); assert.equal(rows[1].phone, "changed");
  assert.equal(searchIndexedRows(rows, "", row => [row.name]).length, 3);
});

test("Data search includes contact/service/location fields while maintaining reporting-team access", async (t) => {
  const users = [
    { id: "exec", orgRole: "EXECUTIVE", reportsToId: "manager" },
    { id: "ae", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec" },
    { id: "peer", orgRole: "EXECUTIVE", reportsToId: "manager" },
  ].map(person => ({ ...person, role: "SALES_STAFF" as const, name: person.id, email: `${person.id}@test.invalid`, isActive: true }));
  const actor = users[0];
  const company = (name: string) => ({ name, sheetOwnerId: null, city: "Salem", industry: "Textiles", website: "example.com", contacts: [{ name: "Priya", email: "priya@example.com", phone: "9876543210", jobTitle: "Purchase Manager" }] });
  const rows = users.map(user => ({ id: user.id, ownerId: user.id, owner: user, company: company(`${user.id} Company`), payload: { service: "Corporate Film", agreedScope: "Factory launch", acceptedQuoteRef: "SF-777" } }));
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); t.after(() => { Reflect.set(target, key, original); }); };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma.dataRecord, "findMany", async ({ where }: { where: Row }) => rows.filter(row => matches(row, where)));
  const token = await signSessionToken({ ...actor, sub: actor.id });
  const call = (search: string) => workAsyncStorage.run({ route: "/api/data" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (key: string) => key === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => searchData(new Request(`http://localhost/api/data?${new URLSearchParams({ search })}`))));
  for (const query of ["priya", "EXAMPLE.COM", "987654", "Corporate Film", "Salem", "Textiles", "SF-777", ""]) {
    const response = await call(query); assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).records.map((row: Row) => row.id), ["exec", "ae"], query);
  }
  assert.deepEqual((await (await call("peer Company")).json()).records, []);
  assert.deepEqual((await (await call("no-match")).json()).records, []);
});

test("integration searches run before history limits and do not expose peer messages or global logs", async (t) => {
  const actor = { organizationId: "legacy-sivan-films", id: "exec", name: "Exec", email: "exec@test.invalid", role: "SALES_STAFF" as const, isActive: true };
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: String(i), sentById: "exec", companyId: null, body: i === 29 ? "needle old message" : "recent message", toPhone: "9876543210", templateName: "intro" }));
  rows.unshift({ ...rows[29], id: "peer", sentById: "peer" });
  const stub = (target: object, key: string, value: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, value); t.after(() => { Reflect.set(target, key, original); }); };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.whatsAppConnection, "count", async () => 0);
  stub(prisma.whatsAppMessage, "findMany", async ({ where, take }: { where: Row; take: number }) => rows.filter(row => matches(row, where)).slice(0, take));
  stub(prisma.aiCallRecord, "findMany", async () => []);
  stub(prisma.integrationLog, "findMany", async () => { throw new Error("Staff must never query global integration logs"); });
  const token = await signSessionToken({ ...actor, sub: actor.id });
  const response = await workAsyncStorage.run({ route: "/api/integrations/status" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (key: string) => key === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => searchIntegrations(new Request("http://localhost/api/integrations/status?search=needle"))));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.whatsappMessages.map((row: Row) => row.id), ["29"]);
  assert.deepEqual(result.logs, []);
});
