import { z } from "zod";
import { ApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { audit, inboxRoute, inboxTransaction, isInboxAdmin, notifyInbox } from "@/lib/whatsapp/context";
import { fetchMetaTemplate } from "@/lib/whatsapp/meta";
import { templateIdentity } from "@/lib/whatsapp/outbox";

export const GET = inboxRoute(async (user, request) => {
  const connectionId = z.string().min(1).max(128).nullable().parse(new URL(request.url).searchParams.get("connectionId"));
  const templates = await prisma.whatsAppTemplate.findMany({
    where: { organizationId: user.organizationId, connectionId: connectionId ?? undefined,
      ...(isInboxAdmin(user) ? {} : { approvalState: "APPROVED", isSendable: true }) },
    orderBy: [{ name: "asc" }, { language: "asc" }],
  });
  return Response.json({ templates });
});

const input = templateIdentity.extend({
  connectionId: z.string().min(1).max(128),
  category: z.enum(["UTILITY", "MARKETING", "AUTHENTICATION"]).default("UTILITY"),
  approvalState: z.enum(["APPROVED", "PENDING", "REJECTED"]).default("PENDING"),
  body: z.string().trim().max(4096).default(""),
});

export const POST = inboxRoute(async (user, request) => {
  const { organizationId } = user;
  const parsed = input.parse(await request.json());
  const connection = await prisma.whatsAppConnection.findUnique({ where: { id: parsed.connectionId, organizationId } });
  if (!connection) throw new ApiError("Connection not found.", 404);
  if (connection.connectionState !== "CONNECTED") throw new ApiError("Connect WhatsApp before registering templates.", 409);
  if (connection.provider === "TWILIO") throw new ApiError("This connection uses an unsupported transport.", 422);
  if (connection.provider === "SANDBOX" && !parsed.body) throw new ApiError("Enter a template body for Sandbox.", 422);
  const values = connection.provider === "META_CLOUD" ? await fetchMetaTemplate(connection, parsed.name, parsed.language) : {
    category: parsed.category, approvalState: parsed.approvalState, body: parsed.body, isSendable: !parsed.body.includes("{{"),
  };
  const template = await inboxTransaction(organizationId, async tx => {
    const where = { organizationId_name_language: { organizationId, name: parsed.name, language: parsed.language } };
    const existing = await tx.whatsAppTemplate.findUnique({ where });
    if (existing && existing.connectionId !== connection.id) throw new ApiError("This name and language are already registered to another inbox connection.", 409);
    const row = await tx.whatsAppTemplate.upsert({ where, create: {
      organizationId, connectionId: connection.id, name: parsed.name, language: parsed.language, ...values,
    }, update: values });
    await audit(tx, organizationId, "TEMPLATE_REGISTERED", { templateId: row.id, connectionId: connection.id,
      name: row.name, language: row.language, approvalState: row.approvalState }, null, user.id);
    return row;
  });
  await notifyInbox(organizationId);
  return Response.json({ template }, { status: 201 });
}, true);
