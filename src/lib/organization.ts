import type { Department, OrgRole, UserRole } from "@prisma/client";

export const ORG_ROLES = ["FOUNDER", "CEO", "DIRECTOR", "GENERAL_MANAGER", "HR", "MANAGER", "EXECUTIVE", "ASSISTANT_EXECUTIVE", "TEAM_MEMBER"] as const;
export const DEPARTMENTS = ["MARKETING", "ACCOUNTS", "PRODUCTION", "ID"] as const;
export const ORG_LABELS: Record<OrgRole, string> = {
  FOUNDER: "Founder", CEO: "CEO", DIRECTOR: "Director", GENERAL_MANAGER: "General Manager",
  HR: "HR", MANAGER: "Manager", EXECUTIVE: "Executive", ASSISTANT_EXECUTIVE: "Assistant Executive", TEAM_MEMBER: "Team Member",
};
export const DEPARTMENT_LABELS: Record<Department, string> = {
  MARKETING: "Marketing", ACCOUNTS: "Accounts", PRODUCTION: "Production", ID: "ID",
};

export const DEPARTMENT_DIVISIONS: Partial<Record<Department, readonly string[]>> = {
  ACCOUNTS: ["Purchases", "Sales", "Collections"],
  PRODUCTION: ["Pre-production", "Production", "Post-production"],
};

export type OrgAccount = { id: string; role: UserRole; orgRole?: OrgRole | null; reportsToId?: string | null };
export type OrgNode = OrgAccount & { isActive: boolean };

export function isLeadership(user: OrgAccount) {
  return user.orgRole ? ["FOUNDER", "CEO", "DIRECTOR"].includes(user.orgRole) : user.role === "FOUNDER_ADMIN";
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

export function creatableRoles(user: OrgAccount): OrgRole[] {
  if (user.orgRole === "FOUNDER" || (!user.orgRole && user.role === "FOUNDER_ADMIN")) {
    return ["FOUNDER", "CEO", "DIRECTOR", "GENERAL_MANAGER"];
  }
  const role = subordinateRole(user.orgRole);
  return role ? [role] : [];
}

export function reportingIds(viewer: OrgAccount, nodes: OrgNode[]) {
  if (isLeadership(viewer)) return nodes.map(node => node.id);
  const reports = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.reportsToId) continue;
    const siblings = reports.get(node.reportsToId) || [];
    siblings.push(node.id);
    reports.set(node.reportsToId, siblings);
  }
  const visible = new Set([viewer.id]);
  const queue = [viewer.id];
  for (const manager of queue) {
    for (const member of reports.get(manager) || []) {
      if (visible.has(member)) continue;
      visible.add(member);
      queue.push(member);
    }
  }
  return [...visible];
}

export function canAssignPrivateTask(actor: OrgAccount, target: OrgNode) {
  if (!target.isActive || actor.id === target.id) return false;
  if (target.reportsToId === actor.id) return true;
  if (isLeadership(actor) && target.orgRole === "GENERAL_MANAGER") return true;
  return !actor.orgRole && actor.role === "FOUNDER_ADMIN" && !target.orgRole && target.role !== "FOUNDER_ADMIN";
}
