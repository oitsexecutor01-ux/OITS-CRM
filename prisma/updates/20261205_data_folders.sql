BEGIN;
CREATE TABLE IF NOT EXISTS "DataFolder" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "DataFolder_ownerId_name_key" ON "DataFolder"("ownerId", "name");
CREATE INDEX IF NOT EXISTS "DataFolder_ownerId_createdAt_idx" ON "DataFolder"("ownerId", "createdAt");
ALTER TABLE "DataRecord" ADD COLUMN IF NOT EXISTS "folderId" TEXT REFERENCES "DataFolder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "DataRecord_folderId_createdAt_idx" ON "DataRecord"("folderId", "createdAt");
COMMIT;
