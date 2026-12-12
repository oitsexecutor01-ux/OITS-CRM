import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { crmReadScopes } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { parseIstDateTime } from "@/lib/timezone";

// A running dev server can pick up this route before the next predev migration.
async function withCalendarTable<T>(operation: () => Promise<T>): Promise<T> {
  if (!prisma.calendarEntry) throw new ApiError("Restart the CRM server to enable calendar events.", 503);
  try {
    return await operation();
  } catch (error) {
    if ((error as { code?: string })?.code !== "P2021") throw error;
    if (process.env.NODE_ENV !== "development") {
      throw new ApiError("The calendar database update is pending.", 503);
    }
    const { readFile } = await import("node:fs/promises");
    const sql = await readFile(process.cwd() + "/prisma/updates/20261212_calendar_entries.sql", "utf8");
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261212)`;
      // Only the fixed, repository-owned CREATE TABLE and CREATE INDEX statements.
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await tx.$executeRawUnsafe(statement);
      }
    });
    return operation();
  }
}

const day = z.string().regex(/^20\d\d-\d\d-\d\d$/).refine(value =>
  Number.isFinite(parseIstDateTime(value + "T00:00").getTime()), "Invalid date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const entry = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  date: day, start: time, end: time,
});

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const date = day.parse(new URL(request.url).searchParams.get("date"));
    const start = parseIstDateTime(date + "T00:00");
    const { ownerIds } = await crmReadScopes(user);
    const entries = await withCalendarTable(() => prisma.calendarEntry.findMany({
      where: { organizationId: user.organizationId, ownerId: ownerIds, startsAt: { gte: start, lt: new Date(start.getTime() + 86400000) } },
      select: { id: true, title: true, description: true, startsAt: true, endsAt: true,
        owner: { select: { name: true, role: true, orgRole: true, roleTitle: true } } },
    }));
    return Response.json({ events: entries.map(({ owner, ...item }) => ({ ...item, date, kind: "personal",
      status: "SCHEDULED", assignedTo: owner, createdBy: owner, context: null })) },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = entry.parse(await request.json());
    if (input.end <= input.start) throw new ApiError("End time must be after start time.");
    const saved = await withCalendarTable(() => prisma.calendarEntry.create({
      data: { organizationId: user.organizationId, ownerId: user.id, title: input.title,
        description: input.description || null, startsAt: parseIstDateTime(input.date + "T" + input.start),
        endsAt: parseIstDateTime(input.date + "T" + input.end) },
      select: { id: true },
    }));
    return Response.json(saved, { status: 201 });
  } catch (error) { return handleApiError(error); }
}
