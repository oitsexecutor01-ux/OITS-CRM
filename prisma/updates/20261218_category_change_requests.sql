ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "categoryChangeApproved" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "CategoryChangeRequest" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "currentCategory" TEXT NOT NULL DEFAULT '',
  "requestedCategory" TEXT NOT NULL DEFAULT '',
  "reason" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedByEmail" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CategoryChangeRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CategoryChangeRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CategoryChangeRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CategoryChangeRequest_organizationId_status_idx" ON "CategoryChangeRequest"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "CategoryChangeRequest_status_createdAt_idx" ON "CategoryChangeRequest"("status", "createdAt");
