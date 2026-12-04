-- Additive: retain existing scheduling records and reminders.
BEGIN;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "workflowStep" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowRecordId" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowOriginStep" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowOriginRecordId" TEXT,
  ADD COLUMN IF NOT EXISTS "contactId" TEXT REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "workflowStep" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowRecordId" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowOriginStep" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowOriginRecordId" TEXT;
CREATE INDEX IF NOT EXISTS "FollowUp_workflowStep_workflowRecordId_idx" ON "FollowUp"("workflowStep", "workflowRecordId");
CREATE INDEX IF NOT EXISTS "Appointment_workflowStep_workflowRecordId_idx" ON "Appointment"("workflowStep", "workflowRecordId");
-- Existing enquiry-linked work gets an explicit step; completed history stays at Enquiry.
UPDATE "FollowUp" SET "workflowStep" = 'ENQUIRY', "workflowRecordId" = "enquiryId",
 "workflowOriginStep" = 'ENQUIRY', "workflowOriginRecordId" = "enquiryId" WHERE "workflowStep" IS NULL AND "enquiryId" IS NOT NULL;
UPDATE "Appointment" SET "workflowStep" = 'ENQUIRY', "workflowRecordId" = "enquiryId",
 "workflowOriginStep" = 'ENQUIRY', "workflowOriginRecordId" = "enquiryId" WHERE "workflowStep" IS NULL AND "enquiryId" IS NOT NULL;
UPDATE "FollowUp" f SET "workflowStep" = 'CLIENTS', "workflowRecordId" = c.id FROM "Client" c
 WHERE f."enquiryId" = c."sourceEnquiryId" AND f.status IN ('PENDING', 'SNOOZED') AND f."workflowStep" = 'ENQUIRY';
UPDATE "Appointment" a SET "workflowStep" = 'CLIENTS', "workflowRecordId" = c.id FROM "Client" c
 WHERE a."enquiryId" = c."sourceEnquiryId" AND a.status = 'SCHEDULED' AND a."workflowStep" = 'ENQUIRY';
COMMIT;
