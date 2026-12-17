import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit, inboxRoute, inboxTransaction, notifyInbox, publicConnection } from "@/lib/whatsapp/context";
import { changeConnection } from "@/lib/whatsapp/connections";
import { inboxPhone } from "@/lib/whatsapp/inbound";
import { metaRegistration } from "@/lib/whatsapp/meta";

const input = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("META_CLOUD"), accountId: z.string().regex(/^\d{1,40}$/),
    phoneNumberId: z.string().regex(/^\d{1,40}$/), displayPhone: z.string().trim().max(40).optional() }),
  z.object({ provider: z.literal("SANDBOX"), displayPhone: z.string().trim().min(1).max(40) }),
]);

export const GET = inboxRoute(async user => Response.json({ connections: await prisma.whatsAppConnection.findMany({
  where: { organizationId: user.organizationId }, orderBy: { displayPhone: "asc" }, select: publicConnection,
}) }), true);

export const POST = inboxRoute(async (user, request) => {
  const parsed = input.parse(await request.json());
  const { organizationId } = user;
  const meta = parsed.provider === "META_CLOUD" ? metaRegistration(organizationId, parsed.accountId, parsed.phoneNumberId) : null;
  const sandboxPhone = parsed.provider === "SANDBOX" ? inboxPhone(parsed.displayPhone) : null;
  const row = await inboxTransaction(organizationId, async tx => {
    const connection = await tx.whatsAppConnection.create({ data: {
      organizationId, provider: parsed.provider, accountId: meta?.accountId ?? `sandbox:${organizationId}`,
      phoneNumberId: meta?.phoneNumberId ?? `sandbox:${organizationId}:${sandboxPhone}`,
      displayPhone: sandboxPhone ? `+${sandboxPhone}` : parsed.displayPhone || meta!.phoneNumberId,
      secretRef: meta?.secretRef, verifyTokenRef: meta?.verifyTokenRef,
      connectionState: meta ? "PENDING" : "CONNECTED", healthStatus: meta ? "UNCHECKED" : "HEALTHY",
    }, select: publicConnection });
    await audit(tx, organizationId, "CONNECTION_CREATED", { connectionId: connection.id, provider: connection.provider }, null, user.id);
    return connection;
  });
  const connection = meta ? await changeConnection(organizationId, user.id, row.id, "reconnect") : row;
  await notifyInbox(organizationId);
  return Response.json({ connection }, { status: 201 });
}, true);
