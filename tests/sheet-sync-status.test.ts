import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { POST } from "../src/app/api/sheets/sync/route";
import { SHEET_LEASE_MS } from "../src/lib/google-sheets";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("manual sync returns 202 progress for an active job, keeps paused sheets explicit, and respects ownership", async t => {
  const user = { id: "executive", name: "Executive", email: "test@example.invalid", role: "SALES_STAFF" as const, orgRole: "EXECUTIVE", reportsToId: null, isActive: true };
  let enabled = true;
  let ownerId = user.id;
  let claims = 0;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findUnique", async () => user);
  stub(prisma.user, "findMany", async () => [user]);
  stub(prisma.googleSheetConnection, "findFirst", async () => ({ ownerId }));
  stub(prisma.googleSheetConnection, "findUniqueOrThrow", async () => ({ id: "conn", enabled }));
  stub(prisma.googleSheetConnection, "updateMany", async ({ data }: { data: { lockUntil: Date } }) => {
    claims++;
    const remaining = +data.lockUntil - Date.now();
    assert(remaining <= SHEET_LEASE_MS && remaining > SHEET_LEASE_MS - 2000);
    return { count: 0 };
  });
  const outgoing = t.mock.method(globalThis, "fetch", async () => { throw new Error("A busy sync must not fetch Google again"); });
  const token = await signSessionToken({ ...user, sub: user.id });
  async function request() {
    return workAsyncStorage.run({ route: "/api/sheets/sync" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } },
      () => POST(new Request("http://localhost/api/sheets/sync", { method: "POST", body: JSON.stringify({ connectionId: "conn" }) }))));
  }
  const progress = await request();
  assert.equal(progress.status, 202);
  assert.equal((await progress.json()).status, "RUNNING");
  assert.equal(outgoing.mock.callCount(), 0);
  enabled = false;
  const paused = await request(); assert.equal(paused.status, 409);
  assert.equal((await paused.json()).code, "SYNC_PAUSED");
  ownerId = "another-executive";
  assert.equal((await request()).status, 404);
  assert.equal(claims, 2, "Unrelated users cannot claim or reset another team's sync");
});
