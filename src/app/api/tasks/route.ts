import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { createTaskSchema, isTaskAdmin, taskStatusSchema, taskVisibility } from "@/lib/staff-tasks";

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const params = new URL(request.url).searchParams;
    const page = z.coerce.number().int().min(1).max(100000).parse(params.get("page") ?? 1);
    const status = params.get("status") ? taskStatusSchema.parse(params.get("status")) : undefined;
    const search = z.string().max(200).parse(params.get("search") ?? "").trim();
    const assigneeId = params.get("assigneeId");
    const where: Prisma.StaffTaskWhereInput = {
      ...taskVisibility(user),
      ...(isTaskAdmin(user.role) && assigneeId ? { assigneeId } : {}),
      ...(status ? { status } : {}),
      ...(search ? { OR: ["title", "description", "project"].map((key) => ({ [key]: { contains: search, mode: "insensitive" } })) } : {}),
    };
    const [tasks, total, members] = await Promise.all([
      prisma.staffTask.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 25, take: 25,
        include: { assignee: { select: { id: true, name: true } }, _count: { select: { updates: true } } } }),
      prisma.staffTask.count({ where }),
      isTaskAdmin(user.role) ? prisma.user.findMany({ where: { isActive: true, role: { not: "FOUNDER_ADMIN" } }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    ]);
    return NextResponse.json({ tasks, total, page, pageSize: 25, members }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

export async function POST(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    if (!isTaskAdmin(user.role)) throw new ApiError("Only Founder / Admin can assign tasks.", 403);
    const input = createTaskSchema.parse(await request.json());
    const assignee = await prisma.user.findUnique({ where: { id: input.assigneeId }, select: { isActive: true, role: true } });
    if (!assignee?.isActive || assignee.role === "FOUNDER_ADMIN") throw new ApiError("Choose an active staff member.");
    const task = await prisma.staffTask.create({ data: { ...input, createdById: user.id }, include: { assignee: { select: { id: true, name: true } } } });
    return NextResponse.json({ task }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}
