import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { dashboardMapRecord, filterDashboardLocations, groupDashboardLocations, LOCATION_CATEGORIES } from "../src/lib/dashboard-map";

test("dashboard pins retain every category at shared GPS points and filters remove other categories", () => {
  const records = Object.keys(LOCATION_CATEGORIES).flatMap(category => dashboardMapRecord(category as keyof typeof LOCATION_CATEGORIES, "same-id", category, { latitude: 0, longitude: 0 }, "/data"));
  const grouped = groupDashboardLocations(records);
  assert.equal(new Set(records.map(record => record.id)).size, 4);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].pinCategories.length, 4);
  assert.equal(grouped[0].records.length, 4);
  const leadsOnly = groupDashboardLocations(records.filter(record => record.category === "LEADS"));
  assert.deepEqual(leadsOnly[0].pinCategories, ["LEADS"]);
  assert.equal(leadsOnly[0].records.length, 1);
  assert.deepEqual(dashboardMapRecord("DATA", "bad", "Bad GPS", { latitude: 91, longitude: 0 }, "/data"), []);
  assert.deepEqual(dashboardMapRecord("CLIENTS", "missing", "Missing", null, "/clients"), []);
});

test("dashboard map requires login, scopes every category to the staff member, and skips missing GPS", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const { GET } = await import("../src/app/api/dashboard/map/route");
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => {
    const previous = Reflect.get(target, key);
    Reflect.set(target, key, value);
    restores.push(() => { Reflect.set(target, key, previous); });
  };
  const user = { id: "staff", name: "Staff", role: "SALES_STAFF" as const, email: "test@example.invalid", isActive: true };
  const company = { name: "Test company", latitude: 0, longitude: 0 };
  let reads = 0;
  stub(prisma.user, "findUnique", async () => user);
  stub(prisma.dataRecord, "findMany", async (args: { where: { ownerId: unknown; company: unknown } }) => {
    reads++; assert.deepEqual(args.where.ownerId, { in: ["staff"] }); assert(args.where.company);
    return [{ id: "data", companyId: "company", company }];
  });
  stub(prisma.lead, "findMany", async (args: { where: { assignedStaffId: unknown } }) => {
    reads++; assert.deepEqual(args.where.assignedStaffId, { in: ["staff"] });
    return [{ id: "lead", companyId: "company", companyName: company.name, company, profile: {} }];
  });
  stub(prisma.enquiry, "findMany", async (args: { where: { ownerId: unknown } }) => {
    reads++; assert.deepEqual(args.where.ownerId, { in: ["staff"] });
    return [{ id: "enquiry", title: "Test enquiry", company }];
  });
  stub(prisma.client, "findMany", async (args: { where: { OR: unknown[]; company: unknown } }) => {
    reads++; assert(args.where.company); assert.deepEqual(args.where.OR[0], { convertedById: { in: ["staff"] } });
    return [{ id: "client", company }, { id: "no-gps", company: { ...company, latitude: null } }];
  });
  let token: string | undefined;
  const call = () => workAsyncStorage.run({ route: "/api/dashboard/map" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME && token ? { value: token } : undefined } }, GET));
  try {
    assert.equal((await call()).status, 401);
    assert.equal(reads, 0);
    token = await signSessionToken({ sub: user.id, name: user.name, email: user.email, role: user.role });
    const response = await call();
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(reads, 4);
    assert.deepEqual(data.locations.map((location: { category: string }) => location.category), ["DATA", "LEADS", "ENQUIRY", "CLIENTS"]);
    assert.equal(data.missing, 1);
  } finally { restores.reverse().forEach(restore => restore()); }
});


test("staff and category filters intersect using the saved location author", () => {
  const saved = (id: string, category: keyof typeof LOCATION_CATEGORIES, staffId: string | null) => dashboardMapRecord(category, id, id, { latitude: 0, longitude: 0, locationUpdatedBy: staffId ? { id: staffId, name: staffId } : null }, "/data");
  const records = [...saved("a", "DATA", "staff-a"), ...saved("b", "LEADS", "staff-a"), ...saved("c", "DATA", "staff-b"), ...saved("legacy", "CLIENTS", null)];
  assert.deepEqual(filterDashboardLocations(records, "", "staff-a").map(record => record.id), ["DATA:a", "LEADS:b"]);
  assert.deepEqual(filterDashboardLocations(records, "DATA", "staff-a").map(record => record.id), ["DATA:a"]);
  assert.equal(filterDashboardLocations(records, "", "").length, 4);
  assert.deepEqual(filterDashboardLocations(records, "CLIENTS", "staff-a"), []);
});
