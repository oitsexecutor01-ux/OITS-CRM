CREATE TABLE IF NOT EXISTS "DailyLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "workDate" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "project" TEXT NOT NULL DEFAULT '',
  "details" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK ("status" IN ('IN_PROGRESS', 'COMPLETED', 'BLOCKED')),
  "minutes" INTEGER NOT NULL DEFAULT 0 CHECK ("minutes" BETWEEN 0 AND 1440),
  "pendingWork" TEXT NOT NULL DEFAULT '',
  "blockers" TEXT NOT NULL DEFAULT '',
  "nextPlan" TEXT NOT NULL DEFAULT '',
  "updatedById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "DailyLog_workDate_createdAt_idx" ON "DailyLog"("workDate", "createdAt");
CREATE INDEX IF NOT EXISTS "DailyLog_authorId_workDate_idx" ON "DailyLog"("authorId", "workDate");
