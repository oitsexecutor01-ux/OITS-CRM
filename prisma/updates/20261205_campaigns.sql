BEGIN;
CREATE TABLE IF NOT EXISTS "Campaign" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'PHONE',
  "status" TEXT NOT NULL DEFAULT 'PLANNED',
  "notes" TEXT NOT NULL DEFAULT '',
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "Campaign_ownerId_createdAt_idx" ON "Campaign"("ownerId", "createdAt");
CREATE TABLE IF NOT EXISTS "CampaignMember" (
  "campaignId" TEXT NOT NULL REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "dataRecordId" TEXT NOT NULL REFERENCES "DataRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("campaignId", "dataRecordId")
);
CREATE INDEX IF NOT EXISTS "CampaignMember_dataRecordId_idx" ON "CampaignMember"("dataRecordId");
COMMIT;
