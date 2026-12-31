import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { attendanceDate, canReadTeamAttendance } from "@/lib/attendance";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import {
  createLeaveRequestSchema,
  getLeaveUserIdsForDate,
  hasOverlappingLeave,
  LEAVE_TYPE_LABELS,
  leaveRequestsNoteId,
  reviewLeaveRequestSchema,
  serializeLeaveRequests,
  type LeaveRequestRecord,
} from "@/lib/leave-requests";
import { loadOrgLeaveRequests } from "@/lib/leave-requests-server";
import { prisma, systemPrisma } from "@/lib/prisma";
import { withRealtime } from "@/lib/realtime/publish";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { searchParams } = new URL(request.url);
    const mineOnly = searchParams.get("mine") === "true";
    const teamAccess = canReadTeamAttendance(user);
    const allRequests = await loadOrgLeaveRequests(user.organizationId);
    const sorted = [...allRequests].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const requests = teamAccess && !mineOnly
      ? sorted
      : sorted.filter((req) => req.userId === user.id);
    const today = attendanceDate();
    const onLeaveTodayIds = Array.from(getLeaveUserIdsForDate(allRequests, today));

    return NextResponse.json(
      { requests, onLeaveTodayIds, today },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = createLeaveRequestSchema.parse(await request.json());
    const orgId = user.organizationId;
    const allRequests = await loadOrgLeaveRequests(orgId);

    if (hasOverlappingLeave(allRequests, user.id, input.startDate, input.endDate)) {
      throw new ApiError("You already have a pending or approved leave request for these dates.", 400);
    }

    if (
      input.leaveType !== "HALF_DAY" &&
      input.leaveType !== "PERMISSION" &&
      input.leaveType !== "HOUR_LEAVE" &&
      input.startDate === input.endDate
    ) {
      const checkedIn = await prisma.attendance.findUnique({
        where: { userId_workDate: { userId: user.id, workDate: input.startDate } },
        select: { id: true },
      });
      if (checkedIn) {
        throw new ApiError("You have already checked in for this date. Request Half-Day, Hour Leave, or Short Permission instead.", 400);
      }
    }

    const record: LeaveRequestRecord = {
      id: randomUUID(),
      organizationId: orgId,
      userId: user.id,
      userName: user.name,
      leaveType: input.leaveType,
      startDate: input.startDate,
      endDate: input.leaveType === "HOUR_LEAVE" ? input.startDate : input.endDate,
      startTime: input.leaveType === "HOUR_LEAVE" ? input.startTime ?? null : null,
      endTime: input.leaveType === "HOUR_LEAVE" ? input.endTime ?? null : null,
      reason: input.reason,
      status: "PENDING",
      reviewedById: null,
      reviewedByName: null,
      reviewNote: "",
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    };

    const next = [record, ...allRequests];
    const noteId = leaveRequestsNoteId(orgId);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Leave Requests",
        content: serializeLeaveRequests(next),
      },
      update: {
        content: serializeLeaveRequests(next),
      },
    });

    const orgUsers = await prisma.user.findMany({
      where: { organizationId: orgId, isActive: true, archivedAt: null, id: { not: user.id } },
      select: { id: true, role: true, orgRole: true, isOwner: true, manageTeam: true },
    });
    const reviewers = orgUsers.filter((u) => canReadTeamAttendance(u));
    if (reviewers.length > 0) {
      const dateSpan = record.startDate === record.endDate
        ? record.startDate
        : `${record.startDate} to ${record.endDate}`;
      const timeSpan = record.startTime && record.endTime ? ` (${record.startTime}–${record.endTime} IST)` : "";
      await systemPrisma.inAppNotification.createMany({
        data: reviewers.map((reviewer) => ({
          userId: reviewer.id,
          organizationId: orgId,
          title: `New ${LEAVE_TYPE_LABELS[record.leaveType]} Request`,
          message: `${user.name} requested ${LEAVE_TYPE_LABELS[record.leaveType]} for ${dateSpan}${timeSpan}.`,
          href: "/attendance",
          featureKey: "attendance",
        })),
      }).catch(() => {});
    }

    return NextResponse.json({ request: record }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

async function PATCHHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!canReadTeamAttendance(user)) {
    return NextResponse.json({ error: "Only team leads or admins can review leave requests." }, { status: 403 });
  }
  try {
    const input = reviewLeaveRequestSchema.parse(await request.json());
    const orgId = user.organizationId;
    const allRequests = await loadOrgLeaveRequests(orgId);
    const index = allRequests.findIndex((req) => req.id === input.id);
    if (index === -1) {
      throw new ApiError("Leave request not found.", 404);
    }

    const target = allRequests[index];
    const updated: LeaveRequestRecord = {
      ...target,
      status: input.status,
      reviewedById: user.id,
      reviewedByName: user.name,
      reviewNote: input.reviewNote,
      reviewedAt: new Date().toISOString(),
    };

    const next = [...allRequests];
    next[index] = updated;
    const noteId = leaveRequestsNoteId(orgId);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Leave Requests",
        content: serializeLeaveRequests(next),
      },
      update: {
        content: serializeLeaveRequests(next),
      },
    });

    const dateSpan = updated.startDate === updated.endDate
      ? updated.startDate
      : `${updated.startDate} to ${updated.endDate}`;
    const timeSpan = updated.startTime && updated.endTime ? ` ${updated.startTime}–${updated.endTime} IST` : "";
    await systemPrisma.inAppNotification.create({
      data: {
        userId: updated.userId,
        organizationId: orgId,
        title: `Leave Request ${updated.status === "APPROVED" ? "Approved" : "Rejected"}`,
        message: `${LEAVE_TYPE_LABELS[updated.leaveType]} (${dateSpan}${timeSpan}) was ${updated.status.toLowerCase()} by ${user.name}${updated.reviewNote ? `: ${updated.reviewNote}` : "."}`,
        href: "/attendance",
        featureKey: "attendance",
      },
    }).catch(() => {});

    return NextResponse.json({ request: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("attendance", POSTHandler);
export const PATCH = withRealtime("attendance", PATCHHandler);
