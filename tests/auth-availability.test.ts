import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { GET as authMe } from "../src/app/api/auth/me/route";
import { GET as dashboard } from "../src/app/api/dashboard/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("auth and dashboard return JSON 503 during database outages and recover with the same session", async () => {
  const token = await signSessionToken({ sub: "test-user", name: "Test", email: "test@example.invalid", role: "SALES_STAFF" });
  const original = prisma.user.findUnique;
  const call = (handler: () => Promise<Response>, session = true) =>
    workAsyncStorage.run({ route: "/api/auth/me" }, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => session && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  try {
    Reflect.set(prisma.user, "findUnique", async () => {
      throw new Prisma.PrismaClientInitializationError("Cannot connect: internal database details", "6.19.3", "P1001");
    });
    for (const handler of [authMe, dashboard]) {
      const response = await call(handler);
      assert.equal(response.status, 503);
      assert.match(response.headers.get("content-type") ?? "", /application\/json/);
      assert.deepEqual(await response.json(), { error: "Database is temporarily unavailable. Please try again shortly." });
      assert.equal((await call(handler, false)).status, 401);
    }
    Reflect.set(prisma.user, "findUnique", async () => ({ id: "test-user", name: "Test", email: "test@example.invalid", role: "SALES_STAFF", isActive: true }));
    const recovered = await call(authMe);
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).user.id, "test-user");
  } finally {
    prisma.user.findUnique = original;
  }
});
