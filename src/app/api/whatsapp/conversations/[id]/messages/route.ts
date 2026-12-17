import { prisma } from "@/lib/prisma";
import { inboxRoute, messageView, notifyInbox, type InboxParams } from "@/lib/whatsapp/context";
import { dispatchMessage, messageInput, queueMessage } from "@/lib/whatsapp/outbox";

export const POST = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const result = await queueMessage(user.organizationId, id, user.id, messageInput.parse(await request.json()));
  if (result.duplicate) return Response.json({ message: result.message });
  try {
    await dispatchMessage(user.organizationId, result.message.id);
    const message = await prisma.whatsAppMessage.findUnique({
      where: { id: result.message.id, organizationId: user.organizationId }, select: messageView,
    });
    return Response.json({ message: message ?? result.message }, { status: 201 });
  } catch {
    // The durable row is already committed. The worker reconciles it.
    return Response.json({ message: result.message }, { status: 201 });
  } finally {
    await notifyInbox(user.organizationId);
  }
});
