import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { sendWhatsAppSchema, normalizePhone } from "@/lib/validators";
import { fetchWithRetry, findMatchingContactAndCompany } from "@/lib/integrations";
import { handleApiError } from "@/lib/api-helpers";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("integrations:write");
  if (errorResponse) return errorResponse;
  if (user.organizationId !== "legacy-sivan-films") return NextResponse.json({ error: "Company-specific integration setup is required." }, { status: 403 });

  try {
    const body = await request.json();
    const parsed = sendWhatsAppSchema.parse(body);

    const apiUrl = process.env.WHATSAPP_API_URL || "https://graph.facebook.com/v20.0";
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

    let resolvedCompanyId = parsed.companyId || null;
    let resolvedContactId = parsed.contactId || null;
    if (!resolvedCompanyId || !resolvedContactId) {
      const matched = await findMatchingContactAndCompany(parsed.toPhone);
      resolvedCompanyId = resolvedCompanyId || matched.company?.id || null;
      resolvedContactId = resolvedContactId || matched.contact?.id || null;
    }

    await assertLinkedWork(prisma, user, { companyId: resolvedCompanyId, contactId: resolvedContactId, enquiryId: parsed.enquiryId });

    const toDigits = normalizePhone(parsed.toPhone) || parsed.toPhone.replace(/\D/g, "");

    let externalMessageId = `sandbox_wa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let deliveryStatus: "SENT" | "FAILED" = "SENT";
    let errorMessage: string | null = null;
    let attempts = 1;
    let mode: "SUCCESS" | "FAILED" | "SANDBOX" = "SANDBOX";

    if (phoneNumberId && accessToken) {
      const payload = parsed.templateName
        ? {
            messaging_product: "whatsapp",
            to: toDigits,
            type: "template",
            template: {
              name: parsed.templateName,
              language: { code: "en" },
            },
          }
        : {
            messaging_product: "whatsapp",
            to: toDigits,
            type: "text",
            text: { body: parsed.body },
          };

      try {
        const result = await fetchWithRetry(
          `${apiUrl}/${phoneNumberId}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
          },
          3
        );
        attempts = result.attempts;
        const json = await result.response.json().catch(() => ({}));
        if (result.response.ok && json.messages?.[0]?.id) {
          externalMessageId = json.messages[0].id;
          deliveryStatus = "SENT";
          mode = "SUCCESS";
        } else {
          deliveryStatus = "FAILED";
          mode = "FAILED";
          errorMessage = json.error?.message || `HTTP ${result.response.status}`;
        }
      } catch (err) {
        deliveryStatus = "FAILED";
        mode = "FAILED";
        errorMessage = err instanceof Error ? err.message : "Network error";
      }
    }

    const record = await prisma.$transaction(async (tx) => {
      const msg = await tx.whatsAppMessage.create({
        data: {
          externalMessageId,
          direction: "OUTBOUND",
          toPhone: parsed.toPhone,
          templateName: parsed.templateName || null,
          body: parsed.body,
          status: deliveryStatus,
          errorMessage,
          retryCount: attempts - 1,
          companyId: resolvedCompanyId,
          contactId: resolvedContactId,
          enquiryId: parsed.enquiryId || null,
          sentById: user.id,
        },
      });

      await tx.activity.create({
        data: {
          type: "WHATSAPP",
          summary: parsed.templateName
            ? `WhatsApp template "${parsed.templateName}" sent to ${parsed.toPhone}: ${parsed.body}`
            : `WhatsApp message sent to ${parsed.toPhone}: ${parsed.body}`,
          outcome:
            mode === "SANDBOX"
              ? "Sent (Sandbox Mode)"
              : deliveryStatus === "SENT"
              ? "Sent via WhatsApp Business API"
              : `Failed: ${errorMessage}`,
          staffId: user.id,
          companyId: resolvedCompanyId,
          contactId: resolvedContactId,
          enquiryId: parsed.enquiryId || null,
        },
      });

      await tx.integrationLog.create({
        data: {
          provider: "WHATSAPP",
          eventType: "OUTBOUND_MESSAGE",
          externalId: externalMessageId,
          status: mode,
          attempts,
          message:
            mode === "SANDBOX"
              ? `Sandbox WhatsApp message logged for ${parsed.toPhone}`
              : deliveryStatus === "SENT"
              ? `WhatsApp message delivered to API for ${parsed.toPhone}`
              : `WhatsApp send failed: ${errorMessage}`,
        },
      });

      return msg;
    });

    return NextResponse.json(
      {
        message: record,
        mode,
      },
      { status: deliveryStatus === "FAILED" ? 502 : 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
