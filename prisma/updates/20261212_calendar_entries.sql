CREATE TABLE IF NOT EXISTS "CalendarEntry" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL CHECK ("endsAt" > "startsAt")
);
CREATE INDEX IF NOT EXISTS "CalendarEntry_organizationId_ownerId_startsAt_idx"
  ON "CalendarEntry" ("organizationId", "ownerId", "startsAt");
