import { z } from "zod";
import { CRM_MODULES } from "@/lib/module-control";

export const SUBSCRIPTION_PLANS = ["starter", "plus", "team"] as const;
export type SubscriptionPlanId = (typeof SUBSCRIPTION_PLANS)[number];

export const BILLING_PERIODS = ["monthly", "yearly"] as const;
export type BillingPeriodId = (typeof BILLING_PERIODS)[number];

export const SUBSCRIPTION_SOURCES = [
  "DEFAULT",
  "ADMIN_OVERRIDE",
  "VERIFIED_PAYMENT",
  "SELF_SERVICE",
] as const;
export type SubscriptionSource = (typeof SUBSCRIPTION_SOURCES)[number];

export const PAYMENT_STATUSES = [
  "paid",
  "unpaid",
  "past_due",
  "refunded",
  "free",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const RENEWAL_STATUSES = [
  "active",
  "expiring_soon",
  "expired",
  "none",
] as const;
export type RenewalStatus = (typeof RENEWAL_STATUSES)[number];

export const RENEWAL_SOON_DAYS = 7;

export type VerifiedPaymentInput = {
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
  periodStart: Date | string | null;
  periodEnd: Date | string | null;
  verifiedAt: Date | string | null;
  createdAt: Date | string;
};

export type SubscriptionSnapshot = {
  subscriptionPlan: string;
  subscriptionBillingPeriod: string | null;
  subscriptionStartDate: string | null;
  subscriptionEndDate: string | null;
  subscriptionSource: string;
};

export function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function calculatePeriodEnd(startDate: Date, period: BillingPeriodId): Date {
  const end = new Date(startDate.getTime());
  if (period === "yearly") {
    end.setUTCFullYear(end.getUTCFullYear() + 1);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1);
  }
  return end;
}

export function snapshotSubscription(org: {
  subscriptionPlan: string;
  subscriptionBillingPeriod: string | null;
  subscriptionStartDate: Date | string | null;
  subscriptionEndDate: Date | string | null;
  subscriptionSource: string;
}): SubscriptionSnapshot {
  return {
    subscriptionPlan: org.subscriptionPlan,
    subscriptionBillingPeriod: org.subscriptionBillingPeriod ?? null,
    subscriptionStartDate: toIsoOrNull(org.subscriptionStartDate),
    subscriptionEndDate: toIsoOrNull(org.subscriptionEndDate),
    subscriptionSource: org.subscriptionSource ?? "DEFAULT",
  };
}

