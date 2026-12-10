import { retryTransactionConflict } from "@/lib/retry-transaction-conflict";
import { withRealtime } from "@/lib/realtime/publish";
import { moveWorkflowWork } from "@/lib/workflow-work";
import { savedSalesProfile } from "@/lib/sales-flow";
import { crmReadScopes } from "@/lib/org-access";
import { assertScopedAssignment, assertWorkOwner } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { createRecordReference } from "@/lib/record-reference";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { convertToClientSchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";

async function POSTHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("enquiries:convert_client");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = convertToClientSchema.parse(body);

    const result = await retryTransactionConflict(() => prisma.$transaction(async (tx) => {
      const scope = await crmReadScopes(user, tx);
      const enquiry = await tx.enquiry.findUnique({
        where: { id, AND: [scope.enquiry] },
        include: {
          company: {
            include: {
              client: true,
              contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
            },
          },
          quotations: {
            where: scope.quotation,
            orderBy: { createdAt: "desc" },
          },
          client: true,
          handoffs: { select: { id: true } },
        },
      });

      if (!enquiry) throw new ApiError("Enquiry not found.", 404);
      assertWorkOwner(user, enquiry.ownerId);
      if (enquiry.stage !== "WON") throw new ApiError("Only WON enquiries can be converted.");
      if (enquiry.client || enquiry.handoffs.length > 0) {
        throw new ApiError("This enquiry has already been converted to a client.", 409);
      }

      const profile = savedSalesProfile(enquiry.profile);
      const kickoffDate = parsed.kickoffDate || profile?.kickoffDate;
      const targetDeliveryDate = parsed.targetDeliveryDate || profile?.targetDeliveryDate;
      const acceptedQuote =
        enquiry.quotations.find((q) => q.status === "ACCEPTED") || enquiry.quotations[0];
      const resolvedQuoteRef = parsed.acceptedQuoteRef || acceptedQuote?.quoteRef || profile?.acceptedQuoteRef || null;
      const resolvedScope = parsed.agreedScope || enquiry.requirement;
      const resolvedPrimaryContactId =
        parsed.primaryContactId ||
        enquiry.contactId ||
        enquiry.company.contacts[0]?.id ||
        null;

      await validateCompanyLinks(tx, { companyId: enquiry.companyId, contactId: resolvedPrimaryContactId });
      let targetClient = null;

      if (parsed.mode === "EXISTING_CLIENT") {
        if (!parsed.existingClientId) {
          throw new Error("EXISTING_CLIENT_REQUIRED");
        }
        targetClient = await tx.client.findUnique({
          where: { id: parsed.existingClientId, AND: [scope.client] },
        });
        if (!targetClient) {
          throw new Error("EXISTING_CLIENT_NOT_FOUND");
        }

        if (targetClient.companyId !== enquiry.companyId) {
          throw new ApiError("Select a client belonging to the enquiry company.");
        }

        const mergedNotes = [
          targetClient.preservedNotes,
          `--- Converted Enquiry: ${enquiry.title} (${enquiry.service}) ---`,
          enquiry.notes ? `Notes: ${enquiry.notes}` : null,
          parsed.additionalNotes ? `Conversion Notes: ${parsed.additionalNotes}` : null,
        ]
          .filter(Boolean)
          .join("\n\n");

        targetClient = await tx.client.update({
          where: { id: targetClient.id },
          data: {
            sourceEnquiryId: targetClient.sourceEnquiryId ?? enquiry.id,
            acceptedQuoteRef: targetClient.acceptedQuoteRef ?? resolvedQuoteRef,
            agreedScope: targetClient.agreedScope ?? resolvedScope,
            preservedNotes: mergedNotes || null,
          },
        });
      } else {
        if (enquiry.company.client) {
          const existingCompanyClient = await tx.client.findUnique({ where: { id: enquiry.company.client.id, AND: [scope.client] } });
          if (!existingCompanyClient) throw new ApiError("This company is already registered as a client.", 409);
          const mergedNotes = [
            existingCompanyClient.preservedNotes,
            `--- Converted Enquiry: ${enquiry.title} (${enquiry.service}) ---`,
            enquiry.notes ? `Notes: ${enquiry.notes}` : null,
            parsed.additionalNotes ? `Conversion Notes: ${parsed.additionalNotes}` : null,
          ]
            .filter(Boolean)
            .join("\n\n");

          targetClient = await tx.client.update({
            where: { id: existingCompanyClient.id },
            data: {
              acceptedQuoteRef: existingCompanyClient.acceptedQuoteRef ?? resolvedQuoteRef,
              agreedScope: existingCompanyClient.agreedScope ?? resolvedScope,
              preservedNotes: mergedNotes || null,
            },
          });
        } else {
          const clientCode = createRecordReference("OITS");
          const preservedNotes = [
            enquiry.notes,
            parsed.additionalNotes ? `Conversion Notes: ${parsed.additionalNotes}` : null,
          ]
            .filter(Boolean)
            .join("\n\n");

          targetClient = await tx.client.create({
            data: {
              clientCode,
              companyId: enquiry.companyId,
              sourceEnquiryId: enquiry.id,
              service: enquiry.service,
              requirement: enquiry.requirement,
              quotedAmount: enquiry.quotedAmount,
              currency: enquiry.currency,
              acceptedQuoteRef: resolvedQuoteRef,
              agreedScope: resolvedScope,
              kickoffDate: kickoffDate ? new Date(kickoffDate) : null,
              targetDeliveryDate: targetDeliveryDate
                ? new Date(targetDeliveryDate)
                : null,
              primaryContactId: resolvedPrimaryContactId,
              preservedNotes: preservedNotes || null,
              convertedById: user.id,
            },
          });
        }
      }

      await moveWorkflowWork(tx, "ENQUIRY", enquiry.id, "CLIENTS", targetClient.id, targetClient.companyId);

      await assertScopedAssignment(user, parsed.deliveryOwnerId || undefined, user.id, tx);

      // Create Delivery Handoff linked to original company, enquiry, and client
      const handoff = await tx.deliveryHandoff.create({
        data: {
          clientId: targetClient.id,
          companyId: targetClient.companyId,
          enquiryId: enquiry.id,
          primaryContactId: resolvedPrimaryContactId,
          deliveryOwnerId: parsed.deliveryOwnerId || null,
          createdById: user.id,
          agreedScope: resolvedScope,
          acceptedQuoteRef: resolvedQuoteRef,
          kickoffDate: kickoffDate ? new Date(kickoffDate) : null,
          targetDeliveryDate: targetDeliveryDate
            ? new Date(targetDeliveryDate)
            : null,
          handoffNotes: parsed.handoffNotes || parsed.additionalNotes || null,
          status: parsed.deliveryOwnerId ? "IN_PROGRESS" : "PENDING_HANDOFF",
        },
      });

      await tx.handoffHistory.create({
        data: {
          handoffId: handoff.id,
          status: handoff.status,
          note: `Delivery handoff initiated from Won enquiry "${enquiry.title}".`,
          updatedById: user.id,
        },
      });

      await tx.activity.updateMany({
        where: { enquiryId: enquiry.id },
        data: { clientId: targetClient.id },
      });

      await tx.activity.create({
        data: {
          type: "STAGE_CHANGE",
          summary: `Won enquiry "${enquiry.title}" converted to Client (${targetClient.clientCode}) & Delivery Handoff created.`,
          outcome: `Quote Ref: ${resolvedQuoteRef || "N/A"}`,
          fromStage: "WON",
          toStage: "CLIENT",
          staffId: user.id,
          companyId: targetClient.companyId,
          contactId: resolvedPrimaryContactId,
          enquiryId: enquiry.id,
          clientId: targetClient.id,
        },
      });

      return { client: targetClient, handoff };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000, maxWait: 10000 }));

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "EXISTING_CLIENT_REQUIRED") {
        return NextResponse.json(
          { error: "Please select an existing client." },
          { status: 400 }
        );
      }
      if (error.message === "EXISTING_CLIENT_NOT_FOUND") {
        return NextResponse.json(
          { error: "Selected existing client was not found." },
          { status: 404 }
        );
      }
    }
    return handleApiError(error);
  }
}

export const POST = withRealtime("enquiries", POSTHandler);
