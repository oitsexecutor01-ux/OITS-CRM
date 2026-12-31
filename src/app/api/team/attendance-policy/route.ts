import { NextResponse } from "next/server";
import { attendanceDate, canReadTeamAttendance } from "@/lib/attendance";
import {
  attendancePoliciesNoteId,
  attendancePolicyInputSchema,
  evaluateAttendancePolicy,
  type AttendancePolicy,
} from "@/lib/attendance-policy";
import { loadOrgAttendancePolicies } from "@/lib/attendance-policy-server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { loadOrgLeaveRequests } from "@/lib/leave-requests-server";
import { isLeadership } from "@/lib/organization";
import { prisma } from "@/lib/prisma";

function canManagePolicies(user: NonNullable<Awaited<ReturnType<typeof requireAuth>>["user"]>) {
  return isLeadership(user) || user.manageTeam || canReadTeamAttendance(user);
}

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { searchParams } = new URL(request.url);
    const targetUserId = searchParams.get("userId") || user.id;
    const mine = searchParams.get("mine") === "true";
    const canManage = canManagePolicies(user);

    const policies = await loadOrgAttendancePolicies(user.organizationId);

    if (mine || !canManage) {
      const uid = canManage ? targetUserId : user.id;
      const policy = policies[uid] ?? null;
      const monthPrefix = (searchParams.get("month") || attendanceDate().slice(0, 7)).slice(0, 7);
      const [records, leaves] = await Promise.all([
        prisma.attendance.findMany({
          where: {
            organizationId: user.organizationId,
            userId: uid,
            workDate: { gte: `${monthPrefix}-01`, lte: `${monthPrefix}-31` },
          },
          select: { workDate: true, checkInAt: true, checkOutAt: true },
          orderBy: { workDate: "asc" },
        }),
        loadOrgLeaveRequests(user.organizationId),
      ]);
      const userLeaves = leaves.filter((l) => l.userId === uid && l.status === "APPROVED");
      const evaluation = policy ? evaluateAttendancePolicy(policy, records, userLeaves) : null;
      return NextResponse.json(
        { policy, evaluation, month: monthPrefix },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    return NextResponse.json(
      { policies },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!canManagePolicies(user)) {
    return NextResponse.json({ error: "Team management access required." }, { status: 403 });
  }
  try {
    const input = attendancePolicyInputSchema.parse(await request.json());
    const orgId = user.organizationId;
    const policies = await loadOrgAttendancePolicies(orgId);

    const policy: AttendancePolicy = {
      userId: input.userId,
      mode: input.mode,
      startTime: input.startTime,
      endTime: input.endTime,
      targetHours: input.targetHours,
      minHours: input.mode === "CORPORATE" ? input.targetHours : Math.min(input.targetHours, input.minHours),
      updatedAt: new Date().toISOString(),
    };

    const next = { ...policies, [input.userId]: policy };
    const noteId = attendancePoliciesNoteId(orgId);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Staff Attendance Policies",
        content: JSON.stringify(next),
      },
      update: {
        content: JSON.stringify(next),
      },
    });

    return NextResponse.json({ policy, policies: next });
  } catch (error) {
    return handleApiError(error);
  }
}
