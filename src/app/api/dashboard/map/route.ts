import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { crmReadScopes } from "@/lib/org-access";
import { dashboardMapRecord } from "@/lib/dashboard-map";
import { hasUserPermission } from "@/lib/rbac";
import { hasCoordinates } from "@/lib/location";
import { savedSalesProfile } from "@/lib/sales-flow-client";

const locationSelect = { name: true, latitude: true, longitude: true, locationUpdatedBy: { select: { id: true, name: true } } } as const;

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const scope = await crmReadScopes(user);
    const [data, leads, enquiries, clients] = await Promise.all([
      hasUserPermission(user, "leads:read") ? prisma.dataRecord.findMany({
        where: { ownerId: scope.ownerIds, company: scope.sheetCompany },
        select: { id: true, companyId: true, company: { select: locationSelect } },
      }) : [],
      hasUserPermission(user, "leads:read") ? prisma.lead.findMany({
        where: scope.lead,
        select: { id: true, companyId: true, companyName: true, profile: true, company: { where: scope.company, select: locationSelect } },
      }) : [],
      hasUserPermission(user, "enquiries:read") ? prisma.enquiry.findMany({
        where: scope.enquiry,
        select: { id: true, title: true, company: { select: locationSelect } },
      }) : [],
      hasUserPermission(user, "clients:read") ? prisma.client.findMany({
        where: scope.client,
        select: { id: true, company: { select: locationSelect } },
      }) : [],
    ]);
    const locations = [
      ...data.flatMap(record => dashboardMapRecord("DATA", record.id, record.company.name, record.company, `/companies/${record.companyId}`)),
      ...leads.flatMap(record => dashboardMapRecord("LEADS", record.id, record.companyName,
        record.company && hasCoordinates(record.company) ? record.company : savedSalesProfile(record.profile)?.location || null,
        record.companyId ? `/companies/${record.companyId}` : "/leads")),
      ...enquiries.flatMap(record => dashboardMapRecord("ENQUIRY", record.id, `${record.company.name} · ${record.title}`, record.company, `/enquiries/${record.id}`)),
      ...clients.flatMap(record => dashboardMapRecord("CLIENTS", record.id, record.company.name, record.company, `/clients/${record.id}`)),
    ];
    return NextResponse.json({ locations, missing: data.length + leads.length + enquiries.length + clients.length - locations.length });
  } catch (error) { return handleApiError(error); }
}
