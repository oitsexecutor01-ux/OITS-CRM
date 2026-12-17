BEGIN;
CREATE TABLE IF NOT EXISTS "Organization" (
 "id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "phone" TEXT NOT NULL DEFAULT '',
 "address" TEXT NOT NULL DEFAULT '', "logo" TEXT NOT NULL DEFAULT '', "customRoles" BOOLEAN NOT NULL DEFAULT true,
 "storageLimitBytes" BIGINT NOT NULL DEFAULT 100000000, "storageUsedBytes" BIGINT NOT NULL DEFAULT 0,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
INSERT INTO "Organization" ("id", "name", "customRoles") VALUES ('legacy-sivan-films', 'Sivan Films', false) ON CONFLICT DO NOTHING;
ALTER TABLE "GoogleSheetConnection" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "GoogleSheetConnection_organizationId_idx" ON "GoogleSheetConnection" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GoogleSheetConnection_organizationId_fkey') THEN ALTER TABLE "GoogleSheetConnection" ADD CONSTRAINT "GoogleSheetConnection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "GoogleSheetCategory" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "GoogleSheetCategory_organizationId_idx" ON "GoogleSheetCategory" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GoogleSheetCategory_organizationId_fkey') THEN ALTER TABLE "GoogleSheetCategory" ADD CONSTRAINT "GoogleSheetCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "GoogleSheetCrmLink" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "GoogleSheetCrmLink_organizationId_idx" ON "GoogleSheetCrmLink" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GoogleSheetCrmLink_organizationId_fkey') THEN ALTER TABLE "GoogleSheetCrmLink" ADD CONSTRAINT "GoogleSheetCrmLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "User_organizationId_idx" ON "User" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'User_organizationId_fkey') THEN ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "ChatMessage_organizationId_idx" ON "ChatMessage" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ChatMessage_organizationId_fkey') THEN ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "ChatRead" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "ChatRead_organizationId_idx" ON "ChatRead" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ChatRead_organizationId_fkey') THEN ALTER TABLE "ChatRead" ADD CONSTRAINT "ChatRead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "StaffTask" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "StaffTask_organizationId_idx" ON "StaffTask" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffTask_organizationId_fkey') THEN ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "TaskUpdate" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "TaskUpdate_organizationId_idx" ON "TaskUpdate" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TaskUpdate_organizationId_fkey') THEN ALTER TABLE "TaskUpdate" ADD CONSTRAINT "TaskUpdate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "DailyLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "DailyLog_organizationId_idx" ON "DailyLog" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DailyLog_organizationId_fkey') THEN ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "DailyLogHistory" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "DailyLogHistory_organizationId_idx" ON "DailyLogHistory" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DailyLogHistory_organizationId_fkey') THEN ALTER TABLE "DailyLogHistory" ADD CONSTRAINT "DailyLogHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Attendance_organizationId_idx" ON "Attendance" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Attendance_organizationId_fkey') THEN ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Company_organizationId_idx" ON "Company" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Company_organizationId_fkey') THEN ALTER TABLE "Company" ADD CONSTRAINT "Company_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "CompanyBranch" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "CompanyBranch_organizationId_idx" ON "CompanyBranch" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CompanyBranch_organizationId_fkey') THEN ALTER TABLE "CompanyBranch" ADD CONSTRAINT "CompanyBranch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Contact_organizationId_idx" ON "Contact" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Contact_organizationId_fkey') THEN ALTER TABLE "Contact" ADD CONSTRAINT "Contact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "DataFolder" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "DataFolder_organizationId_idx" ON "DataFolder" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DataFolder_organizationId_fkey') THEN ALTER TABLE "DataFolder" ADD CONSTRAINT "DataFolder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Campaign_organizationId_idx" ON "Campaign" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Campaign_organizationId_fkey') THEN ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "CampaignMember" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "CampaignMember_organizationId_idx" ON "CampaignMember" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CampaignMember_organizationId_fkey') THEN ALTER TABLE "CampaignMember" ADD CONSTRAINT "CampaignMember_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "DataRecord" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "DataRecord_organizationId_idx" ON "DataRecord" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DataRecord_organizationId_fkey') THEN ALTER TABLE "DataRecord" ADD CONSTRAINT "DataRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Lead_organizationId_idx" ON "Lead" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Lead_organizationId_fkey') THEN ALTER TABLE "Lead" ADD CONSTRAINT "Lead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Enquiry" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Enquiry_organizationId_idx" ON "Enquiry" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Enquiry_organizationId_fkey') THEN ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Client_organizationId_idx" ON "Client" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Client_organizationId_fkey') THEN ALTER TABLE "Client" ADD CONSTRAINT "Client_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Activity_organizationId_idx" ON "Activity" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Activity_organizationId_fkey') THEN ALTER TABLE "Activity" ADD CONSTRAINT "Activity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "FollowUp_organizationId_idx" ON "FollowUp" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FollowUp_organizationId_fkey') THEN ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Appointment_organizationId_idx" ON "Appointment" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Appointment_organizationId_fkey') THEN ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Reminder" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Reminder_organizationId_idx" ON "Reminder" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Reminder_organizationId_fkey') THEN ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "PushSubscription" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "PushSubscription_organizationId_idx" ON "PushSubscription" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PushSubscription_organizationId_fkey') THEN ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "ImportBatch" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "ImportBatch_organizationId_idx" ON "ImportBatch" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ImportBatch_organizationId_fkey') THEN ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Quotation_organizationId_idx" ON "Quotation" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Quotation_organizationId_fkey') THEN ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "Receipt" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "Receipt_organizationId_idx" ON "Receipt" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Receipt_organizationId_fkey') THEN ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "DeliveryHandoff" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "DeliveryHandoff_organizationId_idx" ON "DeliveryHandoff" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DeliveryHandoff_organizationId_fkey') THEN ALTER TABLE "DeliveryHandoff" ADD CONSTRAINT "DeliveryHandoff_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "HandoffHistory" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "HandoffHistory_organizationId_idx" ON "HandoffHistory" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HandoffHistory_organizationId_fkey') THEN ALTER TABLE "HandoffHistory" ADD CONSTRAINT "HandoffHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "WhatsAppMessage" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_organizationId_idx" ON "WhatsAppMessage" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WhatsAppMessage_organizationId_fkey') THEN ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "AiCallRecord" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "AiCallRecord_organizationId_idx" ON "AiCallRecord" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AiCallRecord_organizationId_fkey') THEN ALTER TABLE "AiCallRecord" ADD CONSTRAINT "AiCallRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "PendingAiRecord" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "PendingAiRecord_organizationId_idx" ON "PendingAiRecord" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PendingAiRecord_organizationId_fkey') THEN ALTER TABLE "PendingAiRecord" ADD CONSTRAINT "PendingAiRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "IntegrationLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "IntegrationLog_organizationId_idx" ON "IntegrationLog" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'IntegrationLog_organizationId_fkey') THEN ALTER TABLE "IntegrationLog" ADD CONSTRAINT "IntegrationLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "ServiceCatalog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "ServiceCatalog_organizationId_idx" ON "ServiceCatalog" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ServiceCatalog_organizationId_fkey') THEN ALTER TABLE "ServiceCatalog" ADD CONSTRAINT "ServiceCatalog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "PersonalNote" ADD COLUMN IF NOT EXISTS "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films';
CREATE INDEX IF NOT EXISTS "PersonalNote_organizationId_idx" ON "PersonalNote" ("organizationId");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PersonalNote_organizationId_fkey') THEN ALTER TABLE "PersonalNote" ADD CONSTRAINT "PersonalNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT; END IF; END $$;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "roleTitle" TEXT, ADD COLUMN IF NOT EXISTS "departmentName" TEXT,
 ADD COLUMN IF NOT EXISTS "isOwner" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS "manageTeam" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "User" SET "isOwner" = true, "manageTeam" = true WHERE "organizationId" = 'legacy-sivan-films' AND "role" = 'FOUNDER_ADMIN';
