"use client";

import { useState, type PointerEvent } from "react";
import { Check, CreditCard, Sparkles } from "lucide-react";
import "./SubscriptionPlans.css";

const plans = [
  { id: "starter", name: "Starter", description: "For getting your team started", price: 0, features: ["Contact & company management", "Leads & follow-ups", "Daily activity logs"] },
  { id: "plus", name: "Plus", description: "For teams ready to grow", price: 1499, features: ["Everything in Starter", "Sales pipeline & campaigns", "Bulk data import", "Reports & team insights"] },
  { id: "team", name: "Team", description: "For your entire organization", price: 3499, features: ["Everything in Plus", "Department workspaces", "Roles & reporting hierarchy", "Priority support"] },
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
  const [yearly, setYearly] = useState(false);
  const [selected, setSelected] = useState("plus");
  const selectedPlan = plans.find(plan => plan.id === selected)!;

  return (
    <section className="subscription-section" aria-labelledby="subscription-title">
      <div className="subscription-eyebrow"><CreditCard size={14} aria-hidden="true" />Subscription</div>
      <header className="subscription-header">
        <h1 id="subscription-title">Pick your plan</h1>
        <p>A little more room for every stage of your business.</p>
        <div className="subscription-billing">
          <div className="subscription-toggle" role="group" aria-label="Billing period">
            <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>Monthly</button>
            <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>Yearly</button>
          </div>
          <span className="subscription-saving">Save 20%</span>
        </div>
      </header>

      <div className="subscription-grid">
        {plans.map(plan => {
          const active = selected === plan.id;
          const price = yearly ? Math.round(plan.price * 0.8) : plan.price;
          return (
            <article key={plan.id} className={`subscription-card ${active ? "subscription-selected" : ""}`} onPointerMove={tilt} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
              {plan.id === "plus" && <span className="subscription-popular"><Sparkles size={12} aria-hidden="true" />Popular</span>}
              <h2>{plan.name}</h2>
              <p className="subscription-description">{plan.description}</p>
              <div className="subscription-price"><span>₹</span><strong>{price.toLocaleString("en-IN")}</strong><span>/ month</span></div>
              <p className="subscription-billed">{plan.price === 0 ? "Free forever" : yearly ? `₹${(price * 12).toLocaleString("en-IN")} billed yearly` : "Billed monthly"}</p>
              <ul className="subscription-features">
                {plan.features.map(feature => <li key={feature}><span className="subscription-check"><Check size={10} strokeWidth={3} aria-hidden="true" /></span>{feature}</li>)}
              </ul>
              <button type="button" className="subscription-choose" aria-pressed={active} aria-label={`Preview ${plan.name} plan`} onClick={() => setSelected(plan.id)}>
                {active && <Check size={16} aria-hidden="true" />}{active ? "Selected" : "Preview plan"}
              </button>
            </article>
          );
        })}
      </div>

      <footer className="subscription-footer">
        <p role="status">Previewing {selectedPlan.name} · {yearly ? "Yearly" : "Monthly"}</p>
        <span>Design preview · Sample pricing and features. Plan selection does not activate a subscription.</span>
      </footer>
    </section>
  );
}
