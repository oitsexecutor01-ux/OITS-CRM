import { hasUserPermission, type Permission } from "./rbac";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { isLeadership, reportingIds, type OrgAccount } from "./organization";

export const orgNodeSelect = { id: true, role: true, orgRole: true, reportsToId: true, isActive: true, organizationId: true, roleTitle: true, departmentName: true, isOwner: true, manageTeam: true, permissions: true } as const;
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
    assignedToId: ownerIds,
  } : {};
  const appointment: Prisma.AppointmentWhereInput = ownerIds ? {
    assignedStaffId: ownerIds,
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
    OR: [{ assigneeId: ownerIds }, { createdById: user.id }],
  } : {};

  const readable = <T>(where: T, permission: Permission): T => user.roleTitle && !hasUserPermission(user, permission)
    ? { AND: [where, { id: { in: [] } }] } as T : where;
  return { ownerIds, sheetCompany,
    company: readable(company, "companies:read"), lead: readable(lead, "leads:read"), enquiry: readable(enquiry, "enquiries:read"),
    client: readable(client, "clients:read"), followUp: readable(followUp, "followups:read"), appointment: readable(appointment, "appointments:read"),
    reminder: readable(reminder, "reminders:read"), quotation: readable(quotation, "quotations:read"), receipt: readable(receipt, "receipts:read"),
    activity: readable(activity, "activities:read"), handoff: readable(handoff, "handoffs:read"), task: readable(task, "tasks:read"),
  };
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
  if (user.roleTitle && !hasUserPermission(user, "logs:read")) return { id: { in: [] } };
  return isLeadership(user) ? {} : { id: { in: await accessibleOwnerIds(user) } };
}
