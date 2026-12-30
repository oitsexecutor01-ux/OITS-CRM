import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { ApiError } from "./api-helpers";
import { CAMPAIGN_RECORD_PERMISSIONS, type CampaignRecordType, type campaignRecordSelectionSchema } from "./campaigns";
import type { crmReadScopes } from "./org-access";
import { hasUserPermission } from "./rbac";

type Scope = Awaited<ReturnType<typeof crmReadScopes>>;
type Selection = z.infer<typeof campaignRecordSelectionSchema>;

export async function addCampaignRecords(
  tx: Prisma.TransactionClient, campaignId: string, scope: Scope,
  user: Parameters<typeof hasUserPermission>[0], { type, ids }: Selection,
) {
  if (!tx.campaignRecord) throw new ApiError("The campaign database client needs a server restart. Restart CRM and try again.", 503);
  if (!hasUserPermission(user, CAMPAIGN_RECORD_PERMISSIONS[type])) throw new ApiError("You cannot access these records.", 403);
  const id = { in: ids };
  const count = await (type === "lead"
    ? tx.lead.count({ where: { AND: [scope.lead, { id }] } })
    : type === "enquiry"
      ? tx.enquiry.count({ where: { AND: [scope.enquiry, { id }] } })
      : tx.client.count({ where: { AND: [scope.client, { id }] } }));
  if (count !== ids.length) throw new ApiError("Some selected records are no longer available. Refresh the selection and try again.", 409);
  const added = await tx.campaignRecord.createMany({
    data: ids.map(recordId => ({ campaignId, [`${type}Id`]: recordId })),
    skipDuplicates: true,
  });
  return added.count;
}

export async function listCampaignRecords(
  db: Prisma.TransactionClient, scope: Scope, type: CampaignRecordType, organizationId: string,
  campaignId?: string, members = false,
) {
  const membership = { campaignId, organizationId };
  const filter = campaignId ? { campaignRecords: members ? { some: membership } : { none: membership } } : {};
  if (type === "lead") {
    const rows = await db.lead.findMany({
      where: { AND: [scope.lead, filter] }, orderBy: [{ companyName: "asc" }, { id: "asc" }],
      select: { id: true, companyName: true, contactName: true, phone: true, email: true },
    });
    return rows.map(row => ({ id: row.id, name: row.companyName, subtitle: row.contactName, fields: { Contact: row.contactName, Phone: row.phone, Email: row.email }, details: [row.contactName, row.phone, row.email].filter(Boolean).join(" · ") }));
  }
  if (type === "enquiry") {
    const rows = await db.enquiry.findMany({
      where: { AND: [scope.enquiry, filter] }, orderBy: [{ title: "asc" }, { id: "asc" }],
      select: { id: true, title: true, service: true, company: { select: { name: true } }, contact: { select: { name: true, phone: true, email: true } } },
    });
    return rows.map(row => ({ id: row.id, name: row.title, subtitle: row.contact?.name || row.company.name, fields: { Company: row.company.name, Service: row.service, Contact: row.contact?.name, Phone: row.contact?.phone, Email: row.contact?.email }, details: [row.company.name, row.service, row.contact?.name, row.contact?.phone, row.contact?.email].filter(Boolean).join(" · ") }));
  }
  const rows = await db.client.findMany({
    where: { AND: [scope.client, filter] }, orderBy: [{ company: { name: "asc" } }, { id: "asc" }],
    select: { id: true, clientCode: true, service: true, company: { select: { name: true } } },
  });
  return rows.map(row => ({ id: row.id, name: row.company.name, subtitle: row.clientCode, fields: { "Client code": row.clientCode, Service: row.service }, details: [row.clientCode, row.service].filter(Boolean).join(" · ") }));
}
