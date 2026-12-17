import { z } from "zod";
import { ApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { hasUserPermission } from "@/lib/rbac";
import { getConversation, inboxRoute, messageView, type InboxParams } from "@/lib/whatsapp/context";
import { inboxRecords } from "@/lib/whatsapp/records";
import { customerWindow } from "@/lib/whatsapp/rules";

export const GET = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const { organizationId } = user;
  const row = await getConversation(prisma, organizationId, id);
  const before = z.string().min(1).max(128).nullable().parse(new URL(request.url).searchParams.get("before"));
  const anchor = before ? await prisma.whatsAppMessage.findFirst({
    where: { id: before, organizationId, conversationId: id }, select: { occurredAt: true, id: true },
  }) : null;
  if (before && !anchor) throw new ApiError("Invalid message cursor.", 422);
  const readThrough = await prisma.whatsAppMessage.findFirst({
    where: { organizationId, conversationId: id, direction: "INBOUND" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true },
  });
  const [messages, staff, linked, connection, templates] = await Promise.all([
    prisma.whatsAppMessage.findMany({
      where: { organizationId, conversationId: id, ...(anchor ? { OR: [
        { occurredAt: { lt: anchor.occurredAt } }, { occurredAt: anchor.occurredAt, id: { lt: anchor.id } },
      ] } : {}) },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 61,
      select: { ...messageView, providerMediaId: true },
    }),
    prisma.user.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    row.linkedRecordType && row.linkedRecordId
      ? inboxRecords(prisma, user, row.linkedRecordType, { id: row.linkedRecordId }) : Promise.resolve([]),
    prisma.whatsAppConnection.findUniqueOrThrow({ where: { id: row.connectionId, organizationId },
      select: { provider: true, displayPhone: true, connectionState: true } }),
    prisma.whatsAppTemplate.findMany({
      where: { organizationId, connectionId: row.connectionId, approvalState: "APPROVED", isSendable: true },
      orderBy: [{ name: "asc" }, { language: "asc" }],
    }),
  ]);
  return Response.json({
    conversation: {
      id, phone: row.phone, senderName: row.senderName, ownerId: row.ownerId, connectionId: row.connectionId,
      optedOut: row.optedOut, optedOutAt: row.optedOutAt, optInAt: row.optInAt, optInSource: row.optInSource,
      optInScope: row.optInScope,
    },
    staff, connection, templates, linkedRecord: linked[0] ? { ...linked[0], type: row.linkedRecordType } : null,
    canCreateEnquiry: (["companies:write", "contacts:write", "enquiries:write"] as const).every(permission => hasUserPermission(user, permission)),
    window: customerWindow(row.lastCustomerMessageAt), readThroughId: readThrough?.id,
    olderCursor: messages.length > 60 ? messages[59].id : null,
    messages: messages.slice(0, 60).reverse().map(({ providerMediaId, ...message }) => ({
      ...message, mediaUrl: providerMediaId ? `/api/whatsapp/media/${message.id}` : message.mediaUrl,
    })),
  });
});
