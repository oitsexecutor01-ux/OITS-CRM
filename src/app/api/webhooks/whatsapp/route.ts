import { withOrganization } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findMatchingContactAndCompany, verifyHmacSha256 } from "@/lib/integrations";

async function GETHandler(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && expectedToken && token === expectedToken) {
    return new NextResponse(challenge || "", { status: 200 });
  }
  return NextResponse.json({ error: "Webhook verification failed." }, { status: 403 });
}

async function POSTHandler(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyHmacSha256(rawBody, signature, process.env.WHATSAPP_APP_SECRET)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody);
    const entries = Array.isArray(payload.entry) ? payload.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change.value || {};

        // 1. Handle Delivery Status Callbacks
        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const st of statuses) {
          const extId = st.id;
          const statusStr = String(st.status || "").toUpperCase();
          if (extId && ["SENT", "DELIVERED", "READ", "FAILED"].includes(statusStr)) {
            await prisma.whatsAppMessage.updateMany({
              where: { externalMessageId: extId },
              data: {
                status: statusStr as "SENT" | "DELIVERED" | "READ" | "FAILED",
                errorMessage: st.errors?.[0]?.title || null,
              },
            });
            await prisma.integrationLog.create({
              data: {
                provider: "WHATSAPP",
                eventType: "DELIVERY_STATUS",
                externalId: extId,
                status: "SUCCESS",
                message: `Message ${extId} status updated to ${statusStr}`,
              },
            });
          }
        }

        // 2. Handle Inbound Messages (with duplicate prevention)
        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const msg of messages) {
          const extId = msg.id;
          if (!extId) continue;

          const existingEvent = await prisma.pendingAiRecord.findUnique({
            where: { externalEventId: `wa_${extId}` },
          });
          if (existingEvent) {
            await prisma.integrationLog.create({
              data: {
                provider: "WHATSAPP",
                eventType: "INBOUND_DUPLICATE",
                externalId: extId,
                status: "DUPLICATE_IGNORED",
                message: `Ignored duplicate WhatsApp webhook ${extId}`,
              },
            });
            continue;
          }

          const fromPhone = String(msg.from || "");
          const textBody = msg.text?.body || "[Non-text WhatsApp message]";
          const senderName = value.contacts?.[0]?.profile?.name || null;

          const { contact, company } = await findMatchingContactAndCompany(fromPhone);

          await prisma.pendingAiRecord.create({
            data: {
              externalEventId: `wa_${extId}`,
              channel: "WHATSAPP",
              senderName,
              phone: fromPhone,
              companyName: company?.name || null,
              summary: textBody,
              matchedCompanyId: company?.id || null,
              matchedContactId: contact?.id || null,
            },
          });

          await prisma.integrationLog.create({
            data: {
              provider: "WHATSAPP",
              eventType: "INBOUND_MESSAGE",
              externalId: extId,
              status: "SUCCESS",
              message: `Inbound WhatsApp from ${fromPhone} queued for Oculix AI review`,
            },
          });
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("[WhatsApp Webhook Error]:", error);
    return NextResponse.json({ error: "Invalid webhook payload." }, { status: 400 });
  }
}

export const GET = (request: Request) => withOrganization("legacy-sivan-films", () => GETHandler(request));

export const POST = (request: Request) => withOrganization("legacy-sivan-films", () => POSTHandler(request));
