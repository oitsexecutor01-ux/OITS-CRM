import { canAssignPrivateTask, reportingIds, type OrgAccount, type OrgNode } from "./organization";

// Reassignment follows the reporting chain of both the current and next owner.
export function appointmentAssignees<T extends OrgNode>(actor: OrgAccount, currentId: string, members: T[]): T[] {
  const visible = reportingIds(actor, members);
  const current = members.find(member => member.id === currentId);
  if (currentId !== actor.id && (!current || !canAssignPrivateTask(actor, { ...current, isActive: true }, visible))) return [];
  return members.filter(member => member.id !== currentId && canAssignPrivateTask(actor, member, visible));
}
