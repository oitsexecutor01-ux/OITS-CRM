import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { assignableStaffPermissions, hasUserPermission, PERMISSION_KEYS, permissionsForRole } from "@/lib/rbac";
import { accessibleOwnerIds } from "@/lib/org-access";
import { reportingBranchIds } from "@/lib/organization";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { updateUserSchema } from "@/lib/validators";
import { ApiError, handleApiError, TeamPlanRequired } from "@/lib/api-helpers";
import { orgNodeSelect, teamUserSelect } from "@/lib/org-access";
import { DEPARTMENT_DIVISIONS, creatableRoles, isLowerRole } from "@/lib/organization";

type Context = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, context: Context) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    const input = updateUserSchema.parse(await request.json());
    if (user.roleTitle && !user.isOwner && !user.manageTeam && !hasUserPermission(user, "users:manage")) throw new ApiError("Team management permission required.", 403);
    const target = await prisma.user.findUnique({ where: { id, archivedAt: null }, select: teamUserSelect });
    if (!target) throw new ApiError("Account not found.", 404);
    if (user.organization?.subscriptionPlan !== "team" && (
      (input.permissions && (input.permissions.length !== target.permissions.length || input.permissions.some(p => !target.permissions.includes(p)))) ||
      (input.manageTeam !== undefined && input.manageTeam !== target.manageTeam) ||
      (input.reportsToId !== undefined && input.reportsToId !== target.reportsToId) ||
      (input.departmentName !== undefined && (input.departmentName || null) !== target.departmentName) ||
      (input.department && input.department !== target.department) || (input.division && input.division !== target.division)
    )) throw new TeamPlanRequired();
    if (input.roleTitle || input.departmentName !== undefined || input.permissions || input.manageTeam !== undefined || target.roleTitle) {
      if ((!user.isOwner && !user.manageTeam && !hasUserPermission(user, "users:manage") && (user.roleTitle || !creatableRoles(user).length)) || !(await accessibleOwnerIds(user)).includes(id)) throw new ApiError("You cannot manage this account.", 403);
      if (target.isOwner && target.id !== user.id) throw new ApiError("The company owner manages their own account.", 403);
      if (target.isOwner && (input.isActive === false || input.reportsToId || input.permissions || input.manageTeam === false)) throw new ApiError("Company owner access must be kept.");
      if (input.orgRole || input.role) throw new ApiError("Use the role name field for this account.");
      if (id === user.id && !user.isOwner && (input.permissions || input.manageTeam !== undefined || input.reportsToId !== undefined)) throw new ApiError("Ask your manager to change your access.", 403);
      let permissions: string[] | undefined;
      if (input.permissions !== undefined) {
        const assignable = new Set(assignableStaffPermissions(user));
        const existing = target.roleTitle ? target.permissions : permissionsForRole(target.role);
        if (input.permissions.some(permission => !assignable.has(permission) && !existing.includes(permission))) {
          throw new ApiError("You cannot grant these permissions.", 403);
        }
        const retained = user.isOwner ? [] : PERMISSION_KEYS.filter(permission => !assignable.has(permission) && existing.includes(permission));
        permissions = [...new Set([...input.permissions, ...retained])];
      }
      if (input.reportsToId !== undefined) {
        const nodes = await prisma.user.findMany({ select: orgNodeSelect });
        const parent = nodes.find(n => n.id === input.reportsToId && n.isActive);
        const descendants = reportingBranchIds(id, nodes);
        if (!parent || descendants.includes(parent.id) || !(await accessibleOwnerIds(user)).includes(parent.id)) throw new ApiError("Choose a reporting person outside this member's reporting branch.");
      }
      const updated = await prisma.user.update({ where: { id }, data: {
        name: input.name, email: input.email?.toLowerCase(), roleTitle: input.roleTitle, departmentName: input.departmentName,
        reportsToId: input.reportsToId, permissions, hiddenSidebarItems: input.hiddenSidebarItems !== undefined ? [...new Set(input.hiddenSidebarItems)] : undefined, manageTeam: input.manageTeam, isActive: input.isActive,
        passwordHash: input.password ? await bcrypt.hash(input.password, 12) : undefined,
      }, select: teamUserSelect });
      return NextResponse.json({ user: updated });
    }
    const founder = user.role === "FOUNDER_ADMIN" && (!user.orgRole || user.orgRole === "FOUNDER");
    if (!founder && (target.reportsToId !== user.id || !user.orgRole)) {
      throw new ApiError("You can manage only your direct reports.", 403);
    }
    if (id === user.id && (input.isActive === false || (input.role && input.role !== user.role))) {
      throw new ApiError("You cannot deactivate or remove administrator access from your own account.");
    }
    const data: Prisma.UserUncheckedUpdateInput = {
      name: input.name, email: input.email?.toLowerCase(), isActive: input.isActive,
      passwordHash: input.password ? await bcrypt.hash(input.password, 10) : undefined,
    };
    if (input.orgRole || input.reportsToId !== undefined || input.department !== undefined || input.division !== undefined) {
      if (!founder || target.orgRole || !input.orgRole) {
        throw new ApiError("Only the Founder can place a legacy account in the reporting hierarchy.", 403);
      }
      const topLevel = ["FOUNDER", "CEO", "DIRECTOR"].includes(input.orgRole);
      const parent = input.reportsToId ? await prisma.user.findUnique({
        where: { id: input.reportsToId }, select: { ...orgNodeSelect, department: true, division: true },
      }) : null;
      if (topLevel ? !!input.reportsToId : !parent?.isActive || parent.id === id ||
        !isLowerRole(parent, input.orgRole)) {
        throw new ApiError("Choose an active reporting person at the correct level.");
      }
      if (input.orgRole === "MANAGER" && !input.department) throw new ApiError("Choose a department for the Manager.");
      if (target.role === "FOUNDER_ADMIN" && input.orgRole !== "FOUNDER") throw new ApiError("Keep the existing administrator as Founder.");
      if (input.division && (!parent?.department || input.orgRole !== "EXECUTIVE" || !DEPARTMENT_DIVISIONS[parent.department]?.includes(input.division))) {
        throw new ApiError("Choose a division in the reporting department.");
      }
      data.division = input.division || parent?.division;
      data.orgRole = input.orgRole;
      data.reportsToId = parent?.id || null;
      data.department = input.orgRole === "MANAGER" ? input.department : parent?.department;
    }
    if (input.role) {
      if (!founder || target.orgRole || input.orgRole) throw new ApiError("This account uses organization roles.", 403);
      data.role = input.role;
    }
    const updated = await prisma.user.update({ where: { id, archivedAt: null }, data, select: teamUserSelect });
    return NextResponse.json({ user: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

async function DELETEHandler(_request: Request, context: Context) {
  const { user, errorResponse } = await requireAuth("users:manage");
  if (errorResponse) return errorResponse;
  try {
    if (!user.isOwner && user.orgRole && user.orgRole !== "FOUNDER") {
      throw new ApiError("Only the Founder can delete team accounts.", 403);
    }
    const { id } = await context.params;
    if (id === user.id) throw new ApiError("You cannot delete your own account.");
    const archived = await prisma.$transaction(async (tx) => {
      // Lock the account so foreign-key references cannot be added between the check and delete.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id} FOR UPDATE`;
      const target = await tx.user.findUnique({
        where: { id },
        select: { isOwner: true, archivedAt: true, assignedSheet: { select: { id: true } }, _count: true },
      });
      if (!target) throw new ApiError("Account not found.", 404);
      if (target.isOwner) throw new ApiError("The company owner cannot be deleted.", 403);
      if (target.archivedAt) return true;
      if (target.assignedSheet || Object.values(target._count).some(count => count > 0)) {
        await tx.user.update({ where: { id }, data: { isActive: false, archivedAt: new Date() } });
        return true;
      }
      await tx.user.delete({ where: { id } });
      return false;
    });
    return NextResponse.json({ ok: true, archived });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("team", PATCHHandler);
export const DELETE = withRealtime("team", DELETEHandler);
