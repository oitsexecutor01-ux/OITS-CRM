CREATE TABLE IF NOT EXISTS "GoogleSheetConnection" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "spreadsheetId" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL DEFAULT 'Google Sheets',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastSyncedAt" TIMESTAMP(3),
  "lastAttemptAt" TIMESTAMP(3),
  "lastError" TEXT,
  "lockToken" TEXT,
  "lockUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS "GoogleSheetCategory" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "connectionId" TEXT NOT NULL REFERENCES "GoogleSheetConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sheetId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "columns" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "records" JSONB NOT NULL DEFAULT '[]',
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "removedCount" INTEGER NOT NULL DEFAULT 0,
  "sourceRemoved" BOOLEAN NOT NULL DEFAULT false,
  "lastSyncedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "GoogleSheetCategory_connectionId_sheetId_key" ON "GoogleSheetCategory"("connectionId", "sheetId");
