CREATE TABLE IF NOT EXISTS "FinanceEvent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "allocatedBudget" DOUBLE PRECISION NOT NULL,
  "eventDate" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceEvent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FinanceEvent_organizationId_createdAt_idx" ON "FinanceEvent"("organizationId", "createdAt");

CREATE TABLE IF NOT EXISTS "FinanceEventCategory" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "FinanceTransactionType" NOT NULL DEFAULT 'EXPENSE',
  "color" TEXT NOT NULL DEFAULT '#6366f1',
  "icon" TEXT NOT NULL DEFAULT 'tag',
  "budgetLimit" DOUBLE PRECISION,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceEventCategory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceEventCategory_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "FinanceEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FinanceEventCategory_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceEventCategory_eventId_name_type_key" ON "FinanceEventCategory"("eventId", "name", "type");
CREATE INDEX IF NOT EXISTS "FinanceEventCategory_organizationId_eventId_idx" ON "FinanceEventCategory"("organizationId", "eventId");

CREATE TABLE IF NOT EXISTS "FinanceEventTransaction" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "categoryId" TEXT,
  "type" "FinanceTransactionType" NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "description" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paymentMethod" TEXT NOT NULL DEFAULT 'Bank Transfer',
  "notes" TEXT NOT NULL DEFAULT '',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceEventTransaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceEventTransaction_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "FinanceEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FinanceEventTransaction_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceEventCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FinanceEventTransaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FinanceEventTransaction_organizationId_eventId_date_idx" ON "FinanceEventTransaction"("organizationId", "eventId", "date");
