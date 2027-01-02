import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { SignJWT } from "jose";
import { checkPlatformCredentials, signPlatformToken, verifyPlatformToken, PLATFORM_COOKIE } from "../src/lib/platform-admin-auth";
import { signSessionToken, verifySessionToken, requireAuth, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { GET as companies } from "../src/app/api/platform-admin/companies/route";
import { GET as team, PATCH as update } from "../src/app/api/platform-admin/companies/[id]/route";
import { POST as login } from "../src/app/api/platform-admin/login/route";
import { prisma, systemPrisma } from "../src/lib/prisma";

// Importing Prisma loads .env, so a developer's own admin override would replace the account these tests sign in with.
delete process.env.PLATFORM_ADMIN_EMAIL;
delete process.env.PLATFORM_ADMIN_PASSWORD_HASH;


function stub(t: TestContext, target: object, name: string, implementation: unknown) {
  const previous = Reflect.get(target, name);
  Reflect.set(target, name, implementation);
  t.after(() => { Reflect.set(target, name, previous); });
}

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
function run<T>(token: string | null, handler: () => Promise<T>, cookieName = PLATFORM_COOKIE): Promise<T> {
  return workAsyncStorage.run({ route: "/api/platform-admin/companies" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === cookieName && token ? { value: token } : undefined } }, handler));
}

