import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { triggerAiCallSchema } from "@/lib/validators";
import { fetchWithRetry, findMatchingContactAndCompany } from "@/lib/integrations";
import { handleApiError } from "@/lib/api-helpers";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("integrations:write");
  if (errorResponse) return errorResponse;
  if (user.organizationId !== "legacy-sivan-films") return NextResponse.json({ error: "Company-specific integration setup is required." }, { status: 403 });

  try {
    const body = await request.json();
    const parsed = triggerAiCallSchema.parse(body);

    const apiUrl = process.env.AI_CALLING_API_URL;
    const apiKey = process.env.AI_CALLING_API_KEY;

    let resolvedCompanyId = parsed.companyId || null;
    let resolvedContactId = parsed.contactId || null;
    if (!resolvedCompanyId || !resolvedContactId) {
      const matched = await findMatchingContactAndCompany(parsed.phone);
      resolvedCompanyId = resolvedCompanyId || matched.company?.id || null;
      resolvedContactId = resolvedContactId || matched.contact?.id || null;
    }

    await assertLinkedWork(prisma, user, { companyId: resolvedCompanyId, contactId: resolvedContactId, enquiryId: parsed.enquiryId });

    let externalCallId = `sandbox_call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let provider = "SANDBOX";
    let callStatus = "COMPLETED_SANDBOX";
    let summary = `Sandbox AI call initiated for ${parsed.phone}. Objective: ${parsed.objective}`;
    let outcome = "Sandbox call simulated — awaiting live AI calling credentials.";
    let mode: "SUCCESS" | "FAILED" | "SANDBOX" = "SANDBOX";
    let attempts = 1;

    if (apiUrl && apiKey) {
      provider = "CONFIGURED_AI_PROVIDER";
      try {
        const res = await fetchWithRetry(
          apiUrl,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              phone: parsed.phone,
              objective: parsed.objective,
              metadata: {
                companyId: resolvedCompanyId,
                contactId: resolvedContactId,
                enquiryId: parsed.enquiryId,
              },
            }),
          },
          3
        );
        attempts = res.attempts;
        const json = await res.response.json().catch(() => ({}));
        if (res.response.ok) {
          externalCallId = json.callId || json.id || externalCallId;
          callStatus = json.status || "INITIATED";
          summary = json.summary || `AI call dispatched to ${parsed.phone}: ${parsed.objective}`;
          outcome = json.outcome || "Call initiated with AI provider";
          mode = "SUCCESS";
        } else {
          callStatus = "FAILED";
          mode = "FAILED";
          outcome = json.error || `Provider HTTP ${res.response.status}`;
        }
      } catch (err) {
        callStatus = "FAILED";
        mode = "FAILED";
        outcome = err instanceof Error ? err.message : "Network error";
      }
    }

    const record = await prisma.$transaction(async (tx) => {
      const call = await tx.aiCallRecord.create({
        data: {
          externalCallId,
          provider,
          phone: parsed.phone,
          direction: "OUTBOUND",
          status: callStatus,
          summary,
          outcome,
          companyId: resolvedCompanyId,
          contactId: resolvedContactId,
          enquiryId: parsed.enquiryId || null,
          initiatedById: user.id,
        },
      });

      await tx.activity.create({
        data: {
          type: "CALL",
          summary,
          outcome,
          staffId: user.id,
          companyId: resolvedCompanyId,
          contactId: resolvedContactId,
          enquiryId: parsed.enquiryId || null,
        },
      });

      await tx.integrationLog.create({
        data: {
          provider: "AI_CALLING",
          eventType: "OUTBOUND_AI_CALL",
          externalId: externalCallId,
          status: mode,
          attempts,
          message: outcome,
        },
      });

      return call;
    });

    return NextResponse.json(
      { call: record, mode },
      { status: mode === "FAILED" ? 502 : 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
