import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { normalizeCompanyName } from "./validators";
import { createRecordReference } from "./record-reference";
import type { SheetRecord } from "./google-sheets-data";

// Only present columns own fields. An absent column leaves CRM-managed data alone.
export function mapSheetCrmFields(record: SheetRecord, categoryName: string) {
  const cells = new Map(Object.entries(record.cells).map(([header, value]) => [header.toLowerCase().replace(/[\s_-]+/g, ""), value.trim()]));
  const read = (...names: string[]) => {
    for (const name of names) if (cells.has(name)) return cells.get(name)!;
    return undefined;
  };
  const name = read("companyname", "organisationname", "organizationname", "schoolname", "hospitalname", "name");
  if (!name) throw new Error(`Record ${record.recordId}: Name or Company Name is required for CRM sync.`);
  const fields = {
    name, contactName: read("contactperson", "contactname", "contactpersonname") || name,
    phone: read("phone", "phonenumber", "mobile", "mobilenumber"), email: read("email", "emailaddress"),
    city: read("city"), address: read("address"), state: read("state"), postalCode: read("postalcode", "pincode", "zip"),
    country: read("country"), website: read("website"), industry: read("industry", "category") || categoryName,
    jobTitle: read("jobtitle", "designation"), whatsappNumber: read("whatsapp", "whatsappnumber"),
    service: read("service"), requirement: read("requirement"), notes: read("notes"),
    categoryName,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Record<string, string> & { name: string; contactName: string; industry: string; categoryName: string };
}

function normalizedSheetCompanyName(name: string) {
  // Keep the existing CRM dedupe convention, with a safe fallback for Tamil-only names.
  return normalizeCompanyName(name) || `sheet-${createHash("sha256").update(name.trim().normalize("NFKC").toLowerCase()).digest("hex")}`;
}

export async function syncSheetCrmRecord(tx: Prisma.TransactionClient, categoryId: string, record: SheetRecord, categoryName: string, ownerId?: string | null) {
  const fields = mapSheetCrmFields(record, categoryName);
  const where = { categoryId_recordId: { categoryId, recordId: record.recordId } };
  const link = await tx.googleSheetCrmLink.findUnique({ where, include: { company: true, contact: true } });
  const previous = (link?.lastValues || {}) as Record<string, string>;
  const changed = (key: string) => fields[key] !== undefined && (!link || fields[key] !== previous[key]);
  const nameKey = normalizedSheetCompanyName(fields.name);
  const normalizedName = ownerId ? `sheet:${ownerId}:${nameKey}` : nameKey;
  let company = link?.company || await tx.company.findUnique({ where: { normalizedName } });
  const companyFields = ["city", "address", "state", "postalCode", "country", "website", "industry"] as const;
  if (!company) {
    company = await tx.company.create({ data: {
      name: fields.name, normalizedName, sheetOwnerId: ownerId, assignedStaffId: ownerId, source: "Google Sheets", tags: ["Google Sheets", fields.categoryName, "Client"],
      ...Object.fromEntries(companyFields.filter(key => fields[key] !== undefined).map(key => [key, fields[key] || null])),
    } });
  } else {
    const data: Prisma.CompanyUpdateInput = {};
    if (!link?.company || changed("name")) {
      const collision = await tx.company.findUnique({ where: { normalizedName } });
      if (collision && collision.id !== company.id) throw new Error(`Record ${record.recordId}: another company already uses the name "${fields.name}". Use a distinct company name before syncing.`);
      data.name = fields.name; data.normalizedName = normalizedName;
    }
    for (const key of companyFields) if (!link?.company || changed(key)) {
      if (fields[key] !== undefined) data[key] = fields[key] || null;
    }
    const tags = [...new Set([...company.tags, "Google Sheets", "Client", fields.categoryName])];
    if (tags.length !== company.tags.length) data.tags = tags;
    if (Object.keys(data).length) company = await tx.company.update({ where: { id: company.id }, data });
  }

  let contact = link?.contact?.companyId === company.id ? link.contact : null;
  if (!contact) {
    // Reuse an exact contact match within this company; never match another company's contact.
    const matches: Prisma.ContactWhereInput[] = [];
    if (fields.phone) matches.push({ phone: fields.phone });
    if (fields.email) matches.push({ email: { equals: fields.email, mode: "insensitive" } });
    if (!matches.length) matches.push({ name: fields.contactName });
    const candidates = await tx.contact.findMany({ where: { companyId: company.id, OR: matches }, take: 2, orderBy: { createdAt: "asc" } });
    if (candidates.length > 1) throw new Error(`Record ${record.recordId}: multiple contacts match this phone/email. Resolve the duplicate contacts before syncing.`);
    contact = candidates[0] || null;
  }
  const contactFields = ["phone", "email", "jobTitle", "whatsappNumber"] as const;
  if (!contact) {
    const primary = await tx.contact.count({ where: { companyId: company.id, isPrimary: true } });
    contact = await tx.contact.create({ data: {
      companyId: company.id, name: fields.contactName, isPrimary: primary === 0, consentStatus: "UNKNOWN",
      ...Object.fromEntries(contactFields.filter(key => fields[key] !== undefined).map(key => [key, fields[key] || null])),
    } });
  } else {
    const data: Prisma.ContactUpdateInput = {};
    if (!link?.contact || changed("contactName")) data.name = fields.contactName;
    for (const key of contactFields) if (fields[key] !== undefined && (!link?.contact || changed(key))) data[key] = fields[key] || null;
    if (Object.keys(data).length) contact = await tx.contact.update({ where: { id: contact.id }, data });
  }

  let client = await tx.client.findUnique({ where: { companyId: company.id } });
  if (!client) {
    client = await tx.client.create({ data: {
      companyId: company.id, clientCode: createRecordReference("OITS"), service: fields.service || "General",
      primaryContactId: contact.id, requirement: fields.requirement || null, preservedNotes: fields.notes || null,
    } });
  } else {
    const data: Prisma.ClientUpdateInput = {};
    if (changed("service")) data.service = fields.service || "General";
    if (changed("requirement")) data.requirement = fields.requirement || null;
    if (changed("notes")) data.preservedNotes = fields.notes || null;
    if (!client.primaryContactId) data.primaryContactId = contact.id;
    if (Object.keys(data).length) client = await tx.client.update({ where: { id: client.id }, data });
  }
  const data = { companyId: company.id, contactId: contact.id, clientId: client.id, lastValues: fields, sourceRemoved: false, lastSyncedAt: new Date() };
  await tx.googleSheetCrmLink.upsert({ where, create: { categoryId, recordId: record.recordId, ...data }, update: data });
  return { companyId: company.id, contactId: contact.id, clientId: client.id };
}
