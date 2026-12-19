import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { checkoutInput, createDemoCheckout, razorpayDemoStatus, razorpayTestConfig, validPaymentSignature, verifyDemoCheckout } from "../src/lib/razorpay-demo";
import { subscriptionAmountPaise } from "../src/lib/subscription-pricing";

const config = { keyId: "rzp_test_example", secret: "test-secret" };
const actor = { id: "admin-a", organizationId: "company-a" };
const orderId = "order_testA";
const paymentId = "pay_testA";
const signature = createHmac("sha256", config.secret).update(`${orderId}|${paymentId}`).digest("hex");

test("subscription UI status reveals no credentials and distinguishes missing or invalid keys", () => {
  assert.equal(razorpayDemoStatus({}), "missing");
  assert.equal(razorpayDemoStatus({ RAZORPAY_KEY_ID: config.keyId }), "invalid");
  assert.equal(razorpayDemoStatus({ RAZORPAY_KEY_ID: "rzp_live_example", RAZORPAY_KEY_SECRET: config.secret }), "invalid");
  assert.equal(razorpayDemoStatus({ RAZORPAY_KEY_ID: config.keyId, RAZORPAY_KEY_SECRET: config.secret }), "configured");
});

test("demo only allows test keys and has all four server-controlled prices", () => {
  assert.equal(razorpayTestConfig({}), null);
  assert.deepEqual(razorpayTestConfig({ RAZORPAY_KEY_ID: config.keyId, RAZORPAY_KEY_SECRET: config.secret }), config);
  assert.throws(() => razorpayTestConfig({ RAZORPAY_KEY_ID: "rzp_live_example", RAZORPAY_KEY_SECRET: "secret" }));
  assert.throws(() => razorpayTestConfig({ RAZORPAY_KEY_ID: config.keyId }));
  assert.equal(subscriptionAmountPaise("plus", "monthly"), 29900);
  assert.equal(subscriptionAmountPaise("plus", "yearly"), 299000);
  assert.equal(subscriptionAmountPaise("team", "monthly"), 49900);
  assert.equal(subscriptionAmountPaise("team", "yearly"), 499000);
  assert.equal(checkoutInput.safeParse({ plan: "starter", period: "monthly" }).success, false);
  assert.equal(checkoutInput.safeParse({ plan: "plus", period: "monthly", amount: 1 }).success, false);
});

test("checkout requires test credentials before contacting the provider", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => { throw new Error("Should not contact provider"); };
  await assert.rejects(createDemoCheckout(actor, { plan: "team", period: "yearly" }, null), /Configure Razorpay Test Mode keys/);
});

test("provider order creation rejects a live key even with directly supplied config", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let contactedProvider = false;
  globalThis.fetch = async () => { contactedProvider = true; throw new Error("Must not contact provider"); };
  await assert.rejects(createDemoCheckout(actor, { plan: "plus", period: "monthly" }, { keyId: "rzp_live_example", secret: "example" }), { status: 503 });
  assert.equal(contactedProvider, false);
});

test("test order creation binds amount, account and plan; secret never returned", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.razorpay.com/v1/orders");
    assert.equal(init?.method, "POST");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.amount, 29900);
    assert.equal(body.partial_payment, false);
    assert.equal(body.notes.organization, actor.organizationId);
    assert.equal(body.notes.actor, actor.id);
    assert.equal(body.notes.plan, "plus");
    assert.equal(body.notes.period, "monthly");
    assert.ok(body.receipt.length <= 40);
    return Response.json({ id: orderId, amount: body.amount, currency: "INR", status: "created", notes: body.notes });
  };
  const order = await createDemoCheckout(actor, { plan: "plus", period: "monthly" }, config);
  assert.equal(order.mode, "razorpay_test");
  assert.equal(order.amount, 29900);
  assert.doesNotMatch(JSON.stringify(order), /test-secret/);
});

test("verification requires signature, tenant, correct amount and captured payment", async t => {
  assert.equal(validPaymentSignature(orderId, paymentId, signature, config.secret), true);
  assert.equal(validPaymentSignature(orderId, paymentId, "wrong", config.secret), false);
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const order = { id: orderId, amount: 29900, amount_paid: 29900, currency: "INR", status: "paid", notes: { purpose: "oits_subscription_demo", organization: actor.organizationId, actor: actor.id, plan: "plus", period: "monthly" } };
  const payment = { id: paymentId, order_id: orderId, amount: 29900, currency: "INR", status: "captured", amount_refunded: 0 };
  let calls = 0;
  globalThis.fetch = async url => {
    calls++;
    if (String(url).endsWith(orderId)) return Response.json(order);
    assert.ok(String(url).endsWith(paymentId));
    return Response.json(payment);
  };
  await assert.rejects(verifyDemoCheckout(actor, { orderId, paymentId, signature: "0".repeat(64) }, config), { status: 400 });
  assert.equal(calls, 0);
  const result = await verifyDemoCheckout(actor, { orderId, paymentId, signature }, config);
  assert.equal(result.verified, true);
  await assert.rejects(verifyDemoCheckout({ ...actor, organizationId: "other-company" }, { orderId, paymentId, signature }, config), { status: 403 });
  await assert.rejects(verifyDemoCheckout({ ...actor, id: "other-user" }, { orderId, paymentId, signature }, config), { status: 403 });
  payment.amount = 1;
  await assert.rejects(verifyDemoCheckout(actor, { orderId, paymentId, signature }, config), { status: 400 });
  payment.amount = 29900;
  payment.status = "authorized";
  await assert.rejects(verifyDemoCheckout(actor, { orderId, paymentId, signature }, config), { status: 409 });
  payment.status = "captured";
  payment.amount_refunded = 29900;
  await assert.rejects(verifyDemoCheckout(actor, { orderId, paymentId, signature }, config), { status: 409 });
});
