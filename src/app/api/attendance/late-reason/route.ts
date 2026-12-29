import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { attendanceShiftTimes, isLateCheckIn, lateReasonNoteId, lateReasonSchema } from "@/lib/attendance";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { date, reason } = lateReasonSchema.parse(await request.json());
    const attendance = await prisma.attendance.findUnique({
      where: { userId_workDate: { userId: user.id, workDate: date } },
      select: { id: true, checkInAt: true, shiftStart: true, shiftEnd: true },
    });
    if (!attendance) throw new ApiError("No attendance record found for this date.", 404);
    if (!isLateCheckIn(attendance.checkInAt, attendance)) {
      throw new ApiError(`A late reason is only required for check-ins after ${attendanceShiftTimes(attendance).start} IST.`, 400);
    }
    const id = lateReasonNoteId(user.id, date);
    await prisma.personalNote.upsert({
      where: { id },
      create: {
        id,
        ownerId: user.id,
        title: `Late check-in reason for ${date}`,
        content: reason,
        color: "YELLOW",
      },
      update: {
        content: reason,
      },
    });
    return NextResponse.json({ ok: true, lateReason: reason });
  } catch (error) {
    return handleApiError(error);
  }
}
