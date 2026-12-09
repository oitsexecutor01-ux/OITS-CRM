import { withRealtime } from "@/lib/realtime/publish";
import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { importCommitSchema, normalizeCompanyName } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { validateCompanyLinks } from "@/lib/record-links";

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = importCommitSchema.parse(body);

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let rejectedCount = 0;
    const rowResults: Array<{
      rowNumber: number;
      companyName: string;
      outcome: "ADDED" | "UPDATED" | "SKIPPED" | "REJECTED";
      reason?: string;
    }> = [];

    for (const row of parsed.rows) {
      const action = row.action || "ADD";

      if (action === "SKIP") {
        skippedCount += 1;
        rowResults.push({
          rowNumber: row.rowNumber,
          companyName: row.companyName,
          outcome: "SKIPPED",
          reason: "Skipped during duplicate review",
        });
        continue;
      }

      if (
        action === "REJECT" ||
        !row.companyName ||
        row.companyName.trim().length < 2 ||
        (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email))
      ) {
        rejectedCount += 1;
        rowResults.push({
          rowNumber: row.rowNumber,
          companyName: row.companyName || "(empty)",
          outcome: "REJECTED",
          reason: "Validation failed (invalid company name or email)",
        });
        continue;
      }

      const consentStatus = row.consentStatus ?? "UNKNOWN";
      const nameKey = normalizeCompanyName(row.companyName);
      const normName = user.orgRole ? `sheet:${user.id}:${nameKey}` : nameKey;

      try {
        if (action === "UPDATE" && (row.matchedCompanyId || row.matchedContactId)) {
          await prisma.$transaction(async (tx) => {
            await assertLinkedWork(tx, user, { companyId: row.matchedCompanyId, contactId: row.matchedContactId });
            if (row.matchedCompanyId && row.matchedContactId) {
              await validateCompanyLinks(tx, { companyId: row.matchedCompanyId, contactId: row.matchedContactId });
            }
            if (row.matchedCompanyId) {
              await tx.company.update({
                where: { id: row.matchedCompanyId },
                data: {
                  city: row.city || undefined,
                  industry: row.industry || undefined,
                  source: row.source || undefined,
                },
              });
            }
            if (row.matchedContactId) {
              await tx.contact.update({
                where: { id: row.matchedContactId },
                data: {
                  name: row.contactName || undefined,
                  phone: row.phone || undefined,
                  email: row.email || undefined,
                  consentStatus,
                },
              });
            } else if (row.matchedCompanyId && (row.contactName || row.phone || row.email)) {
              await tx.contact.create({
                data: {
                  companyId: row.matchedCompanyId,
                  name: row.contactName || row.companyName,
                  phone: row.phone || null,
                  email: row.email || null,
                  preferredChannel: row.phone ? "PHONE" : "EMAIL",
                  consentStatus,
                },
              });
            }
          });
          updatedCount += 1;
          rowResults.push({
            rowNumber: row.rowNumber,
            companyName: row.companyName,
            outcome: "UPDATED",
          });
        } else {
          await prisma.$transaction(async (tx) => {
            let company = await tx.company.findUnique({
              where: { normalizedName: normName },
            });
            if (!company) {
              company = await tx.company.create({
                data: {
                  name: row.companyName,
                  normalizedName: normName,
                  city: row.city || null,
                  industry: row.industry || null,
                  source: row.source || "Excel Import",
                  assignedStaffId: user.id,
                  sheetOwnerId: user.orgRole ? user.id : null,
                  tags: ["Imported"],
                },
              });
            }

            await assertLinkedWork(tx, user, { companyId: company.id });
            if (row.contactName || row.phone || row.email) {
              await tx.contact.create({
                data: {
                  companyId: company.id,
                  name: row.contactName || `${row.companyName} Contact`,
                  phone: row.phone || null,
                  email: row.email || null,
                  preferredChannel: row.phone ? "PHONE" : "EMAIL",
                  consentStatus,
                },
              });
            }

            await tx.lead.create({
              data: {
                companyName: row.companyName,
                contactName: row.contactName || `${row.companyName} Contact`,
                phone: row.phone || null,
                email: row.email || null,
                city: row.city || null,
                industry: row.industry || null,
                source: row.source || "Excel Import",
                status: "NEW",
                notes: row.notes || null,
                assignedStaffId: user.id,
                companyId: company.id,
              },
            });
          });
          addedCount += 1;
          rowResults.push({
            rowNumber: row.rowNumber,
            companyName: row.companyName,
            outcome: "ADDED",
          });
        }
      } catch (err) {
        rejectedCount += 1;
        rowResults.push({
          rowNumber: row.rowNumber,
          companyName: row.companyName,
          outcome: "REJECTED",
          reason: err instanceof Error ? err.message : "Database error",
        });
      }
    }

    const batch = await prisma.importBatch.create({
      data: {
        fileName: parsed.fileName,
        totalRows: parsed.rows.length,
        addedCount,
        updatedCount,
        skippedCount,
        rejectedCount,
        reportDetails: rowResults,
        importedById: user.id,
      },
      include: {
        importedBy: { select: { id: true, name: true, email: true } },
      },
    });

    return NextResponse.json({ batch, rowResults }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("imports", POSTHandler);
