import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { distanceKm, hasCoordinates, locationSchema } from "../src/lib/location";
import { createClientSchema } from "../src/lib/validators";

const location = { address: "12 Test Road", city: "Chennai", state: "Tamil Nadu", postalCode: "600001", country: "India", latitude: 13.08, longitude: 80.27 };
test("GPS validation rejects nonfinite and out-of-range coordinates and incomplete addresses", () => {
  assert(locationSchema.safeParse(location).success);
  for (const invalid of [{ latitude: 91 }, { longitude: -181 }, { latitude: NaN }, { longitude: Infinity }, { address: "" }, { city: "" }]) {
    assert.equal(locationSchema.safeParse({ ...location, ...invalid }).success, false);
  }
  assert(hasCoordinates({ latitude: 0, longitude: 0 }));
  assert.equal(hasCoordinates({ latitude: null, longitude: 0 }), false);
  assert.equal(createClientSchema.safeParse({ service: "Website", location: { ...location, latitude: 91 } }).success, false);
});
test("addresses can be saved without GPS without inventing map coordinates", () => {
  for (const coordinates of [{ latitude: undefined, longitude: undefined }, { latitude: null, longitude: null }]) {
    const addressOnly = { ...location, ...coordinates };
    const parsed = locationSchema.parse(addressOnly);
    assert.equal(parsed.latitude, null);
    assert.equal(parsed.longitude, null);
    assert.equal(hasCoordinates(parsed), false);
    assert(createClientSchema.safeParse({ service: "Website", location: addressOnly }).success);
  }
});
test("distance handles zero, 5 km boundaries and the antimeridian", () => {
  const origin = { latitude: 0, longitude: 0 };
  assert.equal(distanceKm(origin, origin), 0);
  assert(distanceKm(origin, { latitude: .0449, longitude: 0 }) < 5);
  assert(distanceKm(origin, { latitude: .045, longitude: 0 }) > 5);
  assert(distanceKm({ latitude: 0, longitude: 179.99 }, { latitude: 0, longitude: -179.99 }) < 3);
});
test("authenticated client routes persist location and filter/sort nearby results", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const list = await import("../src/app/api/clients/route");
  const detail = await import("../src/app/api/clients/[id]/route");
  const restores: Array<() => void> = [];
  const stub = (target: object, key: string, value: unknown) => { const old = Reflect.get(target, key); Reflect.set(target, key, value); restores.push(() => { Reflect.set(target, key, old); }); };
  let writes = 0;
  let saved: unknown;
  stub(prisma.user, "findUnique", async () => ({ id: "admin", role: "FOUNDER_ADMIN", name: "Test", email: "test@example.invalid", isActive: true }));
  stub(prisma.client, "findMany", async (args: { where: unknown }) => {
    assert.deepEqual(args.where, { company: { industry: { contains: "textile", mode: "insensitive" } } });
    return [ { id: "outside", company: { latitude: .05, longitude: 0 } }, { id: "near", company: { latitude: .01, longitude: 0 } }, { id: "unset", company: { latitude: null, longitude: null } }, { id: "nearest", company: { latitude: 0, longitude: 0 } } ];
  });
  stub(prisma.company, "findUnique", async () => ({ id: "company", name: "Test", client: null, contacts: [] }));
  stub(prisma.company, "findFirst", prisma.company.findUnique);
  stub(prisma.company, "update", async (args: { data: unknown }) => { writes++; saved = args.data; return {}; });
  stub(prisma.client, "findUnique", async () => ({ id: "client", companyId: "company", convertedById: "admin" }));
  stub(prisma.client, "create", async () => ({ id: "client", service: "Website", clientCode: "TEST" }));
  stub(prisma.client, "update", async (args: { data: { company: { update: unknown } } }) => { writes++; saved = args.data.company.update; return { id: "client" }; });
  stub(prisma.activity, "create", async () => ({}));
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  const token = await signSessionToken({ sub: "admin", name: "Test", email: "test@example.invalid", role: "FOUNDER_ADMIN" });
  const call = (handler: () => Promise<Response>) => workAsyncStorage.run({ route: "/api/clients" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  try {
    const response = await call(() => list.GET(new Request("http://localhost/api/clients?industry=textile&latitude=0&longitude=0&radiusKm=5")));
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.deepEqual(json.clients.map((c: { id: string }) => c.id), ["nearest", "near"]);
    for (const query of ["radiusKm=5", "latitude=91&longitude=0&radiusKm=5", "latitude=0&longitude=0&radiusKm=0"]) assert.equal((await call(() => list.GET(new Request(`http://localhost/api/clients?${query}`)))).status, 400);
    const created = await call(() => list.POST(new Request("http://localhost/api/clients", { method: "POST", body: JSON.stringify({ companyId: "company", service: "Website", location }) })));
    assert.equal(created.status, 201); assert.deepEqual(locationSchema.parse(saved), location);
    assert.equal((saved as { locationUpdatedById: string }).locationUpdatedById, "admin");
    const params = { params: Promise.resolve({ id: "client" }) };
    const updated = await call(() => detail.PATCH(new Request("http://localhost/api/clients/client", { method: "PATCH", body: JSON.stringify({ location: { ...location, latitude: 0 } }) }), params));
    assert.equal(updated.status, 200); assert.deepEqual(locationSchema.parse(saved), { ...location, latitude: 0 });
    assert.equal(writes, 2);
    const invalid = await call(() => detail.PATCH(new Request("http://localhost/api/clients/client", { method: "PATCH", body: JSON.stringify({ location: { ...location, latitude: 91 } }) }), params));
    assert.equal(invalid.status, 400); assert.equal(writes, 2);
    const addressOnly = { ...location, latitude: undefined, longitude: undefined };
    const withoutGps = await call(() => list.POST(new Request("http://localhost/api/clients", { method: "POST", body: JSON.stringify({ companyId: "company", service: "Website", location: addressOnly }) })));
    assert.equal(withoutGps.status, 201);
    assert.deepEqual(locationSchema.parse(saved), { ...location, latitude: null, longitude: null });
    const clearedGps = await call(() => detail.PATCH(new Request("http://localhost/api/clients/client", { method: "PATCH", body: JSON.stringify({ location: addressOnly }) }), params));
    assert.equal(clearedGps.status, 200);
    assert.deepEqual(locationSchema.parse(saved), { ...location, latitude: null, longitude: null });
  } finally { restores.reverse().forEach((restore) => restore()); }
});
