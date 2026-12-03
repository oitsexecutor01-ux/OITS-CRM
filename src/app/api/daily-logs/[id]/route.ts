import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { dailyLogAuthorScope } from "@/lib/org-access";
import { updateDailyLogSchema } from "@/lib/daily-logs";
import { attendanceDate } from "@/lib/attendance";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const { id } = await context.params;
    const input = updateDailyLogSchema.parse(await request.json());
    if (input.workDate > attendanceDate()) throw new ApiError("Work date cannot be in the future. Use Next plan for upcoming work.");
    const { version, ...data } = input;
    const existing = await prisma.dailyLog.findUnique({
      where: { id, author: await dailyLogAuthorScope(user) },
      select: { authorId: true },
    });
    if (!existing) throw new ApiError("Daily log not found.", 404);
    if (user.id !== existing.authorId) throw new ApiError("You can only edit your own daily logs.", 403);
    const result = await prisma.dailyLog.updateMany({
      where: { id, authorId: user.id, version },
      data: { ...data, updatedById: user.id, version: { increment: 1 } },
    });
    if (!result.count) throw new ApiError("This daily log was changed by someone else. Close the form, refresh, and edit the latest version.", 409);
    return NextResponse.json({ success: true });
  } catch (error) { return handleApiError(error); }
}
