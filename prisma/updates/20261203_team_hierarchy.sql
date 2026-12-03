BEGIN;
CREATE TYPE "OrgRole" AS ENUM ('FOUNDER', 'CEO', 'DIRECTOR', 'GENERAL_MANAGER', 'HR', 'MANAGER', 'EXECUTIVE', 'ASSISTANT_EXECUTIVE', 'TEAM_MEMBER');
CREATE TYPE "Department" AS ENUM ('MARKETING', 'ACCOUNTS', 'PRODUCTION', 'ID');
ALTER TABLE "User"
  ADD COLUMN "orgRole" "OrgRole",
  ADD COLUMN "department" "Department",
  ADD COLUMN "division" TEXT,
  ADD COLUMN "reportsToId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "User_reportsToId_idx" ON "User"("reportsToId");
ALTER TABLE "GoogleSheetConnection" ADD COLUMN "ownerId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "GoogleSheetConnection_ownerId_key" ON "GoogleSheetConnection"("ownerId");
ALTER TABLE "Company" ADD COLUMN "sheetOwnerId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Company_sheetOwnerId_idx" ON "Company"("sheetOwnerId");
COMMIT;
