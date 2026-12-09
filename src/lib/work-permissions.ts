import type { OrgAccount } from "./organization";
import { isLeadership } from "./organization";

export type WorkUser = OrgAccount;

export function canManageAllWork(user: WorkUser | null | undefined): boolean {
  if (user?.roleTitle) return !!user.isOwner || !!user.permissions?.includes("assignments:manage");
  return user?.role === "FOUNDER_ADMIN" || user?.role === "SALES_MANAGER";
}

export function canEditWork(user: WorkUser | null | undefined, assignedId: string | null | undefined): boolean {
  return !!user && (canManageAllWork(user) || (!!assignedId && assignedId === user.id));
}

// Call only after resolving the record through its reporting/company read scope.
// Data actions are available to the owner and every superior in that chain.
export function canManageDataRecord(user: WorkUser | null | undefined, ownerId: string, accessibleIds: readonly string[] = []): boolean {
  return !!user && (canEditWork(user, ownerId) || isLeadership(user) || accessibleIds.includes(ownerId));
}
