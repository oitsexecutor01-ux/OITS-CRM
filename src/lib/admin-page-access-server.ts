import { prisma } from "./prisma";
import { isLeadership, type OrgAccount } from "./organization";
import {
  adminPageAccessNoteId,
  grantForPage,
  isGrantActive,
  parseAdminPageAccess,
  type AdminPageAccessMap,
  type AdminPageKey,
} from "./admin-page-access";

export type ResolvedUserPageAccess = {
  officeLog: boolean;
  staffProfile: boolean;
  billing: boolean;
  officeLogExpiresAt: string | null;
  staffProfileExpiresAt: string | null;
  billingExpiresAt: string | null;
};

export async function getAdminPageAccessMap(organizationId?: string | null): Promise<AdminPageAccessMap> {
  const note = await prisma.personalNote.findFirst({
    where: { id: adminPageAccessNoteId(organizationId) },
    select: { content: true },
  });
  return parseAdminPageAccess(note?.content);
}

export async function saveAdminPageAccessMap(
  organizationId: string | null | undefined,
  ownerId: string,
  map: AdminPageAccessMap
): Promise<void> {
  const id = adminPageAccessNoteId(organizationId);
  const content = JSON.stringify(map);
  await prisma.personalNote.upsert({
    where: { id },
    create: {
      id,
      ownerId,
      title: "Admin page access",
      content,
      color: "DEFAULT",
    },
    update: {
      content,
    },
  });
}

export async function getUserAdminPageAccess(
  user: OrgAccount & { organizationId?: string | null }
): Promise<ResolvedUserPageAccess> {
  if (isLeadership(user)) {
    return {
      officeLog: true,
      staffProfile: true,
      billing: true,
      officeLogExpiresAt: null,
      staffProfileExpiresAt: null,
      billingExpiresAt: null,
    };
  }
  const map = await getAdminPageAccessMap(user.organizationId);
  const entry = map[user.id];
  const now = Date.now();
  const officeGrant = grantForPage(entry, "office-log");
  const staffGrant = grantForPage(entry, "staff-profile");
  const billingGrant = grantForPage(entry, "billing");
  return {
    officeLog: isGrantActive(officeGrant, now),
    staffProfile: isGrantActive(staffGrant, now),
    billing: isGrantActive(billingGrant, now),
    officeLogExpiresAt: isGrantActive(officeGrant, now) ? officeGrant?.expiresAt ?? null : null,
    staffProfileExpiresAt: isGrantActive(staffGrant, now) ? staffGrant?.expiresAt ?? null : null,
    billingExpiresAt: isGrantActive(billingGrant, now) ? billingGrant?.expiresAt ?? null : null,
  };
}

export async function canAccessAdminPage(
  user: OrgAccount & { organizationId?: string | null },
  page: AdminPageKey
): Promise<boolean> {
  if (isLeadership(user)) return true;
  const map = await getAdminPageAccessMap(user.organizationId);
  return isGrantActive(grantForPage(map[user.id], page));
}
