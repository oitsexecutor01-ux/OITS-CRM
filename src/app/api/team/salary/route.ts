import { NextResponse } from "next/server";
import { z } from "zod";
import { attendanceDate } from "@/lib/attendance";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { loadOrgLeaveRequests } from "@/lib/leave-requests-server";
import { isLeadership, roleDisplayName } from "@/lib/organization";
import { prisma } from "@/lib/prisma";
import {
  salaryProfileInputSchema,
  salaryProfilesNoteId,
  type MonthlyAttendanceSummary,
  type SalaryProfile,
  type SalaryStore,
} from "@/lib/salary";
import { loadOrgSalaryStore } from "@/lib/salary-server";

function canManageSalaries(user: NonNullable<Awaited<ReturnType<typeof requireAuth>>["user"]>) {
  return isLeadership(user) || user.manageTeam;
}

function monthDaysRange(month: string): { start: string; end: string } {
  const [year, mon] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function currentWeekRange(today: string): { start: string; end: string } {
  const date = new Date(`${today}T00:00:00Z`);
  const day = date.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(date.getTime() + diffToMonday * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  return {
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
  };
}

function countOverlapDays(startA: string, endA: string, startB: string, endB: string): number {
  const s = startA > startB ? startA : startB;
  const e = endA < endB ? endA : endB;
  if (s > e) return 0;
  const startMs = Date.parse(`${s}T00:00:00Z`);
  const endMs = Date.parse(`${e}T00:00:00Z`);
  return Math.floor((endMs - startMs) / 86400000) + 1;
}

function aggregateRange(
  attendanceRows: Array<{ userId: string; workDate: string; checkInAt: Date; checkOutAt: Date | null }>,
  leaveRequests: Awaited<ReturnType<typeof loadOrgLeaveRequests>>,
  start: string,
  end: string,
  resetAt: string | null,
): Record<string, MonthlyAttendanceSummary> {
  const byUser: Record<string, MonthlyAttendanceSummary> = {};
  const ensure = (uid: string) => {
    if (!byUser[uid]) {
      byUser[uid] = { presentDays: 0, halfDays: 0, approvedLeaveDays: 0, totalWorkedMinutes: 0 };
    }
    return byUser[uid];
  };
  const resetMs = resetAt ? Date.parse(resetAt) : 0;

  for (const row of attendanceRows) {
    if (row.workDate < start || row.workDate > end) continue;
    if (resetMs && row.checkInAt.getTime() < resetMs) continue;
    const entry = ensure(row.userId);
    entry.presentDays += 1;
    if (row.checkOutAt) {
      entry.totalWorkedMinutes += Math.max(
        0,
        Math.floor((row.checkOutAt.getTime() - row.checkInAt.getTime()) / 60000),
      );
    }
  }

  for (const req of leaveRequests) {
    if (req.status !== "APPROVED") continue;
    if (resetAt && req.createdAt < resetAt) continue;
    const days = countOverlapDays(req.startDate, req.endDate, start, end);
    if (days <= 0) continue;
    const entry = ensure(req.userId);
    if (req.leaveType === "HALF_DAY") entry.halfDays += days;
    else if (req.leaveType === "CASUAL" || req.leaveType === "SICK") entry.approvedLeaveDays += days;
  }

  return byUser;
}

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  const canManage = canManageSalaries(user);
  try {
    const { searchParams } = new URL(request.url);
    const today = attendanceDate();
    const currentMonth = today.slice(0, 7);
    const rawMonth = searchParams.get("month") || currentMonth;
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : currentMonth;
    const { start: monthStart, end: monthEnd } = monthDaysRange(month);
    const { start: weekStart, end: weekEnd } = currentWeekRange(today);

    const queryStart = weekStart < monthStart ? weekStart : monthStart;
    const queryEnd = weekEnd > monthEnd ? weekEnd : monthEnd;

    const [store, attendanceRows, leaveRequests, orgUsers] = await Promise.all([
      loadOrgSalaryStore(user.organizationId),
      prisma.attendance.findMany({
        where: {
          organizationId: user.organizationId,
          ...(canManage ? {} : { userId: user.id }),
          workDate: { gte: queryStart, lte: queryEnd },
        },
        select: { userId: true, workDate: true, checkInAt: true, checkOutAt: true },
      }),
      loadOrgLeaveRequests(user.organizationId),
      prisma.user.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          archivedAt: null,
          ...(canManage ? {} : { id: user.id }),
        },
        select: { id: true, name: true, email: true, role: true, orgRole: true, roleTitle: true, departmentName: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const applyResetAt = month === currentMonth ? store.resetAt : null;
    const attendanceByUser = aggregateRange(attendanceRows, leaveRequests, monthStart, monthEnd, applyResetAt);
    const weeklyAttendanceByUser = aggregateRange(attendanceRows, leaveRequests, weekStart, weekEnd, store.resetAt);

    const visibleProfiles: Record<string, SalaryProfile> = canManage
      ? store.profiles
      : store.profiles[user.id]
        ? { [user.id]: store.profiles[user.id] }
        : {};

    return NextResponse.json(
      {
        month,
        weekStart,
        weekEnd,
        resetAt: store.resetAt,
        resetDate: store.resetDate,
        canManage,
        profiles: visibleProfiles,
        staff: orgUsers.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          roleLabel: roleDisplayName(u),
          departmentName: u.departmentName,
        })),
        attendanceByUser,
        weeklyAttendanceByUser,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!canManageSalaries(user)) {
    return NextResponse.json({ error: "Team management access required." }, { status: 403 });
  }
  try {
    const input = salaryProfileInputSchema.parse(await request.json());
    const orgId = user.organizationId;
    const store = await loadOrgSalaryStore(orgId);

    const profile: SalaryProfile = {
      userId: input.userId,
      salaryType: input.salaryType,
      baseAmount: input.baseAmount,
      workingDaysPerMonth: input.workingDaysPerMonth,
      workingHoursPerDay: input.workingHoursPerDay,
      allowances: input.allowances,
      deductions: input.deductions,
      updatedAt: new Date().toISOString(),
    };

    const nextStore: SalaryStore = {
      ...store,
      profiles: { ...store.profiles, [input.userId]: profile },
    };
    const noteId = salaryProfilesNoteId(orgId);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Staff Salary Profiles",
        content: JSON.stringify(nextStore),
      },
      update: {
        content: JSON.stringify(nextStore),
      },
    });

    return NextResponse.json({ profile, profiles: nextStore.profiles });
  } catch (error) {
    return handleApiError(error);
  }
}

const resetSchema = z.object({
  action: z.enum(["RESET", "CLEAR_RESET"]).default("RESET"),
});

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!canManageSalaries(user)) {
    return NextResponse.json({ error: "Team management access required." }, { status: 403 });
  }
  try {
    const { action } = resetSchema.parse(await request.json());
    const orgId = user.organizationId;
    const store = await loadOrgSalaryStore(orgId);
    const now = new Date();
    const nextStore: SalaryStore = {
      ...store,
      resetAt: action === "RESET" ? now.toISOString() : null,
      resetDate: action === "RESET" ? attendanceDate(now) : null,
    };
    const noteId = salaryProfilesNoteId(orgId);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Staff Salary Profiles",
        content: JSON.stringify(nextStore),
      },
      update: {
        content: JSON.stringify(nextStore),
      },
    });
    return NextResponse.json({ resetAt: nextStore.resetAt, resetDate: nextStore.resetDate });
  } catch (error) {
    return handleApiError(error);
  }
}
