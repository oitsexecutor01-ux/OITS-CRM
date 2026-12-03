import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createUserSchema } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { crmReadScopes, teamUserSelect } from "@/lib/org-access";
import { creatableRoles, DEPARTMENT_DIVISIONS } from "@/lib/organization";

export async function GET() {
  const { user, errorResponse } = await requireAuth("users:read");
  if (errorResponse) return errorResponse;
  try {
    const scope = await crmReadScopes(user);
    const users = await prisma.user.findMany({
      where: { id: scope.ownerIds, archivedAt: null }, orderBy: [{ isActive: "desc" }, { createdAt: "asc" }], select: teamUserSelect,
    });
    return NextResponse.json({ users });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = createUserSchema.parse(await request.json());
    const orgRole = input.orgRole;
    const legacyAdmin = !user.orgRole && user.role === "FOUNDER_ADMIN";
    if (orgRole ? !creatableRoles(user).includes(orgRole) : !legacyAdmin || !input.role) {
      throw new ApiError("You cannot create an account with this role.", 403);
    }
    if (orgRole === "MANAGER" && !input.department) throw new ApiError("Choose a department for the Manager.");
    if (input.division && (!user.department || orgRole !== "EXECUTIVE" || !DEPARTMENT_DIVISIONS[user.department]?.includes(input.division))) {
      throw new ApiError("Choose a division in your department.");
    }
    const topLevel = orgRole && ["FOUNDER", "CEO", "DIRECTOR"].includes(orgRole);
    const created = await prisma.user.create({
      data: {
        name: input.name, email: input.email.toLowerCase(), passwordHash: await bcrypt.hash(input.password, 10),
        role: orgRole ? (orgRole === "FOUNDER" ? "FOUNDER_ADMIN" : "SALES_STAFF") : input.role,
        orgRole,
        department: orgRole === "MANAGER" ? input.department : user.department,
        division: input.division || user.division,
        reportsToId: orgRole && !topLevel ? user.id : null,
      },
      select: teamUserSelect,
    });
    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
