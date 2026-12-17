import type { Prisma, WhatsAppRecordType } from "@prisma/client";
import { crmReadScopes } from "../org-access";
import { hasUserPermission } from "../rbac";
import type { InboxUser } from "./context";

const searchText = (q: string) => ({ contains: q, mode: "insensitive" as const });

type RecordOption = { id: string; label: string; href: string; companyId: string; contactId?: string | null;
  enquiryId?: string; clientId?: string; dataRecordId?: string };

export async function inboxRecords(db: Prisma.TransactionClient, user: InboxUser, type: WhatsAppRecordType,
  options: { id?: string; search?: string } = {}): Promise<RecordOption[]> {
  const scope = await crmReadScopes(user, db);
  const { organizationId } = user;
  const search = options.search ? searchText(options.search) : undefined;
  const base = { organizationId, id: options.id };
  const take = options.id ? 1 : 20;
  switch (type) {
    case "COMPANY": {
      const rows = await db.company.findMany({
        where: { ...base, AND: [scope.company], name: search, directoryRemovedAt: null },
        orderBy: [{ name: "asc" }, { id: "asc" }], take, select: { id: true, name: true },
      });
      return rows.map(row => ({ id: row.id, label: row.name, companyId: row.id, href: `/companies/${row.id}` }));
    }
    case "CONTACT": {
      if (!hasUserPermission(user, "contacts:read")) return [];
      const rows = await db.contact.findMany({
        where: { ...base, company: { ...scope.company, directoryRemovedAt: null },
          ...(search ? { OR: [{ name: search }, { phone: search }, { whatsappNumber: search }] } : {}) },
        orderBy: [{ name: "asc" }, { id: "asc" }], take, select: { id: true, name: true, companyId: true },
      });
      return rows.map(row => ({ id: row.id, label: row.name, companyId: row.companyId, contactId: row.id, href: "/contacts" }));
    }
    case "ENQUIRY": {
      const rows = await db.enquiry.findMany({
        where: { ...base, AND: [scope.enquiry], ...(search ? { OR: [{ title: search }, { company: { name: search } }] } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take,
        select: { id: true, title: true, companyId: true, contactId: true },
      });
      return rows.map(row => ({ id: row.id, label: row.title, companyId: row.companyId, contactId: row.contactId, enquiryId: row.id, href: `/enquiries/${row.id}` }));
    }
    case "CLIENT": {
      const rows = await db.client.findMany({
        where: { ...base, AND: [scope.client], ...(search ? { OR: [{ clientCode: search }, { company: { name: search } }] } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, select: { id: true, companyId: true, company: { select: { name: true } } },
      });
      return rows.map(row => ({ id: row.id, label: row.company.name, companyId: row.companyId, clientId: row.id, href: `/clients/${row.id}` }));
    }
    case "DATA_RECORD": {
      if (!hasUserPermission(user, "leads:read")) return [];
      const rows = await db.dataRecord.findMany({
        where: { ...base, ownerId: scope.ownerIds, company: { ...scope.sheetCompany, name: search } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, select: { id: true, companyId: true, company: { select: { name: true } } },
      });
      return rows.map(row => ({ id: row.id, label: row.company.name, companyId: row.companyId, dataRecordId: row.id, href: "/data" }));
    }
  }
}
