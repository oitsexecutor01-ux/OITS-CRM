"use client";

import { useState } from "react";
import { CreditCard, History, Receipt, ShieldAlert, CalendarClock } from "lucide-react";

export type PaymentRecord = {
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
  createdAt: string | null;
};

export type AuditLogRecord = {
  id: string;
  changeSource: string;
  actorType: string;
  actorEmail: string;
  actorId: string | null;
  fieldChanged: string;
  oldValue: string;
  newValue: string;
  reason: string;
  paymentId: string | null;
  createdAt: string | null;
};

export type BillingSummary = {
  paymentStatus: "paid" | "unpaid" | "past_due" | "refunded" | "free";
  paymentStatusLabel: string;
  latestInvoiceRef: string | null;
  latestVerifiedPayment: PaymentRecord | null;
  renewalStatus: "active" | "expiring_soon" | "expired" | "none";
  renewalLabel: string;
  daysUntilRenewal: number | null;
  isAdminOverride: boolean;
};

export type CompanyBillingFields = {
  id: string;
  subscriptionPlan: string;
  subscriptionBillingPeriod: string | null;
  subscriptionStartDate: string | null;
  subscriptionEndDate: string | null;
  subscriptionSource: string;
};

const formatDate = (value: string | null | undefined) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

const formatDateTime = (value: string | null | undefined) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
};

const toDateInput = (value: string | null | undefined) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
};

const formatCurrency = (amountPaise: number, currency = "INR") => {
  const amount = amountPaise / 100;
  if (currency === "INR") {
    return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: amount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
  }
  return `${currency} ${amount.toFixed(2)}`;
};

export function paymentBadgeClass(status: string) {
  switch (status) {
    case "paid":
      return "bg-emerald-500/15 text-emerald-700";
    case "past_due":
      return "bg-red-500/15 text-red-700";
    case "refunded":
      return "bg-rose-500/15 text-rose-700";
    case "unpaid":
      return "bg-amber-500/15 text-amber-800";
    default:
      return "bg-secondary text-muted-foreground";
  }
}

export function renewalBadgeClass(status: string) {
  switch (status) {
    case "expired":
      return "bg-red-500/15 text-red-700";
    case "expiring_soon":
      return "bg-amber-500/15 text-amber-800";
    case "active":
      return "bg-emerald-500/15 text-emerald-700";
    default:
      return "bg-secondary text-muted-foreground";
  }
}

export function sourceBadgeInfo(source: string): { label: string; className: string } {
  switch (source) {
    case "ADMIN_OVERRIDE":
      return { label: "Admin override", className: "bg-purple-500/15 text-purple-700" };
    case "VERIFIED_PAYMENT":
      return { label: "Verified payment", className: "bg-emerald-500/15 text-emerald-700" };
    case "SELF_SERVICE":
      return { label: "Self-service", className: "bg-blue-500/15 text-blue-700" };
    default:
      return { label: "Default", className: "bg-secondary text-muted-foreground" };
  }
}

function parseSnapshot(raw: string): Record<string, string | null> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string | null>) : null;
  } catch {
    return null;
  }
}

function renderAuditDiff(oldRaw: string, newRaw: string) {
  const oldSnap = parseSnapshot(oldRaw);
  const newSnap = parseSnapshot(newRaw);
  if (!oldSnap || !newSnap) {
    return <span className="text-xs text-muted-foreground">{oldRaw} → {newRaw}</span>;
  }
  const labels: Array<[string, string, (v: string | null) => string]> = [
    ["subscriptionPlan", "Plan", (v) => (v ? `${v[0].toUpperCase()}${v.slice(1)}` : "—")],
    ["subscriptionBillingPeriod", "Period", (v) => (v ? `${v[0].toUpperCase()}${v.slice(1)}` : "—")],
    ["subscriptionStartDate", "Start", formatDate],
    ["subscriptionEndDate", "End", formatDate],
  ];
  const diffs = labels.filter(([key]) => (oldSnap[key] ?? null) !== (newSnap[key] ?? null));
  if (!diffs.length) {
    return <span className="text-xs text-muted-foreground">No field values changed</span>;
  }
  return (
    <div className="space-y-1 text-xs">
      {diffs.map(([key, label, fmt]) => (
        <div key={key}>
          <span className="font-medium text-muted-foreground">{label}:</span>{" "}
          <span className="line-through opacity-70">{fmt(oldSnap[key] ?? null)}</span>
          {" → "}
          <span className="font-semibold text-foreground">{fmt(newSnap[key] ?? null)}</span>
        </div>
      ))}
    </div>
  );
}

