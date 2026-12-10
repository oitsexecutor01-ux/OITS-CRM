import { NextResponse } from "next/server";
import { z } from "zod";
import { systemPrisma as db } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { handleApiError } from "@/lib/api-helpers";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  const denied = await requirePlatformAdmin();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const company = await db.organization.findUnique({ where: { id }, select: { id: true, name: true, phone: true, address: true, createdAt: true, isSuspended: true } });
    if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });
    const params = new URL(request.url).searchParams;
    const search = (params.get("search") || "").trim().slice(0, 200);
    const where = { organizationId: id, archivedAt: null, ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, { email: { contains: search, mode: "insensitive" as const } }, { roleTitle: { contains: search, mode: "insensitive" as const } }] } : {}) };
    const total = await db.user.count({ where });
    const page = Math.min(Math.max(1, Math.floor(Number(params.get("page")) || 1)), Math.max(1, Math.ceil(total / 50)));
    const members = await db.user.findMany({ where, orderBy: [{ isOwner: "desc" }, { createdAt: "asc" }, { id: "asc" }], skip: (page - 1) * 50, take: 50,
      select: { id: true, name: true, email: true, roleTitle: true, role: true, departmentName: true, department: true, isOwner: true, isActive: true, createdAt: true } });
    return NextResponse.json({ company, members, total, page, pageSize: 50 }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const { isSuspended } = z.object({ isSuspended: z.boolean() }).strict().parse(await request.json());
    const result = await db.organization.updateMany({ where: { id }, data: { isSuspended } });
    if (!result.count) return NextResponse.json({ error: "Company not found." }, { status: 404 });
    return NextResponse.json({ success: true, isSuspended });
  } catch (error) { return handleApiError(error); }
}
