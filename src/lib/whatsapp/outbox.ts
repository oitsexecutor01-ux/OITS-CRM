import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../api-helpers";
import { prisma, systemPrisma } from "../prisma";
import { withOrganization } from "../tenant-context";
import { audit, getConversation, inboxTransaction, messageView, notifyInbox } from "./context";
import { fetchMetaTemplate, graphUrl, metaError, metaMessagePayload, metaToken } from "./meta";
import { sendRestriction } from "./rules";

const templateName = z.string().trim().regex(/^[a-z0-9_]{1,512}$/);
const templateLanguage = z.string().trim().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/);
const httpsUrl = z.url({ protocol: /^https$/ }).max(2048).refine(input => {
  const url = new URL(input);
  return !url.username && !url.password;
}, "Use an HTTPS attachment URL without credentials.");

export const templateIdentity = z.object({ name: templateName, language: templateLanguage });
export const messageInput = z.discriminatedUnion("messageType", [
  z.object({ messageType: z.literal("TEXT"), body: z.string().trim().min(1).max(4096) }),
  z.object({ messageType: z.literal("TEMPLATE"), templateName, templateLanguage }),
  z.object({ messageType: z.literal("IMAGE"), mediaUrl: httpsUrl, body: z.string().trim().max(1024).optional() }),
  z.object({ messageType: z.literal("DOCUMENT"), mediaUrl: httpsUrl, body: z.string().trim().max(1024).optional(),
    mediaFilename: z.string().trim().max(160).regex(/^[^\x00-\x1f\x7f/\\]+$/).optional() }),
]).and(z.object({ clientRequestId: z.uuid() }));

export async function queueMessage(organizationId: string, conversationId: string, userId: string,
  input: z.infer<typeof messageInput>) {
  return inboxTransaction(organizationId, async tx => {
    const conversation = await getConversation(tx, organizationId, conversationId);
    const existing = await tx.whatsAppMessage.findUnique({
      where: { organizationId_clientRequestId: { organizationId, clientRequestId: input.clientRequestId } }, select: messageView,
    });
    if (existing) {
      if (existing.conversationId !== conversationId) throw new ApiError("This request ID was used in another conversation.", 409);
      return { message: existing, duplicate: true };
    }
    if (conversation.optedOut) throw new ApiError("This customer has opted out of WhatsApp messages.", 403);
    const connection = await tx.whatsAppConnection.findUniqueOrThrow({ where: { id: conversation.connectionId, organizationId } });
    if (connection.connectionState !== "CONNECTED") throw new ApiError("The WhatsApp connection is unavailable.", 409);
    if (connection.provider === "TWILIO") throw new ApiError("This connection uses an unsupported transport.", 422);
    const template = input.messageType === "TEMPLATE" ? await tx.whatsAppTemplate.findFirst({ where: {
      organizationId, connectionId: connection.id, name: input.templateName, language: input.templateLanguage,
    } }) : null;
    const restriction = sendRestriction(conversation, input.messageType, template);
    if (restriction) throw new ApiError(restriction.message, restriction.status);

    const body = template?.body ?? ("body" in input ? input.body ?? "" : "");
    const message = await tx.whatsAppMessage.create({
      data: {
        organizationId, conversationId, connectionId: connection.id, clientRequestId: input.clientRequestId,
        toPhone: conversation.providerSenderId, direction: "OUTBOUND", messageType: input.messageType, body,
        templateName: template?.name, templateLanguage: template?.language,
        mediaUrl: "mediaUrl" in input ? input.mediaUrl : undefined,
        mediaFilename: "mediaFilename" in input ? input.mediaFilename : undefined,
        mediaMimeType: input.messageType === "DOCUMENT" ? "application/pdf" : undefined,
        sentById: userId, companyId: conversation.companyId, contactId: conversation.contactId, enquiryId: conversation.enquiryId,
      },
      select: messageView,
    });
    await tx.whatsAppConversation.update({
      where: { id: conversationId, organizationId }, data: {
        lastMessageAt: message.occurredAt, lastMessagePreview: (body || (input.messageType === "IMAGE" ? "Image" : "Document")).slice(0, 240),
      },
    });
    await audit(tx, organizationId, template ? "TEMPLATE_QUEUED" : "MESSAGE_QUEUED",
      { messageId: message.id, messageType: input.messageType, ...(template ? { name: template.name, language: template.language } : {}) },
      conversationId, userId);
    return { message, duplicate: false };
  });
}

const retryDelays = [5_000, 30_000];
const claimTimeout = 120_000;

type Outcome =
  | { kind: "sent"; externalMessageId: string }
  | { kind: "retry" | "failed" | "uncertain"; error: string; retryAfter?: number };

