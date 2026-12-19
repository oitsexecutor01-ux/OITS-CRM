import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { GET as listData } from "../src/app/api/data/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
type Row = Record<string, unknown>;

function matches(row: unknown, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (filter === null || typeof filter !== "object") return row === filter;
  const condition = filter as Row;
  if ("in" in condition) return (condition.in as unknown[]).includes(row);
  if (!row || typeof row !== "object") return false;
  return Object.entries(condition).every(([key, value]) => matches((row as Row)[key], value));
}

test("GET /api/data?own=true filters to the signed-in user's own records even for Founder/Admin", async (t) => {
  const founder = {
    id: "founder",
    role: "FOUNDER_ADMIN" as const,
    orgRole: "FOUNDER" as const,
    reportsToId: null,
    name: "Founder",
    email: "founder@test.invalid",
    isActive: true,
    organizationId: "org-1",
    isOwner: true,
  };
  const staff = {
    id: "staff-1",
    role: "SALES_STAFF" as const,
    orgRole: "EXECUTIVE" as const,
    reportsToId: "founder",
    name: "Staff 1",
    email: "staff1@test.invalid",
    isActive: true,
    organizationId: "org-1",
    isOwner: false,
  };
  const rows = [
    { id: "rec-founder", ownerId: "founder", owner: { name: "Founder" }, company: { id: "c1", name: "Founder Co", sheetOwnerId: null }, lead: null, payload: {} },
    { id: "rec-staff", ownerId: "staff-1", owner: { name: "Staff 1" }, company: { id: "c2", name: "Staff Co", sheetOwnerId: null }, lead: null, payload: {} },
  ];

  const stub = (target: object, key: string, value: unknown) => {
    const original = Reflect.get(target, key);
    Reflect.set(target, key, value);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findUnique", async () => founder);
  stub(prisma.user, "findMany", async () => [founder, staff]);
  stub(prisma.dataRecord, "findMany", async ({ where }: { where: Row }) => rows.filter(row => matches(row, where)));

  const token = await signSessionToken({ ...founder, sub: founder.id });
  const call = (query: string) => workAsyncStorage.run({ route: "/api/data" }, () =>
    workUnitAsyncStorage.run({
      type: "request",
      phase: "render",
      cookies: { get: (key: string) => (key === SESSION_COOKIE_NAME ? { value: token } : undefined) },
    }, () => listData(new Request(`http://localhost/api/data${query}`))),
  );

  const allRes = await call("");
  assert.equal(allRes.status, 200);
  assert.deepEqual((await allRes.json()).records.map((r: Row) => r.id), ["rec-founder", "rec-staff"]);

  const ownRes = await call("?own=true");
  assert.equal(ownRes.status, 200);
  assert.deepEqual((await ownRes.json()).records.map((r: Row) => r.id), ["rec-founder"]);
});
