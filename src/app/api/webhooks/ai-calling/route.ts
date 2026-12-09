import { withOrganization } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findMatchingContactAndCompany, verifyHmacSha256 } from "@/lib/integrations";

async function POSTHandler(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-webhook-signature");
  const secret = process.env.AI_CALLING_WEBHOOK_SECRET;

  if (!secret) {
    return NextResponse.json({ error: "AI calling webhook is not configured." }, { status: 503 });
  }
  if (request.headers.get("x-webhook-secret") !== secret) {
    if (!verifyHmacSha256(rawBody, signature, secret)) {
      return NextResponse.json({ error: "Unauthorized webhook." }, { status: 401 });
    }
  }

  try {
    const payload = JSON.parse(rawBody);
    const externalCallId = String(payload.callId || payload.id || "");
    if (!externalCallId) {
      return NextResponse.json({ error: "callId is required." }, { status: 400 });
    }

    // Duplicate webhook prevention
    const existing = await prisma.aiCallRecord.findUnique({
      where: { externalCallId },
    });
    const incomingStatus = String(payload.status || "COMPLETED").toUpperCase();
    const incomingSummary = String(payload.summary || "AI call completed.");
    if (existing?.rawPayload && existing.status === incomingStatus && existing.summary === incomingSummary) {
      await prisma.integrationLog.create({
        data: {
          provider: "AI_CALLING",
          eventType: "CALL_WEBHOOK_DUPLICATE",
          externalId: externalCallId,
          status: "DUPLICATE_IGNORED",
          message: `Ignored duplicate AI call webhook ${externalCallId}`,
        },
      });
      return NextResponse.json({ received: true, duplicate: true });
    }

    const phone = String(payload.phone || payload.from || "");
    const summary = incomingSummary;
    const outcome = payload.outcome ? String(payload.outcome) : null;
    const { contact, company } = await findMatchingContactAndCompany(phone);

    // Find a fallback staff user if needed for Activity logging
    const fallbackAdmin = await prisma.user.findFirst({
      where: { role: "FOUNDER_ADMIN", isActive: true },
      select: { id: true },
    });

    await prisma.$transaction(async (tx) => {
      const callData = {
          externalCallId,
          provider: String(payload.provider || "AI_CALLING_PROVIDER"),
          phone,
          direction: String(payload.direction || "INBOUND").toUpperCase(),
          status: incomingStatus,
          durationSeconds:
            typeof payload.durationSeconds === "number" ? payload.durationSeconds : null,
          summary,
          outcome,
          recordingUrl: payload.recordingUrl ? String(payload.recordingUrl) : null,
          rawPayload: payload,
          companyId: existing?.companyId || company?.id || null,
          contactId: existing?.contactId || contact?.id || null,
      };
      if (existing) {
        await tx.aiCallRecord.update({ where: { id: existing.id }, data: callData });
      } else {
        await tx.aiCallRecord.create({ data: callData });
      }

      if (company && fallbackAdmin) {
        await tx.activity.create({
          data: {
            type: "CALL",
            summary: `[AI Call] ${summary}`,
            outcome: outcome || undefined,
            staffId: fallbackAdmin.id,
            companyId: company.id,
            contactId: contact?.id || null,
          },
        });
      }

      // Also queue in Oculix Pending AI Records if not already present
      const existingPending = await tx.pendingAiRecord.findUnique({
        where: { externalEventId: `call_${externalCallId}` },
      });
      if (!existingPending) {
        await tx.pendingAiRecord.create({
          data: {
            externalEventId: `call_${externalCallId}`,
            channel: "PHONE",
            senderName: contact?.name || payload.callerName || null,
            phone,
            companyName: company?.name || payload.companyName || null,
            summary,
            transcript: payload.transcript ? String(payload.transcript) : null,
            outcome,
            matchedCompanyId: company?.id || null,
            matchedContactId: contact?.id || null,
          },
        });
      }

      await tx.integrationLog.create({
        data: {
          provider: "AI_CALLING",
          eventType: "CALL_SUMMARY_RECEIVED",
          externalId: externalCallId,
          status: "SUCCESS",
          message: `Processed AI call ${externalCallId} for ${phone}`,
        },
      });
    });

    return NextResponse.json({ received: true }, { status: 201 });
  } catch (error) {
    console.error("[AI Calling Webhook Error]:", error);
    return NextResponse.json({ error: "Invalid webhook payload." }, { status: 400 });
  }
}

export const POST = (request: Request) => withOrganization("legacy-sivan-films", () => POSTHandler(request));