DROP INDEX IF EXISTS "Company_normalizedName_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Company_organizationId_normalizedName_key" ON "Company" ("organizationId", "normalizedName");
CREATE OR REPLACE FUNCTION crm_tenant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fk RECORD; linked_org TEXT; value TEXT; row_json JSONB; delta BIGINT;
BEGIN
 IF TG_OP = 'DELETE' THEN
   UPDATE "Organization" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" - octet_length(to_jsonb(OLD)::text)) WHERE "id" = OLD."organizationId";
   RETURN OLD;
 END IF;
 IF TG_OP = 'UPDATE' AND NEW."organizationId" <> OLD."organizationId" THEN
   RAISE EXCEPTION 'CRM_TENANT_IMMUTABLE';
 END IF;
 row_json := to_jsonb(NEW);
 -- Every existing single-column foreign key must stay within this organization.
 FOR fk IN SELECT a.attname AS col, c.confrelid::regclass AS target, b.attname AS target_col
   FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
   JOIN pg_attribute b ON b.attrelid=c.confrelid AND b.attnum=c.confkey[1]
   WHERE c.conrelid=TG_RELID AND c.contype='f' AND array_length(c.conkey,1)=1
   AND c.confrelid <> '"Organization"'::regclass
 LOOP
   value := row_json ->> fk.col;
   IF value IS NOT NULL THEN
     EXECUTE format('SELECT "organizationId" FROM %s WHERE %I::text = $1', fk.target, fk.target_col) INTO linked_org USING value;
     IF linked_org IS NOT NULL AND linked_org <> NEW."organizationId" THEN RAISE EXCEPTION 'CRM_CROSS_COMPANY_REFERENCE'; END IF;
   END IF;
 END LOOP;
 delta := octet_length(to_jsonb(NEW)::text);
 IF TG_OP = 'UPDATE' THEN delta := delta - octet_length(to_jsonb(OLD)::text); END IF;
 -- Atomic row update serializes concurrent writes; a failed statement rolls back all charges.
 UPDATE "Organization" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" + delta)
 WHERE "id" = NEW."organizationId" AND (delta <= 0 OR "storageUsedBytes" + delta <= "storageLimitBytes");
 IF NOT FOUND THEN RAISE EXCEPTION 'CRM_STORAGE_LIMIT: Company storage limit reached. Delete records to free space.'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_tenant_guard ON "GoogleSheetConnection";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "GoogleSheetConnection" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "GoogleSheetCategory";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "GoogleSheetCategory" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "GoogleSheetCrmLink";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "GoogleSheetCrmLink" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "User";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "User" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "ChatMessage";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "ChatMessage" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "ChatRead";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "ChatRead" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "StaffTask";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "StaffTask" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "TaskUpdate";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "TaskUpdate" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "DailyLog";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "DailyLog" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "DailyLogHistory";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "DailyLogHistory" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Attendance";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Attendance" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Company";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Company" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "CompanyBranch";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "CompanyBranch" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Contact";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Contact" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "DataFolder";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "DataFolder" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Campaign";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Campaign" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "CampaignMember";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "CampaignMember" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "DataRecord";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "DataRecord" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Lead";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Lead" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Enquiry";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Enquiry" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Client";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Client" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Activity";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Activity" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "FollowUp";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "FollowUp" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Appointment";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Appointment" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Reminder";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Reminder" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "PushSubscription";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "PushSubscription" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "ImportBatch";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "ImportBatch" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Quotation";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Quotation" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "Receipt";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "Receipt" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "DeliveryHandoff";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "DeliveryHandoff" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "HandoffHistory";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "HandoffHistory" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "WhatsAppMessage";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "WhatsAppMessage" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "AiCallRecord";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "AiCallRecord" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "PendingAiRecord";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "PendingAiRecord" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "IntegrationLog";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "IntegrationLog" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "ServiceCatalog";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "ServiceCatalog" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
