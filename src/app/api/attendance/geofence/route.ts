import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { canReadTeamAttendance, officeGeofenceNoteId, officeGeofenceSchema, parseOfficeGeofence, resolveUserGeofence, type OfficeGeofence } from "@/lib/attendance";
import { crmReadScopes } from "@/lib/org-access";
import { isLeadership, isLowerRole, type OrgAccount } from "@/lib/organization";
import { hasUserPermission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

function canManageGeofence(user: OrgAccount) {
  return isLeadership(user) || canReadTeamAttendance(user) || !!user.manageTeam || hasUserPermission(user, "users:manage");
}

async function manageableStaffIds(user: OrgAccount & { organizationId?: string | null }): Promise<string[] | null> {
  if (isLeadership(user)) return null; // null means all active org staff
  const { ownerIds } = await crmReadScopes(user);
  const candidates = (ownerIds?.in ?? []).filter((id) => id !== user.id);
  if (!candidates.length) return [];
  const rows = await prisma.user.findMany({
    where: {
      id: { in: candidates },
      isActive: true,
      ...(user.organizationId ? { organizationId: user.organizationId } : {}),
    },
    select: { id: true, orgRole: true, role: true, isOwner: true, roleTitle: true },
  });
  return rows
    .filter((member) => {
      if (member.id === user.id || isLeadership(member)) return false;
      // Custom-role accounts are stored with orgRole="EXECUTIVE" and follow the reportsTo hierarchy from crmReadScopes.
      if (user.roleTitle || member.roleTitle) return true;
      if (user.orgRole && member.orgRole) return isLowerRole(user, member.orgRole);
      return true;
    })
    .map((member) => member.id);
}

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const canEditOffice = isLeadership(user);
    const canEditStaff = canManageGeofence(user);
    const id = officeGeofenceNoteId(user.organizationId);
    const allowedIds = canEditStaff ? await manageableStaffIds(user) : [];
    const [note, staff] = await Promise.all([
      prisma.personalNote.findFirst({ where: { id }, select: { content: true } }),
      canEditStaff
        ? prisma.user.findMany({
            where: {
              isActive: true,
              ...(user.organizationId ? { organizationId: user.organizationId } : {}),
              ...(allowedIds !== null ? { id: { in: allowedIds } } : {}),
            },
            select: { id: true, name: true, role: true },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
    ]);
    const geofence = parseOfficeGeofence(note?.content);
    const rule = resolveUserGeofence(user.id, geofence);
    const isExempt = rule?.mode === "exempt";
    return NextResponse.json(
      { geofence, canEdit: canEditStaff, canEditOffice, isExempt, staff, manageableIds: allowedIds },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const canEditOffice = isLeadership(user);
    if (!canManageGeofence(user)) {
      throw new ApiError("Only admins and managers can update attendance locations.", 403);
    }
    const incoming = officeGeofenceSchema.parse(await request.json());
    const id = officeGeofenceNoteId(user.organizationId);

    let nextGeofence: OfficeGeofence;
    if (canEditOffice) {
      nextGeofence = incoming;
    } else {
      const existingNote = await prisma.personalNote.findFirst({ where: { id }, select: { content: true } });
      const existing = parseOfficeGeofence(existingNote?.content) ?? {
        enabled: false,
        latitude: 0,
        longitude: 0,
        radiusMeters: 50,
        exemptUserIds: [],
        userLocations: {},
      };
      const allowedSet = new Set((await manageableStaffIds(user)) ?? []);
      // Managers can only modify subordinates; preserve office defaults and all other users (including self and peers).
      const nextExempt = new Set(existing.exemptUserIds.filter((uid) => !allowedSet.has(uid)));
      for (const uid of incoming.exemptUserIds) {
        if (allowedSet.has(uid)) nextExempt.add(uid);
      }
      const nextUserLocations = { ...existing.userLocations };
      for (const uid of allowedSet) {
        delete nextUserLocations[uid];
      }
      for (const [uid, loc] of Object.entries(incoming.userLocations)) {
        if (allowedSet.has(uid)) nextUserLocations[uid] = loc;
      }
      nextGeofence = {
        enabled: existing.enabled,
        latitude: existing.latitude,
        longitude: existing.longitude,
        radiusMeters: existing.radiusMeters,
        exemptUserIds: [...nextExempt],
        userLocations: nextUserLocations,
      };
    }

    const content = JSON.stringify(nextGeofence);
    await prisma.personalNote.upsert({
      where: { id },
      create: {
        id,
        ownerId: user.id,
        title: "Attendance office location",
        content,
        color: "DEFAULT",
      },
      update: {
        content,
      },
    });
    const rule = resolveUserGeofence(user.id, nextGeofence);
    return NextResponse.json({
      geofence: nextGeofence,
      canEdit: true,
      canEditOffice,
      isExempt: rule?.mode === "exempt",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
