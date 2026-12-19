import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { POST as checkout } from "../src/app/api/subscription/checkout/route";
import { POST as verify } from "../src/app/api/subscription/verify/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("payment routes reject anonymous and non-leadership users; demo prices cannot be overridden", async t => {
  const originalFind = prisma.user.findUnique;
  const previous = { ...process.env };
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  t.after(() => { Reflect.set(prisma.user, "findUnique", originalFind); process.env = previous; });
  const account = { id: "billing-test", name: "Test", email: "test@example.invalid", isActive: true, organizationId: "company-a", role: "SALES_STAFF", orgRole: "MANAGER", isOwner: false };
  Reflect.set(prisma.user, "findUnique", async () => account);
  const token = await signSessionToken({ sub: account.id, name: account.name, email: account.email, role: "SALES_STAFF" });
  const call = (handler: (request: Request) => Promise<Response>, body: unknown, authenticated = true) => workAsyncStorage.run({ route: "/api/subscription/checkout" }, () => workUnitAsyncStorage.run({
    type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined },
  }, () => handler(new Request("http://localhost/api/subscription/checkout", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }))));
  const input = { plan: "plus", period: "yearly" };
  assert.equal((await call(checkout, input, false)).status, 401);
  assert.equal((await call(verify, {}, false)).status, 401);
  assert.equal((await call(checkout, input)).status, 403);
  assert.equal((await call(verify, {})).status, 403);
  account.isOwner = true;
  assert.equal((await call(checkout, { ...input, amount: 1 })).status, 400);
  const response = await call(checkout, input);
  assert.equal(response.status, 503);
  assert.equal((await call(verify, { orderId: "order_test", paymentId: "pay_test", signature: "0".repeat(64) })).status, 503);
});