function paymentTimestamp(p: VerifiedPaymentInput): number {
  const raw = p.verifiedAt ?? p.createdAt;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

/**
 * Computes payment status STRICTLY from verified payment records (`verified === true`).
 * Never marks a company as "paid" based on an admin override or unverified record.
 */
export function computePaymentStatus(input: {
  plan: string;
  subscriptionEndDate: Date | string | null;
  payments: VerifiedPaymentInput[];
  now?: Date;
}): {
  status: PaymentStatus;
  label: string;
  latestVerifiedPayment: VerifiedPaymentInput | null;
  invoiceRef: string | null;
} {
  const now = input.now ?? new Date();
  const verified = input.payments
    .filter((p) => p.verified === true)
    .sort((a, b) => paymentTimestamp(b) - paymentTimestamp(a));

  const latest = verified[0] ?? null;

  if (!latest) {
    if (input.plan === "starter") {
      return { status: "free", label: "Free", latestVerifiedPayment: null, invoiceRef: null };
    }
    return { status: "unpaid", label: "Unpaid", latestVerifiedPayment: null, invoiceRef: null };
  }

  const invoiceRef = latest.invoiceRef ?? latest.orderId ?? latest.paymentId ?? null;
  const normalized = latest.status.toLowerCase();

  if (normalized === "refunded") {
    return { status: "refunded", label: "Refunded", latestVerifiedPayment: latest, invoiceRef };
  }

  if (normalized !== "captured" && normalized !== "paid") {
    return {
      status: input.plan === "starter" ? "free" : "unpaid",
      label: input.plan === "starter" ? "Free" : "Unpaid",
      latestVerifiedPayment: latest,
      invoiceRef,
    };
  }

  // Verified captured/paid payment exists.
  // If the current plan was changed without a matching verified payment (e.g. admin override from plus -> team),
  // do NOT falsely report "Paid" for the higher/different plan.
  if (latest.plan !== input.plan) {
    if (input.plan === "starter") {
      return { status: "free", label: "Free", latestVerifiedPayment: latest, invoiceRef };
    }
    return {
      status: "unpaid",
      label: "Unpaid",
      latestVerifiedPayment: latest,
      invoiceRef,
    };
  }

  const endIso = toIsoOrNull(input.subscriptionEndDate ?? latest.periodEnd);
  if (endIso && new Date(endIso).getTime() < now.getTime()) {
    return { status: "past_due", label: "Overdue", latestVerifiedPayment: latest, invoiceRef };
  }

  return { status: "paid", label: "Paid", latestVerifiedPayment: latest, invoiceRef };
}

export function computeRenewalStatus(input: {
  plan: string;
  subscriptionEndDate: Date | string | null;
  now?: Date;
}): {
  status: RenewalStatus;
  label: string;
  daysRemaining: number | null;
} {
  const now = input.now ?? new Date();
  const endIso = toIsoOrNull(input.subscriptionEndDate);
  if (!endIso) {
    return {
      status: "none",
      label: input.plan === "starter" ? "Free plan" : "No end date",
      daysRemaining: null,
    };
  }

  const msRemaining = new Date(endIso).getTime() - now.getTime();
  const daysRemaining = Math.ceil(msRemaining / 86_400_000);

  if (msRemaining < 0) {
    return { status: "expired", label: "Expired", daysRemaining };
  }
  if (daysRemaining <= RENEWAL_SOON_DAYS) {
    return {
      status: "expiring_soon",
      label: daysRemaining <= 0 ? "Expires today" : `Renews in ${daysRemaining}d`,
      daysRemaining,
    };
  }
  return { status: "active", label: "Active", daysRemaining };
}

export function planLabel(plan: string): string {
  if (plan === "starter") return "Starter";
  if (plan === "plus") return "Plus";
  if (plan === "team") return "Team";
  return plan;
}

export function sourceLabel(source: string): string {
  switch (source) {
    case "ADMIN_OVERRIDE":
      return "Admin override";
    case "VERIFIED_PAYMENT":
      return "Verified payment";
    case "SELF_SERVICE":
      return "Self-service";
    default:
      return "Default";
  }
}

export function parseDateInput(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  // Accept YYYY-MM-DD (UTC midnight) or full ISO datetime string
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

const dateInputSchema = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isNaN(Date.parse(value)),
    "Invalid date format."
  )
  .nullable()
  .optional();

export const platformCompanyPatchSchema = z
  .object({
    isSuspended: z.boolean().optional(),
    disabledModules: z
      .array(z.enum(CRM_MODULES.map((module) => module.id) as [string, ...string[]]))
      .optional(),
    subscriptionPlan: z.enum(SUBSCRIPTION_PLANS).optional(),
    subscriptionBillingPeriod: z.enum(BILLING_PERIODS).nullable().optional(),
    subscriptionStartDate: dateInputSchema,
    subscriptionEndDate: dateInputSchema,
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.isSuspended !== undefined ||
      value.disabledModules !== undefined ||
      value.subscriptionPlan !== undefined ||
      value.subscriptionBillingPeriod !== undefined ||
      value.subscriptionStartDate !== undefined ||
      value.subscriptionEndDate !== undefined,
    "At least one field must be provided."
  );

export function hasSubscriptionPatchFields(
  input: z.infer<typeof platformCompanyPatchSchema>
): boolean {
  return (
    input.subscriptionPlan !== undefined ||
    input.subscriptionBillingPeriod !== undefined ||
    input.subscriptionStartDate !== undefined ||
    input.subscriptionEndDate !== undefined
  );
}
