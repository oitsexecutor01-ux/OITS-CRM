import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { reminderSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { parseIstDateTime } from "@/lib/timezone";
import { processDueReminders } from "@/lib/reminder-worker";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("reminders:read");
  if (errorResponse) return errorResponse;

  try {
    // Also process any due reminders on fetch so status stays fresh
    await processDueReminders(user.organizationId || "legacy-sivan-films");

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status")?.trim() || "";
    const dueOnly = searchParams.get("dueOnly") === "true";

    const scope = await crmReadScopes(user);
    const where: Prisma.ReminderWhereInput = { AND: [scope.reminder] };
    if (status) {
      where.status = status as Prisma.EnumReminderStatusFilter;
    }
    if (dueOnly) {
      where.status = "DELIVERED";
      where.userId = user.id;
    }

    const reminders = await prisma.reminder.findMany({
      where,
      orderBy: [{ remindAt: "asc" }],
      include: {
        user: { select: { id: true, name: true } },
        followUp: {
          select: {
            id: true,
            title: true,
            dueAt: true,
            company: { select: { id: true, name: true } },
            enquiry: { where: scope.enquiry, select: { id: true, title: true } },
          },
        },
        appointment: {
          select: {
            id: true,
            title: true,
            startsAt: true,
            type: true,
            company: { select: { id: true, name: true } },
          },
        },
      },
    });

    return NextResponse.json({ reminders });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("reminders:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = reminderSchema.parse(body);

    const remindAt = parseIstDateTime(parsed.remindAt);
    if (Number.isNaN(remindAt.getTime())) {
      return NextResponse.json({ error: "Invalid reminder date/time." }, { status: 400 });
    }

    const reminder = await prisma.reminder.create({
      data: {
        title: parsed.title,
        message: parsed.message || null,
        remindAt,
        minutesBefore: parsed.minutesBefore,
        targetType: "CUSTOM",
        userId: user.id,
      },
    });

    return NextResponse.json({ reminder }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("reminders", POSTHandler);
