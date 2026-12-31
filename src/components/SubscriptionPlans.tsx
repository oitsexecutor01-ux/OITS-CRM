"use client";

import { useRef, useState, type PointerEvent } from "react";
import { Check, CreditCard, ExternalLink, FileText, Printer, Receipt, ShieldCheck, Sparkles } from "lucide-react";
import { Modal } from "@/components/Modal";
import { SUBSCRIPTION_PRICES, subscriptionAmountPaise, type PaidPlan, type SubscriptionPlan } from "@/lib/subscription-pricing";
import { demoRazorpayKeyId, openSubscriptionCheckout, type CheckoutOrder, type PaymentResult } from "@/lib/razorpay-checkout-client";
import "./SubscriptionPlans.css";

import { planLimits, quotaFeatures } from "@/lib/subscription-limits";

const plans = [
  {
    id: "starter",
    name: "Starter",
    description: "For small teams getting started",
    ...SUBSCRIPTION_PRICES.starter,
    features: [
      ...quotaFeatures("starter"), "Excel and CSV bulk import", "Daily activity logs",
    ],
  },
  {
    id: "plus",
    name: "Plus",
    description: "For growing sales teams",
    ...SUBSCRIPTION_PRICES.plus,
    features: [
      "Everything in Starter",
      ...quotaFeatures("plus"),
      "WhatsApp Shared Inbox",
      "Sales and team activity reports",
    ],
  },
  {
    id: "team",
    name: "Team",
    description: "For teams across departments",
    ...SUBSCRIPTION_PRICES.team,
    features: [
      "Everything in Plus",
      "Unlimited users, CRM records, campaigns and call minutes",
      "Department teams and reporting hierarchy",
      "Custom Read, Write, and Delete permissions",
      "Group voice and video calls",
      "Company-wide reports with staff and branch filters",
    ],
  },
] as const;

const PLAN_DETAILS: Record<
  SubscriptionPlan,
  {
    bestFor: string;
    sections: { heading: string; items: string[] }[];
  }
> = {
  starter: {
    bestFor: "Solo founders or small 2–3 member teams getting started with core CRM workflows.",
    sections: [
      {
        heading: "Quotas & Capacity",
        items: [
          `Up to ${planLimits.starter.User} users (active + invited)`,
          `${planLimits.starter.DataRecord} Data records`,
          `${planLimits.starter.Campaign} active campaigns (${planLimits.starter.CampaignMember} records per campaign)`,
          `${planLimits.starter.Lead} active leads, ${planLimits.starter.Enquiry} active enquiries, ${planLimits.starter.Client} clients`,
          `${planLimits.starter.FollowUp} pending follow-ups & ${planLimits.starter.StaffTask} open staff tasks`,
        ],
      },
      {
        heading: "Included Features",
        items: [
          "1 company workspace with company branding & storage",
          "Excel & CSV bulk data import",
          "Daily activity logs & attendance tracking",
          `1-to-1 voice calls (${planLimits.starter.audio} min/month) & video calls (${planLimits.starter.video} min/month)`,
        ],
      },
    ],
  },
  plus: {
    bestFor: "Growing sales teams that need higher record capacity, WhatsApp Shared Inbox, and activity reports.",
    sections: [
      {
        heading: "Quotas & Capacity (10x Starter)",
        items: [
          `Up to ${planLimits.plus.User} users (active + invited)`,
          `${planLimits.plus.DataRecord} Data records`,
          `${planLimits.plus.Campaign} active campaigns (${planLimits.plus.CampaignMember} records per campaign)`,
          `${planLimits.plus.Lead} active leads, ${planLimits.plus.Enquiry} active enquiries, ${planLimits.plus.Client} clients`,
          `${planLimits.plus.FollowUp} pending follow-ups & ${planLimits.plus.StaffTask} open staff tasks`,
        ],
      },
      {
        heading: "Included Features",
        items: [
          "Everything in Starter",
          "WhatsApp Shared Inbox for team customer messaging",
          "Sales and team activity reports",
          `1-to-1 voice calls (${planLimits.plus.audio} min/month) & video calls (${planLimits.plus.video} min/month)`,
        ],
      },
    ],
  },
  team: {
    bestFor: "Multi-department organizations needing unlimited capacity, reporting trees, group calls, and custom permissions.",
    sections: [
      {
        heading: "Unlimited Capacity",
        items: [
          "Unlimited users, Data records, campaigns, and records per campaign",
          "Unlimited leads, enquiries, clients, follow-ups, and staff tasks",
          "Unlimited 1-to-1 and group voice & video call minutes",
        ],
      },
      {
        heading: "Advanced Team & Governance",
        items: [
          "Everything in Plus",
          "Department teams & multi-level reporting hierarchy (Tree view)",
          "Custom Read, Write, and Delete permissions per staff member",
          "Group voice and video calls",
          "Company-wide reports with staff and branch filters",
        ],
      },
    ],
  },
};

