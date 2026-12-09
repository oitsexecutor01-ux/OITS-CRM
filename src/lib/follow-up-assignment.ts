import type { Department } from "@prisma/client";
import { canAssignPrivateTask, ORG_LEVELS, reportingIds, type OrgAccount, type OrgNode } from "./organization";

type Member = OrgNode & { department?: Department | null; departmentName?: string | null };

function departmentFor(member: Member, members: Member[]): string | null {
  const seen = new Set<string>();
  let current: Member | undefined = member;
  while (current && !seen.has(current.id)) {
    if (current.departmentName) return current.departmentName;
    if (current.department) return current.department;
    seen.add(current.id);
    current = members.find(person => person.id === current?.reportsToId);
  }
  return null;
}

// Receiving a follow-up does not grant access to anyone else's existing work.
// The actor must already own or manage the follow-up before choosing a peer.
export function followUpReassignmentMembers<T extends Member>(actor: OrgAccount, currentId: string, members: T[]): T[] {
  const visible = reportingIds(actor, members);
  const current = members.find(member => member.id === currentId);
  if (currentId !== actor.id && (!current || !canAssignPrivateTask(actor, { ...current, isActive: true }, visible))) return [];
  const actorMember = members.find(member => member.id === actor.id);
  const department = actorMember ? departmentFor(actorMember, members) : null;
  return members.filter(target => {
    if (!target.isActive || target.id === currentId || target.id === actor.id) return false;
    if (canAssignPrivateTask(actor, target, visible)) return true;
    const sameLevel = actor.orgRole && target.orgRole ? ORG_LEVELS[actor.orgRole] === ORG_LEVELS[target.orgRole]
      : !actor.orgRole && !target.orgRole && actor.role === target.role;
    return !!sameLevel && !!department && departmentFor(target, members) === department;
  });
}
