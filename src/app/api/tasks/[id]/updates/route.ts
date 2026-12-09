import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { taskUpdateSchema, taskVisibility } from "@/lib/staff-tasks";

async function POSTHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const { id } = await context.params;
    const { version, ...input } = taskUpdateSchema.parse(await request.json());
    const update = await prisma.$transaction(async (tx) => {
      const task = await tx.staffTask.findFirst({ where: { id, ...taskVisibility(user) } });
      if (!task) throw new ApiError("Task not found.", 404);
      const result = await tx.staffTask.updateMany({ where: { id, ...taskVisibility(user), version }, data: { status: input.status, version: { increment: 1 } } });
      if (!result.count) throw new ApiError("This task changed. Refresh the task and retry your update.", 409);
      return tx.taskUpdate.create({ data: { ...input, taskId: task.id, authorId: user.id, fromStatus: task.status } });
    });
    return NextResponse.json({ update }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("tasks", POSTHandler);
