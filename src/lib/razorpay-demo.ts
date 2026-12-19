import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "./api-helpers";
import { subscriptionAmountPaise } from "./subscription-pricing";

export const checkoutInput = z.object({
  plan: z.enum(["plus", "team"]),
  period: z.enum(["monthly", "yearly"]),
}).strict();

export const verifyInput = z.object({
  orderId: z.string().regex(/^order_[a-zA-Z0-9]{1,64}$/),
  paymentId: z.string().regex(/^pay_[a-zA-Z0-9]{1,64}$/),
  signature: z.string().regex(/^[a-fA-F0-9]{64}$/),
}).strict();

type Config = { keyId: string; secret: string };
type Actor = { organizationId: string; id: string };
const PURPOSE = "oits_subscription_demo";

export function razorpayTestConfig(env: Record<string, string | undefined> = process.env): Config | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim();
  const secret = env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId && !secret) return null;
  if (!keyId?.startsWith("rzp_test_") || !secret) {
    throw new ApiError("Configure both Razorpay Test Mode keys. Live keys are not allowed for demo payments.", 503);
  }
  return { keyId, secret };
}

export function razorpayDemoStatus(env: Record<string, string | undefined> = process.env): "configured" | "missing" | "invalid" {
  try {
    return razorpayTestConfig(env) ? "configured" : "missing";
  } catch {
    return "invalid";
  }
}

async function razorpayRequest(config: Config, path: string, body?: object): Promise<unknown> {
  // Defense in depth: even callers supplying a config directly cannot use live keys.
  if (!config.keyId.startsWith("rzp_test_") || !config.secret.trim()) {
    throw new ApiError("Only Razorpay Test Mode keys are allowed for demo payments.", 503);
  }
  try {
    const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.secret}`).toString("base64")}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Provider rejected request");
    return await response.json();
  } catch {
    // Do not return upstream errors that may contain provider/account details.
    throw new ApiError("Razorpay test service is unavailable. Please check the test configuration and try again.", 502);
  }
}

const orderSchema = z.object({
  id: verifyInput.shape.orderId,
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
  amount_paid: z.number().int().optional(),
  notes: z.object({
    purpose: z.literal(PURPOSE),
    organization: z.string(),
    actor: z.string(),
    plan: checkoutInput.shape.plan,
    period: checkoutInput.shape.period,
  }),
});
const paymentSchema = z.object({
  id: verifyInput.shape.paymentId,
  order_id: verifyInput.shape.orderId,
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
  amount_refunded: z.number().int(),
});

export async function createDemoCheckout(actor: Actor, input: z.infer<typeof checkoutInput>, config = razorpayTestConfig()) {
  const amount = subscriptionAmountPaise(input.plan, input.period);
  if (!config) throw new ApiError("Configure Razorpay Test Mode keys to enable checkout.", 503);
  const notes = { purpose: PURPOSE, organization: actor.organizationId, actor: actor.id, ...input };
  const raw = await razorpayRequest(config, "orders", {
    amount, currency: "INR", receipt: `demo_${randomUUID().replaceAll("-", "")}`,
    partial_payment: false, notes,
  });
  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success || parsed.data.amount !== amount || parsed.data.currency !== "INR" ||
    parsed.data.notes.organization !== actor.organizationId || parsed.data.notes.actor !== actor.id ||
    parsed.data.notes.plan !== input.plan || parsed.data.notes.period !== input.period) {
    throw new ApiError("Razorpay returned an unexpected test order.", 502);
  }
  return { mode: "razorpay_test" as const, orderId: parsed.data.id, keyId: config.keyId, amount, currency: "INR" as const, ...input };
}

export function validPaymentSignature(orderId: string, paymentId: string, signature: string, secret: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export async function verifyDemoCheckout(actor: Actor, input: z.infer<typeof verifyInput>, config = razorpayTestConfig()) {
  if (!config) throw new ApiError("Razorpay Test Mode is not configured.", 503);
  if (!validPaymentSignature(input.orderId, input.paymentId, input.signature, config.secret)) {
    throw new ApiError("Invalid test payment signature.", 400);
  }
  const [orderResult, paymentResult] = await Promise.all([
    razorpayRequest(config, `orders/${input.orderId}`),
    razorpayRequest(config, `payments/${input.paymentId}`),
  ]);
  const order = orderSchema.safeParse(orderResult);
  const payment = paymentSchema.safeParse(paymentResult);
  if (!order.success || !payment.success) throw new ApiError("Unexpected Razorpay test payment details.", 502);
  const details = order.data;
  if (details.notes.organization !== actor.organizationId || details.notes.actor !== actor.id) {
    throw new ApiError("This test order does not belong to your account.", 403);
  }
  const expected = subscriptionAmountPaise(details.notes.plan, details.notes.period);
  if (details.id !== input.orderId || payment.data.id !== input.paymentId || payment.data.order_id !== details.id ||
      details.amount !== expected || payment.data.amount !== expected || details.currency !== "INR" || payment.data.currency !== "INR") {
    throw new ApiError("Test payment does not match the order.", 400);
  }
  if (payment.data.status !== "captured" || details.status !== "paid" || details.amount_paid !== expected || payment.data.amount_refunded !== 0) {
    throw new ApiError("Test payment is not fully captured. Check its status in the Razorpay Test dashboard.", 409);
  }
  return { mode: "razorpay_test", verified: true, amount: expected, currency: "INR", plan: details.notes.plan, period: details.notes.period, orderId: details.id, paymentId: payment.data.id };
}