export interface SubscriptionBill {
  id: string;
  plan: string;
  billingPeriod: string;
  amountPaise: number;
  currency: string;
  status: string;
  verified: boolean;
  provider: string;
  orderId: string | null;
  paymentId: string | null;
  invoiceRef: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

function formatAmount(paise: number) { return `₹${(paise / 100).toLocaleString("en-IN")}`; }

function formatBillDate(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

function formatBillDateTime(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

async function postCheckout<T>(path: string, input: object): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Unable to complete demo checkout.");
  return data as T;
}

function tilt(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const card = event.currentTarget;
  const bounds = card.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  card.style.setProperty("--rotate-x", `${(0.5 - y) * 9}deg`);
  card.style.setProperty("--rotate-y", `${(x - 0.5) * 9}deg`);
  card.style.setProperty("--glow-x", `${x * 100}%`);
  card.style.setProperty("--glow-y", `${y * 100}%`);
}

function resetTilt(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.setProperty("--rotate-x", "0deg");
  event.currentTarget.style.setProperty("--rotate-y", "0deg");
}

export function SubscriptionPlans({
  initialPlan = "starter",
  paymentStatus,
  checkoutPrefill,
  organizationName = "",
  initialBills = [],
}: {
  initialPlan?: SubscriptionPlan;
  paymentStatus: "configured" | "missing" | "invalid";
  checkoutPrefill?: { name: string; email: string };
  organizationName?: string;
  initialBills?: SubscriptionBill[];
}) {
  const [yearly, setYearly] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<SubscriptionPlan>(initialPlan);
  const [selected, setSelected] = useState<SubscriptionPlan>(initialPlan);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pendingVerification, setPendingVerification] = useState<PaymentResult | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailPlan, setDetailPlan] = useState<SubscriptionPlan | null>(null);
  const [bills, setBills] = useState<SubscriptionBill[]>(initialBills);
  const [activeBill, setActiveBill] = useState<SubscriptionBill | null>(null);
  const locked = useRef(false);

  function unlock() { locked.current = false; setBusy(false); }

