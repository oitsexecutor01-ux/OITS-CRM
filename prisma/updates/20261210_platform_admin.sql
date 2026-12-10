-- Additive, repeatable migration. Staff activation states and business data stay intact.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "isSuspended" BOOLEAN NOT NULL DEFAULT false;
