CREATE TABLE IF NOT EXISTS "StaffFinanceWallet" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalAllocated" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalSpent" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffFinanceWallet_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StaffFinanceWallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "StaffFinanceWallet_userId_key" ON "StaffFinanceWallet"("userId");
CREATE INDEX IF NOT EXISTS "StaffFinanceWallet_organizationId_userId_idx" ON "StaffFinanceWallet"("organizationId", "userId");

CREATE TABLE IF NOT EXISTS "StaffAllocation" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "allocatedById" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "purpose" TEXT NOT NULL,
  "allocationDate" TIMESTAMP(3) NOT NULL,
  "previousBalance" DECIMAL(14,2) NOT NULL,
  "newBalance" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StaffAllocation_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StaffAllocation_allocatedById_fkey" FOREIGN KEY ("allocatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StaffAllocation_organizationId_staffId_date_idx" ON "StaffAllocation"("organizationId", "staffId", "allocationDate");
CREATE INDEX IF NOT EXISTS "StaffAllocation_organizationId_allocatedById_createdAt_idx" ON "StaffAllocation"("organizationId", "allocatedById", "createdAt");

CREATE TABLE IF NOT EXISTS "StaffExpense" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "expenseDate" TIMESTAMP(3) NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "billFileName" TEXT,
  "billMimeType" TEXT,
  "billData" TEXT,
  "previousBalance" DECIMAL(14,2) NOT NULL,
  "newBalance" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffExpense_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StaffExpense_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StaffExpense_organizationId_staffId_date_idx" ON "StaffExpense"("organizationId", "staffId", "expenseDate");
CREATE INDEX IF NOT EXISTS "StaffExpense_organizationId_category_idx" ON "StaffExpense"("organizationId", "category");
