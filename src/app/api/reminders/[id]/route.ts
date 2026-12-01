import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { reminderActionSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { parseIstDateTime } from "@/lib/timezone";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("reminders:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = reminderActionSchema.parse(body);

    const existing = await prisma.reminder.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Reminder not found." }, { status: 404 });
    }

    if (
      existing.userId !== user.id &&
      user.role !== "FOUNDER_ADMIN" &&
      user.role !== "SALES_MANAGER"
    ) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    if (parsed.action === "COMPLETE") {
      const updated = await prisma.reminder.update({
        where: { id },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      return NextResponse.json({ reminder: updated });
    }

    if (parsed.action === "SNOOZE") {
      const snoozeMins = parsed.snoozeMinutes ?? 10;
      const nextTime = new Date(Date.now() + snoozeMins * 60 * 1000);
      const updated = await prisma.reminder.update({
        where: { id },
        data: {
          status: "PENDING",
          remindAt: nextTime,
          snoozedUntil: nextTime,
          deliveredAt: null,
          completedAt: null,
        },
      });
      return NextResponse.json({ reminder: updated });
    }

    // RESCHEDULE
    if (!parsed.newRemindAt) {
      return NextResponse.json({ error: "New reminder time is required." }, { status: 400 });
    }
    const newRemindAt = parseIstDateTime(parsed.newRemindAt);
    if (Number.isNaN(newRemindAt.getTime())) {
      return NextResponse.json({ error: "Invalid reminder date/time." }, { status: 400 });
    }

    const updated = await prisma.reminder.update({
      where: { id },
      data: {
        status: "PENDING",
        remindAt: newRemindAt,
        snoozedUntil: null,
        deliveredAt: null,
        completedAt: null,
      },
    });
    return NextResponse.json({ reminder: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("reminders:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const existing = await prisma.reminder.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Reminder not found." }, { status: 404 });
    }
    if (
      existing.userId !== user.id &&
      user.role !== "FOUNDER_ADMIN" &&
      user.role !== "SALES_MANAGER"
    ) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
    await prisma.reminder.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
