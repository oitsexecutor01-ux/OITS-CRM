BEGIN;

-- The original daily-log migration restricts status to the three work states.
-- Replace that constraint as well as the default to allow approval states.
ALTER TABLE "DailyLog" DROP CONSTRAINT IF EXISTS "DailyLog_status_check";
ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_status_check"
  CHECK ("status" IN ('PENDING_APPROVAL', 'CHANGES_REQUESTED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'));
ALTER TABLE "DailyLog" ALTER COLUMN "status" SET DEFAULT 'PENDING_APPROVAL';
ALTER TABLE "DailyLog" ADD COLUMN IF NOT EXISTS "reviewRemark" TEXT NOT NULL DEFAULT '';
ALTER TABLE "DailyLog" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);
ALTER TABLE "DailyLog" ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "DailyLogHistory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "logId" TEXT NOT NULL REFERENCES "DailyLog"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "remark" TEXT NOT NULL DEFAULT '',
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "DailyLogHistory_logId_createdAt_idx" ON "DailyLogHistory"("logId", "createdAt");

COMMIT;
