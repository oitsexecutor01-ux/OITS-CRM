import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { dailyLogAuthorScope } from "@/lib/org-access";
import { dailyLogSchema, submitDailyLogSchema, logDateSchema, dailyLogInclude, canReviewDailyLog } from "@/lib/daily-logs";
import { attendanceDate, attendanceMonthSchema } from "@/lib/attendance";
import { dailyLogTime } from "@/lib/daily-log-time";
import { countCalendarDates, countCalendarStatuses } from "@/lib/dashboard-calendar";

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const params = new URL(request.url).searchParams;
    const month = attendanceMonthSchema.parse(params.get("month") ?? attendanceDate().slice(0, 7));
    const day = params.get("date") ? logDateSchema.parse(params.get("date")) : undefined;
    if (day && !day.startsWith(`${month}-`)) throw new ApiError("The selected day must be in the selected month.");
    const status = params.get("status") ? dailyLogSchema.shape.status.parse(params.get("status")) : undefined;
    const search = z.string().max(200).parse(params.get("search") ?? "").trim();
    const page = z.coerce.number().int().min(1).max(100000).parse(params.get("page") ?? 1);
    const authorId = params.get("userId") || undefined;
    const authors = await dailyLogAuthorScope(user);
    const where: Prisma.DailyLogWhereInput = {
      author: authors,
      workDate: day ?? { startsWith: `${month}-` },
      ...(authorId ? { authorId } : {}), ...(status ? { status } : {}),
      ...(search ? { OR: ["title", "project", "details", "pendingWork", "blockers", "nextPlan"].map((key) => ({ [key]: { contains: search, mode: "insensitive" } })) } : {}),
    };
    if (params.get("calendar") === "true") {
      const logs = await prisma.dailyLog.findMany({ where, select: { workDate: true, status: true } });
      return NextResponse.json({ counts: countCalendarDates(logs.map(log => log.workDate)), statusCounts: countCalendarStatuses(logs.map(log => ({ date: log.workDate, status: log.status }))) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const [logs, total, members] = await Promise.all([
      prisma.dailyLog.findMany({ where, orderBy: [{ workDate: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 25, take: 25, include: dailyLogInclude }),
      prisma.dailyLog.count({ where }),
      prisma.user.findMany({ where: authors, select: { id: true, name: true, isActive: true }, orderBy: { name: "asc" } }),
    ]);
    return NextResponse.json({ logs: logs.map(log => ({ ...log, ...dailyLogTime(log), canReview: canReviewDailyLog(user, log.author) && log.status === "PENDING_APPROVAL" })), total, page, pageSize: 25, members }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

async function POSTHandler(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const input = submitDailyLogSchema.parse(await request.json());
    if (input.status !== "PENDING_APPROVAL" || input.minutes !== 0) throw new ApiError("New work must be submitted for approval before it can start. Time spent must be zero.");
    const log = await prisma.dailyLog.create({ data: {
      ...input, status: "PENDING_APPROVAL", authorId: user.id, updatedById: user.id,
      history: { create: { actorId: user.id, action: "SUBMIT", toStatus: "PENDING_APPROVAL", snapshot: input } },
    }, include: dailyLogInclude });
    return NextResponse.json({ log }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("daily-logs", POSTHandler);
