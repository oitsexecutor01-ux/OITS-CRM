"use client";

import { useState, type PointerEvent } from "react";
import { Check, CreditCard, Sparkles } from "lucide-react";
import "./SubscriptionPlans.css";

const plans = [
  {
    id: "starter",
    name: "Starter",
    description: "For small teams getting started",
    monthlyPrice: 0,
    yearlyPrice: 0,
    features: [
      "1 company workspace and up to 3 users",
      "50 Data records",
      "10 active campaigns, up to 50 records each",
      "30 active leads, 20 active enquiries, and 10 clients",
      "Excel and CSV bulk import",
      "30 pending follow-ups and 30 open staff tasks",
      "Daily activity logs",
      "1-to-1 voice calls · 60 min/month",
      "1-to-1 video calls · 30 min/month",
    ],
  },
  {
    id: "plus",
    name: "Plus",
    description: "For growing sales teams",
    monthlyPrice: 299,
    yearlyPrice: 2990,
    features: [
      "Everything in Starter",
      "Higher limits for users, records, and campaigns",
      "WhatsApp Shared Inbox",
      "Sales and team activity reports",
      "More 1-to-1 voice and video call minutes",
    ],
  },
  {
    id: "team",
    name: "Team",
    description: "For teams across departments",
    monthlyPrice: 499,
    yearlyPrice: 4990,
    features: [
      "Everything in Plus",
      "Department teams and reporting hierarchy",
      "Custom Read, Write, and Delete permissions",
      "Group voice and video calls",
      "Company-wide reports with staff and branch filters",
    ],
  },
];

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

export function SubscriptionPlans() {
  const [billingPeriod, setBillingPeriod] = useState<"Monthly" | "Yearly">("Monthly");
  const [selected, setSelected] = useState("plus");
  const selectedPlan = plans.find(plan => plan.id === selected)!;
  const yearly = billingPeriod === "Yearly";

  return (
    <section className="subscription-section" aria-labelledby="subscription-title">
      <div className="subscription-eyebrow"><CreditCard size={14} aria-hidden="true" />Subscription</div>
      <header className="subscription-header">
        <h1 id="subscription-title">Choose your CRM plan</h1>
        <p>Manage your sales pipeline, follow-ups, and team activity in one place.</p>
        <div className="subscription-toggle" role="group" aria-label="Billing period">
          <button type="button" aria-pressed={billingPeriod === "Monthly"} onClick={() => setBillingPeriod("Monthly")}>Monthly</button>
          <button type="button" aria-pressed={billingPeriod === "Yearly"} onClick={() => setBillingPeriod("Yearly")}>Yearly</button>
        </div>
      </header>

      <div className="subscription-grid">
        {plans.map(plan => {
          const active = selected === plan.id;
          const price = yearly ? plan.yearlyPrice : plan.monthlyPrice;
          return (
            <article key={plan.id} className={`subscription-card ${active ? "subscription-selected" : ""}`} onPointerMove={tilt} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
              {plan.id === "plus" && <span className="subscription-popular"><Sparkles size={12} aria-hidden="true" />Popular</span>}
              <h2>{plan.name}</h2>
              <p className="subscription-description">{plan.description}</p>
              <p className="subscription-pricing">
                {price === 0 ? "Free" : `₹${price.toLocaleString("en-IN")} / ${yearly ? "year" : "month"}`}
                {yearly && price > 0 && <span className="subscription-saving">2 months free</span>}
              </p>
              <ul className="subscription-features">
                {plan.features.map(feature => <li key={feature}><span className="subscription-check"><Check size={10} strokeWidth={3} aria-hidden="true" /></span>{feature}</li>)}
              </ul>
              <button type="button" className="subscription-choose" aria-pressed={active} aria-label={`Preview ${plan.name} plan`} onClick={() => setSelected(plan.id)}>
                {active && <Check size={16} aria-hidden="true" />}{active ? `Previewing ${plan.name}` : `Preview ${plan.name}`}
              </button>
            </article>
          );
        })}
      </div>

      <footer className="subscription-footer">
        <p role="status">{selectedPlan.name} plan preview · {billingPeriod}</p>
        <span>Monthly OITS Chat voice and video minutes are shared across your workspace.</span>
      </footer>
    </section>
  );
}
