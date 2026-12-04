import type { Prisma } from "@prisma/client";
import { ApiError } from "./api-helpers";
import { crmReadScopes, teamUserSelect } from "./org-access";
import { appointmentAssignees } from "./appointment-assignment";
import { canAssignPrivateTask, reportingIds, type OrgAccount, type OrgNode } from "./organization";
import type { WorkflowStep } from "./workflow-calendar";

export function canManageScheduledWork(user: OrgAccount, ownerId: string, members: OrgNode[]) {
  const owner = members.find(row => row.id === ownerId);
  return user.id === ownerId || (!!owner && canAssignPrivateTask(user, { ...owner, isActive: true }, reportingIds(user, members)));
}

export async function workflowContext(tx: Prisma.TransactionClient, user: OrgAccount, step: WorkflowStep, id: string) {
  const scope = await crmReadScopes(user, tx);
  let companyId: string | null = null;
  let ownerId: string | null = null;
  let name = "";
  let enquiryId: string | null = null;
  let contactId: string | null = null;
  let moved = false;
  if (step === "DATA") {
    const row = await tx.dataRecord.findFirst({ where: { id, ownerId: scope.ownerIds, company: scope.sheetCompany }, include: { company: true } });
    if (!row) throw new ApiError("Data record not found.", 404);
    companyId = row.companyId; ownerId = row.ownerId; name = row.company.name; moved = !!row.leadId;
  } else if (step === "LEADS") {
    const row = await tx.lead.findFirst({ where: { id, AND: [scope.lead] } });
    if (!row) throw new ApiError("Lead not found.", 404);
    companyId = row.companyId; ownerId = row.assignedStaffId; name = row.companyName; moved = !!row.convertedEnquiryId || row.status === "CONVERTED";
  } else if (step === "ENQUIRY") {
    const row = await tx.enquiry.findFirst({ where: { id, AND: [scope.enquiry] }, include: { company: true, client: { select: { id: true } }, handoffs: { select: { id: true } } } });
    if (!row) throw new ApiError("Enquiry not found.", 404);
    companyId = row.companyId; ownerId = row.ownerId; name = row.company.name; enquiryId = row.id; contactId = row.contactId; moved = !!row.client || !!row.handoffs?.length || row.stage === "REPEAT";
  } else {
    const row = await tx.client.findFirst({ where: { id, AND: [scope.client] }, include: { company: true } });
    if (!row) throw new ApiError("Client not found.", 404);
    companyId = row.companyId; ownerId = row.convertedById || row.company.assignedStaffId || row.company.sheetOwnerId; name = row.company.name;
    enquiryId = row.sourceEnquiryId; contactId = row.primaryContactId;
  }
  if (moved) throw new ApiError("This record has moved. Schedule work from its current step.", 409);
  const members = await tx.user.findMany({ where: { archivedAt: null }, select: teamUserSelect });
  const assignedId = ownerId || user.id;
  const canManage = canManageScheduledWork(user, assignedId, members);
  const contacts = companyId ? await tx.contact.findMany({ where: { companyId }, select: { id: true, name: true, jobTitle: true, phone: true }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }) : [];
  const current = members.find(member => member.id === assignedId && member.isActive);
  const assignees = canManage ? [...(current ? [current] : []), ...appointmentAssignees(user, assignedId, members)] : [];
  return { companyId, name, ownerId: assignedId, enquiryId, contactId, contacts, canManage, assignees: assignees.map(member => ({ id: member.id, name: member.name })) };
}

// Move only outstanding work, in the same transaction as promotion. Origin and
// completed history remain unchanged, and repeated promotions cannot duplicate work.
export async function moveWorkflowWork(tx: Prisma.TransactionClient, from: WorkflowStep, fromId: string, to: WorkflowStep, toId: string, companyId?: string) {
  const where = { workflowStep: from, workflowRecordId: fromId };
  const data = { workflowStep: to, workflowRecordId: toId, ...(companyId ? { companyId } : {}), ...(to === "ENQUIRY" ? { enquiryId: toId } : {}) };
  await tx.followUp.updateMany({ where: { ...where, status: { in: ["PENDING", "SNOOZED"] } }, data });
  await tx.appointment.updateMany({ where: { ...where, status: "SCHEDULED" }, data });
}
