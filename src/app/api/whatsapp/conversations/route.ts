import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { ApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { audit, inboxRoute, inboxTransaction, isInboxAdmin, notifyInbox } from "@/lib/whatsapp/context";
import { inboxPhone, openConversation, saveInbound } from "@/lib/whatsapp/inbound";

const query = z.object({
  filter: z.enum(["all", "unread", "unassigned", "mine"]).default("all"),
  search: z.string().trim().max(120).default(""),
  cursor: z.string().max(512).optional(),
});
const cursorSchema = z.object({ at: z.iso.datetime(), id: z.string().max(128) });
type Cursor = z.infer<typeof cursorSchema>;
type ListRow = { id: string; senderName: string | null; phone: string; lastMessageAt: Date; lastMessagePreview: string | null;
  ownerName: string | null; optedOut: boolean; linkedRecordType: string | null; unread: number };

export const GET = inboxRoute(async (user, request) => {
  const { organizationId, id: userId } = user;
  const { filter, search, cursor } = query.parse(Object.fromEntries(new URL(request.url).searchParams));
  let before: Cursor | null = null;
  if (cursor) {
    try { before = cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))); }
    catch { throw new ApiError("Invalid conversation cursor."); }
  }
  const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const digits = /^[+\d\s().-]+$/.test(search) ? search.replace(/[^0-9]/g, "") : "";
  const phone = digits ? `%${digits}%` : like;
  const filterSql = filter === "mine" ? Prisma.sql`AND c."ownerId" = ${userId}`
    : filter === "unassigned" ? Prisma.sql`AND c."ownerId" IS NULL`
    : filter === "unread" ? Prisma.sql`AND unread.total > 0` : Prisma.empty;
  const pageSize = 25;
  const [rows, connections] = await Promise.all([
    prisma.$queryRaw<ListRow[]>`
      SELECT c.id, c."senderName", c.phone, c."lastMessageAt", c."lastMessagePreview", c."optedOut",
        CASE WHEN coalesce(c."dataRecordId", c."clientId", c."enquiryId", c."contactId", c."companyId") IS NULL
          THEN NULL ELSE c."linkedRecordType" END AS "linkedRecordType",
        owner.name AS "ownerName", unread.total AS unread
      FROM "WhatsAppConversation" c
      LEFT JOIN "User" owner ON owner.id = c."ownerId" AND owner."organizationId" = c."organizationId"
      LEFT JOIN "WhatsAppReadCursor" rc ON rc."conversationId" = c.id AND rc."organizationId" = c."organizationId" AND rc."userId" = ${userId}
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS total FROM "WhatsAppMessage" m
        WHERE m."organizationId" = c."organizationId" AND m."conversationId" = c.id AND m.direction = 'INBOUND'
          AND m."createdAt" > coalesce(rc."lastReadAt", '-infinity'::timestamp)
      ) unread
      WHERE c."organizationId" = ${organizationId}
      ${filterSql}
      ${before ? Prisma.sql`AND (c."lastMessageAt", c.id) < (${new Date(before.at)}, ${before.id})` : Prisma.empty}
      ${search ? Prisma.sql`AND (c."senderName" ILIKE ${like} OR c.phone ILIKE ${phone} OR c."lastMessagePreview" ILIKE ${like}
        OR EXISTS (SELECT 1 FROM "WhatsAppMessage" m WHERE m."organizationId" = c."organizationId" AND m."conversationId" = c.id AND m.body ILIKE ${like}))` : Prisma.empty}
      ORDER BY c."lastMessageAt" DESC, c.id DESC LIMIT ${pageSize + 1}`,
    prisma.whatsAppConnection.findMany({ where: { organizationId }, orderBy: { displayPhone: "asc" },
      select: { id: true, displayPhone: true, provider: true, connectionState: true } }),
  ]);
  const last = rows[pageSize - 1];
  return Response.json({ conversations: rows.slice(0, pageSize), connections,
    nextCursor: rows.length > pageSize && last
      ? Buffer.from(JSON.stringify({ at: last.lastMessageAt, id: last.id })).toString("base64url") : null });
});

const startInput = z.object({
  phone: z.string().trim().min(1).max(40),
  senderName: z.string().trim().max(120).optional(),
  inboundMessage: z.string().trim().min(1).max(4096).optional(),
  simulationId: z.uuid().optional(),
}).and(z.union([
  z.object({ connectionId: z.string().min(1).max(128), localSandbox: z.literal(false).optional() }),
  z.object({ localSandbox: z.literal(true) }),
]));

export const POST = inboxRoute(async (user, request) => {
  const input = startInput.parse(await request.json());
  if (input.localSandbox && (process.env.NODE_ENV !== "development" || (!isInboxAdmin(user) && user.orgRole !== "GENERAL_MANAGER"))) {
    throw new ApiError("Local Sandbox setup is unavailable for this account.", 403);
  }
  const phone = inboxPhone(input.phone);
  const { organizationId } = user;
  const conversation = await inboxTransaction(organizationId, async tx => {
    const localPhoneNumberId = `sandbox:${organizationId}:local-test`;
    let connection = await tx.whatsAppConnection.findUnique({ where: input.localSandbox
      ? { organizationId, provider_phoneNumberId: { provider: "SANDBOX", phoneNumberId: localPhoneNumberId } }
      : { organizationId, id: input.connectionId } });
    if (input.localSandbox && !connection) {
      connection = await tx.whatsAppConnection.create({ data: {
        organizationId, provider: "SANDBOX", accountId: `sandbox:${organizationId}`,
        phoneNumberId: localPhoneNumberId, displayPhone: "Local test number",
        connectionState: "CONNECTED", healthStatus: "HEALTHY",
      } });
      await audit(tx, organizationId, "CONNECTION_CREATED", { connectionId: connection.id, provider: connection.provider }, null, user.id);
    }
    if (!connection) throw new ApiError("Connection not found.", 404);
    if (connection.connectionState !== "CONNECTED") throw new ApiError("Connect WhatsApp before starting a chat.", 409);
    if (input.inboundMessage && connection.provider !== "SANDBOX") throw new ApiError("Inbound simulation requires Sandbox.", 422);
    const row = await openConversation(tx, connection, phone, input.senderName || undefined);
    if (input.inboundMessage) await saveInbound(tx, connection, {
      id: `sandbox:inbound:${input.simulationId ?? randomUUID()}`, phone, name: input.senderName,
      at: new Date(), body: input.inboundMessage, type: "TEXT",
    });
    return { id: row.id };
  });
  await notifyInbox(user.organizationId);
  return Response.json({ conversation }, { status: 201 });
});
