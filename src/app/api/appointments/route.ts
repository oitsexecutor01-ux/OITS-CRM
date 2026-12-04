import { z } from "zod";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork, assertScopedAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { appointmentSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { getIstDayRange, parseIstDateTime } from "@/lib/timezone";
import { appointmentAssignees } from "@/lib/appointment-assignment";
import { hasPermission } from "@/lib/rbac";
import { teamUserSelect } from "@/lib/org-access";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("appointments:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const view = (searchParams.get("view") || "TODAY").toUpperCase();
    const assignedStaffId = searchParams.get("assignedStaffId")?.trim() || "";
    const month = searchParams.get("month")?.trim() || ""; // YYYY-MM

    const scope = await crmReadScopes(user);
    const where: Prisma.AppointmentWhereInput = { AND: [scope.appointment] };
    const step = searchParams.get("step");
    if (step) where.workflowStep = z.enum(WORKFLOW_STEPS).parse(step);
    if (assignedStaffId) where.assignedStaffId = assignedStaffId;

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split("-").map(Number);
      const istOffsetMs = 5.5 * 60 * 60 * 1000;
      const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0) - istOffsetMs);
      const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999) - istOffsetMs);
      where.startsAt = { gte: start, lte: end };
    } else if (view === "YESTERDAY") {
      const { start, end } = getIstDayRange(-1);
      where.startsAt = { gte: start, lte: end };
    } else if (view === "TODAY") {
      const { start, end } = getIstDayRange(0);
      where.startsAt = { gte: start, lte: end };
    } else if (view === "TOMORROW") {
      const { start, end } = getIstDayRange(1);
      where.startsAt = { gte: start, lte: end };
    }

    const appointments = await prisma.appointment.findMany({
      where,
      orderBy: { startsAt: "asc" },
      include: {
        company: { select: { id: true, name: true, city: true } },
        enquiry: { where: scope.enquiry, select: { id: true, title: true, stage: true } },
        contact: { select: { id: true, name: true, phone: true, email: true } },
        assignedStaff: { select: { id: true, name: true, role: true } },
      },
    });

    const members = hasPermission(user.role, "appointments:write")
      ? await prisma.user.findMany({ where: { archivedAt: null }, select: teamUserSelect }) : [];
    return NextResponse.json({ appointments: appointments.map(appt => ({
      ...appt,
      canManage: canManageScheduledWork(user, appt.assignedStaffId, members),
      reassignMembers: appt.status === "SCHEDULED"
        ? appointmentAssignees(user, appt.assignedStaffId, members).map(member => ({ id: member.id, name: member.name })) : [],
    })) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("appointments:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = appointmentSchema.parse(body);
    await assertLinkedWork(prisma, user, parsed);
    await assertScopedAssignment(user, parsed.assignedStaffId || user.id);

    const startsAt = parseIstDateTime(parsed.startsAt);
    const endsAt = parseIstDateTime(parsed.endsAt);

    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      return NextResponse.json({ error: "Invalid appointment start or end time." }, { status: 400 });
    }
    if (endsAt <= startsAt) {
      return NextResponse.json({ error: "End time must be after start time." }, { status: 400 });
    }

    const assignedStaffId = parsed.assignedStaffId || user.id;
    const remindAt = new Date(startsAt.getTime() - parsed.reminderMinutesBefore * 60 * 1000);

    const appointment = await prisma.$transaction(async (tx) => {
      await validateCompanyLinks(tx, parsed);
      const created = await tx.appointment.create({
        data: {
          title: parsed.title,
          type: parsed.type,
          description: parsed.description || null,
          location: parsed.location || null,
          startsAt,
          endsAt,
          timezone: parsed.timezone || "Asia/Kolkata",
          contactTimezone: parsed.contactTimezone || null,
          reminderMinutesBefore: parsed.reminderMinutesBefore,
          companyId: parsed.companyId,
          enquiryId: parsed.enquiryId || null,
          ...(parsed.enquiryId ? { workflowStep: "ENQUIRY", workflowRecordId: parsed.enquiryId, workflowOriginStep: "ENQUIRY", workflowOriginRecordId: parsed.enquiryId } : {}),
          contactId: parsed.contactId || null,
          assignedStaffId,
          createdById: user.id,
        },
        include: {
          company: { select: { id: true, name: true } },
          enquiry: { select: { id: true, title: true } },
          contact: { select: { id: true, name: true } },
          assignedStaff: { select: { id: true, name: true } },
        },
      });

      await tx.reminder.create({
        data: {
          title: `${created.type === "CALL" ? "Call" : "Meeting"}: ${created.title}`,
          message: `${created.company.name}${created.location ? ` • ${created.location}` : ""}`,
          remindAt,
          minutesBefore: parsed.reminderMinutesBefore,
          targetType: "APPOINTMENT",
          appointmentId: created.id,
          userId: assignedStaffId,
        },
      });

      return created;
    });

    return NextResponse.json({ appointment }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
