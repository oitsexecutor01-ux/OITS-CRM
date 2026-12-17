-- Add the shared inbox while preserving pre-inbox integration history.
DO $migration$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('crm_whatsapp_inbox_v1'));
  IF to_regclass('"WhatsAppConnection"') IS NOT NULL THEN RETURN; END IF;
-- CreateEnum
CREATE TYPE "WhatsAppProvider" AS ENUM ('META_CLOUD', 'TWILIO', 'SANDBOX');

-- CreateEnum
CREATE TYPE "WhatsAppConnectionState" AS ENUM ('CONNECTED', 'DISCONNECTED', 'PENDING', 'ERROR');

-- CreateEnum
CREATE TYPE "WhatsAppRecordType" AS ENUM ('DATA_RECORD', 'ENQUIRY', 'CLIENT', 'COMPANY', 'CONTACT');

-- CreateEnum
CREATE TYPE "WhatsAppApprovalState" AS ENUM ('APPROVED', 'PENDING', 'REJECTED');

-- CreateEnum
CREATE TYPE "WhatsAppDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "WhatsAppMessageType" AS ENUM ('TEXT', 'TEMPLATE', 'IMAGE', 'DOCUMENT');

-- DropIndex
DROP INDEX IF EXISTS "WhatsAppMessage_externalMessageId_key";

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "clientRequestId" TEXT,
ADD COLUMN     "connectionId" TEXT,
ADD COLUMN     "conversationId" TEXT,
ADD COLUMN     "dispatchStartedAt" TIMESTAMP(3),
ADD COLUMN     "mediaFilename" TEXT,
ADD COLUMN     "mediaMimeType" TEXT,
ADD COLUMN     "mediaUrl" TEXT,
ADD COLUMN     "messageType" "WhatsAppMessageType" NOT NULL DEFAULT 'TEXT',
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "providerEventAt" TIMESTAMP(3),
ADD COLUMN     "providerMediaId" TEXT,
ADD COLUMN     "templateLanguage" TEXT,
ADD COLUMN     "uncertainDelivery" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WhatsAppMessage" ALTER COLUMN "direction" DROP DEFAULT;
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "direction" TYPE "WhatsAppDirection"
 USING (CASE WHEN upper("direction") = 'INBOUND' THEN 'INBOUND' ELSE 'OUTBOUND' END)::"WhatsAppDirection";
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "direction" SET DEFAULT 'OUTBOUND';
UPDATE "WhatsAppMessage" SET "occurredAt" = "createdAt",
 "messageType" = CASE WHEN "templateName" IS NULL THEN 'TEXT' ELSE 'TEMPLATE' END::"WhatsAppMessageType";