DROP TRIGGER IF EXISTS crm_tenant_guard ON "PersonalNote";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "PersonalNote" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();

CREATE TABLE IF NOT EXISTS "AccountToken" (
 "id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT,
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "tokenHash" TEXT NOT NULL UNIQUE, "kind" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "AccountToken_organizationId_idx" ON "AccountToken"("organizationId");
DROP TRIGGER IF EXISTS crm_tenant_guard ON "AccountToken";
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "AccountToken" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
UPDATE "Organization" o SET "storageUsedBytes" = COALESCE((SELECT SUM(bytes) FROM (SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "GoogleSheetConnection" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "GoogleSheetCategory" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "GoogleSheetCrmLink" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "User" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "ChatMessage" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "ChatRead" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "StaffTask" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "TaskUpdate" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "DailyLog" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "DailyLogHistory" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Attendance" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Company" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "CompanyBranch" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Contact" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "DataFolder" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Campaign" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "CampaignMember" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "DataRecord" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Lead" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Enquiry" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Client" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Activity" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "FollowUp" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Appointment" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Reminder" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "PushSubscription" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "ImportBatch" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Quotation" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "Receipt" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "DeliveryHandoff" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "HandoffHistory" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "WhatsAppMessage" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "AiCallRecord" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "PendingAiRecord" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "IntegrationLog" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "ServiceCatalog" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "PersonalNote" t UNION ALL SELECT "organizationId", octet_length(to_jsonb(t)::text)::bigint AS bytes FROM "AccountToken" t) usage WHERE usage."organizationId" = o.id),0) + octet_length(o.logo);
COMMIT;

-- The inbox update runs after this baseline on a new installation.
DO $$
DECLARE inbox_table TEXT;
BEGIN
  FOREACH inbox_table IN ARRAY ARRAY['WhatsAppConnection', 'WhatsAppConversation', 'WhatsAppReadCursor', 'WhatsAppTemplate', 'WhatsAppAuditLog'] LOOP
    IF to_regclass(format('%I', inbox_table)) IS NOT NULL THEN
      EXECUTE format('UPDATE "Organization" o SET "storageUsedBytes" = o."storageUsedBytes" + usage.bytes FROM
        (SELECT "organizationId", SUM(octet_length(to_jsonb(t)::text)) AS bytes FROM %I t GROUP BY "organizationId") usage
        WHERE usage."organizationId" = o.id', inbox_table);
    END IF;
  END LOOP;
END $$;
