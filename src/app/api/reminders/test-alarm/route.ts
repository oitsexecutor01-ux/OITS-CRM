import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { processDueReminders } from "@/lib/reminder-worker";
import { handleApiError } from "@/lib/api-helpers";

export async function POST() {
  const { user, errorResponse } = await requireAuth("reminders:write");
  if (errorResponse) return errorResponse;

  try {
    const reminder = await prisma.reminder.create({
      data: {
        title: "Test Alarm — OITS CRM",
        message: "This is a test reminder alarm to verify audio, browser notifications, and server scheduling.",
        remindAt: new Date(),
        minutesBefore: 0,
        targetType: "CUSTOM",
        userId: user.id,
      },
    });

    await processDueReminders();

    const updated = await prisma.reminder.findUnique({ where: { id: reminder.id } });
    return NextResponse.json({ reminder: updated || reminder }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
