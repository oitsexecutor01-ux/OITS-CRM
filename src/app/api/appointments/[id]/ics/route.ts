import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";

function toIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcs(str: string): string {
  return str.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("appointments:read");
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const scope = await crmReadScopes(user);
  const appt = await prisma.appointment.findUnique({
    where: { id, AND: [scope.appointment] },
    include: {
      company: { select: { name: true } },
      enquiry: { where: scope.enquiry, select: { title: true } },
      assignedStaff: { select: { name: true, email: true } },
    },
  });

  if (!appt) {
    return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
  }

  const descriptionParts = [
    `Company: ${appt.company.name}`,
    appt.enquiry ? `Enquiry: ${appt.enquiry.title}` : null,
    `Assigned: ${appt.assignedStaff.name} (${appt.assignedStaff.email})`,
    `Default TZ: ${appt.timezone}${appt.contactTimezone ? ` | Contact TZ: ${appt.contactTimezone}` : ""}`,
    appt.description ? `Notes: ${appt.description}` : null,
  ].filter(Boolean);

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OITS CRM//Daily Operations//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:oits-appt-${appt.id}@oits.in`,
    `DTSTAMP:${toIcsUtc(new Date())}`,
    `DTSTART:${toIcsUtc(appt.startsAt)}`,
    `DTEND:${toIcsUtc(appt.endsAt)}`,
    `SUMMARY:${escapeIcs(`${appt.type === "CALL" ? "[Call]" : "[Meeting]"} ${appt.title} — ${appt.company.name}`)}`,
    `DESCRIPTION:${escapeIcs(descriptionParts.join("\n"))}`,
    appt.location ? `LOCATION:${escapeIcs(appt.location)}` : "",
    "BEGIN:VALARM",
    `TRIGGER:-PT${appt.reminderMinutesBefore}M`,
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`Reminder: ${appt.title}`)}`,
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
      "Content-Disposition": `attachment; filename="oits-appointment-${appt.id}.ics"`,
    },
  });
}
