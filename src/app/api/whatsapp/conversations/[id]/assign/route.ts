import { z } from "zod";
import { ApiError } from "@/lib/api-helpers";
import { audit, getConversation, inboxRoute, inboxTransaction, notifyInbox, type InboxParams } from "@/lib/whatsapp/context";

export const POST = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const { organizationId } = user;
  const { ownerId } = z.object({ ownerId: z.string().min(1).max(128).nullable() }).parse(await request.json());
  await inboxTransaction(organizationId, async tx => {
    const row = await getConversation(tx, organizationId, id);
    if (ownerId && !await tx.user.findFirst({ where: { id: ownerId, organizationId, isActive: true }, select: { id: true } })) {
      throw new ApiError("Choose an active staff member in your workspace.", 422);
    }
    if (row.ownerId === ownerId) return;
    await tx.whatsAppConversation.update({ where: { id, organizationId }, data: { ownerId } });
    await audit(tx, organizationId, "ASSIGNMENT_CHANGED", { previousOwnerId: row.ownerId, ownerId }, id, user.id);
  });
  await notifyInbox(organizationId);
  return Response.json({ ownerId });
});
