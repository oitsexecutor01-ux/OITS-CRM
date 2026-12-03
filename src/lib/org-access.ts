import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { isLeadership, reportingIds, type OrgAccount } from "./organization";

export const orgNodeSelect = { id: true, role: true, orgRole: true, reportsToId: true, isActive: true } as const;
export const teamUserSelect = {
  ...orgNodeSelect, name: true, email: true, department: true, division: true, createdAt: true,
  reportsTo: { select: { name: true } },
} as const;

export async function accessibleOwnerIds(user: OrgAccount, db: Prisma.TransactionClient = prisma) {
  return reportingIds(user, await db.user.findMany({ select: orgNodeSelect }));
}

export async function crmReadScopes(user: OrgAccount, db: Prisma.TransactionClient = prisma) {
  const leadership = isLeadership(user);
  const ownerIds = leadership ? undefined : { in: user.orgRole ? await accessibleOwnerIds(user, db) : [user.id] };
  const sheetCompany: Prisma.CompanyWhereInput = ownerIds
    ? { OR: [{ sheetOwnerId: null }, { sheetOwnerId: ownerIds }] }
    : {};
  const company: Prisma.CompanyWhereInput = ownerIds
    ? { OR: [{ sheetOwnerId: null, assignedStaffId: ownerIds }, { sheetOwnerId: ownerIds }] }
    : {};
  const optionalCompany = { OR: [{ companyId: null }, { company: sheetCompany }] };
  const lead: Prisma.LeadWhereInput = ownerIds ? { assignedStaffId: ownerIds, ...optionalCompany } : {};
  const enquiry: Prisma.EnquiryWhereInput = ownerIds ? { ownerId: ownerIds, company: sheetCompany } : {};
  const client: Prisma.ClientWhereInput = ownerIds ? {
    company: sheetCompany,
    OR: [
      { convertedById: ownerIds },
      { convertedById: null, sourceEnquiry: enquiry },
      { convertedById: null, sourceEnquiryId: null, company },
    ],
  } : {};
  const followUp: Prisma.FollowUpWhereInput = ownerIds ? {
    company: sheetCompany, OR: [{ assignedToId: ownerIds }, { createdById: ownerIds }],
  } : {};
  const appointment: Prisma.AppointmentWhereInput = ownerIds ? {
    company: sheetCompany, OR: [{ assignedStaffId: ownerIds }, { createdById: ownerIds }],
  } : {};
  const reminder: Prisma.ReminderWhereInput = ownerIds ? {
    userId: ownerIds,
    AND: [
      { OR: [{ followUpId: null }, { followUp }] },
      { OR: [{ appointmentId: null }, { appointment }] },
    ],
  } : {};
  const quotation: Prisma.QuotationWhereInput = ownerIds ? { createdById: ownerIds, company: sheetCompany } : {};
  const receipt: Prisma.ReceiptWhereInput = ownerIds ? { recordedById: ownerIds, company: sheetCompany } : {};
  const activity: Prisma.ActivityWhereInput = ownerIds ? {
    staffId: ownerIds,
    ...optionalCompany,
    AND: [
      { OR: [{ leadId: null }, { lead }] },
      { OR: [{ enquiryId: null }, { enquiry }] },
      { OR: [{ clientId: null }, { client }] },
    ],
  } : {};
  const handoff: Prisma.DeliveryHandoffWhereInput = ownerIds ? {
    company: sheetCompany, OR: [{ deliveryOwnerId: ownerIds }, { createdById: ownerIds }],
  } : {};
  const task: Prisma.StaffTaskWhereInput = ownerIds ? {
    OR: [{ assigneeId: ownerIds }, { createdById: ownerIds }],
  } : {};

  return { ownerIds, company, sheetCompany, lead, enquiry, client, followUp, appointment, reminder, quotation, receipt, activity, handoff, task };
}

export async function companyReadScope(user: OrgAccount): Promise<Prisma.CompanyWhereInput> {
  return (await crmReadScopes(user)).company;
}

export async function sheetReadScope(user: OrgAccount): Promise<Prisma.GoogleSheetConnectionWhereInput> {
  if (isLeadership(user)) return {};
  return { ownerId: { in: await accessibleOwnerIds(user) } };
}

export function canManageConnection(user: OrgAccount, ownerId: string | null, ownerIds: string[]) {
  if (ownerId === null) return user.role === "FOUNDER_ADMIN" && (!user.orgRole || user.orgRole === "FOUNDER");
  return ownerId === user.id || (user.orgRole === "GENERAL_MANAGER" && ownerIds.includes(ownerId));
}

export async function dailyLogAuthorScope(user: OrgAccount): Promise<Prisma.UserWhereInput> {
  const own = { id: user.id };
  if (isLeadership(user)) return { OR: [own, { orgRole: "EXECUTIVE" }] };
  if (user.orgRole === "GENERAL_MANAGER" || user.orgRole === "HR") {
    return { OR: [own, { orgRole: "EXECUTIVE", id: { in: await accessibleOwnerIds(user) } }] };
  }
  const isManager = user.orgRole === "MANAGER" || (!user.orgRole && user.role === "SALES_MANAGER");
  return isManager ? { OR: [own, { reportsToId: user.id }] } : own;
}
