-- Subscription & Billing Management for Platform Admin
-- Safe, additive, repeatable migration: preserves all existing CRM data and subscription limits.

ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "subscriptionBillingPeriod" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "subscriptionStartDate" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "subscriptionEndDate" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "subscriptionSource" TEXT NOT NULL DEFAULT 'DEFAULT';

CREATE TABLE IF NOT EXISTS "SubscriptionPayment" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "plan" TEXT NOT NULL,
  "billingPeriod" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" TEXT NOT NULL,
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "provider" TEXT NOT NULL DEFAULT 'razorpay_test',
  "orderId" TEXT,
  "paymentId" TEXT,
  "invoiceRef" TEXT,
  "periodStart" TIMESTAMP(3),
  "periodEnd" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SubscriptionPayment_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SubscriptionPayment_organizationId_createdAt_idx"
  ON "SubscriptionPayment"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "SubscriptionPayment_organizationId_verified_status_idx"
  ON "SubscriptionPayment"("organizationId", "verified", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "SubscriptionPayment_provider_paymentId_key"
  ON "SubscriptionPayment"("provider", "paymentId");

CREATE TABLE IF NOT EXISTS "SubscriptionAuditLog" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "changeSource" TEXT NOT NULL,
  "actorType" TEXT NOT NULL,
  "actorEmail" TEXT NOT NULL,
  "actorId" TEXT,
  "fieldChanged" TEXT NOT NULL,
  "oldValue" TEXT NOT NULL,
  "newValue" TEXT NOT NULL,
  "reason" TEXT NOT NULL DEFAULT '',
  "paymentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "SubscriptionAuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SubscriptionAuditLog_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SubscriptionAuditLog_organizationId_createdAt_idx"
  ON "SubscriptionAuditLog"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "SubscriptionAuditLog_organizationId_changeSource_idx"
  ON "SubscriptionAuditLog"("organizationId", "changeSource");
