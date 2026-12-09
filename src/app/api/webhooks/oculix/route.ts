import { withOrganization } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findMatchingContactAndCompany } from "@/lib/integrations";

async function POSTHandler(request: Request) {
  const secret = process.env.OCULIX_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Oculix webhook is not configured." }, { status: 503 });
  }
  if (request.headers.get("x-oculix-secret") !== secret) {
    return NextResponse.json({ error: "Unauthorized Oculix webhook." }, { status: 401 });
  }

  try {
    const payload = await request.json();
    const externalEventId = String(payload.eventId || payload.id || "");
    if (!externalEventId) {
      return NextResponse.json({ error: "eventId is required." }, { status: 400 });
    }

    const existing = await prisma.pendingAiRecord.findUnique({
      where: { externalEventId },
    });
    if (existing) {
      await prisma.integrationLog.create({
        data: {
          provider: "OCULIX_AI",
          eventType: "PENDING_RECORD_DUPLICATE",
          externalId: externalEventId,
          status: "DUPLICATE_IGNORED",
          message: `Ignored duplicate Oculix event ${externalEventId}`,
        },
      });
      return NextResponse.json({ received: true, duplicate: true });
    }

    const phone = String(payload.phone || "");
    const email = payload.email ? String(payload.email) : null;
    const { contact, company } = await findMatchingContactAndCompany(phone, email);

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.pendingAiRecord.create({
        data: {
          externalEventId,
          channel: String(payload.channel || "WHATSAPP").toUpperCase() === "PHONE" ? "PHONE" : "WHATSAPP",
          senderName: payload.senderName ? String(payload.senderName) : contact?.name || null,
          phone,
          email,
          companyName: payload.companyName ? String(payload.companyName) : company?.name || null,
          summary: String(payload.summary || "Incoming AI conversation"),
          transcript: payload.transcript ? String(payload.transcript) : null,
          outcome: payload.outcome ? String(payload.outcome) : null,
          matchedCompanyId: company?.id || null,
          matchedContactId: contact?.id || null,
        },
      });

      await tx.integrationLog.create({
        data: {
          provider: "OCULIX_AI",
          eventType: "PENDING_RECORD_CREATED",
          externalId: externalEventId,
          status: "SUCCESS",
          message: `Queued ${created.channel} record from ${phone} for Founder/Admin review`,
        },
      });

      return created;
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    console.error("[Oculix Webhook Error]:", error);
    return NextResponse.json({ error: "Invalid Oculix payload." }, { status: 400 });
  }
}

export const POST = (request: Request) => withOrganization("legacy-sivan-films", () => POSTHandler(request));