const fieldClass = "rounded-xl border border-border bg-card px-3 py-2 text-sm";
const primaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:border-border disabled:bg-secondary disabled:text-muted-foreground disabled:shadow-none";

export function SubscriptionBillingSection({
  company,
  billing,
  payments,
  auditLogs,
  onSave,
}: {
  company: CompanyBillingFields;
  billing: BillingSummary;
  payments: PaymentRecord[];
  auditLogs: AuditLogRecord[];
  onSave: (payload: {
    subscriptionPlan: "starter" | "plus" | "team";
    subscriptionBillingPeriod: "monthly" | "yearly" | null;
    subscriptionStartDate: string | null;
    subscriptionEndDate: string | null;
    reason: string;
  }) => Promise<void>;
}) {
  const [planDraft, setPlanDraft] = useState<"starter" | "plus" | "team">(
    (company.subscriptionPlan === "plus" || company.subscriptionPlan === "team" ? company.subscriptionPlan : "starter")
  );
  const [periodDraft, setPeriodDraft] = useState<"" | "monthly" | "yearly">(
    company.subscriptionBillingPeriod === "monthly" || company.subscriptionBillingPeriod === "yearly"
      ? company.subscriptionBillingPeriod
      : ""
  );
  const [startDraft, setStartDraft] = useState(toDateInput(company.subscriptionStartDate));
  const [endDraft, setEndDraft] = useState(toDateInput(company.subscriptionEndDate));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const hasChanges =
    planDraft !== company.subscriptionPlan ||
    (periodDraft || null) !== (company.subscriptionBillingPeriod || null) ||
    (startDraft || "") !== toDateInput(company.subscriptionStartDate) ||
    (endDraft || "") !== toDateInput(company.subscriptionEndDate);

  const srcBadge = sourceBadgeInfo(company.subscriptionSource);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !hasChanges) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setError("Please enter a reason (at least 3 characters) for this admin override.");
      return;
    }
    if (startDraft && endDraft && endDraft < startDraft) {
      setError("Subscription end date cannot be earlier than the start date.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onSave({
        subscriptionPlan: planDraft,
        subscriptionBillingPeriod: periodDraft || null,
        subscriptionStartDate: startDraft || null,
        subscriptionEndDate: endDraft || null,
        reason: trimmedReason,
      });
      setReason("");
      setNotice("Subscription updated and logged as an admin override. No charge or refund was triggered.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update subscription.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 space-y-4 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <CreditCard size={18} className="text-primary" />
            Subscription & Billing
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Payment status is calculated strictly from verified payment records. Admin changes are recorded as overrides and never trigger charges or refunds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${paymentBadgeClass(billing.paymentStatus)}`}>
            Payment: {billing.paymentStatusLabel}
          </span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${renewalBadgeClass(billing.renewalStatus)}`}>
            {billing.renewalLabel}
          </span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${srcBadge.className}`}>
            {srcBadge.label}
          </span>
        </div>
      </div>

      <div className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-3 text-xs sm:grid-cols-4">
        <div>
          <p className="text-muted-foreground">Current plan</p>
          <p className="mt-0.5 font-semibold capitalize">{company.subscriptionPlan}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Billing period</p>
          <p className="mt-0.5 font-semibold capitalize">{company.subscriptionBillingPeriod || "—"}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Subscription period</p>
          <p className="mt-0.5 font-semibold">
            {company.subscriptionStartDate || company.subscriptionEndDate
              ? `${formatDate(company.subscriptionStartDate)} → ${formatDate(company.subscriptionEndDate)}`
              : "—"}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Latest invoice ref</p>
          <p className="mt-0.5 break-all font-mono font-semibold">{billing.latestInvoiceRef || "—"}</p>
        </div>
      </div>

      {billing.paymentStatus === "unpaid" && company.subscriptionPlan !== "starter" && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>
            No verified payment covers the current <strong>{company.subscriptionPlan}</strong> plan.
            {company.subscriptionSource === "ADMIN_OVERRIDE"
              ? " This plan is active via an admin override and is not marked as Paid."
              : " Verify payment records before marking as Paid."}
          </span>
        </div>
      )}

      {(billing.renewalStatus === "expiring_soon" || billing.renewalStatus === "expired") && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            billing.renewalStatus === "expired"
              ? "border-red-500/30 bg-red-500/10 text-red-700"
              : "border-amber-500/30 bg-amber-500/10 text-amber-900"
          }`}
        >
          <CalendarClock size={16} className="mt-0.5 shrink-0" />
          <span>
            {billing.renewalStatus === "expired"
              ? `Subscription expired on ${formatDate(company.subscriptionEndDate)}.`
              : `Renewal date approaching (${formatDate(company.subscriptionEndDate)} · ${billing.renewalLabel}).`}
          </span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">Manage plan & dates (Admin override)</h4>
          <span className="text-[11px] text-muted-foreground">Does not charge or refund</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Plan</span>
            <select
              aria-label="Company subscription plan"
              className={`${fieldClass} w-full`}
              value={planDraft}
              disabled={busy}
              onChange={(e) => { setPlanDraft(e.target.value as typeof planDraft); setNotice(""); }}
            >
              <option value="starter">Starter</option>
              <option value="plus">Plus</option>
              <option value="team">Team</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Billing period</span>
            <select
              aria-label="Billing period"
              className={`${fieldClass} w-full`}
              value={periodDraft}
              disabled={busy}
              onChange={(e) => { setPeriodDraft(e.target.value as typeof periodDraft); setNotice(""); }}
            >
              <option value="">Not set</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Start date</span>
            <input
              type="date"
              aria-label="Subscription start date"
              className={`${fieldClass} w-full`}
              value={startDraft}
              disabled={busy}
              onChange={(e) => { setStartDraft(e.target.value); setNotice(""); }}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">End / renewal date</span>
            <input
              type="date"
              aria-label="Subscription end date"
              className={`${fieldClass} w-full`}
              value={endDraft}
              disabled={busy}
              onChange={(e) => { setEndDraft(e.target.value); setNotice(""); }}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1 space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Reason for override (required)</span>
            <input
              type="text"
              aria-label="Reason for subscription change"
              placeholder="e.g., Partner demo upgrade, manual extension…"
              className={`${fieldClass} w-full`}
              value={reason}
              disabled={busy}
              maxLength={500}
              onChange={(e) => { setReason(e.target.value); setNotice(""); }}
            />
          </label>
          <button
            type="submit"
            className={primaryButtonClass}
            disabled={busy || !hasChanges}
          >
            {busy ? "Saving…" : "Save override"}
          </button>
        </div>
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        {notice && <p role="status" className="text-xs text-emerald-700">{notice}</p>}
      </form>

      <div className="space-y-2 rounded-xl border border-border p-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold">
          <Receipt size={15} className="text-primary" />
          Payment history ({payments.length})
        </h4>
        {payments.length === 0 ? (
          <p className="text-xs text-muted-foreground">No verified or recorded payments for this company yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="pb-2 pr-3 font-medium">Date</th>
                  <th className="pb-2 pr-3 font-medium">Plan / Period</th>
                  <th className="pb-2 pr-3 font-medium">Amount</th>
                  <th className="pb-2 pr-3 font-medium">Status</th>
                  <th className="pb-2 font-medium">Invoice / Payment ref</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDate(p.verifiedAt ?? p.createdAt)}</td>
                    <td className="py-2 pr-3 capitalize">{p.plan} · {p.billingPeriod}</td>
                    <td className="py-2 pr-3 font-medium">{formatCurrency(p.amountPaise, p.currency)}</td>
                    <td className="py-2 pr-3">
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${p.verified && (p.status === "captured" || p.status === "paid") ? "bg-emerald-500/15 text-emerald-700" : p.status === "refunded" ? "bg-rose-500/15 text-rose-700" : "bg-amber-500/15 text-amber-800"}`}>
                        {p.verified ? `Verified (${p.status})` : `Unverified (${p.status})`}
                      </span>
                    </td>
                    <td className="py-2 font-mono">
                      <div>{p.invoiceRef || p.orderId || "—"}</div>
                      {p.paymentId && <div className="text-[11px] text-muted-foreground">{p.paymentId}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="space-y-2 rounded-xl border border-border p-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold">
          <History size={15} className="text-primary" />
          Subscription audit log ({auditLogs.length})
        </h4>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-muted-foreground">No subscription changes logged yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {auditLogs.map((log) => {
              const badge = sourceBadgeInfo(log.changeSource);
              return (
                <div key={log.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${badge.className}`}>{badge.label}</span>
                      <span className="font-medium">{log.actorEmail}</span>
                      <span className="text-muted-foreground">· {formatDateTime(log.createdAt)}</span>
                    </div>
                    {renderAuditDiff(log.oldValue, log.newValue)}
                    {log.reason && <p className="text-muted-foreground">Reason: <span className="text-foreground">{log.reason}</span></p>}
                  </div>
                  {log.paymentId && <span className="font-mono text-[11px] text-muted-foreground">{log.paymentId}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
