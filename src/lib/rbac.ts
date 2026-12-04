import { NextResponse } from "next/server";
import type { UserRole } from "@prisma/client";

export type Permission =
  | "users:read"
  | "users:manage"
  | "companies:read"
  | "companies:write"
  | "companies:delete"
  | "contacts:read"
  | "contacts:write"
  | "contacts:delete"
  | "leads:read"
  | "leads:write"
  | "leads:convert"
  | "leads:delete"
  | "enquiries:read"
  | "enquiries:write"
  | "enquiries:delete"
  | "enquiries:convert_client"
  | "clients:read"
  | "clients:write"
  | "activities:read"
  | "activities:write"
  | "followups:read"
  | "followups:write"
  | "followups:delete"
  | "appointments:read"
  | "appointments:write"
  | "appointments:delete"
  | "reminders:read"
  | "reminders:write"
  | "imports:read"
  | "imports:write"
  | "assignments:manage"
  | "quotations:read"
  | "quotations:write"
  | "reports:read"
  | "receipts:read"
  | "receipts:write"
  | "handoffs:read"
  | "handoffs:write"
  | "handoffs:assign"
  | "integrations:read"
  | "integrations:write"
  | "oculix:review";

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  FOUNDER_ADMIN: new Set<Permission>([
    "users:read",
    "users:manage",
    "companies:read",
    "companies:write",
    "companies:delete",
    "contacts:read",
    "contacts:write",
    "contacts:delete",
    "leads:read",
    "leads:write",
    "leads:convert",
    "leads:delete",
    "enquiries:read",
    "enquiries:write",
    "enquiries:delete",
    "enquiries:convert_client",
    "clients:read",
    "clients:write",
    "activities:read",
    "activities:write",
    "followups:read",
    "followups:write",
    "followups:delete",
    "appointments:read",
    "appointments:write",
    "appointments:delete",
    "reminders:read",
    "reminders:write",
    "imports:read",
    "imports:write",
    "assignments:manage",
    "quotations:read",
    "quotations:write",
    "reports:read",
    "receipts:read",
    "receipts:write",
    "handoffs:read",
    "handoffs:write",
    "handoffs:assign",
    "integrations:read",
    "integrations:write",
    "oculix:review",
  ]),
  SALES_MANAGER: new Set<Permission>([
    "users:read",
    "companies:read",
    "companies:write",
    "companies:delete",
    "contacts:read",
    "contacts:write",
    "contacts:delete",
    "leads:read",
    "leads:write",
    "leads:convert",
    "leads:delete",
    "enquiries:read",
    "enquiries:write",
    "enquiries:delete",
    "enquiries:convert_client",
    "clients:read",
    "clients:write",
    "activities:read",
    "activities:write",
    "followups:read",
    "followups:write",
    "followups:delete",
    "appointments:read",
    "appointments:write",
    "appointments:delete",
    "reminders:read",
    "reminders:write",
    "imports:read",
    "imports:write",
    "assignments:manage",
    "quotations:read",
    "quotations:write",
    "reports:read",
    "receipts:read",
    "receipts:write",
    "handoffs:read",
    "handoffs:write",
    "handoffs:assign",
    "integrations:read",
    "integrations:write",
  ]),
  SALES_STAFF: new Set<Permission>([
    "users:read",
    "companies:read",
    "companies:write",
    "contacts:read",
    "contacts:write",
    "leads:read",
    "leads:write",
    "leads:convert",
    "enquiries:read",
    "enquiries:write",
    "enquiries:convert_client",
    "clients:read",
    "clients:write",
    "activities:read",
    "activities:write",
    "followups:read",
    "followups:write",
    "appointments:read",
    "appointments:write",
    "reminders:read",
    "reminders:write",
    "imports:read",
    "imports:write",
    "quotations:read",
    "quotations:write",
    "reports:read",
    "handoffs:read",
    "integrations:read",
    "integrations:write",
  ]),
  DELIVERY_STAFF: new Set<Permission>([
    "users:read",
    "companies:read",
    "contacts:read",
    "enquiries:read",
    "clients:read",
    "clients:write",
    "activities:read",
    "activities:write",
    "followups:read",
    "appointments:read",
    "reminders:read",
    "reminders:write",
    "quotations:read",
    "receipts:read",
    "handoffs:read",
    "handoffs:write",
  ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function forbiddenResponse(message = "You do not have permission to perform this action.") {
  return NextResponse.json({ error: message }, { status: 403 });
}

export const ROLE_LABELS: Record<UserRole, string> = {
  FOUNDER_ADMIN: "Founder / Admin",
  SALES_MANAGER: "Sales Manager",
  SALES_STAFF: "Telecaller / Sales Staff",
  DELIVERY_STAFF: "Delivery Staff",
};
