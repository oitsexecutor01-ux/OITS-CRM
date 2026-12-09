import type { Department, OrgRole, UserRole } from "@prisma/client";

export const ORG_ROLES = ["FOUNDER", "CEO", "DIRECTOR", "GENERAL_MANAGER", "HR", "MANAGER", "EXECUTIVE", "ASSISTANT_EXECUTIVE", "TEAM_MEMBER"] as const;
export const DEPARTMENTS = ["MARKETING", "ACCOUNTS", "PRODUCTION", "ID"] as const;
export const ORG_LABELS: Record<OrgRole, string> = {
  FOUNDER: "Founder", CEO: "CEO", DIRECTOR: "Director", GENERAL_MANAGER: "General Manager",
  HR: "HR", MANAGER: "Manager", EXECUTIVE: "Executive", ASSISTANT_EXECUTIVE: "Assistant Executive", TEAM_MEMBER: "Junior AE",
};
export const DEPARTMENT_LABELS: Record<Department, string> = {
  MARKETING: "Marketing", ACCOUNTS: "Accounts", PRODUCTION: "Production", ID: "ID",
};

export const DEPARTMENT_DIVISIONS: Partial<Record<Department, readonly string[]>> = {
  ACCOUNTS: ["Purchases", "Sales", "Collections"],
  PRODUCTION: ["Pre-production", "Production", "Post-production"],
};

export type OrgAccount = { id: string; role: UserRole; orgRole?: OrgRole | null; reportsToId?: string | null; roleTitle?: string | null; isOwner?: boolean; manageTeam?: boolean; permissions?: string[] };
export type OrgNode = OrgAccount & { isActive: boolean };

export function isLeadership(user: OrgAccount) {
  return user.isOwner || (user.orgRole ? ["FOUNDER", "CEO", "DIRECTOR"].includes(user.orgRole) : user.role === "FOUNDER_ADMIN");
}

export function subordinateRole(role?: OrgRole | null): OrgRole | null {
  switch (role) {
    case "FOUNDER":
    case "CEO":
    case "DIRECTOR": return "GENERAL_MANAGER";
    case "GENERAL_MANAGER": return "HR";
    case "HR": return "MANAGER";
    case "MANAGER": return "EXECUTIVE";
    case "EXECUTIVE": return "ASSISTANT_EXECUTIVE";
    case "ASSISTANT_EXECUTIVE":
    case "TEAM_MEMBER": return "TEAM_MEMBER";
    default: return null;
  }
}

export const ORG_LEVELS: Record<OrgRole, number> = {
  FOUNDER: 1, CEO: 1, DIRECTOR: 1, GENERAL_MANAGER: 2, HR: 3,
  MANAGER: 4, EXECUTIVE: 5, ASSISTANT_EXECUTIVE: 6, TEAM_MEMBER: 7,
};

export function isLowerRole(actor: OrgAccount, role: OrgRole) {
  const level = actor.orgRole ? ORG_LEVELS[actor.orgRole] : actor.role === "FOUNDER_ADMIN" ? 1 : undefined;
  return level !== undefined && ORG_LEVELS[role] > level;
}

export function creatableRoles(user: OrgAccount): OrgRole[] {
  return ORG_ROLES.filter(role => isLowerRole(user, role));
}

// Candidates must come from the account's server-scoped team list.
export function reportingCandidates<T extends OrgNode>(role: OrgRole, candidates: T[], excludeId?: string): T[] {
  return candidates.filter(candidate => candidate.isActive && candidate.id !== excludeId && isLowerRole(candidate, role));
}

export function reportingIds(viewer: OrgAccount, nodes: OrgNode[]) {
  if (isLeadership(viewer)) return nodes.map(node => node.id);
  return reportingBranchIds(viewer.id, nodes);
}

// A person's own reporting branch, including the person, for every role.
export function reportingBranchIds(viewerId: string, nodes: OrgNode[]) {
  const reports = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.reportsToId) continue;
    const siblings = reports.get(node.reportsToId) || [];
    siblings.push(node.id);
    reports.set(node.reportsToId, siblings);
  }
  const visible = new Set([viewerId]);
  const queue = [viewerId];
  for (const manager of queue) {
    for (const member of reports.get(manager) || []) {
      if (visible.has(member)) continue;
      visible.add(member);
      queue.push(member);
    }
  }
  return [...visible];
}

export function canAssignPrivateTask(actor: OrgAccount, target: OrgNode, visibleIds: readonly string[] = []) {
  if (!target.isActive || actor.id === target.id) return false;
  if (actor.roleTitle || target.roleTitle) return isLeadership(actor) || visibleIds.includes(target.id);
  if (target.orgRole) {
    return isLowerRole(actor, target.orgRole) &&
      (isLeadership(actor) || target.reportsToId === actor.id || visibleIds.includes(target.id));
  }
  return !actor.orgRole && actor.role === "FOUNDER_ADMIN" && target.role !== "FOUNDER_ADMIN";
}

export function roleDisplayName(user: { role: UserRole; orgRole?: OrgRole | null; roleTitle?: string | null }): string {
  return user.roleTitle || (user.orgRole ? ORG_LABELS[user.orgRole] : user.role === "FOUNDER_ADMIN" ? "Founder / Admin" : user.role === "SALES_MANAGER" ? "Sales Manager" : user.role === "DELIVERY_STAFF" ? "Delivery Staff" : "Sales Staff");
}
export function departmentDisplayName(user: { department?: Department | null; departmentName?: string | null }): string {
  return user.departmentName || (user.department ? DEPARTMENT_LABELS[user.department] : "");
}
