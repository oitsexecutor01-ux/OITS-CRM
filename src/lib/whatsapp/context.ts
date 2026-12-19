import type { Prisma } from "@prisma/client";
import { requireAuth } from "../auth";
import { ApiError, handleApiError } from "../api-helpers";
import { prisma } from "../prisma";
import { publishRealtime } from "../realtime/publish";
import { withOrganization } from "../tenant-context";

export type InboxUser = NonNullable<Awaited<ReturnType<typeof requireAuth>>["user"]>;

export const isInboxAdmin = (user: InboxUser) => user.isOwner || user.role === "FOUNDER_ADMIN";

export function inboxRoute<Args extends unknown[]>(
  handler: (user: InboxUser, request: Request, ...args: Args) => Promise<Response>,
  adminOnly = false,
) {
  return async (request: Request, ...args: Args) => {
    const { user, errorResponse } = await requireAuth(undefined, "WhatsApp Shared Inbox");
    if (errorResponse) return errorResponse;
    const origin = request.headers.get("origin");
    if (request.method !== "GET" && origin && origin !== new URL(request.url).origin) {
      return Response.json({ error: "Cross-origin inbox requests are not allowed." }, { status: 403 });
    }
    if (adminOnly && !isInboxAdmin(user)) return Response.json({ error: "Workspace admin access required." }, { status: 403 });
    try {
      return await withOrganization(user.organizationId, () => handler(user, request, ...args));
    } catch (error) {
      return handleApiError(error);
    }
  };
}

export type InboxParams = { params: Promise<{ id: string }> };

export async function notifyInbox(organizationId: string) {
  if (!process.env.REALTIME_PUBLISH_URL || !process.env.REALTIME_SECRET) return;
  try {
    await withOrganization(organizationId, async () => {
      const staff = await prisma.user.findMany({ where: { organizationId, isActive: true }, select: { id: true } });
      await publishRealtime(["whatsapp"], staff.map(member => member.id));
    });
  } catch {
    // Saved data reconciles through the existing visible-tab fallback.
  }
}

export async function inboxTransaction<T>(organizationId: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  return withOrganization(organizationId, () => prisma.$transaction(async tx => {
    // Take the same lock as the CRM storage trigger before touching inbox rows.
    // Consent, outbox claims, read cursors and webhook events then serialize.
    const active = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Organization" WHERE id = ${organizationId} AND NOT "isSuspended" FOR UPDATE`;
    if (!active.length) throw new ApiError("Workspace unavailable.", 403);
    return work(tx);
  }, { timeout: 10000 }));
}

export async function getConversation(db: Prisma.TransactionClient, organizationId: string, id: string) {
  const row = await db.whatsAppConversation.findUnique({ where: { id, organizationId } });
  if (!row) throw new ApiError("Conversation not found.", 404);
  return row;
}

export function audit(db: Prisma.TransactionClient, organizationId: string, action: string,
  details: Prisma.InputJsonObject, conversationId: string | null = null, userId: string | null = null) {
  return db.whatsAppAuditLog.create({ data: { organizationId, action, details, conversationId, userId } });
}

export const publicConnection = {
  id: true, provider: true, accountId: true, phoneNumberId: true, displayPhone: true,
  connectionState: true, healthStatus: true, lastWebhookAt: true, lastError: true,
} satisfies Prisma.WhatsAppConnectionSelect;

export const messageView = {
  id: true, conversationId: true, direction: true, messageType: true, templateName: true, templateLanguage: true,
  body: true, mediaUrl: true, mediaMimeType: true, mediaFilename: true, status: true,
  errorMessage: true, occurredAt: true, createdAt: true, sentBy: { select: { name: true } },
} satisfies Prisma.WhatsAppMessageSelect;
