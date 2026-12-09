import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { orgNodeSelect, teamUserSelect } from "@/lib/org-access";
import { reportingBranchIds } from "@/lib/organization";

const profileSelect = {
  id: true,
  name: true,
  email: true,
  role: true, roleTitle: true, departmentName: true, isOwner: true,
  orgRole: true,
  department: true,
  division: true,
  isActive: true,
  createdAt: true,
  reportsTo: { select: { name: true, role: true, orgRole: true } },
} as const;

const updateProfileSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Name must be 100 characters or fewer."),
}).strict();

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const [profile, nodes] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: profileSelect }),
      prisma.user.findMany({ select: orgNodeSelect }),
    ]);
    if (!profile) throw new ApiError("Account not found.", 404);
    const memberIds = reportingBranchIds(user.id, nodes).filter(id => id !== user.id);
    const teamMembers = memberIds.length ? await prisma.user.findMany({
      where: { id: { in: memberIds }, archivedAt: null },
      select: teamUserSelect,
      orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }],
    }) : [];
    return NextResponse.json({ profile, teamMembers }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = updateProfileSchema.parse(await request.json());
    const profile = await prisma.user.update({
      where: { id: user.id, isActive: true, archivedAt: null },
      data: { name: input.name },
      select: profileSelect,
    });
    return NextResponse.json({ profile }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