export async function dispatchMessage(organizationId: string, id: string) {
  const claim = await inboxTransaction(organizationId, async tx => {
    const message = await tx.whatsAppMessage.findUnique({
      where: { id, organizationId, direction: "OUTBOUND", status: "QUEUED", nextAttemptAt: { lte: new Date() } },
      include: { connection: true, conversation: true },
    });
    if (!message?.connection || !message.conversation) return null;
    if (message.dispatchStartedAt) {
      if (Date.now() - message.dispatchStartedAt.getTime() >= claimTimeout) {
        await tx.whatsAppMessage.update({
          where: { id, organizationId }, data: { status: "FAILED", uncertainDelivery: true, dispatchStartedAt: null,
            errorMessage: "Delivery is unconfirmed after an interrupted send. Check Meta before resending." },
        });
        await audit(tx, organizationId, "SEND_UNCERTAIN", { messageId: id }, message.conversationId, message.sentById);
        return { settled: true } as const;
      }
      return null;
    }
    const template = message.templateName && message.templateLanguage ? await tx.whatsAppTemplate.findFirst({
      where: { organizationId, connectionId: message.connection.id, name: message.templateName, language: message.templateLanguage },
    }) : null;
    const restriction = sendRestriction(message.conversation, message.messageType, template);
    const error = message.connection.connectionState !== "CONNECTED" ? "The WhatsApp connection is unavailable."
      : restriction?.message;
    if (error) {
      await tx.whatsAppMessage.update({ where: { id, organizationId }, data: { status: "FAILED", errorMessage: error } });
      await audit(tx, organizationId, "SEND_BLOCKED", { messageId: id, error }, message.conversationId, message.sentById);
      return { settled: true } as const;
    }
    const started = new Date();
    await tx.whatsAppMessage.update({ where: { id, organizationId }, data: { dispatchStartedAt: started } });
    return { message, connection: message.connection, template, started };
  });
  if (!claim) return false;
  if ("settled" in claim) return true;

  const { message, connection, template, started } = claim;
  let outcome: Outcome;
  if (connection.provider === "SANDBOX") {
    outcome = { kind: "sent", externalMessageId: `sandbox:${randomUUID()}` };
  } else if (connection.provider === "META_CLOUD") {
    try {
      const token = metaToken(connection);
      const url = graphUrl(`${connection.phoneNumberId}/messages`);
      if (template) {
        const current = await fetchMetaTemplate(connection, template.name, template.language);
        if (!current.isSendable || current.approvalState !== "APPROVED" || current.category !== template.category || current.body !== template.body) {
          throw new ApiError("This Meta template changed. Ask an admin to refresh it in the template registry.", 422);
        }
      }
      // Recheck policy after any provider lookup, immediately before dispatch.
      const conversation = await withOrganization(organizationId, () => prisma.whatsAppConversation.findUnique({
        where: { id: message.conversation!.id, organizationId, connection: { connectionState: "CONNECTED" } },
      }));
      const restriction = conversation ? sendRestriction(conversation, message.messageType, template)
        : { message: "The WhatsApp connection is unavailable.", status: 409 };
      outcome = restriction ? { kind: "failed", error: restriction.message }
        : await sendMeta(url, token, message);
    } catch (error) {
      outcome = { kind: "failed", error: error instanceof ApiError ? error.message : "Could not validate the Meta connection or template." };
    }
  } else {
    outcome = { kind: "failed", error: "This connection uses an unsupported transport." };
  }

  await inboxTransaction(organizationId, async tx => {
    const retry = outcome.kind === "retry" && message.retryCount < retryDelays.length;
    const saved = await tx.whatsAppMessage.updateMany({
      where: { id, organizationId, status: "QUEUED", dispatchStartedAt: started },
      data: outcome.kind === "sent"
        ? { status: "SENT", externalMessageId: outcome.externalMessageId, dispatchStartedAt: null, errorMessage: null }
        : {
          status: retry ? "QUEUED" : "FAILED", dispatchStartedAt: null,
          errorMessage: outcome.error, uncertainDelivery: outcome.kind === "uncertain",
          ...(retry ? { retryCount: { increment: 1 },
            nextAttemptAt: new Date(Date.now() + Math.max(retryDelays[message.retryCount], outcome.retryAfter ?? 0)) } : {}),
        },
    });
    // A signed delivery event may have already advanced this message.
    if (saved.count) await audit(tx, organizationId,
      outcome.kind === "sent" ? "MESSAGE_SENT" : retry ? "SEND_RETRY_SCHEDULED" : outcome.kind === "uncertain" ? "SEND_UNCERTAIN" : "SEND_FAILED",
      { messageId: id, ...(outcome.kind !== "sent" ? { error: outcome.error } : {}) }, message.conversationId, message.sentById);
  });
  return true;
}

async function sendMeta(url: URL, token: string, message: Parameters<typeof metaMessagePayload>[0]): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(metaMessagePayload(message)),
    });
  } catch {
    return { kind: "uncertain", error: "Meta did not confirm receipt. Check delivery before resending." };
  }
  const body = await response.json().catch(() => null);
  const externalMessageId = body?.messages?.[0]?.id;
  if (response.ok && typeof externalMessageId === "string" && externalMessageId.length) return { kind: "sent", externalMessageId };
  const code = body?.error?.code;
  if (response.status === 429 || [130429, 131056, 80007, 4].includes(code)) {
    const hint = response.headers.get("retry-after") ?? "";
    const retryAfter = /^\d+$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - Date.now();
    return { kind: "retry", error: metaError(response.status, body),
      retryAfter: Number.isFinite(retryAfter) ? Math.min(86400000, Math.max(0, retryAfter)) : undefined };
  }
  if (response.ok || response.status >= 500 || response.status === 408) {
    return { kind: "uncertain", error: `Meta did not confirm receipt (HTTP ${response.status}). Check delivery before resending.` };
  }
  return { kind: "failed", error: metaError(response.status, body) };
}

export async function runOutboxBatch() {
  const rows = await systemPrisma.whatsAppMessage.findMany({
    where: {
      status: "QUEUED", direction: "OUTBOUND", connection: { organization: { isSuspended: false } },
      nextAttemptAt: { lte: new Date() },
      OR: [{ dispatchStartedAt: null }, { dispatchStartedAt: { lte: new Date(Date.now() - claimTimeout) } }],
    },
    select: { id: true, organizationId: true }, orderBy: { nextAttemptAt: "asc" }, take: 20,
  });
  for (const row of rows) {
    try {
      if (await dispatchMessage(row.organizationId, row.id)) await notifyInbox(row.organizationId);
    }
    catch { console.error("[WhatsApp outbox] Could not process queued message", row.id); }
  }
}
