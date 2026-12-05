BEGIN;
LOCK TABLE "Appointment", "FollowUp", "Reminder" IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'CASUAL';
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'FOLLOW_UP';
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "purposeOther" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "location" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "endsAt" TIMESTAMP(3);
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "contactTimezone" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "legacyAppointmentId" TEXT;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "retiredAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "FollowUp_legacyAppointmentId_key" ON "FollowUp"("legacyAppointmentId");
INSERT INTO "FollowUp" (
 "id", "title", "notes", "dueAt", "endsAt", "type", "purpose", "location", "timezone", "contactTimezone", "status", "completedAt",
 "reminderMinutesBefore", "companyId", "enquiryId", "contactId", "assignedToId", "createdById", "createdAt", "updatedAt",
 "workflowStep", "workflowRecordId", "workflowOriginStep", "workflowOriginRecordId", "legacyAppointmentId"
)
SELECT 'appointment:' || a."id", a."title", a."description", a."startsAt", a."endsAt",
 CASE a."type"::text WHEN 'MEETING' THEN 'IN_PERSON' ELSE a."type"::text END, 'FOLLOW_UP', a."location", a."timezone", a."contactTimezone",
 (CASE a."status"::text WHEN 'SCHEDULED' THEN 'PENDING' ELSE a."status"::text END)::"FollowUpStatus",
 CASE WHEN a."status"::text = 'COMPLETED' THEN a."updatedAt" ELSE NULL END,
 a."reminderMinutesBefore", a."companyId", a."enquiryId", a."contactId", a."assignedStaffId", a."createdById", a."createdAt", a."updatedAt",
 a."workflowStep", a."workflowRecordId", a."workflowOriginStep", a."workflowOriginRecordId", a."id"
FROM "Appointment" a WHERE a."retiredAt" IS NULL
ON CONFLICT ("legacyAppointmentId") DO NOTHING;
UPDATE "Reminder" r SET "followUpId" = f."id", "appointmentId" = NULL, "targetType" = 'FOLLOW_UP', "updatedAt" = CURRENT_TIMESTAMP
FROM "FollowUp" f WHERE r."appointmentId" = f."legacyAppointmentId";
-- The tombstone prevents a removed migrated follow-up being resurrected on restart.
UPDATE "Appointment" a SET "retiredAt" = CURRENT_TIMESTAMP
WHERE a."retiredAt" IS NULL AND EXISTS (SELECT 1 FROM "FollowUp" f WHERE f."legacyAppointmentId" = a."id");
COMMIT;
