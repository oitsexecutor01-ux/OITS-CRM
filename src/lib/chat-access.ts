import type { Department, OrgRole, UserRole } from "@prisma/client";
import { DEPARTMENTS, DEPARTMENT_LABELS, ORG_LEVELS, reportingBranchIds } from "./organization";

export type ChatMember = {
  organizationId?: string;
  id: string; name: string; role: UserRole; orgRole: OrgRole | null;
  departmentName?: string | null; roleTitle?: string | null; isOwner?: boolean;
  department: Department | null; reportsToId: string | null; isActive: boolean;
};

export function isChatFounder(user: Pick<ChatMember, "role" | "orgRole">) {
  return ("isOwner" in user && user.isOwner === true) || user.orgRole === "FOUNDER" || (!user.orgRole && user.role === "FOUNDER_ADMIN");
}

const LEGACY_ORGANIZATION_ID = "legacy-sivan-films";
export function companyChatMembers(viewer: ChatMember, members: ChatMember[]) {
  const organizationId = viewer.organizationId ?? LEGACY_ORGANIZATION_ID;
  return members.filter(member => (member.organizationId ?? LEGACY_ORGANIZATION_ID) === organizationId);
}

export function chatDepartment(member: ChatMember, members: ChatMember[]): string | null {
  members = companyChatMembers(member, members);
  const seen = new Set<string>();
  let current: ChatMember | undefined = member;
  while (current && !seen.has(current.id)) {
    if (current.departmentName) return current.departmentName;
    if (current.department) return current.department;
    seen.add(current.id);
    current = members.find(person => person.id === current?.reportsToId);
  }
  return null;
}

export function chatGroups(viewer: ChatMember, members: ChatMember[]) {
  members = companyChatMembers(viewer, members).filter(member => member.isActive);
  const departmentsFor = (member: ChatMember) => {
    const assigned = chatDepartment(member, members);
    if (assigned) return [assigned];
    // A GM/HR overseeing several departments joins those department groups.
    const branch = new Set(reportingBranchIds(member.id, members));
    return [...new Set(members.filter(person => person.isActive && branch.has(person.id))
      .map(person => chatDepartment(person, members)).filter((department): department is string => !!department))];
  };
  const memberships = new Map(members.map(member => [member.id, departmentsFor(member)]));
  // Preserve the original company's established groups. New organizations get
  // only their actual departments, never the original company's default list.
  const defaults = (viewer.organizationId ?? LEGACY_ORGANIZATION_ID) === LEGACY_ORGANIZATION_ID ? DEPARTMENTS : [];
  return [...new Set([...defaults, ...members.map(m => chatDepartment(m, members)).filter((d): d is string => !!d)])].filter(department => isChatFounder(viewer) || departmentsFor(viewer).includes(department))
    .map(department => ({
      id: `department:${department}`, name: `${DEPARTMENT_LABELS[department as Department] || department} Department`,
      members: members.filter(member => member.isActive && (isChatFounder(member) || memberships.get(member.id)?.includes(department)))
        .map(member => ({ ...member, level: member.orgRole ? ORG_LEVELS[member.orgRole] : member.role === "FOUNDER_ADMIN" ? 1 : 7 }))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
    }));
}

export function directChatChannel(first: string, second: string) {
  return `personal:${[first, second].sort().map(encodeURIComponent).join(":")}`;
}

export function chatContacts(viewer: ChatMember, members: ChatMember[]) {
  members = companyChatMembers(viewer, members);
  const ids = new Set(chatGroups(viewer, members).flatMap(group => group.members.map(member => member.id)));
  return members.filter(member => member.isActive && member.id !== viewer.id && ids.has(member.id));
}

export function canAccessChat(viewer: ChatMember, channel: string, members: ChatMember[]) {
  if (!viewer.isActive) return false;
  return chatGroups(viewer, members).some(group => group.id === channel) ||
    chatContacts(viewer, members).some(member => directChatChannel(viewer.id, member.id) === channel);
}
