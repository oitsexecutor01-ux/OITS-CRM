import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { findMatchingContactAndCompany } from "@/lib/integrations";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("oculix:review");
  if (errorResponse) return errorResponse;
  if (user.organizationId !== "legacy-sivan-films") return NextResponse.json({ error: "Configure company-specific integrations before using this feature." }, { status: 403 });

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status")?.trim() || "PENDING";
    const channel = searchParams.get("channel")?.trim() || "";

    const where: Prisma.PendingAiRecordWhereInput = {};
    if (status && status !== "ALL") {
      where.status = status as Prisma.EnumPendingAiStatusFilter;
    }
    if (channel) where.channel = channel;

    const records = await prisma.pendingAiRecord.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        reviewedBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ records });
  } catch (error) {
    return handleApiError(error);
  }
}

// Sandbox helper to simulate an incoming Oculix AI WhatsApp or Phone conversation for testing
export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("oculix:review");
  if (errorResponse) return errorResponse;
  if (user.organizationId !== "legacy-sivan-films") return NextResponse.json({ error: "Configure company-specific integrations before using this feature." }, { status: 403 });

  try {
    const body = await request.json().catch(() => ({}));
    const channel = body.channel === "PHONE" ? "PHONE" : "WHATSAPP";
    const phone = String(body.phone || "+91 98200 11223");
    const senderName = String(body.senderName || "Vikram Joshi");
    const companyName = String(body.companyName || "Apex Manufacturing Pvt Ltd");
    const summary = String(
      body.summary ||
        "Inbound inquiry asking for CRM implementation timeline and pricing for 25 sales users."
    );

    const { contact, company } = await findMatchingContactAndCompany(phone);
    const externalEventId = `sandbox_oculix_${Date.now()}`;

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.pendingAiRecord.create({
        data: {
          externalEventId,
          channel,
          senderName,
          phone,
          companyName: company?.name || companyName,
          summary,
          outcome: "Interested — requested proposal",
          matchedCompanyId: company?.id || null,
          matchedContactId: contact?.id || null,
        },
      });

      await tx.integrationLog.create({
        data: {
          provider: "OCULIX_AI",
          eventType: "SANDBOX_SIMULATION",
          externalId: externalEventId,
          status: "SANDBOX",
          message: `Simulated ${channel} pending AI record for ${phone}`,
        },
      });

      return created;
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
