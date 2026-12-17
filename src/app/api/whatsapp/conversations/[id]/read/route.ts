import { z } from "zod";
import { ApiError } from "@/lib/api-helpers";
import { getConversation, inboxRoute, inboxTransaction, type InboxParams } from "@/lib/whatsapp/context";
import { publishRealtime } from "@/lib/realtime/publish";

const input = z.object({ throughMessageId: z.string().min(1).max(128).optional() });

export const POST = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const { organizationId } = user;
  const raw = await request.text();
  const { throughMessageId } = input.parse(raw ? JSON.parse(raw) : {});
  const changed = await inboxTransaction(organizationId, async tx => {
    await getConversation(tx, organizationId, id);
    const message = await tx.whatsAppMessage.findFirst({
      where: { id: throughMessageId, conversationId: id, organizationId, direction: "INBOUND" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { createdAt: true },
    });
    if (throughMessageId && !message) throw new ApiError("Message not found.", 404);
    if (!message) return false;
    const where = { conversationId_userId: { conversationId: id, userId: user.id } };
    const existing = await tx.whatsAppReadCursor.findUnique({ where });
    if (existing && existing.lastReadAt >= message.createdAt) return false;
    await tx.whatsAppReadCursor.upsert({
      where, create: { organizationId, conversationId: id, userId: user.id, lastReadAt: message.createdAt },
      update: { lastReadAt: message.createdAt },
    });
    return true;
  });
  if (changed) await publishRealtime(["whatsapp"], [user.id]).catch(() => {});
  return Response.json({ changed });
});