test("platform credentials are distinct from company roles and JWTs cannot cross session boundaries", async () => {
  assert.equal(await checkPlatformCredentials("OITS@gmail.com", "oits@12345@"), true);
  assert.equal(await checkPlatformCredentials("oits@gmail.com", "wrong"), false);
  assert.equal(await checkPlatformCredentials("founder@example.com", "oits@12345@"), false);
  const admin = await signPlatformToken();
  assert.equal(await verifyPlatformToken(admin), true);
  assert.equal(await verifySessionToken(admin), null);
  const company = await signSessionToken({ sub: "owner", email: "oits@gmail.com", name: "Owner", role: "FOUNDER_ADMIN" });
  assert.equal(await verifyPlatformToken(company), false);
  assert.equal(await verifyPlatformToken(`${admin}tampered`), false);
});
test("expired platform tokens and previous credentials are rejected", async t => {
  const token = await signPlatformToken();
  const old = process.env.PLATFORM_ADMIN_EMAIL;
  process.env.PLATFORM_ADMIN_EMAIL = "changed@example.com";
  t.after(() => { if (old === undefined) delete process.env.PLATFORM_ADMIN_EMAIL; else process.env.PLATFORM_ADMIN_EMAIL = old; });
  assert.equal(await verifyPlatformToken(token), false);
  const expired = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject("oits@gmail.com").setIssuer("oits-platform").setAudience("platform-admin").setExpirationTime(1).sign(new TextEncoder().encode(process.env.JWT_SECRET || "oits-crm-dev-secret-change-in-production-min-32-chars"));
  assert.equal(await verifyPlatformToken(expired), false);
});
test("company founders and signed-out visitors cannot list, inspect or suspend companies", async () => {
  const owner = await signSessionToken({ sub: "owner", email: "owner@example.com", name: "Owner", role: "FOUNDER_ADMIN" });
  for (const token of [null, owner]) {
    assert.equal((await run(token, () => companies(new Request("http://localhost/api/platform-admin/companies")))).status, 401);
    assert.equal((await run(token, () => team(new Request("http://localhost/api/platform-admin/companies/a"), { params: Promise.resolve({ id: "a" }) }))).status, 401);
    assert.equal((await run(token, () => update(new Request("http://localhost/api/platform-admin/companies/a", { method: "PATCH", body: JSON.stringify({ isSuspended: true }) }), { params: Promise.resolve({ id: "a" }) }))).status, 401);
  }
});
test("platform sign-in sets a separate HttpOnly cookie and rejects cross-origin login", async () => {
  const response = await login(new Request("http://localhost/api/platform-admin/login", { method: "POST", body: JSON.stringify({ email: "oits@gmail.com", password: "oits@12345@" }) }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie")!, /oits_platform_admin=.*HttpOnly.*SameSite=strict/i);
  assert.equal(response.headers.get("set-cookie")!.includes(`${SESSION_COOKIE_NAME}=`), false);
  assert.equal((await login(new Request("http://localhost/api/platform-admin/login", { method: "POST", headers: { origin: "https://elsewhere.example" }, body: "{}" }))).status, 403);
});
test("suspension controls require admin and same-origin requests and never change staff activation states", async t => {
  const token = await signPlatformToken();
  const calls: unknown[] = [];
  stub(t, systemPrisma.organization, "updateMany", async (input: unknown) => { calls.push(input); return { count: 1 }; });
  for (const isSuspended of [true, false]) {
    const response = await run(token, () => update(new Request("http://localhost/api/platform-admin/companies/a", { method: "PATCH", headers: { origin: "http://localhost" }, body: JSON.stringify({ isSuspended }) }), { params: Promise.resolve({ id: "a" }) }));
    assert.equal(response.status, 200);
  }
  assert.deepEqual(calls, [{ where: { id: "a" }, data: { isSuspended: true } }, { where: { id: "a" }, data: { isSuspended: false } }]);
  const badOrigin = await run(token, () => update(new Request("http://localhost/api/platform-admin/companies/a", { method: "PATCH", headers: { origin: "https://elsewhere.example" }, body: JSON.stringify({ isSuspended: true }) }), { params: Promise.resolve({ id: "a" }) }));
  assert.equal(badOrigin.status, 403);
  const invalid = await run(token, () => update(new Request("http://localhost/api/platform-admin/companies/a", { method: "PATCH", body: JSON.stringify({ isSuspended: "false", storageLimitBytes: 0 }) }), { params: Promise.resolve({ id: "a" }) }));
  assert.equal(invalid.status, 400); assert.equal(calls.length, 2);
});
test("existing company sessions are filtered against the current company suspension status", async t => {
  const token = await signSessionToken({ sub: "staff", email: "staff@example.com", name: "Staff", role: "SALES_STAFF" });
  let suspended = false;
  stub(t, prisma.user, "findUnique", async (input: { where: { organization: { isSuspended: boolean } } }) => {
    assert.deepEqual(input.where.organization, { isSuspended: false });
    return suspended ? null : { id: "staff", isActive: true, organizationId: "a", role: "SALES_STAFF" };
  });
  assert.equal((await run(token, () => requireAuth(), SESSION_COOKIE_NAME)).errorResponse, null);
  suspended = true;
  assert.equal((await run(token, () => requireAuth(), SESSION_COOKIE_NAME)).errorResponse?.status, 401);
  suspended = false;
  assert.equal((await run(token, () => requireAuth(), SESSION_COOKIE_NAME)).errorResponse, null);
});
test("company listing serializes storage safely and separates owners, workers and active worker counts", async t => {
  const token = await signPlatformToken();
  stub(t, systemPrisma.organization, "count", async () => 1);
  stub(t, systemPrisma.user, "count", async () => 2);
  stub(t, systemPrisma.organization, "aggregate", async () => ({ _sum: { storageUsedBytes: BigInt(123), storageLimitBytes: BigInt(100000000) } }));
  stub(t, systemPrisma.organization, "findMany", async () => [{ id: "a", name: "Company A", subscriptionPlan: "starter", storageUsedBytes: BigInt(123), storageLimitBytes: BigInt(100000000), isSuspended: false }]);
  stub(t, systemPrisma.subscriptionPayment, "findMany", async () => []);
  stub(t, systemPrisma.user, "groupBy", async () => [
    { organizationId: "a", isOwner: true, isActive: true, _count: { _all: 1 } },
    { organizationId: "a", isOwner: false, isActive: true, _count: { _all: 3 } },
    { organizationId: "a", isOwner: false, isActive: false, _count: { _all: 2 } },
  ]);
  stub(t, systemPrisma.user, "findMany", async () => [{ organizationId: "a", name: "Owner", email: "owner@example.com" }]);
  const response = await run(token, () => companies(new Request("http://localhost/api/platform-admin/companies")));
  assert.equal(response.status, 200); const result = await response.json();
  assert.equal(result.companies[0].workers, 5); assert.equal(result.companies[0].activeWorkers, 3);
  assert.equal(result.companies[0].storageUsedBytes, "123"); assert.equal(result.companies[0].owners.length, 1);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});
test("suspension migration is repeatable and preserves existing companies and inactive staff", async () => {
  const db = new PGlite();
  try {
    await db.exec('CREATE TABLE "Organization" ("id" TEXT PRIMARY KEY, "name" TEXT); CREATE TABLE "User" ("id" TEXT PRIMARY KEY, "isActive" BOOLEAN); INSERT INTO "Organization" VALUES (\'a\', \'Existing\'); INSERT INTO "User" VALUES (\'staff\', false);');
    const sql = await readFile("prisma/updates/20261210_platform_admin.sql", "utf8");
    await db.exec(sql); await db.exec(sql);
    assert.deepEqual((await db.query('SELECT * FROM "Organization"')).rows, [{ id: "a", name: "Existing", isSuspended: false }]);
    await db.exec('UPDATE "Organization" SET "isSuspended" = true; UPDATE "Organization" SET "isSuspended" = false;');
    assert.deepEqual((await db.query('SELECT * FROM "User"')).rows, [{ id: "staff", isActive: false }]);
  } finally { await db.close(); }
});
