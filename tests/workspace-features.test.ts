import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { prisma, systemPrisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { PATCH } from "../src/app/api/onboarding/features/route";
import { ADDITIONAL_FEATURE_IDS, getEnabledWorkspaceFeatures, isRouteEnabledForOrg } from "../src/lib/business-categories";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("feature editor preserves legacy defaults and configured selections including none", () => {
  assert.deepEqual(getEnabledWorkspaceFeatures({ featuresConfigured: false }), ADDITIONAL_FEATURE_IDS);
  assert.deepEqual(getEnabledWorkspaceFeatures({ featuresConfigured: true, enabledFeatures: ["PRODUCTION", "WHATSAPP", "UNKNOWN"] }), ["WHATSAPP", "PRODUCTION"]);
  assert.deepEqual(getEnabledWorkspaceFeatures({ featuresConfigured: true, enabledFeatures: [] }), []);
});

test("only leadership can edit enabled modules for its signed-in organization, without replacing other setup data", async t => {
  const originalFind = prisma.user.findUnique;
  const originalUpdate = systemPrisma.organization.update;
  const originalPublish = process.env.REALTIME_PUBLISH_URL;
  delete process.env.REALTIME_PUBLISH_URL;
  t.after(() => {
    Reflect.set(prisma.user, "findUnique", originalFind);
    Reflect.set(systemPrisma.organization, "update", originalUpdate);
    if (originalPublish === undefined) delete process.env.REALTIME_PUBLISH_URL;
    else process.env.REALTIME_PUBLISH_URL = originalPublish;
  });

  const account = {
    id: "admin-test", email: "admin@example.invalid", name: "Admin",
    role: "SALES_STAFF", orgRole: "MANAGER", isOwner: false, isActive: true,
    organizationId: "company-a",
    organization: { id: "company-a", onboardingCompleted: true },
  };
  Reflect.set(prisma.user, "findUnique", async () => account);
  let updates = 0;
  Reflect.set(systemPrisma.organization, "update", async (args: {
    where: Record<string, unknown>;
    data: { enabledFeatures: string[]; featuresConfigured: boolean };
  }) => {
    assert.deepEqual(args.where, { id: "company-a", onboardingCompleted: true });
    assert.deepEqual(Object.keys(args.data).sort(), ["enabledFeatures", "featuresConfigured"]);
    assert.equal(args.data.featuresConfigured, true);
    updates++;
    return { id: account.organizationId, ...args.data };
  });

  const token = await signSessionToken({ sub: account.id, name: account.name, email: account.email, role: "SALES_STAFF" });
  const call = (body: unknown, authenticated = true) =>
    workAsyncStorage.run({ route: "/api/onboarding/features" }, () =>
      workUnitAsyncStorage.run({
        type: "request", phase: "render",
        cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined },
      }, () => PATCH(new Request("http://localhost/api/onboarding/features", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }))));

  assert.equal((await call({ enabledFeatures: [] }, false)).status, 401);
  assert.equal((await call({ enabledFeatures: ["FINANCE"] })).status, 403);
  account.orgRole = "CEO";
  account.organization.onboardingCompleted = false;
  assert.equal((await call({ enabledFeatures: ["FINANCE"] })).status, 409);
  account.organization.onboardingCompleted = true;
  for (const bad of [
    { enabledFeatures: ["UNKNOWN"] },
    { enabledFeatures: ["FINANCE"], organizationId: "company-b" },
    { enabledFeatures: [], overwriteCatalog: true },
    { enabledFeatures: [], category: "OTHER" },
    {},
  ]) assert.equal((await call(bad)).status, 400);
  assert.equal(updates, 0);

  const saved = await call({ enabledFeatures: ["FINANCE", "WHATSAPP", "FINANCE"] });
  assert.equal(saved.status, 200);
  const { organization } = await saved.json();
  assert.deepEqual(organization.enabledFeatures, ["FINANCE", "WHATSAPP"]);
  assert.equal(isRouteEnabledForOrg("/finance", organization), true);
  assert.equal(isRouteEnabledForOrg("/production", organization), false);
  assert.equal(isRouteEnabledForOrg("/leads", organization), true);
  assert.equal(updates, 1);

  account.orgRole = "MANAGER";
  account.isOwner = true;
  const cleared = await call({ enabledFeatures: [] });
  assert.equal(cleared.status, 200);
  assert.deepEqual((await cleared.json()).organization.enabledFeatures, []);
  assert.equal(updates, 2);
});
