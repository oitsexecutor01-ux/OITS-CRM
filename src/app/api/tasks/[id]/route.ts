import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const { id } = await context.params;
    const page = z.coerce.number().int().min(1).max(100000).parse(new URL(request.url).searchParams.get("page") ?? 1);
    const task = await prisma.staffTask.findFirst({ where: { id, AND: [(await crmReadScopes(user)).task] }, include: {
      assignee: { select: { id: true, name: true } }, createdBy: { select: { id: true, name: true, role: true, orgRole: true, roleTitle: true } },
    } });
    if (!task) throw new ApiError("Task not found.", 404);
    const [updates, total] = await Promise.all([
      prisma.taskUpdate.findMany({ where: { taskId: task.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 25, take: 25, include: { author: { select: { id: true, name: true } } } }),
      prisma.taskUpdate.count({ where: { taskId: task.id } }),
    ]);
    return NextResponse.json({ task, updates, total, page, pageSize: 25, canUpdate: task.assigneeId === user.id || task.createdById === user.id }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