  async function refreshBills() {
    try {
      const response = await fetch("/api/subscription/bills", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json().catch(() => null);
      if (Array.isArray(data?.bills)) setBills(data.bills);
    } catch {
      // Keep existing bills list on transient network error.
    }
  }

  async function activatePlan(plan: SubscriptionPlan, paymentMeta?: { period: "monthly" | "yearly"; paymentId?: string; amountPaise?: number }) {
    await postCheckout<{ plan: SubscriptionPlan }>("/api/subscription/plan", { plan, ...paymentMeta });
    showActivePlan(plan);
    if (plan !== "starter") void refreshBills();
  }

  function showActivePlan(plan: SubscriptionPlan) {
    setCurrentPlan(plan);
    setSelected(plan);
    window.dispatchEvent(new Event("oits:workspace-updated"));
  }

  async function verifyPayment(result: PaymentResult, plan: PaidPlan) {
    setNotice("");
    setError("");
    if (!result.razorpay_order_id || !result.razorpay_signature) {
      setError("Missing order signature for server verification.");
      unlock();
      return;
    }
    setPendingVerification(result);
    try {
      const verified = await postCheckout<{ verified: boolean; plan: PaidPlan; amount: number; paymentId: string }>("/api/subscription/verify", {
        orderId: result.razorpay_order_id, paymentId: result.razorpay_payment_id, signature: result.razorpay_signature,
      });
      if (!verified.verified) throw new Error("Test payment could not be verified.");
      showActivePlan(verified.plan);
      setPendingVerification(null);
      setNotice(`Razorpay test payment verified · ${formatAmount(verified.amount)} · ${verified.paymentId}. Active plan updated to ${plans.find(p => p.id === plan)?.name}.`);
      void refreshBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to verify test payment.");
    } finally { unlock(); }
  }

  async function startCheckout(plan: PaidPlan) {
    if (locked.current || pendingVerification || paymentStatus === "invalid") return;
    locked.current = true;
    setBusy(true);
    setSelected(plan);
    setError("");
    setNotice("");
    const period = yearly ? "yearly" : "monthly";
    try {
      const order: CheckoutOrder = paymentStatus === "configured"
        ? await postCheckout<CheckoutOrder>("/api/subscription/checkout", { plan, period })
        : {
            mode: "razorpay_test",
            amount: subscriptionAmountPaise(plan, period),
            plan,
            period,
            currency: "INR",
            keyId: demoRazorpayKeyId(),
          };
      let completed = false;
      await openSubscriptionCheckout(order, {
        prefill: { name: checkoutPrefill?.name ?? "", email: checkoutPrefill?.email ?? "" },
        theme: { color: "#4f46e5" },
        handler: result => {
          completed = true;
          if (order.orderId) {
            void verifyPayment(result, plan);
          } else {
            void activatePlan(plan, { period, paymentId: result.razorpay_payment_id, amountPaise: order.amount })
              .then(() => {
                setNotice(`Razorpay demo payment completed · ${formatAmount(order.amount)} · ${result.razorpay_payment_id}. Active plan updated to ${plans.find(p => p.id === plan)?.name}.`);
              })
              .catch(err => setError(err instanceof Error ? err.message : "Payment succeeded, but unable to update plan."))
              .finally(() => unlock());
          }
        },
        modal: { ondismiss: () => {
          if (!completed) { setNotice("Test checkout cancelled."); unlock(); }
        } },
      }, () => setError("Test payment failed. You may retry in Razorpay or close checkout."));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open demo checkout.");
      unlock();
    }
  }

  const selectedPlan = plans.find(plan => plan.id === selected)!;
  const officialCheckout = paymentStatus === "configured";

  return (
    <section className="subscription-section" aria-labelledby="subscription-title">
      <div className="subscription-eyebrow"><CreditCard size={14} aria-hidden="true" />Subscription <span className="subscription-test-label">Demo payments</span></div>
      <header className="subscription-header">
        <h1 id="subscription-title">Choose your CRM plan</h1>
        <p>Manage your sales pipeline, follow-ups, and team activity in one place.</p>
        <div className="subscription-billing">
          <div className="subscription-toggle" role="group" aria-label="Billing period">
            <button type="button" disabled={busy} aria-pressed={!yearly} onClick={() => setYearly(false)}>Monthly</button>
            <button type="button" disabled={busy} aria-pressed={yearly} onClick={() => setYearly(true)}>Yearly</button>
          </div>
          {yearly && <span className="subscription-saving">2 months free</span>}
        </div>
      </header>

      <div className="subscription-provider" aria-label="Razorpay payment integration">
        <span className="subscription-provider-icon"><ShieldCheck size={22} aria-hidden="true" /></span>
        <div className="subscription-provider-info">
          <div className="subscription-provider-title"><strong>{paymentStatus === "missing" ? "Razorpay Test Checkout" : "Razorpay Checkout"}</strong><span className="subscription-provider-status" data-ready={paymentStatus !== "invalid"}>{officialCheckout ? "Test keys configured" : paymentStatus === "invalid" ? "Check configuration" : "Demo mode"}</span></div>
          <p>{paymentStatus === "invalid" ? "The platform administrator must configure both Test Mode keys. Live keys are not accepted." : "Official Razorpay Test Mode checkout opens when you select a paid plan. No real charges."}</p>
        </div>
        {paymentStatus === "invalid" && <a className="subscription-provider-link" href="https://dashboard.razorpay.com/" target="_blank" rel="noopener noreferrer">Razorpay Dashboard <ExternalLink size={13} aria-hidden="true" /></a>}
      </div>

      <div className="subscription-grid">
        {plans.map(plan => {
          const active = selected === plan.id;
          const isCurrent = currentPlan === plan.id;
          const price = yearly ? plan.yearly : plan.monthly;
          return (
            <article id={plan.id} key={plan.id} className={`subscription-card ${active || isCurrent ? "subscription-selected" : ""}`} onPointerMove={tilt} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
              {isCurrent ? <span className="subscription-popular"><Check size={12} aria-hidden="true" />Current plan</span> : plan.id === "plus" && <span className="subscription-popular"><Sparkles size={12} aria-hidden="true" />Popular</span>}
              <h2>{plan.name}</h2>
              <p className="subscription-description">{plan.description}</p>
              <div className="subscription-price">
                {price === 0 ? "Free" : `₹${price.toLocaleString("en-IN")} / ${yearly ? "year" : "month"}`}
              </div>
              <ul className="subscription-features">
                {plan.features.map(feature => <li key={feature}><span className="subscription-check"><Check size={10} strokeWidth={2.6} aria-hidden="true" /></span>{feature}</li>)}
              </ul>
              <button type="button" className="subscription-choose" aria-pressed={active} disabled={busy || !!pendingVerification || (plan.id !== "starter" && paymentStatus === "invalid")} onClick={() => {
                if (plan.id === "starter") {
                  if (locked.current) return;
                  locked.current = true;
                  setBusy(true);
                  setError("");
                  void activatePlan("starter")
                    .then(() => setNotice("Active plan updated to Starter (Free)."))
                    .catch(err => setError(err instanceof Error ? err.message : "Unable to switch plan."))
                    .finally(() => unlock());
                }
                else void startCheckout(plan.id);
              }}>
                {plan.id === "starter" ? <Check size={16} aria-hidden="true" /> : <CreditCard size={15} aria-hidden="true" />}
                {plan.id === "starter" ? (isCurrent ? "Current Plan · Starter" : "Switch to Starter") : busy && active ? "Processing…" : paymentStatus === "invalid" ? "Checkout unavailable" : `${officialCheckout ? "Pay with Razorpay" : "Demo Pay"} · ₹${price.toLocaleString("en-IN")}`}
              </button>
              <button
                type="button"
                onClick={() => setDetailPlan(plan.id)}
                className="mt-2.5 w-full text-center text-xs font-semibold text-indigo-600 underline underline-offset-4 hover:text-indigo-700"
              >
                View details
              </button>
            </article>
          );
        })}
      </div>

      <footer className="subscription-footer">
        <p role="status">Current plan: {plans.find(p => p.id === currentPlan)?.name} · Previewing {selectedPlan.name} ({yearly ? "Yearly" : "Monthly"})</p>
        <span>Demo payments only. No real money is charged.</span>
        <button
          type="button"
          onClick={() => setDetailsOpen(true)}
          className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 underline underline-offset-4 hover:text-indigo-700"
        >
          View details
        </button>
        {notice && <p role="status" className="subscription-payment-notice">{notice}</p>}
        {error && <p role="alert" className="subscription-payment-error">{error}</p>}
        {pendingVerification && selected !== "starter" && <button type="button" className="subscription-choose subscription-retry" disabled={busy} onClick={() => { if (locked.current) return; locked.current = true; setBusy(true); void verifyPayment(pendingVerification, selected); }}>Check Test Payment Again</button>}
      </footer>

      <section aria-labelledby="subscription-bills-heading" className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h2 id="subscription-bills-heading" className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Receipt className="h-5 w-5 text-indigo-600" aria-hidden="true" />
              Subscription Bills &amp; Payment History
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Every subscription payment generates a bill below with your plan, period, and payment reference.
            </p>
          </div>
          {bills.length > 0 && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {bills.length} {bills.length === 1 ? "Bill" : "Bills"}
            </span>
          )}
        </div>

        {bills.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No subscription bills generated yet. Complete a paid plan checkout above to generate your first bill.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {bills.map((bill) => {
              const planLabel = plans.find((p) => p.id === bill.plan)?.name ?? bill.plan;
              const periodLabel = bill.billingPeriod === "yearly" ? "Yearly" : "Monthly";
              const billRef = bill.invoiceRef || bill.orderId || bill.id.slice(-10).toUpperCase();
              return (
                <li key={bill.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {planLabel} Plan · {periodLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <Check size={12} aria-hidden="true" />
                        {bill.verified ? "Paid & Verified" : "Paid"}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                        {billRef}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      You have paid <strong className="text-slate-900">{formatAmount(bill.amountPaise)}</strong> for{" "}
                      <strong className="text-slate-900">{planLabel}</strong> ({periodLabel})
                      {bill.periodStart && bill.periodEnd
                        ? ` · Valid ${formatBillDate(bill.periodStart)} – ${formatBillDate(bill.periodEnd)}`
                        : ""}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Paid on {formatBillDateTime(bill.verifiedAt || bill.createdAt)}
                      {bill.paymentId ? ` · Payment ID: ${bill.paymentId}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-base font-bold text-slate-900 sm:mr-2">{formatAmount(bill.amountPaise)}</span>
                    <button
                      type="button"
                      onClick={() => setActiveBill(bill)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <FileText size={14} aria-hidden="true" />
                      View Bill
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal
        open={Boolean(activeBill)}
        onClose={() => setActiveBill(null)}
        title="Subscription Bill & Receipt"
        subtitle={activeBill ? `Invoice ${activeBill.invoiceRef || activeBill.orderId || activeBill.id}` : undefined}
        maxWidth="lg"
      >
        {activeBill && (() => {
          const planLabel = plans.find((p) => p.id === activeBill.plan)?.name ?? activeBill.plan;
          const periodLabel = activeBill.billingPeriod === "yearly" ? "Yearly" : "Monthly";
          const billRef = activeBill.invoiceRef || activeBill.orderId || activeBill.id.slice(-10).toUpperCase();
          return (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Payment Confirmed</p>
                  <p className="text-sm font-bold text-emerald-950">
                    You have paid {formatAmount(activeBill.amountPaise)} for {planLabel} ({periodLabel})
                  </p>
                </div>
                <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white">
                  {activeBill.verified ? "VERIFIED" : "PAID"}
                </span>
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-200 p-4 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-slate-500">Billed To</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{organizationName || "Organization"}</p>
                  {checkoutPrefill?.name && <p className="text-slate-600">{checkoutPrefill.name}</p>}
                  {checkoutPrefill?.email && <p className="text-slate-600">{checkoutPrefill.email}</p>}
                </div>
                <div className="sm:text-right">
                  <p className="text-slate-500">Invoice / Bill No.</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900">{billRef}</p>
                  <p className="mt-1 text-slate-500">Paid On: {formatBillDateTime(activeBill.verifiedAt || activeBill.createdAt)}</p>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-3 font-semibold">Subscription Item</th>
                      <th className="p-3 font-semibold">Validity Period</th>
                      <th className="p-3 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="p-3">
                        <p className="font-semibold text-slate-900">OITS CRM — {planLabel} Plan ({periodLabel})</p>
                        <p className="text-slate-500">
                          {activeBill.paymentId ? `Payment ID: ${activeBill.paymentId}` : `Provider: ${activeBill.provider}`}
                        </p>
                      </td>
                      <td className="p-3 text-slate-700">
                        {activeBill.periodStart && activeBill.periodEnd
                          ? `${formatBillDate(activeBill.periodStart)} – ${formatBillDate(activeBill.periodEnd)}`
                          : periodLabel}
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900">
                        {formatAmount(activeBill.amountPaise)}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot className="bg-slate-50">
                    <tr>
                      <td colSpan={2} className="p-3 text-right font-semibold text-slate-700">Total Paid ({activeBill.currency})</td>
                      <td className="p-3 text-right text-sm font-bold text-slate-900">{formatAmount(activeBill.amountPaise)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Printer size={14} aria-hidden="true" />
                  Print Bill
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title="Plan Comparison & Full Details"
        subtitle="Compare limits, modules, and permissions across Starter, Plus, and Team"
        maxWidth="2xl"
      >
        <div className="space-y-5 text-sm">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="p-3 font-semibold">Feature / Limit</th>
                  <th className="p-3 font-semibold">Starter (Free)</th>
                  <th className="p-3 font-semibold text-indigo-700">Plus (₹299/mo)</th>
                  <th className="p-3 font-semibold text-emerald-700">Team (₹499/mo)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr><td className="p-3 font-medium">Yearly pricing (2 months free)</td><td className="p-3">Free</td><td className="p-3">₹2,990 / year</td><td className="p-3">₹4,990 / year</td></tr>
                <tr><td className="p-3 font-medium">Users (active &amp; invited)</td><td className="p-3">Up to {planLimits.starter.User}</td><td className="p-3">Up to {planLimits.plus.User}</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Data records</td><td className="p-3">{planLimits.starter.DataRecord}</td><td className="p-3">{planLimits.plus.DataRecord}</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Active campaigns</td><td className="p-3">{planLimits.starter.Campaign} ({planLimits.starter.CampaignMember} records/campaign)</td><td className="p-3">{planLimits.plus.Campaign} ({planLimits.plus.CampaignMember} records/campaign)</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Active leads</td><td className="p-3">{planLimits.starter.Lead}</td><td className="p-3">{planLimits.plus.Lead}</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Active enquiries</td><td className="p-3">{planLimits.starter.Enquiry}</td><td className="p-3">{planLimits.plus.Enquiry}</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Clients</td><td className="p-3">{planLimits.starter.Client}</td><td className="p-3">{planLimits.plus.Client}</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Pending follow-ups &amp; open tasks</td><td className="p-3">{planLimits.starter.FollowUp} / {planLimits.starter.StaffTask}</td><td className="p-3">{planLimits.plus.FollowUp} / {planLimits.plus.StaffTask}</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">1-to-1 voice &amp; video calls</td><td className="p-3">{planLimits.starter.audio} min / {planLimits.starter.video} min</td><td className="p-3">{planLimits.plus.audio} min / {planLimits.plus.video} min</td><td className="p-3 font-semibold text-emerald-700">Unlimited</td></tr>
                <tr><td className="p-3 font-medium">Excel &amp; CSV bulk import</td><td className="p-3">Included</td><td className="p-3">Included</td><td className="p-3">Included</td></tr>
                <tr><td className="p-3 font-medium">Daily activity logs</td><td className="p-3">Included</td><td className="p-3">Included</td><td className="p-3">Included</td></tr>
                <tr><td className="p-3 font-medium">WhatsApp Shared Inbox</td><td className="p-3 text-slate-400">—</td><td className="p-3 font-medium text-indigo-700">Included</td><td className="p-3 font-medium text-emerald-700">Included</td></tr>
                <tr><td className="p-3 font-medium">Sales &amp; team activity reports</td><td className="p-3 text-slate-400">—</td><td className="p-3 font-medium text-indigo-700">Included</td><td className="p-3 font-medium text-emerald-700">Company-wide + branch filters</td></tr>
                <tr><td className="p-3 font-medium">Group voice &amp; video calls</td><td className="p-3 text-slate-400">—</td><td className="p-3 text-slate-400">—</td><td className="p-3 font-medium text-emerald-700">Included</td></tr>
                <tr><td className="p-3 font-medium">Departments &amp; reporting hierarchy</td><td className="p-3 text-slate-400">—</td><td className="p-3 text-slate-400">—</td><td className="p-3 font-medium text-emerald-700">Included</td></tr>
                <tr><td className="p-3 font-medium">Custom Read/Write/Delete permissions</td><td className="p-3 text-slate-400">—</td><td className="p-3 text-slate-400">—</td><td className="p-3 font-medium text-emerald-700">Included</td></tr>
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="font-semibold text-slate-900">Starter — Best for trial</p>
              <p className="mt-1 text-xs text-slate-600">Ideal for solo founders or small 2–3 member teams testing the CRM workflow with core Data, Leads, Follow-ups, and Daily Logs.</p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
              <p className="font-semibold text-indigo-900">Plus — Best for sales teams</p>
              <p className="mt-1 text-xs text-indigo-800">Unlocks 10x higher record quotas, WhatsApp Shared Inbox, Sales &amp; Activity Reports, and 5x more 1-to-1 call minutes.</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="font-semibold text-emerald-900">Team — Best for scale</p>
              <p className="mt-1 text-xs text-emerald-800">Removes all record/user/call limits and adds departments, reporting trees, group calls, branch reports, and granular permissions.</p>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!detailPlan}
        onClose={() => setDetailPlan(null)}
        title={detailPlan ? `${plans.find(p => p.id === detailPlan)?.name} Plan — Full Details` : ""}
        subtitle={detailPlan ? plans.find(p => p.id === detailPlan)?.description : undefined}
        maxWidth="lg"
      >
        {detailPlan && (() => {
          const planObj = plans.find(p => p.id === detailPlan)!;
          const info = PLAN_DETAILS[detailPlan];
          return (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pricing</p>
                  <p className="text-base font-bold text-slate-900">
                    {planObj.monthly === 0
                      ? "Free"
                      : `₹${planObj.monthly.toLocaleString("en-IN")} / month · ₹${planObj.yearly.toLocaleString("en-IN")} / year`}
                  </p>
                </div>
                {currentPlan === detailPlan && (
                  <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700">
                    Current plan
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-600">
                <strong className="text-slate-900">Best for:</strong> {info.bestFor}
              </p>

              <div className="space-y-3">
                {info.sections.map(section => (
                  <div key={section.heading} className="rounded-xl border border-slate-200 p-3.5">
                    <h4 className="font-semibold text-slate-900">{section.heading}</h4>
                    <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
                      {section.items.map(item => (
                        <li key={item} className="flex items-start gap-2">
                          <Check size={14} className="mt-0.5 shrink-0 text-indigo-600" aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </Modal>
    </section>
  );
}
