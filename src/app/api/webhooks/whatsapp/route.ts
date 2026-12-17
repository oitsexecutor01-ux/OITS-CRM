import { z } from "zod";
import { systemPrisma } from "@/lib/prisma";
import { inboxPhone, processWebhookBatch, type DeliveryEvent, type InboundMessage } from "@/lib/whatsapp/inbound";
import { notifyInbox } from "@/lib/whatsapp/context";
import { verifyWebhookSignature, webhookChallenge } from "@/lib/whatsapp/rules";

const webhook = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({
    id: z.string(),
    changes: z.array(z.object({
      field: z.string(),
      value: z.object({
        metadata: z.object({ phone_number_id: z.string().optional() }).optional(),
        contacts: z.array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() })).optional(),
        messages: z.array(z.unknown()).default([]),
        statuses: z.array(z.unknown()).default([]),
      }),
    })),
  })),
});

const media = z.object({ id: z.string(), mime_type: z.string().optional(), filename: z.string().optional(), caption: z.string().optional() });
const inbound = z.object({
  id: z.string().min(1).max(512), from: z.string().regex(/^\d{7,15}$/), timestamp: z.string().regex(/^\d{1,10}$/),
  type: z.string(), text: z.object({ body: z.string() }).optional(), image: media.optional(), document: media.optional(),
  button: z.object({ text: z.string().optional() }).optional(),
  interactive: z.object({ button_reply: z.object({ title: z.string() }).optional(), list_reply: z.object({ title: z.string() }).optional() }).optional(),
});
const delivery = z.object({
  id: z.string().min(1).max(512), timestamp: z.string().regex(/^\d{1,10}$/),
  status: z.enum(["sent", "delivered", "read", "failed"]),
  biz_opaque_callback_data: z.string().max(512).optional(),
  errors: z.array(z.object({ code: z.number().optional() })).optional(),
});

export async function GET(request: Request) {
  let expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  const phoneNumberId = new URL(request.url).searchParams.get("phoneNumberId");
  if (phoneNumberId) {
    const connection = await systemPrisma.whatsAppConnection.findUnique({
      where: { provider_phoneNumberId: { provider: "META_CLOUD", phoneNumberId } },
      select: { verifyTokenRef: true, connectionState: true },
    });
    if (!connection || connection.connectionState === "DISCONNECTED") expected = undefined;
    else if (connection.verifyTokenRef) expected = process.env[connection.verifyTokenRef];
  }
  const challenge = webhookChallenge(request.url, expected);
  return challenge === null ? Response.json({ error: "Webhook verification failed." }, { status: 403 })
    : new Response(challenge, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function POST(request: Request) {
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength > 2_000_000) return Response.json({ error: "Webhook payload is too large." }, { status: 413 });
  if (!verifyWebhookSignature(raw, request.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) {
    return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
  }
  let payload;
  try { payload = webhook.parse(JSON.parse(new TextDecoder().decode(raw))); }
  catch { return Response.json({ error: "Invalid webhook payload." }, { status: 400 }); }

  const affected = new Set<string>();
  try {
    for (const entry of payload.entry) for (const { field, value } of entry.changes) {
      if (field !== "messages") continue;
      const phoneNumberId = value.metadata?.phone_number_id;
      const connections = await systemPrisma.whatsAppConnection.findMany({
        where: { provider: "META_CLOUD", accountId: entry.id, ...(phoneNumberId ? { phoneNumberId } : {}),
          organization: { isSuspended: false } },
        select: { id: true, organizationId: true, connectionState: true },
        take: 2,
      });
      if (connections.length !== 1 || connections[0].connectionState === "DISCONNECTED") continue;
      const connection = connections[0];
      const messages: InboundMessage[] = [];
      const deliveries: DeliveryEvent[] = [];
      for (const input of value.messages) {
        const result = inbound.safeParse(input);
        if (!result.success) continue;
        const msg = result.data;
        const at = new Date(Math.min(Date.now(), Number(msg.timestamp) * 1000));
        const attachment = msg.type === "image" ? msg.image : msg.type === "document" ? msg.document : undefined;
        const name = value.contacts?.find(contact => contact.wa_id === msg.from)?.profile?.name.slice(0, 120);
        if (msg.from.startsWith("0")) continue;
        const body = msg.text?.body ?? attachment?.caption ?? msg.button?.text ??
          msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title ??
          (attachment ? "" : `[${msg.type.slice(0, 40)} message]`);
        messages.push({ id: msg.id, phone: inboxPhone(msg.from, true), at, name, body: body.slice(0, 10000),
          type: attachment ? msg.type === "image" ? "IMAGE" : "DOCUMENT" : "TEXT",
          media: attachment ? { id: attachment.id, mimeType: attachment.mime_type, filename: attachment.filename?.slice(0, 160) } : undefined });
      }
      messages.sort((a, b) => a.at.getTime() - b.at.getTime());
      for (const input of value.statuses) {
        const result = delivery.safeParse(input);
        if (!result.success) continue;
        const event = result.data;
        const status = event.status === "sent" ? "SENT" : event.status === "delivered" ? "DELIVERED" : event.status === "read" ? "READ" : "FAILED";
        deliveries.push({ id: event.id, callbackId: event.biz_opaque_callback_data,
          at: new Date(Number(event.timestamp) * 1000), status,
          error: event.errors?.[0]?.code ? `Meta delivery failed (code ${event.errors[0].code}).` : undefined });
      }
      if (await processWebhookBatch(connection, messages, deliveries)) affected.add(connection.organizationId);
    }
  } catch {
    return Response.json({ error: "Webhook storage temporarily unavailable." }, { status: 503 });
  } finally {
    await Promise.all([...affected].map(notifyInbox));
  }
  return Response.json({ received: true });
}
