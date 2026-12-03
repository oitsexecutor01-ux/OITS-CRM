import type { OrgAccount } from "./organization";

export type WorkUser = OrgAccount;

export function canManageAllWork(user: WorkUser | null | undefined): boolean {
  return user?.role === "FOUNDER_ADMIN" || user?.role === "SALES_MANAGER";
}

export function canEditWork(user: WorkUser | null | undefined, assignedId: string | null | undefined): boolean {
  return !!user && (canManageAllWork(user) || (!!assignedId && assignedId === user.id));
}
