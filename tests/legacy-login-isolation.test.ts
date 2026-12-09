import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import bcrypt from "bcryptjs";
import { prisma, systemPrisma } from "../src/lib/prisma";
import { POST as login } from "../src/app/api/auth/login/route";
import { verifySessionToken } from "../src/lib/auth";
import { withOrganization } from "../src/lib/tenant-context";

test("legacy Founder and staff can log in before a company session exists or while another company is selected", async t => {
  const passwordHash = await bcrypt.hash("existing-account-password", 4);
  const accounts = [
    { id: "existing-founder", email: "founder@gmail.com", name: "Founder", role: "FOUNDER_ADMIN" as const },
    { id: "existing-gm", email: "generalmanager@gmail.com", name: "GM", role: "SALES_MANAGER" as const },
    { id: "existing-staff", email: "executive@example.invalid", name: "Executive", role: "SALES_STAFF" as const },
  ].map(account => ({ ...account, organizationId: "legacy-sivan-films", passwordHash, isActive: true }));
  const original = { baseFind: systemPrisma.user.findUnique, baseCreate: systemPrisma.user.createMany, scopedFind: prisma.user.findUnique };
  Reflect.set(prisma.user, "findUnique", async () => { throw new Error("CRM_ORGANIZATION_REQUIRED"); });
  Reflect.set(systemPrisma.user, "findUnique", async ({ where }: { where: { email: string } }) => accounts.find(account => account.email === where.email) || null);
  Reflect.set(systemPrisma.user, "createMany", async () => { throw new Error("Existing accounts must not be recreated"); });
  t.after(() => { Reflect.set(systemPrisma.user, "findUnique", original.baseFind); Reflect.set(systemPrisma.user, "createMany", original.baseCreate); Reflect.set(prisma.user, "findUnique", original.scopedFind); });
  for (const account of accounts) {
    const request = () => login(new Request("http://localhost/api/auth/login", { method: "POST", body: JSON.stringify({ email: account.email, password: "existing-account-password" }) }));
    for (const response of [await request(), await withOrganization("another-company", request)]) {
      assert.equal(response.status, 200);
      const cookie = response.headers.get("set-cookie") || "";
      const token = cookie.match(/oits_crm_session=([^;]+)/)?.[1]; assert(token);
      assert.equal((await verifySessionToken(token))?.sub, account.id, "Keep the original account ID and all its linked records");
    }
    const invalid = await login(new Request("http://localhost/api/auth/login", { method: "POST", body: JSON.stringify({ email: account.email, password: "wrong-password" }) }));
    assert.equal(invalid.status, 401);
  }
});

test("tenant context survives a module reload without losing authentication bootstrap or company boundaries", async () => {
  const require = createRequire(import.meta.url);
  const path = require.resolve("../src/lib/tenant-context");
  const first = require(path);
  const previous = require.cache[path];
  delete require.cache[path];
  try {
    const second = require(path);
    await first.withOrganization("company-a", async () => {
      await Promise.resolve();
      assert.equal(second.currentTenantContext()?.organizationId, "company-a");
    });
    await second.withSystemAccess(async () => {
      await Promise.resolve();
      assert.equal(first.currentTenantContext()?.organizationId, null);
    });
    assert.equal(first.currentTenantContext(), undefined);
  } finally { require.cache[path] = previous; }
});


test("lazy Prisma-style queries start inside their trusted or company context", async () => {
  const { currentTenantContext, withSystemAccess, withOrganization } = await import("../src/lib/tenant-context");
  const lazy = () => ({ then(resolve: (value: string | null | undefined) => void) { resolve(currentTenantContext()?.organizationId); } });
  assert.equal(await withSystemAccess(lazy), null, "Credential lookup must not require a company session");
  assert.equal(await withOrganization("legacy-sivan-films", lazy), "legacy-sivan-films");
  assert.equal(await withOrganization("company-b", lazy), "company-b");
  assert.equal(currentTenantContext(), undefined, "Trusted lookup must not leak into later CRM queries");
  assert.deepEqual(await Promise.all(["a", "b"].map(id => withOrganization(id, async () => { await Promise.resolve(); return currentTenantContext()?.organizationId; }))), ["a", "b"]);
});
