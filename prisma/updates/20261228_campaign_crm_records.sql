BEGIN;
CREATE TABLE IF NOT EXISTS "CampaignRecord" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL DEFAULT 'legacy-sivan-films',
  "campaignId" TEXT NOT NULL REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "leadId" TEXT REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "enquiryId" TEXT REFERENCES "Enquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (num_nonnulls("leadId", "enquiryId", "clientId") = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS "CampaignRecord_campaignId_leadId_key" ON "CampaignRecord"("campaignId", "leadId");
CREATE UNIQUE INDEX IF NOT EXISTS "CampaignRecord_campaignId_enquiryId_key" ON "CampaignRecord"("campaignId", "enquiryId");
CREATE UNIQUE INDEX IF NOT EXISTS "CampaignRecord_campaignId_clientId_key" ON "CampaignRecord"("campaignId", "clientId");
CREATE INDEX IF NOT EXISTS "CampaignRecord_organizationId_idx" ON "CampaignRecord"("organizationId");
CREATE INDEX IF NOT EXISTS "CampaignRecord_leadId_idx" ON "CampaignRecord"("leadId");
CREATE INDEX IF NOT EXISTS "CampaignRecord_enquiryId_idx" ON "CampaignRecord"("enquiryId");
CREATE INDEX IF NOT EXISTS "CampaignRecord_clientId_idx" ON "CampaignRecord"("clientId");
COMMIT;
