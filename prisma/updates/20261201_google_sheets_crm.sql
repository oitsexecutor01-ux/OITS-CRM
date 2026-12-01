CREATE TABLE IF NOT EXISTS "GoogleSheetCrmLink" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "categoryId" TEXT NOT NULL REFERENCES "GoogleSheetCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "recordId" TEXT NOT NULL,
  "companyId" TEXT REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "contactId" TEXT REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "clientId" TEXT REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "lastValues" JSONB NOT NULL DEFAULT '{}',
  "sourceRemoved" BOOLEAN NOT NULL DEFAULT false,
  "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "GoogleSheetCrmLink_categoryId_recordId_key" ON "GoogleSheetCrmLink"("categoryId", "recordId");
CREATE INDEX IF NOT EXISTS "GoogleSheetCrmLink_companyId_idx" ON "GoogleSheetCrmLink"("companyId");
