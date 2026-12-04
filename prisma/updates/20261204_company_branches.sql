BEGIN;
CREATE TABLE IF NOT EXISTS "CompanyBranch" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "city" TEXT,
  "address" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyBranch_companyId_normalizedName_key" ON "CompanyBranch"("companyId", "normalizedName");
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "branchId" TEXT REFERENCES "CompanyBranch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "Contact_branchId_idx" ON "Contact"("branchId");
COMMIT;
