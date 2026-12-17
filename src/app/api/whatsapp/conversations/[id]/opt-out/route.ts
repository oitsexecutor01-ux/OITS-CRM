import { z } from "zod";
import { audit, getConversation, inboxRoute, inboxTransaction, notifyInbox, type InboxParams } from "@/lib/whatsapp/context";

const input = z.discriminatedUnion("optedOut", [
  z.object({ optedOut: z.literal(true) }),
  z.object({ optedOut: z.literal(false), source: z.string().trim().min(3).max(300),
    scope: z.enum(["UTILITY", "MARKETING", "AUTHENTICATION", "ALL"]) }),
]);

export const POST = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const { organizationId } = user;
  const consent = input.parse(await request.json());
  const optedOut = await inboxTransaction(organizationId, async tx => {
    const row = await getConversation(tx, organizationId, id);
    if (consent.optedOut && row.optedOut) return true;
    const at = new Date();
    await tx.whatsAppConversation.update({ where: { id, organizationId }, data: consent.optedOut
      ? { optedOut: true, optedOutAt: at, consentEventAt: at, optInAt: null, optInScope: null, optInSource: null }
      : { optedOut: false, optedOutAt: null, consentEventAt: at, optInAt: at, optInScope: consent.scope, optInSource: consent.source } });
    await audit(tx, organizationId, consent.optedOut ? "STAFF_OPT_OUT" : "STAFF_OPT_IN",
      consent.optedOut ? {} : { source: consent.source, scope: consent.scope }, id, user.id);
    return consent.optedOut;
  });
  await notifyInbox(organizationId);
  return Response.json({ optedOut });
});
