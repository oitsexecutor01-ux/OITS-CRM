import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { filterMapLocations, type MapFilters, type MapLocation } from "../src/lib/client-map";

const admin = { id: "admin", name: "Admin", role: "FOUNDER_ADMIN" as const };
const staff = { id: "staff", name: "Staff", role: "SALES_STAFF" as const };
const base: MapLocation = { id: "a", name: "Textile Company", industry: "Textiles", state: "Tamil Nadu", city: "Salem", latitude: 0, longitude: 0, assignedStaff: staff, locationUpdatedBy: admin, locationUpdatedAt: null, client: null };
const records = [base, { ...base, id: "b", name: "Staff Textile", latitude: .02, locationUpdatedBy: staff }, { ...base, id: "c", name: "Kerala Client", state: "Kerala", city: "Kochi", latitude: .1, industry: "Hospital" }, { ...base, id: "d", name: "Earlier record", latitude: null, locationUpdatedBy: null }];
const filters: MapFilters = { search: "", industry: "", state: "", city: "", staffId: "", source: "", gps: "saved", radius: "", center: null };
test("admin location filters combine state, city, industry, saver, role, and distance", () => {
  const ids = (changes: Partial<MapFilters>) => filterMapLocations(records, { ...filters, ...changes }).map((location) => location.id);
  assert.deepEqual(ids({ industry: "textile", state: "Tamil Nadu", city: "Salem", radius: "5", center: { latitude: 0, longitude: 0 } }), ["a", "b"]);
  assert.deepEqual(ids({ source: "staff" }), ["b"]);
  assert.deepEqual(ids({ staffId: staff.id }), ["b"]);
  assert.deepEqual(ids({ source: "admin", state: "Kerala" }), ["c"]);
  assert.deepEqual(ids({ gps: "missing", source: "unknown" }), ["d"]);
  assert.deepEqual(ids({ search: "no match" }), []);
});

test("map reads follow staff scope and location writes enforce ownership and record saver", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const map = await import("../src/app/api/client-map/route");
  const locationRoute = await import("../src/app/api/companies/[id]/location/route");
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const old = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, old); }); };
  let current = staff as { id: string; name: string; role: "SALES_STAFF" | "FOUNDER_ADMIN" };
  let owner = staff.id;
  let mapReads = 0;
  let writes = 0;
  stub(prisma.user, "findUnique", async () => ({ ...current, email: "test@example.invalid", isActive: true }));
  stub(prisma.company, "findMany", async (args: { where: unknown }) => {
    mapReads++;
    if (current.id === staff.id) assert.deepEqual(args.where, { OR: [{ sheetOwnerId: null, assignedStaffId: { in: [staff.id] } }, { sheetOwnerId: { in: [staff.id] } }] });
    return records;
  });
  stub(prisma.company, "findUnique", async () => ({ assignedStaffId: owner }));
  stub(prisma.company, "update", async (args: { data: { locationUpdatedById: string; locationUpdatedAt: Date } }) => { writes++; assert.equal(args.data.locationUpdatedById, current.id); assert(args.data.locationUpdatedAt instanceof Date); return base; });
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  const location = { address: "Temporary test address", city: "Salem", state: "Tamil Nadu", country: "India", latitude: 0, longitude: 0 };
  const write = () => locationRoute.PATCH(new Request("http://localhost/api/companies/a/location", { method: "PATCH", body: JSON.stringify(location) }), { params: Promise.resolve({ id: "a" }) });
  const call = async (handler: () => Promise<Response>) => {
    const token = await signSessionToken({ sub: current.id, name: current.name, email: "test@example.invalid", role: current.role });
    return workAsyncStorage.run({ route: "/api/client-map" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  };
  try {
    assert.equal((await call(map.GET)).status, 200); assert.equal(mapReads, 1);
    assert.equal((await call(write)).status, 200); assert.equal(writes, 1);
    owner = "other-staff";
    assert.equal((await call(write)).status, 403); assert.equal(writes, 1);
    current = admin;
    assert.equal((await call(map.GET)).status, 200); assert.equal(mapReads, 2);
    assert.equal((await call(write)).status, 200); assert.equal(writes, 2);
  } finally { restores.reverse().forEach((restore) => restore()); }
});

test("10 km industry search excludes distant/missing records and sorts every matching pin", () => {
  const results = filterMapLocations([
    { ...base, id: "outside", latitude: .091 },
    { ...base, id: "inside", latitude: .089 },
    { ...base, id: "near", latitude: .01 },
    { ...base, id: "no-gps", latitude: null },
  ], { ...filters, industry: "Textile", radius: "10", center: { latitude: 0, longitude: 0 } });
  assert.deepEqual(results.map((row) => row.id), ["near", "inside"]);
});

test("place search validates provider results and rejects invalid GPS", async () => {
  const { parsePlaceResults } = await import("../src/lib/place-search");
  const feature = { geometry: { coordinates: [78.14, 11.67] }, properties: { name: "Fairlands", city: "Salem", state: "Tamil Nadu", country: "India" } };
  const result = parsePlaceResults({ features: [feature, feature, { ...feature, geometry: { coordinates: [181, 0] } }, {}] });
  assert.equal(result.length, 1);
  assert.equal(result[0].label, "Fairlands, Salem, Tamil Nadu, India");
  assert.equal(result[0].latitude, 11.67);
  assert.equal(result[0].longitude, 78.14);
});

test("place search supports staff and admins, caches, throttles and handles provider failure", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const places = await import("../src/app/api/client-map/places/route");
  const originalUser = prisma.user.findUnique;
  const originalFetch = globalThis.fetch;
  let current = staff as { id: string; name: string; role: "SALES_STAFF" | "FOUNDER_ADMIN" };
  let requests = 0;
  Reflect.set(prisma.user, "findUnique", async () => ({ ...current, email: "test@example.invalid", isActive: true }));
  globalThis.fetch = async (input) => {
    requests++;
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("limit"), "6");
    return Response.json({ features: [{ geometry: { coordinates: [78.14, 11.67] }, properties: { name: "Salem", state: "Tamil Nadu", country: "India" } }] });
  };
  const call = async (q: string) => {
    const token = await signSessionToken({ sub: current.id, name: current.name, email: "test@example.invalid", role: current.role });
    return workAsyncStorage.run({ route: "/api/client-map/places" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => places.GET(new Request(`http://localhost/api/client-map/places?q=${encodeURIComponent(q)}`))));
  };
  try {
    assert.equal((await call("ab")).status, 400); assert.equal(requests, 0);
    const response = await call("Salem, Tamil Nadu");
    assert.equal(response.status, 200); assert.equal((await response.json()).places[0].latitude, 11.67);
    current = admin;
    assert.equal((await call("Salem, Tamil Nadu")).status, 200); assert.equal(requests, 1);
    assert.equal((await call("Kochi, Kerala")).status, 429); assert.equal(requests, 1);
    await new Promise((resolve) => setTimeout(resolve, 1050));
    globalThis.fetch = async () => { throw new Error("Provider unavailable"); };
    assert.equal((await call("Kochi, Kerala")).status, 502);
  } finally { Reflect.set(prisma.user, "findUnique", originalUser); globalThis.fetch = originalFetch; }
});
