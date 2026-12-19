-- Independent per-user sidebar visibility preferences.
-- Additive, idempotent migration: preserves all existing users and permissions.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "hiddenSidebarItems" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
