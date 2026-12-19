import type { PaidPlan, BillingPeriod } from "./subscription-pricing";

export type PaymentResult = { razorpay_order_id?: string; razorpay_payment_id: string; razorpay_signature?: string };
export type CheckoutOrder = { mode: "razorpay_test"; amount: number; plan: PaidPlan; period: BillingPeriod; currency: "INR"; orderId?: string; keyId: string };
type RazorpayCheckout = {
  open(): void;
  on(event: "payment.failed", callback: () => void): void;
};
type CheckoutOptions = {
  key: string; amount: number; currency: string; name: string; description: string; order_id?: string;
  prefill?: { name: string; email: string };
  theme?: { color: string };
  handler: (result: PaymentResult) => void; modal: { ondismiss: () => void };
};

export function demoRazorpayKeyId() {
  const configured = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim();
  return configured?.startsWith("rzp_test_") ? configured : "rzp_test_TAwmU8DgG4NUPu";
}
type RazorpayWindow = Window & { Razorpay?: new (options: CheckoutOptions) => RazorpayCheckout };

let checkoutScript: Promise<NonNullable<RazorpayWindow["Razorpay"]>> | undefined;
function loadRazorpay() {
  const existing = (window as RazorpayWindow).Razorpay;
  if (existing) return Promise.resolve(existing);
  if (!checkoutScript) {
    checkoutScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      const fail = () => { clearTimeout(timer); script.remove(); checkoutScript = undefined; reject(new Error("Unable to load Razorpay Test Checkout.")); };
      const timer = setTimeout(fail, 12000);
      script.onerror = fail;
      script.onload = () => {
        const Checkout = (window as RazorpayWindow).Razorpay;
        if (!Checkout) { fail(); return; }
        clearTimeout(timer);
        resolve(Checkout);
      };
      document.head.appendChild(script);
    });
  }
  return checkoutScript;
}

export async function openSubscriptionCheckout(
  order: CheckoutOrder,
  options: Pick<CheckoutOptions, "prefill" | "theme" | "handler" | "modal">,
  onFailure: () => void,
) {
  if (order.mode !== "razorpay_test" || !order.keyId?.startsWith("rzp_test_")) {
    throw new Error("Razorpay Test Mode is required.");
  }
  const Razorpay = await loadRazorpay();
  const checkout = new Razorpay({
    key: order.keyId,
    ...(order.orderId ? { order_id: order.orderId } : {}),
    amount: order.amount,
    currency: order.currency,
    name: "OITS CRM",
    description: `${order.plan === "plus" ? "Plus" : "Team"} · ${order.period} subscription test payment`,
    ...options,
  });
  checkout.on("payment.failed", onFailure);
  checkout.open();
}
