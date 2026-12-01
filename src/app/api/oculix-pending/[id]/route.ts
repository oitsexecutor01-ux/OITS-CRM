import { createRecordReference } from "@/lib/record-reference";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { normalizeCompanyName, oculixReviewSchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("oculix:review");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = oculixReviewSchema.parse(body);

    const pending = await prisma.pendingAiRecord.findUnique({ where: { id } });
    if (!pending) {
      return NextResponse.json({ error: "Pending AI record not found." }, { status: 404 });
    }
    if (pending.status !== "PENDING") {
      return NextResponse.json(
        { error: "This record has already been reviewed." },
        { status: 409 }
      );
    }

    if (parsed.action === "REJECT") {
      const rejected = await prisma.pendingAiRecord.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: "REJECTED",
          reviewedById: user.id,
          reviewedAt: new Date(),
        },
      });
      if (rejected.count === 0) throw new ApiError("This record has already been reviewed.", 409);
      return NextResponse.json({ record: await prisma.pendingAiRecord.findUnique({ where: { id } }) });
    }

    // ENTER_TO_CRM
    if (!parsed.confirmed) {
      return NextResponse.json(
        { error: "Explicit confirmation is required before saving to CRM." },
        { status: 400 }
      );
    }
    if (!parsed.destination) {
      return NextResponse.json(
        { error: "Please select a destination (LEAD, ENQUIRY, or CLIENT)." },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.pendingAiRecord.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "ENTERED_CRM" },
      });
      if (claimed.count === 0) throw new ApiError("This record has already been reviewed.", 409);
      const targetCompanyName =
        parsed.companyName?.trim() || pending.companyName?.trim() || `Prospect ${pending.phone}`;
      const targetContactName =
        parsed.contactName?.trim() || pending.senderName?.trim() || targetCompanyName;

      // Match existing company or create without duplicates
      let company = parsed.matchedCompanyId
        ? await tx.company.findUnique({ where: { id: parsed.matchedCompanyId } })
        : await tx.company.findUnique({
            where: { normalizedName: normalizeCompanyName(targetCompanyName) },
          });

      if (!company) {
        company = await tx.company.create({
          data: {
            name: targetCompanyName,
            normalizedName: normalizeCompanyName(targetCompanyName),
            source: pending.channel === "WHATSAPP" ? "WhatsApp" : "AI Call",
            assignedStaffId: user.id,
            tags: ["Oculix AI"],
          },
        });
      }

      // Match existing contact or create
      let contact = parsed.matchedContactId
        ? await tx.contact.findUnique({ where: { id: parsed.matchedContactId } })
        : null;

      if (!contact) {
        contact = await tx.contact.create({
          data: {
            companyId: company.id,
            name: targetContactName,
            phone: pending.phone,
            whatsappNumber: pending.channel === "WHATSAPP" ? pending.phone : null,
            email: pending.email || null,
            preferredChannel: pending.channel === "WHATSAPP" ? "WHATSAPP" : "PHONE",
            consentStatus: "UNKNOWN",
          },
        });
      }

      if (contact.companyId !== company.id) throw new ApiError("Contact must belong to the selected company.");

      let createdRecordId = "";
      let activityEnquiryId: string | null = null;
      let activityClientId: string | null = null;

      if (parsed.destination === "LEAD") {
        const lead = await tx.lead.create({
          data: {
            companyName: company.name,
            contactName: contact.name,
            phone: pending.phone,
            email: pending.email,
            source: pending.channel === "WHATSAPP" ? "WhatsApp" : "AI Call",
            status: "QUALIFIED",
            notes: pending.summary,
            assignedStaffId: user.id,
            companyId: company.id,
          },
        });
        createdRecordId = lead.id;
      } else if (parsed.destination === "ENQUIRY") {
        const enquiry = await tx.enquiry.create({
          data: {
            title: `${company.name} — ${parsed.service || "AI Inquiry"}`,
            service: parsed.service || "CRM / Consultation",
            requirement: parsed.requirement || pending.summary,
            stage: "NEW",
            notes: pending.summary,
            companyId: company.id,
            contactId: contact.id,
            ownerId: user.id,
          },
        });
        createdRecordId = enquiry.id;
        activityEnquiryId = enquiry.id;
      } else {
        // CLIENT
        const existingClient = await tx.client.findUnique({
          where: { companyId: company.id },
        });
        if (existingClient) {
          createdRecordId = existingClient.id;
          activityClientId = existingClient.id;
        } else {
          const client = await tx.client.create({
            data: {
              clientCode: createRecordReference("OITS"),
              companyId: company.id,
              service: parsed.service || "Oculix AI Onboarded Service",
              agreedScope: parsed.requirement || pending.summary,
              primaryContactId: contact.id,
              preservedNotes: pending.summary,
              convertedById: user.id,
            },
          });
          createdRecordId = client.id;
          activityClientId = client.id;
        }
      }

      await tx.activity.create({
        data: {
          type: pending.channel === "WHATSAPP" ? "WHATSAPP" : "CALL",
          summary: `[Oculix AI ${pending.channel}] ${pending.summary}`,
          outcome: `Entered to CRM as ${parsed.destination}`,
          staffId: user.id,
          companyId: company.id,
          contactId: contact.id,
          enquiryId: activityEnquiryId,
          clientId: activityClientId,
        },
      });

      const updatedPending = await tx.pendingAiRecord.update({
        where: { id },
        data: {
          status: "ENTERED_CRM",
          destination: parsed.destination,
          matchedCompanyId: company.id,
          matchedContactId: contact.id,
          createdRecordId,
          reviewedById: user.id,
          reviewedAt: new Date(),
        },
      });

      return { record: updatedPending, createdRecordId, companyId: company.id };
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
