import { Prisma, type MessageDeliveryStatus, type WhatsAppConnection, type WhatsAppMessageType } from "@prisma/client";
import { ApiError } from "../api-helpers";
import { normalizePhone } from "../validators";
import { audit, inboxTransaction } from "./context";
import { canApplyStatus, consentKeyword } from "./rules";

export function inboxPhone(input: string, provider = false) {
  const phone = normalizePhone(provider ? `+${input}` : input);
  if (!/^[1-9]\d{6,14}$/.test(phone) || !/^[+\d\s().-]+$/.test(input)) {
    throw new ApiError("Enter a valid phone number with its country code.", 422);
  }
  return phone;
}

export async function matchPhone(db: Prisma.TransactionClient, organizationId: string, phone: string) {
  const matches = await db.$queryRaw<{ id: string; companyId: string }[]>`
    SELECT contact.id, contact."companyId"
    FROM "Contact" contact
    JOIN "Company" company ON company.id = contact."companyId" AND company."organizationId" = contact."organizationId"
    WHERE contact."organizationId" = ${organizationId} AND company."sheetOwnerId" IS NULL AND company."directoryRemovedAt" IS NULL
      AND (crm_whatsapp_phone(contact.phone) = ${phone} OR crm_whatsapp_phone(contact."whatsappNumber") = ${phone})
    LIMIT 2`;
  // Ambiguous numbers and private spreadsheet records need manual review.
  const contact = matches.length === 1 ? matches[0] : null;
  return contact ? { linkedRecordType: "CONTACT" as const, linkedRecordId: contact.id, contactId: contact.id, companyId: contact.companyId } : {};
}

export async function openConversation(db: Prisma.TransactionClient, connection: WhatsAppConnection, phone: string,
  senderName?: string | null, eventAt?: Date) {
  const { organizationId, id: connectionId } = connection;
  const key = { organizationId, connectionId, providerSenderId: phone };
  const where = { organizationId_connectionId_providerSenderId: key };
  const existing = await db.whatsAppConversation.findUnique({ where });
  if (existing) return existing;
  const links = await matchPhone(db, organizationId, phone);
  const row = await db.whatsAppConversation.create({
    data: { ...key, ...links, phone, senderName, ...(eventAt ? { lastMessageAt: eventAt } : {}) },
  });
  if (links.linkedRecordId) await audit(db, organizationId, "AUTO_LINKED", links, row.id);
  return row;
}

export type InboundMessage = {
  id: string; phone: string; name?: string; at: Date; body: string; type: WhatsAppMessageType;
  media?: { id: string; mimeType?: string; filename?: string };
};

export type DeliveryEvent = { id: string; callbackId?: string; at: Date; status: MessageDeliveryStatus; error?: string };

export async function saveInbound(tx: Prisma.TransactionClient, connection: WhatsAppConnection, event: InboundMessage) {
  const { organizationId, id: connectionId } = connection;
  if (await tx.whatsAppMessage.findUnique({
    where: { connectionId_externalMessageId: { connectionId, externalMessageId: event.id }, organizationId },
    select: { id: true },
  })) return null;
  const row = await openConversation(tx, connection, event.phone, event.name, event.at);
  const prior = await tx.whatsAppMessage.findFirst({
    where: { organizationId, conversationId: row.id, direction: "INBOUND" },
    orderBy: { createdAt: "desc" }, select: { createdAt: true },
  });
  const receivedAt = new Date(Math.max(Date.now(), prior ? prior.createdAt.getTime() + 1 : 0));
  await tx.whatsAppMessage.create({
    data: {
      organizationId, connectionId, conversationId: row.id, externalMessageId: event.id,
      direction: "INBOUND", messageType: event.type, toPhone: event.phone, body: event.body,
      providerMediaId: event.media?.id, mediaMimeType: event.media?.mimeType, mediaFilename: event.media?.filename,
      status: "DELIVERED", occurredAt: event.at, providerEventAt: event.at, createdAt: receivedAt,
    },
  });
  const keyword = event.type === "TEXT" ? consentKeyword(event.body) : null;
  const applyConsent = keyword && (!row.consentEventAt || event.at > row.consentEventAt ||
    (event.at.getTime() === row.consentEventAt.getTime() && keyword === "OUT" && !row.optedOut));
  const consent = !applyConsent ? {} : keyword === "OUT" ? {
    optedOut: true, optedOutAt: event.at, consentEventAt: event.at,
    optInAt: null, optInSource: null, optInScope: null,
  } : {
    optedOut: false, optedOutAt: null, consentEventAt: event.at,
    optInAt: event.at, optInSource: "WHATSAPP_KEYWORD", optInScope: "UTILITY",
  };
  const newest = !row.lastMessagePreview || event.at >= row.lastMessageAt;
  const updated = await tx.whatsAppConversation.update({ where: { id: row.id, organizationId }, data: {
    ...consent,
    ...(newest ? { lastMessageAt: event.at, lastMessagePreview: (event.body || (event.type === "IMAGE" ? "Image" : "Document")).slice(0, 240),
      ...(event.name ? { senderName: event.name } : {}) } : {}),
    ...(!row.lastCustomerMessageAt || event.at > row.lastCustomerMessageAt ? { lastCustomerMessageAt: event.at } : {}),
  } });
  if (applyConsent) {
    await audit(tx, organizationId, keyword === "OUT" ? "CUSTOMER_OPT_OUT" : "CUSTOMER_OPT_IN",
      { keyword: event.body.trim().toUpperCase(), externalMessageId: event.id, ...(keyword === "IN" ? { scope: "UTILITY" } : {}) }, row.id);
  }
  return updated;
}

async function saveDelivery(tx: Prisma.TransactionClient, connection: WhatsAppConnection, event: DeliveryEvent) {
  const { organizationId, id: connectionId } = connection;
  const row = await tx.whatsAppMessage.findFirst({
    where: {
      organizationId, connectionId, direction: "OUTBOUND",
      OR: [{ externalMessageId: event.id }, ...(event.callbackId ? [{
        id: event.callbackId, externalMessageId: null,
        OR: [{ dispatchStartedAt: { not: null } }, { uncertainDelivery: true }],
      }] : [])],
    },
  });
  if (!row || !canApplyStatus(row.status, row.providerEventAt, event.status, event.at, row.uncertainDelivery)) return;
  await tx.whatsAppMessage.update({ where: { id: row.id, organizationId }, data: {
    externalMessageId: event.id, status: event.status, providerEventAt: event.at,
    errorMessage: event.status === "FAILED" ? event.error ?? "Meta reported a delivery failure." : null,
    uncertainDelivery: false, dispatchStartedAt: null,
  } });
}

export async function processWebhookBatch(connection: Pick<WhatsAppConnection, "id" | "organizationId">,
  messages: InboundMessage[], deliveries: DeliveryEvent[]) {
  return inboxTransaction(connection.organizationId, async tx => {
    const current = await tx.whatsAppConnection.findUnique({
      where: { id: connection.id, organizationId: connection.organizationId },
    });
    if (!current || current.connectionState === "DISCONNECTED") return false;
    for (const message of messages) await saveInbound(tx, current, message);
    for (const delivery of deliveries) await saveDelivery(tx, current, delivery);
    await tx.whatsAppConnection.update({
      where: { id: current.id, organizationId: current.organizationId }, data: { lastWebhookAt: new Date(), updatedAt: current.updatedAt },
    });
    return true;
  });
}

