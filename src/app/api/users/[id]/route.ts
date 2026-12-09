import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { updateUserSchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { orgNodeSelect, teamUserSelect } from "@/lib/org-access";
import { DEPARTMENT_DIVISIONS, isLowerRole } from "@/lib/organization";

type Context = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, context: Context) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    const input = updateUserSchema.parse(await request.json());
    const target = await prisma.user.findUnique({ where: { id, archivedAt: null }, select: teamUserSelect });
    if (!target) throw new ApiError("Account not found.", 404);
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
    if (user.orgRole && user.orgRole !== "FOUNDER") {
      throw new ApiError("Only the Founder can delete team accounts.", 403);
    }
    const { id } = await context.params;
    if (id === user.id) throw new ApiError("You cannot delete your own account.");
    const archived = await prisma.$transaction(async (tx) => {
      // Lock the account so foreign-key references cannot be added between the check and delete.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id} FOR UPDATE`;
      const target = await tx.user.findUnique({
        where: { id },
        select: { archivedAt: true, assignedSheet: { select: { id: true } }, _count: true },
      });
      if (!target) throw new ApiError("Account not found.", 404);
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
