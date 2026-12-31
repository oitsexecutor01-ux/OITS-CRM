import { z } from "zod";
import { isLeadership, type OrgAccount } from "./organization";

export const ADMIN_PAGE_KEYS = ["office-log", "staff-profile", "billing"] as const;
export type AdminPageKey = (typeof ADMIN_PAGE_KEYS)[number];

export const ACCESS_DURATIONS = ["1d", "2d", "3d", "custom", "permanent"] as const;
export type AccessDuration = (typeof ACCESS_DURATIONS)[number];

export const adminPageGrantSchema = z.object({
  expiresAt: z.string().nullable(),
  grantedAt: z.string(),
  grantedById: z.string().min(1),
});

export type AdminPageGrant = z.infer<typeof adminPageGrantSchema>;

export const userAdminPageAccessSchema = z.object({
  officeLog: adminPageGrantSchema.nullable().optional(),
  staffProfile: adminPageGrantSchema.nullable().optional(),
  billing: adminPageGrantSchema.nullable().optional(),
});

export type UserAdminPageAccess = z.infer<typeof userAdminPageAccessSchema>;

export const adminPageAccessMapSchema = z.record(z.string(), userAdminPageAccessSchema);
export type AdminPageAccessMap = z.infer<typeof adminPageAccessMapSchema>;

export const adminPageAccessUpdateSchema = z
  .object({
    userId: z.string().min(1, "Select a team member."),
    page: z.enum(["office-log", "staff-profile", "billing", "both", "all"]),
    action: z.enum(["grant", "revoke"]),
    duration: z.enum(ACCESS_DURATIONS).optional(),
    customDays: z.number().int().min(1, "Enter at least 1 day.").max(365, "Maximum 365 days.").optional(),
  })
  .strict()
  .refine(
    (v) => v.action === "revoke" || v.duration !== undefined,
    "Choose an access duration."
  )
  .refine(
    (v) => v.action === "revoke" || v.duration !== "custom" || typeof v.customDays === "number",
    "Enter the number of custom days."
  );

export function adminPageAccessNoteId(organizationId?: string | null): string {
  return `admin-page-access:${organizationId || "default"}`;
}

export function parseAdminPageAccess(content?: string | null): AdminPageAccessMap {
  if (!content) return {};
  try {
    const parsed = JSON.parse(content);
    const result = adminPageAccessMapSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

export function isGrantActive(grant?: AdminPageGrant | null, now = Date.now()): boolean {
  if (!grant) return false;
  if (grant.expiresAt === null) return true;
  const expiresMs = Date.parse(grant.expiresAt);
  return Number.isFinite(expiresMs) && expiresMs > now;
}

export function grantForPage(entry: UserAdminPageAccess | undefined, page: AdminPageKey): AdminPageGrant | null {
  if (!entry) return null;
  if (page === "office-log") return entry.officeLog ?? null;
  if (page === "billing") return entry.billing ?? null;
  return entry.staffProfile ?? null;
}

export function hasAdminPageAccess(
  user: OrgAccount,
  entry: UserAdminPageAccess | undefined,
  page: AdminPageKey,
  now = Date.now()
): boolean {
  if (isLeadership(user)) return true;
  return isGrantActive(grantForPage(entry, page), now);
}

export function computeExpiryIso(duration: AccessDuration, customDays?: number, now = Date.now()): string | null {
  if (duration === "permanent") return null;
  const days =
    duration === "1d" ? 1 :
    duration === "2d" ? 2 :
    duration === "3d" ? 3 :
    customDays ?? 1;
  return new Date(now + days * 86_400_000).toISOString();
}

export function formatAccessExpiry(grant?: AdminPageGrant | null, now = Date.now()): string {
  if (!grant) return "No access";
  if (grant.expiresAt === null) return "Permanent";
  const expiresMs = Date.parse(grant.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= now) return "Expired";
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(expiresMs));
  return `Until ${formatted}`;
}
