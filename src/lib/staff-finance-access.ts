import type { Prisma, PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-helpers";
import { isLeadership, reportingBranchIds, type OrgAccount, type OrgNode } from "@/lib/organization";
import { hasUserPermission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export type FinanceRoleScope = "ADMIN" | "MANAGER" | "STAFF";

export const DEFAULT_EXPENSE_CATEGORIES = [
  "Petrol",
  "Tea",
  "Food",
  "Travel",
  "Office Supplies",
  "Accommodation",
  "Phone & Internet",
  "Other",
] as const;

export const ALLOWED_BILL_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

export const MAX_BILL_BYTES = 2 * 1024 * 1024; // 2 MB

type DbClient = PrismaClient | Prisma.TransactionClient;

const financeOrgNodeSelect = {
  id: true,
  role: true,
  orgRole: true,
  reportsToId: true,
  isActive: true,
  organizationId: true,
  roleTitle: true,
  departmentName: true,
  isOwner: true,
  manageTeam: true,
  permissions: true,
  name: true,
  email: true,
  department: true,
} as const;

export function isFinanceAdmin(user: OrgAccount): boolean {
  return isLeadership(user) || hasUserPermission(user, "finance:manage");
}

export function isManagerRole(user: OrgAccount): boolean {
  if (isFinanceAdmin(user)) return false;
  if (user.orgRole && ["GENERAL_MANAGER", "HR", "MANAGER"].includes(user.orgRole)) return true;
  if (!user.orgRole && user.role === "SALES_MANAGER") return true;
  return Boolean(user.manageTeam);
}

/**
 * Pure helper (unit-testable without DB) that computes a user's finance scope
 * and the exact staff IDs they can view / allocate to.
 */
export function resolveFinanceAccessFromNodes(
  actor: OrgAccount,
  nodes: OrgNode[],
): {
  roleScope: FinanceRoleScope;
  /** IDs whose finance data (allocations, expenses, balances) the actor may READ. */
  readableStaffIds: string[];
  /** Active staff IDs the actor may ALLOCATE funds to. */
  allocatableStaffIds: string[];
} {
  if (isFinanceAdmin(actor)) {
    const allIds = nodes.map((n) => n.id);
    const activeIds = nodes.filter((n) => n.isActive).map((n) => n.id);
    return {
      roleScope: "ADMIN",
      readableStaffIds: allIds.includes(actor.id) ? allIds : [actor.id, ...allIds],
      allocatableStaffIds: activeIds,
    };
  }

  const branchIds = reportingBranchIds(actor.id, nodes);
  const subordinateIds = branchIds.filter((id) => id !== actor.id);
  const activeSubordinates = nodes
    .filter((n) => n.isActive && subordinateIds.includes(n.id))
    .map((n) => n.id);

  // Only treat as MANAGER when the user actually has active staff under their responsibility.
  // Otherwise fall back to STAFF view so they clearly see their own wallet balance and expenses.
  if (activeSubordinates.length > 0) {
    return {
      roleScope: "MANAGER",
      readableStaffIds: branchIds,
      allocatableStaffIds: activeSubordinates,
    };
  }

  return {
    roleScope: "STAFF",
    readableStaffIds: [actor.id],
    allocatableStaffIds: [],
  };
}

export async function getFinanceAccessContext(
  actor: OrgAccount & { organizationId: string },
  db: DbClient = prisma,
) {
  const nodes = await db.user.findMany({
    where: { organizationId: actor.organizationId },
    select: financeOrgNodeSelect,
    orderBy: [{ name: "asc" }],
  });
  const access = resolveFinanceAccessFromNodes(actor, nodes);
  return {
    ...access,
    nodes,
  };
}

/**
 * Validates a requested `?staffId=` filter parameter against the actor's allowed read scope.
 * Throws 403 if the user tries to tamper with staffId to read someone else's finance data.
 */
export function assertCanReadStaffFinance(
  access: { roleScope: FinanceRoleScope; readableStaffIds: string[] },
  requestedStaffId: string | null | undefined,
): string | null {
  const normalized = requestedStaffId?.trim() || null;
  if (!normalized) return null;
  if (!access.readableStaffIds.includes(normalized)) {
    throw new ApiError("You do not have permission to view this staff member's finance records.", 403);
  }
  return normalized;
}

/**
 * Validates that the actor may allocate funds to the target active staff member.
 * Throws 403/400/404 as appropriate.
 */
export function assertCanAllocateToStaff(
  access: { roleScope: FinanceRoleScope; allocatableStaffIds: string[] },
  targetStaffId: string,
): void {
  if (access.roleScope === "STAFF") {
    throw new ApiError("Only managers and admins can allocate funds to staff.", 403);
  }
  if (!access.allocatableStaffIds.includes(targetStaffId)) {
    throw new ApiError("You can only allocate funds to active staff assigned under your responsibility.", 403);
  }
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toMoneyNumber(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return roundMoney(Number(value));
}

export function parseSafeDate(input: string | null | undefined, fallback = new Date()): Date {
  if (!input || !input.trim()) return fallback;
  const trimmed = input.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError("Please provide a valid date.", 400);
  }
  return parsed;
}

export function validateBillFile(file: File): void {
  if (file.size <= 0) {
    throw new ApiError("Uploaded bill file is empty.", 400);
  }
  if (file.size > MAX_BILL_BYTES) {
    throw new ApiError("Bill photo must be 2 MB or smaller.", 400);
  }
  if (!ALLOWED_BILL_MIME_TYPES.has(file.type)) {
    throw new ApiError("Bill photo must be a JPG, PNG, WebP, GIF, or PDF file.", 400);
  }
}

export function sanitizeBillFilename(name: string): string {
  const cleaned = name.replace(/[^\w.\-() ]+/g, "_").trim();
  return cleaned.slice(0, 120) || "bill";
}
