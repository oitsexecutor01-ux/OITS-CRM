import { dataFolders } from "./data-folders";
import { ApiError } from "./api-helpers";
import { createHash, randomUUID } from "node:crypto";
import { campaignModel } from "./campaign-access";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { normalizePhone } from "./validators";
import { analyzeBulkRows, bulkCompanyKey, bulkCompanyName, bulkProfile, type BulkResult, type BulkRow, type DuplicateIndex } from "./bulk-data-import";

export async function bulkDuplicateIndex(user: OrgAccount, db: Prisma.TransactionClient = prisma, reuseExisting = false, folderId?: string): Promise<DuplicateIndex> {
  const scope = await crmReadScopes(user, db);
  const [companies, contacts, leads] = await Promise.all([
    db.company.findMany({ where: scope.company, select: { id: true, name: true } }),
    db.contact.findMany({ where: { company: scope.company }, select: { phone: true, whatsappNumber: true, email: true } }),
    db.lead.findMany({ where: scope.lead, select: { companyName: true, phone: true, whatsappNumber: true, email: true } }),
  ]);
  const reusableCompanies = new Map<string, string>();
  const ambiguous = new Set<string>();
  if (reuseExisting) for (const company of companies) {
    const key = bulkCompanyKey(company.name);
    if (reusableCompanies.has(key)) ambiguous.add(key);
    else reusableCompanies.set(key, company.id);
  }
  for (const key of ambiguous) reusableCompanies.delete(key);
  const folderRows = reuseExisting && folderId ? await db.dataRecord.findMany({
    where: { folderId, ownerId: scope.ownerIds, company: scope.sheetCompany },
    select: { company: { select: { name: true } } },
  }) : [];
  return {
    reusableCompanies,
    folderCompanies: new Set(folderRows.map(record => bulkCompanyKey(record.company.name))),
    companies: new Set([...companies.map(row => bulkCompanyKey(row.name)), ...leads.map(row => bulkCompanyKey(row.companyName))]),
    phones: new Set([...contacts, ...leads].flatMap(row => [normalizePhone(row.phone), normalizePhone(row.whatsappNumber)]).filter(Boolean)),
    emails: new Set([...contacts, ...leads].flatMap(row => row.email ? [row.email.trim().toLowerCase()] : [])),
  };
}

export async function bulkImportCampaign(user: OrgAccount, campaignId: string, db: Prisma.TransactionClient = prisma) {
  const scope = await crmReadScopes(user, db);
  const campaign = await campaignModel(db).findFirst({ where: { id: campaignId, ownerId: scope.ownerIds }, select: { id: true, name: true } });
  if (!campaign) throw new ApiError("Campaign not found or outside your reporting team.", 404);
  return campaign;
}

export function campaignImportFolderId(campaignId: string, userId: string) {
  return `campaign-import-${createHash("sha256").update(`${campaignId}:${userId}`).digest("hex").slice(0, 48)}`;
}

export async function commitBulkData(user: OrgAccount, fileName: string, rows: BulkRow[], folderId: string | undefined, reuseExisting = false, campaignId?: string) {
  return prisma.$transaction(async tx => {
    const campaign = campaignId ? await bulkImportCampaign(user, campaignId, tx) : null;
    if (!folderId && !campaign) throw new ApiError("Choose a folder before importing.");
    if (folderId && !await dataFolders(tx).findFirst({ where: { id: folderId, ownerId: user.id } })) throw new ApiError("Choose one of your own folders before importing.", 404);
    // Serialize bulk commits, including concurrent uploads/retries. Recheck after
    // taking the lock so a preview or a lost HTTP response cannot add rows twice.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(843201)::text AS locked`;
    let destinationFolderId = folderId;
    if (!destinationFolderId && campaign) {
      const id = campaignImportFolderId(campaign.id, user.id);
      const folder = await dataFolders(tx).upsert({ where: { id }, update: {}, create: {
        id, name: `${campaign.name.slice(0, 100)} (Campaign)`, ownerId: user.id,
      } });
      if (folder.ownerId !== user.id) throw new ApiError("Import folder is outside your account.", 403);
      destinationFolderId = folder.id;
    }
    const index = await bulkDuplicateIndex(user, tx, reuseExisting, destinationFolderId);
    const analyzed = analyzeBulkRows(rows, index);
    const results: BulkResult[] = analyzed.map(row => ({
      ...row,
      outcome: row.errors.length ? "FAILED" : row.duplicateReasons.length ? "SKIPPED" : "IMPORTED",
      reason: [...row.errors, ...row.duplicateReasons].join(" "),
    }));
    const accepted = results.filter(row => row.outcome === "IMPORTED").map(row => {
      const existingId = row.companyName.trim() ? index.reusableCompanies?.get(bulkCompanyKey(row.companyName)) : undefined;
      return { row, companyId: existingId || randomUUID(), dataRecordId: randomUUID(), isNew: !existingId };
    });
    if (accepted.length) {
      const newCompanies = accepted.filter(item => item.isNew);
      if (newCompanies.length) await tx.company.createMany({ data: newCompanies.map(({ row, companyId }) => ({
        id: companyId, name: bulkCompanyName(row),
        normalizedName: row.companyName.trim()
          ? user.orgRole ? `sheet:${user.id}:${bulkCompanyKey(row.companyName)}` : bulkCompanyKey(row.companyName)
          : `missing-company:${companyId}`,
        sheetOwnerId: user.orgRole ? user.id : null, assignedStaffId: user.id,
        industry: row.industry || null, city: row.city || null, website: row.website || null,
        address: row.address || null, state: row.state || null, postalCode: row.postalCode || null, country: row.country || null,
        source: "Bulk Data Import", tags: ["Imported"], client360Visible: false,
      })) });
      const contacts = newCompanies.flatMap(({ row, companyId }) => {
        return bulkProfile(row).contacts.map((contact, index) => {
          // Additional numbers and emails stay in the Data payload below.
          delete contact.extraPhones;
          delete contact.extraWhatsapps;
          delete contact.extraEmails;
          return { ...contact, id: randomUUID(), companyId, isPrimary: index === 0, consentStatus: "UNKNOWN" as const };
        });
      });
      if (contacts.length) await tx.contact.createMany({ data: contacts });
      await tx.dataRecord.createMany({ data: accepted.map(({ row, companyId, dataRecordId }) => ({
        id: dataRecordId, ownerId: user.id, companyId, folderId: destinationFolderId,
        payload: {
          ...bulkProfile(row), companyId, source: "Bulk Data Import", importFileName: fileName,
          // Address-only imports do not invent GPS coordinates.
          importedAddress: { address: row.address, city: row.city, state: row.state, postalCode: row.postalCode, country: row.country },
        } as Prisma.InputJsonObject,
      })) });
      if (campaign) await tx.campaignMember.createMany({ data: accepted.map(({ dataRecordId }) => ({
        campaignId: campaign.id, dataRecordId,
      })), skipDuplicates: true });
    }
    const batch = await tx.importBatch.create({ data: {
      fileName, importedById: user.id, totalRows: results.length,
      addedCount: accepted.length, skippedCount: results.filter(row => row.outcome === "SKIPPED").length,
      rejectedCount: results.filter(row => row.outcome === "FAILED").length,
      reportDetails: results.map(row => ({ rowNumber: row.rowNumber, companyName: bulkCompanyName(row), outcome: row.outcome, reason: row.reason })),
    } });
    return { batchId: batch.id, results };
  }, { maxWait: 10000, timeout: 60000 });
}
