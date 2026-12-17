import { z } from "zod";
import { changeConnection } from "@/lib/whatsapp/connections";
import { inboxRoute, notifyInbox, type InboxParams } from "@/lib/whatsapp/context";

export const PATCH = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const { action } = z.object({ action: z.enum(["check", "reconnect", "disconnect"]) }).parse(await request.json());
  const connection = await changeConnection(user.organizationId, user.id, id, action);
  await notifyInbox(user.organizationId);
  return Response.json({ connection });
}, true);