-- CreateTable
CREATE TABLE "WhatsAppConnection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" "WhatsAppProvider" NOT NULL,
    "accountId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "displayPhone" TEXT NOT NULL,
    "secretRef" TEXT,
    "verifyTokenRef" TEXT,
    "connectionState" "WhatsAppConnectionState" NOT NULL DEFAULT 'PENDING',
    "healthStatus" TEXT NOT NULL DEFAULT 'UNCHECKED',
    "lastWebhookAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppConversation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "providerSenderId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "senderName" TEXT,
    "linkedRecordType" "WhatsAppRecordType",
    "linkedRecordId" TEXT,
    "companyId" TEXT,
    "contactId" TEXT,
    "enquiryId" TEXT,
    "clientId" TEXT,
    "dataRecordId" TEXT,
    "ownerId" TEXT,
    "lastCustomerMessageAt" TIMESTAMP(3),
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMessagePreview" TEXT,
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "optedOutAt" TIMESTAMP(3),
    "optInSource" TEXT,
    "optInAt" TIMESTAMP(3),
    "optInScope" TEXT,
    "consentEventAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppReadCursor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastReadAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppReadCursor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "approvalState" "WhatsAppApprovalState" NOT NULL DEFAULT 'PENDING',
    "isSendable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppAuditLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "conversationId" TEXT,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsAppConnection_provider_accountId_idx" ON "WhatsAppConnection"("provider", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConnection_provider_phoneNumberId_key" ON "WhatsAppConnection"("provider", "phoneNumberId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConnection_organizationId_id_key" ON "WhatsAppConnection"("organizationId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppConversation_organizationId_lastMessageAt_id_idx" ON "WhatsAppConversation"("organizationId", "lastMessageAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConversation_organizationId_connectionId_providerSe_key" ON "WhatsAppConversation"("organizationId", "connectionId", "providerSenderId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConversation_organizationId_connectionId_id_key" ON "WhatsAppConversation"("organizationId", "connectionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConversation_organizationId_id_key" ON "WhatsAppConversation"("organizationId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppReadCursor_organizationId_userId_idx" ON "WhatsAppReadCursor"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppReadCursor_conversationId_userId_key" ON "WhatsAppReadCursor"("conversationId", "userId");

-- CreateIndex
CREATE INDEX "WhatsAppTemplate_organizationId_connectionId_idx" ON "WhatsAppTemplate"("organizationId", "connectionId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTemplate_organizationId_name_language_key" ON "WhatsAppTemplate"("organizationId", "name", "language");

-- CreateIndex
CREATE INDEX "WhatsAppAuditLog_organizationId_conversationId_createdAt_idx" ON "WhatsAppAuditLog"("organizationId", "conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_organizationId_conversationId_direction_cre_idx" ON "WhatsAppMessage"("organizationId", "conversationId", "direction", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_organizationId_conversationId_occurredAt_id_idx" ON "WhatsAppMessage"("organizationId", "conversationId", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_status_nextAttemptAt_idx" ON "WhatsAppMessage"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_connectionId_externalMessageId_key" ON "WhatsAppMessage"("connectionId", "externalMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_organizationId_clientRequestId_key" ON "WhatsAppMessage"("organizationId", "clientRequestId");

-- AddForeignKey
ALTER TABLE "WhatsAppConnection" ADD CONSTRAINT "WhatsAppConnection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_organizationId_connectionId_fkey" FOREIGN KEY ("organizationId", "connectionId") REFERENCES "WhatsAppConnection"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "Enquiry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_dataRecordId_fkey" FOREIGN KEY ("dataRecordId") REFERENCES "DataRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppReadCursor" ADD CONSTRAINT "WhatsAppReadCursor_organizationId_conversationId_fkey" FOREIGN KEY ("organizationId", "conversationId") REFERENCES "WhatsAppConversation"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppReadCursor" ADD CONSTRAINT "WhatsAppReadCursor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_organizationId_connectionId_fkey" FOREIGN KEY ("organizationId", "connectionId") REFERENCES "WhatsAppConnection"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppAuditLog" ADD CONSTRAINT "WhatsAppAuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppAuditLog" ADD CONSTRAINT "WhatsAppAuditLog_organizationId_conversationId_fkey" FOREIGN KEY ("organizationId", "conversationId") REFERENCES "WhatsAppConversation"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppAuditLog" ADD CONSTRAINT "WhatsAppAuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_organizationId_connectionId_fkey" FOREIGN KEY ("organizationId", "connectionId") REFERENCES "WhatsAppConnection"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_organizationId_connectionId_conversationId_fkey" FOREIGN KEY ("organizationId", "connectionId", "conversationId") REFERENCES "WhatsAppConversation"("organizationId", "connectionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_inbox_reference_check"
 CHECK (("connectionId" IS NULL AND "conversationId" IS NULL AND "clientRequestId" IS NULL)
 OR ("connectionId" IS NOT NULL AND "conversationId" IS NOT NULL
 AND ("direction" <> 'OUTBOUND' OR "clientRequestId" IS NOT NULL)));
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "WhatsAppConnection" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "WhatsAppConversation" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "WhatsAppReadCursor" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "WhatsAppTemplate" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
CREATE TRIGGER crm_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON "WhatsAppAuditLog" FOR EACH ROW EXECUTE FUNCTION crm_tenant_guard();
CREATE FUNCTION crm_whatsapp_phone(phone TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE STRICT AS $normalize$
  SELECT CASE
    WHEN digits LIKE '00%' THEN substring(digits FROM 3)
    WHEN ltrim(phone) LIKE '+%' THEN digits
    WHEN digits ~ '^0[0-9]{10}$' THEN '91' || substring(digits FROM 2)
    WHEN length(digits) = 10 THEN '91' || digits
    ELSE digits END
  FROM (SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS digits) cleaned;
$normalize$;
CREATE INDEX whatsapp_contact_phone_idx ON "Contact" ("organizationId", crm_whatsapp_phone(phone));
CREATE INDEX whatsapp_contact_number_idx ON "Contact" ("organizationId", crm_whatsapp_phone("whatsappNumber"));
END $migration$;
