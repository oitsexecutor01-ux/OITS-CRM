import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { attendanceActionSchema, attendanceDate, attendanceMonthSchema, attendanceShiftTimes, canReadTeamAttendance, distanceMeters, earlyCheckoutNoteId, isEarlyCheckOut, officeGeofenceNoteId, parseOfficeGeofence, resolveUserGeofence } from "@/lib/attendance";
import { crmReadScopes } from "@/lib/org-access";
import { saveCheckoutReview } from "@/lib/attendance-review-server";
import type { AttendanceShift } from "@/lib/attendance-shift";
import { notifyRealtimeOwners } from "@/lib/realtime/publish";

const person = { id: true, name: true, role: true } as const;

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const { searchParams } = new URL(request.url);
    const month = attendanceMonthSchema.parse(searchParams.get("month") ?? attendanceDate().slice(0, 7));
    const today = attendanceDate();
    const team = searchParams.get("scope") === "team";
    if (team && !canReadTeamAttendance(user)) throw new ApiError("Only admins and managers can view staff attendance.", 403);
    const userId = searchParams.get("userId") || undefined;
    if (!team && userId && userId !== user.id) throw new ApiError("You can only view your own attendance.", 403);
    const ownerIds = team ? (await crmReadScopes(user)).ownerIds : undefined;
    if (team && userId && ownerIds && !ownerIds.in.includes(userId)) {
      throw new ApiError("This staff member is outside your reporting team.", 403);
    }
    const where: Prisma.AttendanceWhereInput = {
      workDate: { startsWith: `${month}-` },
      userId: team ? userId ?? ownerIds : user.id,
    };
    const [records, current, todayRecord, staff] = await Promise.all([
      prisma.attendance.findMany({ where, orderBy: [{ workDate: "desc" }, { checkInAt: "desc" }], include: { user: { select: person } } }),
      prisma.attendance.findFirst({ where: { userId: user.id, workDate: today, checkOutAt: null } }),
      prisma.attendance.findUnique({ where: { userId_workDate: { userId: user.id, workDate: today } } }),
      team ? prisma.user.findMany({ where: { id: ownerIds }, select: person, orderBy: { name: "asc" } }) : Promise.resolve([]),
    ]);
    return NextResponse.json({ records, current, todayRecord, today, staff }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

async function POSTHandler(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const input = attendanceActionSchema.parse(await request.json());
    let taskCreators: string[] = [];
    const record = await prisma.$transaction(async (tx) => {
      // Serialize all attendance writes for this user, including requests across midnight.
      const [shift] = await tx.$queryRaw<AttendanceShift[]>`
        SELECT "shiftStart", "shiftEnd" FROM "User" WHERE "id" = ${user.id} FOR UPDATE
      `;
      const now = new Date();
      const workDate = attendanceDate(now);
      // Previous days without checkout remain visible as missing checkout in history.
      const open = await tx.attendance.findFirst({ where: { userId: user.id, workDate, checkOutAt: null } });
      if (input.action === "CHECK_IN") {
        if (open) throw new ApiError("You are already checked in today.", 409);
        const existing = await tx.attendance.findUnique({ where: { userId_workDate: { userId: user.id, workDate } } });
        if (existing) throw new ApiError("Attendance is already completed for today.", 409);
        const geofenceNote = await tx.personalNote.findFirst({ where: { id: officeGeofenceNoteId(user.organizationId) }, select: { content: true } });
        const geofence = parseOfficeGeofence(geofenceNote?.content);
        const rule = resolveUserGeofence(user.id, geofence);
        if (rule && rule.mode !== "exempt") {
          const dist = distanceMeters(input.latitude, input.longitude, rule.latitude, rule.longitude);
          if (dist > rule.radiusMeters) {
            const label = rule.mode === "custom" ? "your assigned location" : "the office";
            throw new ApiError(
              `You must be within ${rule.radiusMeters}m of ${label} to check in (currently ${Math.round(dist)}m away).`,
              403
            );
          }
        }
        return tx.attendance.create({ data: {
          userId: user.id, workDate, checkInAt: now,
          shiftStart: shift?.shiftStart ?? null, shiftEnd: shift?.shiftEnd ?? null,
          checkInLatitude: input.latitude, checkInLongitude: input.longitude, checkInAccuracy: input.accuracy,
        } });
      }
      if (!open) throw new ApiError("Check in today before checking out.", 409);
      if (now < open.checkInAt) throw new ApiError("Server time is earlier than your check-in. Please try again.", 409);
      if (isEarlyCheckOut(now, open) && !input.earlyCheckoutReason) {
        throw new ApiError(`Please enter why you are leaving early before ${attendanceShiftTimes(open).end} IST.`, 400);
      }
      if (input.review) {
        if (input.review.workDate !== workDate) throw new ApiError("The attendance date changed. Refresh and try again.", 409);
        taskCreators = await saveCheckoutReview(tx, user, input.review, now);
      }
      if (input.earlyCheckoutReason) {
        const noteId = earlyCheckoutNoteId(user.id, workDate);
        await tx.personalNote.upsert({
          where: { id: noteId },
          create: {
            id: noteId,
            ownerId: user.id,
            title: `Early check-out reason for ${workDate}`,
            content: input.earlyCheckoutReason,
            color: "YELLOW",
          },
          update: {
            content: input.earlyCheckoutReason,
          },
        });
      }
      return tx.attendance.update({ where: { id: open.id }, data: {
        checkOutAt: now, checkOutLatitude: input.latitude,
        checkOutLongitude: input.longitude, checkOutAccuracy: input.accuracy,
      } });
    }, { timeout: 30000, maxWait: 10000 });
    if (input.review) {
      const kinds = new Set(input.review.items.map(item => item.kind));
      await Promise.allSettled([
        ...(kinds.has("task") ? [notifyRealtimeOwners("tasks", [user.id, ...taskCreators])] : []),
        ...(kinds.has("log") ? [notifyRealtimeOwners("daily-logs", [user.id])] : []),
        ...(kinds.has("reminder") ? [notifyRealtimeOwners("reminders", [user.id])] : []),
      ]);
    }
    return NextResponse.json({ record }, { status: input.action === "CHECK_IN" ? 201 : 200 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("attendance", POSTHandler);
