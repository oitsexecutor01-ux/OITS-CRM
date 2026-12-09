import type { Prisma } from "@prisma/client";
import { chatDepartment } from "./chat-access";
import { FOLLOW_UP_SYSTEM_PREFIX, followUpChatEvent, type FollowUpChatEvent } from "./follow-up-chat-event";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { hasUserPermission } from "./rbac";
import { prisma } from "./prisma";

export async function notifyFollowUpReassignment(tx: Prisma.TransactionClient, input: {
  id: string; title: string; companyId: string; fromId: string; toId: string;
  actorName: string; startsAt: Date; version: Date; sourceStep?: string | null;
}) {
  if (input.fromId === input.toId) return;
  const members = await tx.user.findMany({ where: { isActive: true }, select: {
    id: true, organizationId: true, name: true, departmentName: true, roleTitle: true, isOwner: true, role: true, orgRole: true, department: true, reportsToId: true, isActive: true,
  } });
  const from = members.find(member => member.id === input.fromId);
  const to = members.find(member => member.id === input.toId);
  // Prefer the receiving department, using the source department for a GM/HR
  // without a department. Never broadcast into unrelated department groups.
  const department = (to && chatDepartment(to, members)) || (from && chatDepartment(from, members));
  if (!department) return;
  const company = await tx.company.findUnique({ where: { id: input.companyId }, select: { name: true } });
  const event: FollowUpChatEvent = {
    type: "FOLLOW_UP_REASSIGNED", followUpId: input.id, title: input.title,
    company: company?.name || "Company", from: from?.name || "Previous member", to: to?.name || "Team member", by: input.actorName,
    startsAt: input.startsAt.toISOString(), sourceStep: input.sourceStep || null,
  };
  await tx.chatMessage.createMany({ data: [{
    id: `${FOLLOW_UP_SYSTEM_PREFIX}${input.id}:${input.version.toISOString()}:${input.toId}:${department}`,
    channel: `department:${department}`, senderId: null, senderName: "OITS System", body: JSON.stringify(event),
  }], skipDuplicates: true });
}

export async function chatFollowUpAccess<T extends { id: string; senderId: string | null; body: string }>(user: OrgAccount, messages: T[]): Promise<(T & { canViewFollowUp?: boolean })[]> {
  const ids = [...new Set(messages.flatMap(message => {
    const event = followUpChatEvent(message); return event ? [event.followUpId] : [];
  }))];
  if (!ids.length) return messages;
  if (!hasUserPermission(user, "followups:read")) return messages.map(message => ({ ...message, canViewFollowUp: false }));
  const scope = await crmReadScopes(user);
  const records = await prisma.followUp.findMany({ where: { id: { in: ids }, AND: [scope.followUp] }, select: { id: true } });
  const allowed = new Set(records.map(record => record.id));
  return messages.map(message => {
    const event = followUpChatEvent(message);
    return event ? { ...message, canViewFollowUp: allowed.has(event.followUpId) } : message;
  });
}
