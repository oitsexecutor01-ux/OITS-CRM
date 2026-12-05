import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";

function toIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcs(str: string): string {
  return str.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("reminders:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const scope = await crmReadScopes(user);
    const reminder = await prisma.reminder.findUnique({
      where: { id, AND: [scope.reminder] },
      include: {
        followUp: {
          select: { dueAt: true, endsAt: true, location: true, company: { select: { name: true } }, enquiry: { where: scope.enquiry, select: { title: true } } },
        },
        appointment: {
          select: { startsAt: true, endsAt: true, location: true, company: { select: { name: true } } },
        },
      },
    });

    if (!reminder) {
      return NextResponse.json({ error: "Reminder not found." }, { status: 404 });
    }

    const start = reminder.appointment?.startsAt || reminder.followUp?.dueAt || reminder.remindAt;
    const end =
      reminder.followUp?.endsAt || reminder.appointment?.endsAt || new Date(start.getTime() + 30 * 60 * 1000);

    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//OITS CRM//Reminders//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:oits-rem-${reminder.id}@oits.in`,
      `DTSTAMP:${toIcsUtc(new Date())}`,
      `DTSTART:${toIcsUtc(start)}`,
      `DTEND:${toIcsUtc(end)}`,
      `SUMMARY:${escapeIcs(reminder.title)}`,
      reminder.message ? `DESCRIPTION:${escapeIcs(reminder.message)}` : "",
      (reminder.followUp?.location || reminder.appointment?.location) ? `LOCATION:${escapeIcs((reminder.followUp?.location || reminder.appointment?.location)!)}` : "",
      "BEGIN:VALARM",
      `TRIGGER:-PT${reminder.minutesBefore}M`,
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcs(reminder.title)}`,
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ]
      .filter(Boolean)
      .join("\r\n");

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="oits-reminder-${reminder.id}.ics"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
