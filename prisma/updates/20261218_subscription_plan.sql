ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "subscriptionPlan" TEXT NOT NULL DEFAULT 'team';
ALTER TABLE "Organization" ALTER COLUMN "subscriptionPlan" SET DEFAULT 'starter';
