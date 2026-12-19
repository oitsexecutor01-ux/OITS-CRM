export const SUBSCRIPTION_PRICES = {
  starter: { monthly: 0, yearly: 0 },
  plus: { monthly: 299, yearly: 2990 },
  team: { monthly: 499, yearly: 4990 },
} as const;

export type SubscriptionPlan = keyof typeof SUBSCRIPTION_PRICES;
export type BillingPeriod = keyof (typeof SUBSCRIPTION_PRICES)["plus"];
export type PaidPlan = Exclude<SubscriptionPlan, "starter">;

export function subscriptionAmountPaise(plan: PaidPlan, period: BillingPeriod) {
  return SUBSCRIPTION_PRICES[plan][period] * 100;
}
