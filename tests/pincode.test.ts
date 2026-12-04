import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { isIndianPin, parsePinLocation } from "../src/lib/pincode";

const payload = (district = "Salem", state = "Tamil Nadu") => [{ Status: "Success", PostOffice: [
  { Name: "Salem", District: district, State: state, Country: "India" },
  { Name: "Another office", District: district, State: state, Country: "India" },
] }];

test("PIN lookup validates six digits and resolves district/state without guessing a post office locality", () => {
  assert(isIndianPin("636001"));
  for (const pin of ["", "63600", "6360011", "036001", "ABCDEF", "636 001"]) assert(!isIndianPin(pin));
  assert.deepEqual(parsePinLocation(payload("Salem", "TAMIL NADU")), { city: "Salem", state: "Tamil Nadu", country: "India" });
  for (const value of [null, {}, [{ Status: "Error", PostOffice: null }], [{ Status: "Success", PostOffice: [{ Country: 42 }] }], payload("", "Tamil Nadu"), payload("Salem", "Unknown")]) assert.equal(parsePinLocation(value), null);
  const ambiguous = payload(); ambiguous[0].PostOffice.push({ Name: "Other", District: "Other District", State: "Tamil Nadu", Country: "India" });
  assert.equal(parsePinLocation(ambiguous), null);
});

test("authenticated PIN lookups cache valid responses; invalid PIN, unknown PIN and provider failures stay actionable", async t => {
  const { prisma } = await import("../src/lib/prisma");
  const { GET } = await import("../src/app/api/pincode/route");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const original = prisma.user.findUnique;
  const originalFetch = globalThis.fetch;
  Reflect.set(prisma.user, "findUnique", async () => ({ id: "executive", role: "SALES_STAFF", orgRole: "EXECUTIVE", name: "Executive", isActive: true }));
  let calls = 0, mode = "ok";
  globalThis.fetch = async (url, options) => {
    calls++; assert.match(String(url), /^https:\/\/api\.postalpincode\.in\/pincode\/[1-9]\d{5}$/);
    assert(options?.signal);
    if (mode === "timeout") throw new Error("Timeout");
    if (mode === "bad-json") return new Response("Bad response");
    if (mode === "failure") return new Response("Unavailable", { status: 503 });
    return Response.json(mode === "missing" ? [{ Status: "Error", PostOffice: null }] : payload());
  };
  t.after(() => { Reflect.set(prisma.user, "findUnique", original); globalThis.fetch = originalFetch; });
  const token = await signSessionToken({ sub: "executive", email: "test@example.invalid", name: "Executive", role: "SALES_STAFF" });
  const get = (pin: string, authenticated = true): Promise<Response> => workAsyncStorage.run({ route: "/api/pincode" }, () => workUnitAsyncStorage.run({
    type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined },
  }, () => GET(new Request(`http://localhost/api/pincode?pin=${encodeURIComponent(pin)}`))));
  assert.equal((await get("636001", false)).status, 401); assert.equal(calls, 0);
  assert.equal((await get("123")).status, 400); assert.equal(calls, 0);
  assert.deepEqual((await (await get("636001")).json()).location, { city: "Salem", state: "Tamil Nadu", country: "India" });
  assert.equal((await get("636001")).status, 200); assert.equal(calls, 1);
  mode = "missing"; assert.equal((await get("999999")).status, 404);
  mode = "failure"; assert.equal((await get("600001")).status, 502);
  mode = "timeout"; assert.equal((await get("600001")).status, 502);
  mode = "bad-json"; assert.equal((await get("600001")).status, 502);
  mode = "ok"; assert.equal((await get("600001")).status, 200);
});
